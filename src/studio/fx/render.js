/* three.js side of VFX: turns an EffectSim into billboarded InstancedMeshes. Uses the shared renderer (src/gfx) through the
   Studio viewport's scene; creates no renderer of its own. One InstancedMesh per emitter, material built on the node system
   so the same code runs on WebGPU and the WebGL2 fallback. Per-instance colour = instanceColor, per-instance alpha = attribute. */
import * as THREE from 'three/webgpu';
import { attribute, texture, vec4, mul } from 'three/tsl';
import { EffectSim } from './sim.js';

const texCache = new Map();
/** procedural particle sprites (64x64 canvas): no image files to ship or to lose */
export function particleTexture(kind) {
  if (texCache.has(kind)) return texCache.get(kind);
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const rad = (stops, r = S / 2) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, r); stops.forEach(([o, a]) => gr.addColorStop(o, `rgba(255,255,255,${a})`)); g.fillStyle = gr; g.fillRect(0, 0, S, S); };
  g.clearRect(0, 0, S, S);
  if (kind === 'soft') rad([[0, 1], [0.35, 0.55], [1, 0]]);
  else if (kind === 'spark') { rad([[0, 1], [0.18, 0.9], [0.5, 0.15], [1, 0]]); }
  else if (kind === 'ring') { g.strokeStyle = '#fff'; g.lineWidth = 4; g.shadowColor = '#fff'; g.shadowBlur = 6; g.beginPath(); g.arc(S / 2, S / 2, S * 0.38, 0, 7); g.stroke(); }
  else if (kind === 'smoke') { for (let i = 0; i < 9; i++) { const x = S / 2 + Math.cos(i * 2.4) * 11, y = S / 2 + Math.sin(i * 1.7) * 11, gr = g.createRadialGradient(x, y, 0, x, y, 20); gr.addColorStop(0, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); } }
  else if (kind === 'star') { g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 8; g.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 5 : 27, a = i * Math.PI / 4 - Math.PI / 2; g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); } g.fill(); rad([[0, 0.9], [0.3, 0.3], [1, 0]], 18); }
  else { const gr = g.createLinearGradient(0, 0, S, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, S * 0.4, S, S * 0.2); }   // streak
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; texCache.set(kind, t); return t;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _qz = new THREE.Quaternion(), _col = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1), _o = { c: [0, 0, 0, 1] };

class EmitterView {
  constructor(sim) {
    this.sim = sim; const e = sim.em, n = e.maxParticles;
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const geo = new THREE.PlaneGeometry(1, 1); geo.setAttribute('ialpha', this.alpha);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    mat.blending = e.blend === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending;
    const t = texture(particleTexture(e.texture));
    mat.colorNode = vec4(t.rgb, 1);                      // instanceColor multiplies in automatically
    mat.opacityNode = mul(t.a, attribute('ialpha', 'float'));
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = e.blend === 'additive' ? 10 : 5;
  }
  update(camera) {
    const s = this.sim, e = s.em, m = this.mesh, ca = this.alpha.array, cc = m.instanceColor.array;
    const additive = e.blend === 'additive';
    m.count = s.count;
    for (let i = 0; i < s.count; i++) {
      s.evalParticle(i, _o);
      const j = i * 3; _p.set(s.pos[j], s.pos[j + 1], s.pos[j + 2]);
      let w = _o.size, hgt = _o.size, ang = s.rot[i];
      if (e.stretch > 0) {                              // velocity-aligned: project velocity on the camera plane
        const vx = s.vel[j], vy = s.vel[j + 1], vz = s.vel[j + 2], sp = Math.hypot(vx, vy, vz);
        _s.set(vx, vy, vz).transformDirection(_m.copy(camera.matrixWorldInverse)); ang = Math.atan2(_s.y, _s.x); w = _o.size + sp * e.stretch; hgt = _o.size;
      }
      _qz.setFromAxisAngle(Z, ang); _q.copy(camera.quaternion).multiply(_qz); _s.set(w, hgt, 1);
      m.setMatrixAt(i, _m.compose(_p, _q, _s));
      cc[j] = _o.r; cc[j + 1] = _o.g; cc[j + 2] = _o.b; ca[i] = additive ? 1 : _o.alpha;
    }
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; this.alpha.needsUpdate = true;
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
