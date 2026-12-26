/* Browser runtime for FX in the Studio: owns the preview instances in the viewport scene and the WebAudio playback of SFX.
   The same classes (FxInstance, renderSfx, SkillPlayer) are what the game uses, so what you see/hear here is what ships. */
import * as THREE from 'three/webgpu';
import { FxInstance } from './render.js';
import { renderSfx, encodeWav } from './sfx.js';
import { setAssetLookup, particleTexture } from './textures.js';

let actx = null;
const bufCache = new Map();
export function audioCtx() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; }
const key = d => JSON.stringify(d);

/** play a sound document now. Rendering is cached per document content, so repeated plays and scrubbing are free. */
export function playSfx(doc, { volume = 1, pitch = 1 } = {}) {
  const c = audioCtx(), k = key(doc);
  let b = bufCache.get(k);
  if (!b) { const pcm = renderSfx(doc, c.sampleRate); b = c.createBuffer(1, pcm.length, c.sampleRate); b.copyToChannel(pcm, 0); bufCache.set(k, b); if (bufCache.size > 64) bufCache.delete(bufCache.keys().next().value); }
  const src = c.createBufferSource(), g = c.createGain(); src.buffer = b; src.playbackRate.value = pitch; g.gain.value = volume; src.connect(g).connect(c.destination); src.start();
  return src;
}
export const sfxWav = (doc, sr = 44100) => encodeWav(renderSfx(doc, sr), sr);

export class FxRuntime {
  constructor(studio, viewport) {
    setAssetLookup(id => studio.fx.asset(id)); window.VYRA_FX_DEBUG = { particleTexture };   // test hook
    this.studio = studio; this.vp = viewport; this.root = new THREE.Group(); this.root.name = '__fx'; viewport.scene.add(this.root);
    this.preview = null; this.previewId = null; this.running = true; this.shots = new Set(); this.active = false;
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
  spawn(doc, pos = null) {
    const i = new FxInstance({ ...doc, loop: false }); if (pos) i.group.position.fromArray(pos);
    this.root.add(i.group); this.shots.add(i); return i;
  }
  clearShots() { for (const s of this.shots) s.dispose(); this.shots.clear(); this.vp.invalidate(); }
  tick(dt, cam) {
    let need = false;
    if (this.preview && this.running) { this.preview.step(dt, cam); need = true; if (this.preview.done) this.running = false; }
    for (const s of [...this.shots]) { s.step(dt, cam); need = true; if (s.done) { s.dispose(); this.shots.delete(s); } }
    return need;
  }
  get liveCount() { let n = this.preview?.sim.liveCount || 0; for (const s of this.shots) n += s.sim.liveCount; return n; }
}
