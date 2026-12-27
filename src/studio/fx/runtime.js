/* Browser runtime for FX in the Studio: owns the preview instances in the viewport scene and the WebAudio playback of SFX.
   The same classes (FxInstance, renderSfx, SkillPlayer) are what the game uses, so what you see/hear here is what ships. */
import * as THREE from 'three/webgpu';
import { FxInstance } from './render.js';
import { renderSfx, encodeWav } from './sfx.js';
import { setAssetLookup, particleTexture } from './textures.js';

let actx = null, audioLookup = () => ({});
export const setAudioLookup = fn => { audioLookup = fn; };
const bufCache = new Map();
export function audioCtx() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; }
const key = d => JSON.stringify(d);

/** play a sound document now. Rendering is cached per document content, so repeated plays and scrubbing are free. */
export function playSfx(doc, { volume = 1, pitch = 1, position = null } = {}) {
  const c = audioCtx(), assets = audioLookup(), k = key(doc) + c.sampleRate;
  let b = bufCache.get(k);
  if (!b) { const pcm = renderSfx(doc, c.sampleRate, assets); b = c.createBuffer(1, pcm.length, c.sampleRate); b.copyToChannel(pcm, 0); bufCache.set(k, b); if (bufCache.size > 64) bufCache.delete(bufCache.keys().next().value); }
  const src = c.createBufferSource(), g = c.createGain(); src.buffer = b; src.playbackRate.value = pitch; g.gain.value = volume;
  if (position && c.createPanner) {                         // 3D: panner uses the doc's spatial settings (min/max distance, rolloff)
    const sp = doc.spatial || {}, p = c.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = sp.rolloff === 'linear' ? 'linear' : 'inverse'; p.refDistance = Math.max(0.1, sp.minDist ?? 2); p.maxDistance = Math.max(p.refDistance + 0.1, sp.maxDist ?? 40);
    if (p.positionX) { p.positionX.value = position[0]; p.positionY.value = position[1]; p.positionZ.value = position[2]; } else p.setPosition(...position);
    src.connect(g).connect(p).connect(c.destination);
  } else src.connect(g).connect(c.destination);
  src.start(); return src;
}
/** keep the WebAudio listener on the viewport camera so 3D sounds pan correctly */
export function setListener(camera) {
  const l = audioCtx().listener, p = camera.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z; }
}
export const sfxWav = (doc, sr = 44100) => encodeWav(renderSfx(doc, sr, audioLookup()), sr);

export class FxRuntime {
  constructor(studio, viewport) {
    setAssetLookup(id => studio.fx.asset(id)); setAudioLookup(() => studio.fx.audioMap()); window.VYRA_FX_DEBUG = { particleTexture };   // test hook
    this.studio = studio; this.vp = viewport; this.root = new THREE.Group(); this.root.name = '__fx'; viewport.scene.add(this.root);
    this.preview = null; this.previewId = null; this.maxShots = 48; this.running = true; this.shots = new Set(); this.active = false;
    viewport.tickers.add((dt, cam) => this.tick(dt, cam));
    studio.fx.on('fxChanged', (kind, id) => { if (kind === 'effect' || kind === 'all') this.rebuild(id); });
    studio.fx.on('fxSelect', k => { if (k === 'effect' || k === 'all') this.rebuild(); });
  }
  /** show/hide the live preview of the currently selected effect (VFX workspace) */
  setActive(on) { this.active = on; this.rebuild(); this.vp.invalidate(); }
  rebuild(changedId) {
    const doc = this.active ? this.studio.fx.current('effect') : null;
    if (this.preview && (!doc || doc.id !== this.previewId || !changedId || changedId === 'all' || changedId === this.previewId)) {
      const t = this.preview.sim.time; this.preview.dispose(); this.preview = null;
      if (doc) { this.preview = new FxInstance(doc); this.preview.sim.time = Math.min(t, doc.duration); this.root.add(this.preview.group); this.previewId = doc.id; }
    } else if (!this.preview && doc) { this.preview = new FxInstance(doc); this.root.add(this.preview.group); this.previewId = doc.id; }
    this.vp.invalidate();
  }
  restart() { this.preview?.sim.reset(); this.running = true; this.vp.invalidate(); }
  togglePlay() { this.running = !this.running; this.vp.invalidate(); return this.running; }
  /** fire-and-forget instance (used by the skill player); removed automatically when finished */
  spawn(doc, pos = null, mods = null) {
    while (this.shots.size >= this.maxShots) { const old = this.shots.values().next().value; old.dispose(); this.shots.delete(old); }      // cap live one-shots (oldest dropped)
    const i = new FxInstance({ ...doc, loop: false }, mods); if (pos) i.group.position.fromArray(pos);
    this.root.add(i.group); this.shots.add(i); return i;
  }
  clearShots() { for (const s of this.shots) s.dispose(); this.shots.clear(); this.vp.invalidate(); }
  /** world-space colliders from the Studio scene: spheres for sphere meshes, otherwise an oriented box around each mesh's bounds */
  collectColliders() {
    const out = [], v = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), m = new THREE.Matrix4(), ax = new THREE.Vector3();
    for (const o of this.studio.allObjects()) {
      if (!o.isMesh || !o.visible || !o.geometry || o.userData.noCollide) continue;
      const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); o.updateWorldMatrix(true, false); o.matrixWorld.decompose(v, q, sc);
      const bb = g.boundingBox, cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2, cz = (bb.min.z + bb.max.z) / 2;
      if ((g.type === 'SphereGeometry' || g.type === 'IcosahedronGeometry') && g.parameters?.radius) { const c = new THREE.Vector3(cx, cy, cz).applyMatrix4(o.matrixWorld); out.push({ type: 'sphere', c: [c.x, c.y, c.z], r: g.parameters.radius * Math.max(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z)) }); continue; }
      const c = new THREE.Vector3(cx, cy, cz).applyMatrix4(o.matrixWorld); m.makeRotationFromQuaternion(q); const e = m.elements, R = [];
      for (let k = 0; k < 3; k++) { ax.set(e[k * 4], e[k * 4 + 1], e[k * 4 + 2]); R.push(ax.x, ax.y, ax.z); }       // row k = world direction of local axis k
      out.push({ type: 'box', c: [c.x, c.y, c.z], h: [Math.max(0.02, (bb.max.x - bb.min.x) / 2 * Math.abs(sc.x)), Math.max(0.02, (bb.max.y - bb.min.y) / 2 * Math.abs(sc.y)), Math.max(0.02, (bb.max.z - bb.min.z) / 2 * Math.abs(sc.z))], R });
    }
    return out;
  }
  tick(dt, cam) {
    let need = false; const cols = (this.preview || this.shots.size) ? this.collectColliders() : [];
    if (this.preview) this.preview.sim.colliders = cols; for (const sh of this.shots) sh.sim.colliders = cols;
    if (this.preview && this.running) { this.preview.step(dt, cam); need = true; if (this.preview.done) this.running = false; }
    for (const s of [...this.shots]) { s.step(dt, cam); need = true; if (s.done) { s.dispose(); this.shots.delete(s); } }
    return need;
  }
  get liveCount() { let n = this.preview?.sim.liveCount || 0; for (const s of this.shots) n += s.sim.liveCount; return n; }
}
