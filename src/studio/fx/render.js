/* three.js side of VFX: turns an EffectSim into billboarded InstancedMeshes. Uses the shared renderer (src/gfx) through the
   Studio viewport's scene; creates no renderer of its own. One InstancedMesh per emitter, material built on the node system
   so the same code runs on WebGPU and the WebGL2 fallback.
   Blending: premultiplied (src ONE, dst ONE_MINUS_SRC_ALPHA). Per-instance colour is premultiplied by alpha*intensity and the
   per-instance alpha is alpha*(1-lightEmission): lightEmission 1 = pure additive, 0 = normal alpha blend, anything between mixes both. */
import * as THREE from 'three/webgpu';
import { mx_noise_float, positionLocal, vec3, attribute, texture, vec4, vec2, float, uv, floor, mod, mix, clamp, viewportLinearDepth, linearDepth } from 'three/tsl';
import { EffectSim } from './sim.js';
import { sampleCurve } from './curves.js';
import { lodFactor } from './fxdoc.js';
import { particleTexture } from './textures.js';

/** irregular rock: icosahedron with layered noise displacement + a flat bottom, faceted (flat shading is set on the material) */
function rockGeometry(detail = 1, seed = 1) {
  const g = new THREE.IcosahedronGeometry(0.5, detail).toNonIndexed(), p = g.attributes.position, v = new THREE.Vector3(), hs = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453; return n - Math.floor(n); };
  const cache = new Map(), key = q => `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)}`;
  for (let i = 0; i < p.count; i++) {                         // identical positions get identical displacement so faces stay closed
    v.fromBufferAttribute(p, i); const k = key(v); let d = cache.get(k);
    if (d === undefined) { const n = v.clone().normalize(); d = 0.78 + 0.34 * hs(Math.round(n.x * 9), Math.round(n.y * 9), Math.round(n.z * 9)) + 0.12 * Math.sin(n.x * 5 + seed) * Math.cos(n.z * 4 - seed); cache.set(k, d); }
    v.multiplyScalar(d); v.y = Math.max(v.y, -0.3); p.setXYZ(i, v.x, v.y * 0.8, v.z);
  }
  g.computeVertexNormals(); return g;
}
const MESH_GEO = {
  rock: () => rockGeometry(1, 3), chunk: () => rockGeometry(0, 7),
  cube: () => new THREE.BoxGeometry(1, 1, 1), sphere: () => new THREE.SphereGeometry(0.5, 12, 8), ico: () => new THREE.IcosahedronGeometry(0.5, 0),
  cone: () => new THREE.ConeGeometry(0.5, 1, 8), shard: () => { const g = new THREE.TetrahedronGeometry(0.6, 0); g.scale(0.55, 1.3, 0.35); return g; },
};
const GRID = { none: 1, '2x2': 2, '4x4': 4, '8x8': 8 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _qz = new THREE.Quaternion(), _d = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), QX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), _o = { c: [0, 0, 0, 1] };

const hash01 = x => { const n = Math.sin(x * 12.9898) * 43758.5453; return n - Math.floor(n); }, _e = new THREE.Euler(), sampleAlpha = (e, s, i) => Math.max(0, Math.min(1, sampleCurve(e.alphaCurve, Math.min(1, s.age[i] / s.life[i])) * 1));
class EmitterView {
  constructor(sim) {
    this.sim = sim; const e = sim.em, n = e.maxParticles; if (e.renderer === 'mesh') return this.initMesh(sim, n);
    const G = GRID[e.flipbook?.layout] || 1;
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    this.frame = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const geo = new THREE.PlaneGeometry(1, 1); geo.setAttribute('ialpha', this.alpha); geo.setAttribute('iframe', this.frame);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    mat.blending = THREE.CustomBlending; mat.blendEquation = THREE.AddEquation; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; mat.blendSrcAlpha = THREE.OneFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    const tex = particleTexture(e.texture); let s;
    if (G > 1) {                                                      // flipbook: pick the cell (and blend with the next one) in the shader
      const fr = attribute('iframe', 'float'), cell = idx => texture(tex, uv().add(vec2(mod(idx, G), float(G - 1).sub(floor(idx.div(G))))).div(G));
      const f0 = floor(fr); s = mix(cell(f0), cell(mod(f0.add(1), G * G)), fr.sub(f0));
    } else s = texture(tex);
    let soft = float(1);                                              // soft particles: fade out where the sprite plane is close to opaque scene geometry behind/under it
    if ((e.softDistance || 0) > 0) soft = clamp(viewportLinearDepth.sub(linearDepth()).div(float(e.softDistance)), 0, 1);
    mat.colorNode = vec4(s.rgb.mul(s.a).mul(soft), 1);                // premultiplied by the sprite alpha; instanceColor carries gradient * alpha * intensity
    mat.opacityNode = s.a.mul(attribute('ialpha', 'float')).mul(soft);
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = (e.lightEmission ?? 1) > 0.5 ? 10 : 5;
  }
  initMesh(sim, n) {
    const e = sim.em, M = e.mesh || {}, geo = (MESH_GEO[M.shape] || MESH_GEO.cube)(); this.isMesh = true; this.alpha = null;
    this.ialpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); geo.setAttribute('ialpha', this.ialpha);
    const rocky = M.shape === 'rock' || M.shape === 'chunk';
    const mat = M.lit === false ? new THREE.MeshBasicNodeMaterial({ toneMapped: false }) : new THREE.MeshStandardNodeMaterial({ roughness: rocky ? 0.92 : 0.65, metalness: rocky ? 0 : 0.1, flatShading: rocky });
    if (rocky && M.lit !== false) { const n1 = mx_noise_float(positionLocal.mul(7)).mul(0.5).add(0.5), n2 = mx_noise_float(positionLocal.mul(23)).mul(0.5).add(0.5); mat.colorNode = vec3(n1.mul(0.35).add(n2.mul(0.18)).add(0.45).mul(0.7)); }   // mottled grain on top of the per-instance colour
    mat.transparent = true; mat.depthWrite = true; mat.opacityNode = attribute('ialpha', 'float');
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 6;
  }
  updateMesh() {
    const s = this.sim, e = s.em, m = this.mesh, cc = m.instanceColor.array, ca = this.ialpha.array, tm = e.mesh?.tumble ?? 1, I = e.intensity;
    m.count = s.count;
    for (let i = 0; i < s.count; i++) {
      s.evalParticle(i, _o); const j = i * 3, a = s.rot[i] * tm, sd = s.seed[i] * 6.283; _p.set(s.pos[j], s.pos[j + 1], s.pos[j + 2]);
      const irr = e.mesh?.irregular ?? 0, z1 = 1 + (hash01(s.seed[i] * 91.7) - 0.5) * 2 * irr, z2 = 1 + (hash01(s.seed[i] * 53.3 + 1) - 0.5) * 2 * irr, z3 = 1 + (hash01(s.seed[i] * 17.9 + 2) - 0.5) * 2 * irr;
      _q.setFromEuler(_e.set(a + sd, a * 0.7 + sd * 2, a * 1.3)); _s.set(_o.size * z1, _o.size * z2, _o.size * z3);
      m.setMatrixAt(i, _m.compose(_p, _q, _s)); const vb = 1 + (hash01(s.seed[i] * 7.7) - 0.5) * 2 * (e.mesh?.colorVar ?? 0); cc[j] = _o.c[0] * I * vb; cc[j + 1] = _o.c[1] * I * vb; cc[j + 2] = _o.c[2] * I * vb; ca[i] = sampleAlpha(e, s, i) * _o.c[3];
    }
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; this.ialpha.needsUpdate = true;
  }
  update(camera) {
    if (this.isMesh) return this.updateMesh();
    const s = this.sim, e = s.em, m = this.mesh, ca = this.alpha.array, cf = this.frame.array, cc = m.instanceColor.array, orient = e.orientation || 'camera', zo = e.zOffset || 0;
    const velOrient = orient === 'velocity' || (orient === 'camera' && e.stretch > 0);
    m.count = s.count;
    for (let i = 0; i < s.count; i++) {
      s.evalParticle(i, _o);
      const j = i * 3; _p.set(s.pos[j], s.pos[j + 1], s.pos[j + 2]);
      if (zo) { _d.copy(camera.position).sub(_p).normalize(); _p.addScaledVector(_d, zo); }
      let w = _o.w, hgt = _o.h;
      if (velOrient) {                                                // long axis along the screen-projected velocity
        const vx = s.vel[j], vy = s.vel[j + 1], vz = s.vel[j + 2], sp = Math.hypot(vx, vy, vz);
        _s.set(vx, vy, vz).transformDirection(camera.matrixWorldInverse); _qz.setFromAxisAngle(Z, Math.atan2(_s.y, _s.x)); _q.copy(camera.quaternion).multiply(_qz); w = _o.w + sp * (e.stretch || 0.05); 
      } else {
        _qz.setFromAxisAngle(Z, s.rot[i]);
        if (orient === 'horizontal') _q.copy(QX).multiply(_qz);
        else if (orient === 'vertical') { _q.setFromAxisAngle(Y, Math.atan2(camera.position.x - _p.x, camera.position.z - _p.z)).multiply(_qz); }
        else _q.copy(camera.quaternion).multiply(_qz);
      }
      _s.set(w, hgt, 1); m.setMatrixAt(i, _m.compose(_p, _q, _s));
      cc[j] = _o.r; cc[j + 1] = _o.g; cc[j + 2] = _o.b; ca[i] = _o.alpha; cf[i] = _o.frame;
    }
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; this.alpha.needsUpdate = true; this.frame.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose?.(); }
}

/** ribbon trails: one camera-facing triangle strip per particle through [current position, ...history], tapering and fading toward the tail */
class TrailView {
  constructor(sim) {
    this.sim = sim; const n = sim.cap, S = sim.S, P = S + 1, e = sim.em;
    this.pos = new THREE.BufferAttribute(new Float32Array(n * P * 2 * 3), 3); this.col = new THREE.BufferAttribute(new Float32Array(n * P * 2 * 3), 3); this.al = new THREE.BufferAttribute(new Float32Array(n * P * 2), 1);
    this.pos.setUsage(THREE.DynamicDrawUsage); this.col.setUsage(THREE.DynamicDrawUsage); this.al.setUsage(THREE.DynamicDrawUsage);
    const idx = new Uint32Array(n * S * 6); let w = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < S; k++) { const a = (i * P + k) * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], w); w += 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.pos); g.setAttribute('tcol', this.col); g.setAttribute('talpha', this.al); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    mat.blending = THREE.CustomBlending; mat.blendEquation = THREE.AddEquation; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; mat.blendSrcAlpha = THREE.OneFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    mat.colorNode = attribute('tcol', 'vec3'); mat.opacityNode = attribute('talpha', 'float');
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = (e.lightEmission ?? 1) > 0.5 ? 9 : 4;
  }
  update(camera) {
    const s = this.sim, S = s.S, P = S + 1, e = s.em, T = e.trail, pa = this.pos.array, ca = this.col.array, aa = this.al.array, cp = camera.position;
    const pts = this._pts || (this._pts = new Float32Array(P * 3)), tx = new THREE.Vector3(), sd = new THREE.Vector3(), vd = new THREE.Vector3();
    for (let i = 0; i < s.cap; i++) {
      const base = i * P * 2;
      if (i >= s.count) { pa.fill(0, base * 3, (base + P * 2) * 3); aa.fill(0, base, base + P * 2); continue; }
      s.evalParticle(i, _o); const n = s.hn[i] + 1, j = i * 3, hb = i * S * 3;
      pts[0] = s.pos[j]; pts[1] = s.pos[j + 1]; pts[2] = s.pos[j + 2];
      for (let k = 1; k < n; k++) { pts[k * 3] = s.hist[hb + (k - 1) * 3]; pts[k * 3 + 1] = s.hist[hb + (k - 1) * 3 + 1]; pts[k * 3 + 2] = s.hist[hb + (k - 1) * 3 + 2]; }
      const hw = _o.size * 0.5 * (T.width ?? 1);
      for (let k = 0; k < P; k++) {
        const kk = Math.min(k, n - 1), o = (base + k * 2) * 3, t = kk / Math.max(1, S), f = Math.pow(1 - t, T.fade ?? 1), live = k < n ? 1 : 0;
        const a = Math.max(0, kk - 1), b = Math.min(n - 1, kk + 1);
        tx.set(pts[b * 3] - pts[a * 3], pts[b * 3 + 1] - pts[a * 3 + 1], pts[b * 3 + 2] - pts[a * 3 + 2]);
        vd.set(cp.x - pts[kk * 3], cp.y - pts[kk * 3 + 1], cp.z - pts[kk * 3 + 2]); sd.crossVectors(tx, vd);
        const l = sd.length(); if (l > 1e-8) sd.multiplyScalar(hw * f / l); else sd.set(0, 0, 0);
        pa[o] = pts[kk * 3] + sd.x; pa[o + 1] = pts[kk * 3 + 1] + sd.y; pa[o + 2] = pts[kk * 3 + 2] + sd.z; pa[o + 3] = pts[kk * 3] - sd.x; pa[o + 4] = pts[kk * 3 + 1] - sd.y; pa[o + 5] = pts[kk * 3 + 2] - sd.z;
        const m = f * live; ca[o] = ca[o + 3] = _o.r * m; ca[o + 1] = ca[o + 4] = _o.g * m; ca[o + 2] = ca[o + 5] = _o.b * m; aa[base + k * 2] = aa[base + k * 2 + 1] = _o.alpha * m;
      }
    }
    this.pos.needsUpdate = true; this.col.needsUpdate = true; this.al.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** one PointLight per emitter with light.enabled: placed at the particle centroid, intensity = light.intensity * mean particle alpha * coverage, with flicker */
class LightView {
  constructor(sim) { this.sim = sim; const L = sim.em.light; this.light = new THREE.PointLight(new THREE.Color(L.color), 0, L.range, 2); this.light.userData.internal = true; this.t = Math.random() * 100; }
  update(dt) {
    const s = this.sim, L = s.em.light, n = s.count; this.t += dt; this.light.color.set(L.color); this.light.distance = L.range * (s.mods.scale || 1);
    if (!n) { this.light.intensity = 0; return; }
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < n; i++) { x += s.pos[i * 3]; y += s.pos[i * 3 + 1]; z += s.pos[i * 3 + 2]; }
    this.light.position.set(x / n, y / n, z / n);
    const fl = 1 + (Math.sin(this.t * 23) * 0.5 + Math.sin(this.t * 37.3) * 0.5) * (L.flicker || 0);
    this.light.intensity = L.intensity * Math.min(1, n / Math.max(1, s.em.rate * 0.5 + 1)) * fl * 10;
  }
  dispose() { this.light.removeFromParent(); this.light.dispose?.(); }
}

/** a playing effect in the scene. group.position/rotation place it; world-space emitters leave trails behind it */
export class FxInstance {
  constructor(fx, mods = null) {
    this.fx = fx; this.sim = new EffectSim(fx); if (mods) this.sim.setMods(mods); this.group = new THREE.Group(); this.group.name = 'fx:' + fx.name; this.group.userData.internal = true;
    this.views = this.sim.sims.map(s => { const v = new EmitterView(s); this.group.add(v.mesh); return v; });
    this.trails = this.sim.sims.filter(s => s.S).map(s => { const v = new TrailView(s); this.group.add(v.mesh); return v; });
    this.lights = this.sim.sims.filter(s => s.em.light?.enabled).map(s => { const v = new LightView(s); this.group.add(v.light); return v; });
    this._o = [0, 0, 0];
  }
  get done() { return this.sim.done; }
  step(dt, camera) {
    this.group.updateMatrixWorld(true);
    const w = this.group.getWorldPosition(_p); this._o[0] = w.x; this._o[1] = w.y; this._o[2] = w.z;
    const lod = camera ? lodFactor(this.fx.lod, camera.position.distanceTo(w)) : { visible: true, amount: 1 }, base = this.baseRate ?? (this.baseRate = this.sim.sims[0]?.mods.rate ?? 1);
    for (const s of this.sim.sims) s.mods.rate = base * lod.amount;
    this.group.visible = lod.visible; this.lod = lod;
    this.sim.step(dt, this._o);
    if (!lod.visible) { this.lights.forEach(v => { v.light.intensity = 0; }); return this.sim.playing; }      // culled: simulated (timing, events) but not drawn
    this.views.forEach(v => { v.mesh.matrixAutoUpdate = true; v.update(camera); });
    this.trails.forEach(v => v.update(camera)); this.lights.forEach(v => v.update(dt));
    return this.sim.playing;
  }
  dispose() { this.group.removeFromParent(); this.views.forEach(v => v.dispose()); this.trails.forEach(v => v.dispose()); this.lights.forEach(v => v.dispose()); }
}
