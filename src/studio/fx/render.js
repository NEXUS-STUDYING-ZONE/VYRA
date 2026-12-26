/* three.js side of VFX: turns an EffectSim into billboarded InstancedMeshes. Uses the shared renderer (src/gfx) through the
   Studio viewport's scene; creates no renderer of its own. One InstancedMesh per emitter, material built on the node system
   so the same code runs on WebGPU and the WebGL2 fallback.
   Blending: premultiplied (src ONE, dst ONE_MINUS_SRC_ALPHA). Per-instance colour is premultiplied by alpha*intensity and the
   per-instance alpha is alpha*(1-lightEmission): lightEmission 1 = pure additive, 0 = normal alpha blend, anything between mixes both. */
import * as THREE from 'three/webgpu';
import { attribute, texture, vec4, vec2, float, uv, floor, mod, mix } from 'three/tsl';
import { EffectSim } from './sim.js';
import { particleTexture } from './textures.js';

const GRID = { none: 1, '2x2': 2, '4x4': 4, '8x8': 8 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _qz = new THREE.Quaternion(), _d = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), QX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), _o = { c: [0, 0, 0, 1] };

class EmitterView {
  constructor(sim) {
    this.sim = sim; const e = sim.em, n = e.maxParticles, G = GRID[e.flipbook?.layout] || 1;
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
    mat.colorNode = vec4(s.rgb.mul(s.a), 1);                          // premultiplied by the sprite alpha; instanceColor carries gradient * alpha * intensity
    mat.opacityNode = s.a.mul(attribute('ialpha', 'float'));
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = (e.lightEmission ?? 1) > 0.5 ? 10 : 5;
  }
  update(camera) {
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

/** a playing effect in the scene. group.position/rotation place it; world-space emitters leave trails behind it */
export class FxInstance {
  constructor(fx) {
    this.fx = fx; this.sim = new EffectSim(fx); this.group = new THREE.Group(); this.group.name = 'fx:' + fx.name; this.group.userData.internal = true;
    this.views = this.sim.sims.map(s => { const v = new EmitterView(s); this.group.add(v.mesh); return v; });
    this._o = [0, 0, 0];
  }
  get done() { return this.sim.done; }
  step(dt, camera) {
    this.group.updateMatrixWorld(true);
    const w = this.group.getWorldPosition(_p); this._o[0] = w.x; this._o[1] = w.y; this._o[2] = w.z;
    this.sim.step(dt, this._o);
    this.views.forEach(v => { v.mesh.matrixAutoUpdate = true; v.update(camera); });
    return this.sim.playing;
  }
  dispose() { this.group.removeFromParent(); this.views.forEach(v => v.dispose()); }
}
