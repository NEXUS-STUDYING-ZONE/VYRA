/* SFX synthesiser. Offline, deterministic, no WebAudio dependency: renders layered oscillator/noise voices to mono PCM.
   Runs in Node (tests, CLI export) and in the browser (preview via AudioBuffer, export WAV).
   Doc : { format:'vyra-sfx', version:1, name, duration, volume, layers:[Layer], echo:{time,feedback,mix} }
   Layer: { type:'osc'|'noise', wave, noise, freq:[from,to], curve (pitch sweep exponent), gain, start, length,
            env:{a,d,s,r}, filter:{type,freq:[from,to],q}|null, drive, vibrato:{rate,depth}, seed } */
import { rng, clamp } from './curves.js';
import { applyEffects, tailOf, validateEffects } from './dsp.js';

export const SFX_FORMAT = 'vyra-sfx';
export const WAVES = ['sine', 'square', 'saw', 'triangle'];
export const NOISES = ['white', 'pink', 'brown'];
export const FILTERS = ['lowpass', 'highpass', 'bandpass'];

export const defaultLayer = (o = {}) => ({ fm: { ratio: 0, index: 0 }, pw: 0.5, sample: '', semis: 0, lfo: { target: 'off', shape: 'sine', rate: 5, depth: 1 }, loop: false, type: 'osc', wave: 'sine', noise: 'white', freq: [440, 440], curve: 1, gain: 0.5, start: 0, length: 0.4,
  env: { a: 0.005, d: 0.1, s: 0.5, r: 0.1 }, filter: null, drive: 0, vibrato: { rate: 0, depth: 0 }, seed: 1, ...o });
export const defaultSfx = (o = {}) => ({ format: SFX_FORMAT, version: 1, name: 'New Sound', duration: 0.6, volume: 0.8, layers: [defaultLayer()], echo: { time: 0, feedback: 0, mix: 0 }, effects: [], tail: null, spatial: { minDist: 2, maxDist: 40, rolloff: 'inverse' }, ...o });

export const SFX_PRESETS = {
  'Sword Hit': () => defaultSfx({ name: 'Sword Hit', duration: 0.45, effects: [{ type: 'eq', enabled: true, low: 3, mid: 0, high: 2, midFreq: 1000, midQ: 1 }, { type: 'compressor', enabled: true, threshold: -16, ratio: 4, attack: 0.002, release: 0.1, makeup: 2 }, { type: 'reverb', enabled: true, size: 0.25, damping: 0.5, predelay: 0.005, mix: 0.2 }], layers: [
    defaultLayer({ type: 'noise', gain: 0.7, length: 0.25, env: { a: 0.001, d: 0.12, s: 0, r: 0.1 }, filter: { type: 'bandpass', freq: [5200, 1800], q: 1.2 } }),
    defaultLayer({ wave: 'triangle', freq: [220, 70], curve: 2, gain: 0.7, length: 0.2, env: { a: 0.001, d: 0.15, s: 0, r: 0.05 } }),
    defaultLayer({ type: 'noise', gain: 0.25, start: 0.01, length: 0.4, env: { a: 0.001, d: 0.3, s: 0, r: 0.1 }, filter: { type: 'highpass', freq: [7000, 7000], q: 4 }, seed: 5 }) ] }),
  'Fireball Cast': () => defaultSfx({ name: 'Fireball Cast', duration: 1.2, echo: { time: 0.12, feedback: 0.25, mix: 0.2 }, layers: [
    defaultLayer({ type: 'noise', noise: 'brown', gain: 0.9, length: 1.1, env: { a: 0.35, d: 0.3, s: 0.5, r: 0.4 }, filter: { type: 'lowpass', freq: [300, 3200], q: 1.5 } }),
    defaultLayer({ wave: 'saw', freq: [90, 260], curve: 1.5, gain: 0.3, length: 1, env: { a: 0.4, d: 0.2, s: 0.6, r: 0.3 }, filter: { type: 'lowpass', freq: [400, 2000], q: 2 }, vibrato: { rate: 9, depth: 0.03 } }) ] }),
  'Heal Chime': () => defaultSfx({ name: 'Heal Chime', duration: 1.4, effects: [{ type: 'chorus', enabled: true, rate: 0.7, depth: 0.003, mix: 0.4 }, { type: 'reverb', enabled: true, size: 0.65, damping: 0.3, predelay: 0.015, mix: 0.4 }], echo: { time: 0.18, feedback: 0.35, mix: 0.3 }, layers: [
    defaultLayer({ wave: 'sine', freq: [880, 880], gain: 0.45, length: 1.1, env: { a: 0.01, d: 0.8, s: 0, r: 0.3 } }),
    defaultLayer({ wave: 'sine', freq: [1320, 1320], gain: 0.3, start: 0.08, length: 1.1, env: { a: 0.01, d: 0.8, s: 0, r: 0.3 } }),
    defaultLayer({ wave: 'sine', freq: [1760, 1760], gain: 0.22, start: 0.16, length: 1.1, env: { a: 0.01, d: 0.8, s: 0, r: 0.3 }, vibrato: { rate: 6, depth: 0.01 } }) ] }),
  'Lightning Zap': () => defaultSfx({ name: 'Lightning Zap', duration: 0.7, layers: [
    defaultLayer({ type: 'noise', gain: 0.8, length: 0.35, env: { a: 0.001, d: 0.25, s: 0.1, r: 0.1 }, filter: { type: 'highpass', freq: [900, 4000], q: 2 }, drive: 4 }),
    defaultLayer({ wave: 'square', freq: [1800, 120], curve: 3, gain: 0.35, length: 0.3, env: { a: 0.001, d: 0.2, s: 0, r: 0.1 }, drive: 3 }),
    defaultLayer({ wave: 'sine', freq: [60, 40], gain: 0.6, start: 0.05, length: 0.6, env: { a: 0.01, d: 0.4, s: 0, r: 0.2 } }) ] }),
  'Magic Charge': () => defaultSfx({ name: 'Magic Charge', duration: 1.5, echo: { time: 0.1, feedback: 0.3, mix: 0.25 }, layers: [
    defaultLayer({ wave: 'saw', freq: [200, 1200], curve: 2, gain: 0.25, length: 1.4, env: { a: 1.2, d: 0.1, s: 0.8, r: 0.15 }, filter: { type: 'lowpass', freq: [500, 5000], q: 3 }, vibrato: { rate: 7, depth: 0.02 } }),
    defaultLayer({ wave: 'sine', freq: [400, 2400], curve: 2, gain: 0.3, length: 1.4, env: { a: 1.2, d: 0.1, s: 0.8, r: 0.15 } }) ] }),
  Explosion: () => defaultSfx({ name: 'Explosion', duration: 1.2, effects: [{ type: 'distortion', enabled: true, drive: 3, level: 0.9, tone: 0.5 }, { type: 'reverb', enabled: true, size: 0.7, damping: 0.6, predelay: 0.02, mix: 0.35 }, { type: 'compressor', enabled: true, threshold: -14, ratio: 5, attack: 0.002, release: 0.2, makeup: 3 }], layers: [
    defaultLayer({ type: 'noise', noise: 'brown', gain: 1, length: 1.1, env: { a: 0.002, d: 0.7, s: 0, r: 0.3 }, filter: { type: 'lowpass', freq: [6000, 200], q: 0.8 } }),
    defaultLayer({ wave: 'sine', freq: [110, 28], curve: 2.5, gain: 0.9, length: 0.9, env: { a: 0.001, d: 0.6, s: 0, r: 0.3 } }),
    defaultLayer({ type: 'noise', gain: 0.5, length: 0.12, env: { a: 0.001, d: 0.08, s: 0, r: 0.03 }, filter: { type: 'highpass', freq: [3000, 3000], q: 1 }, seed: 9 }) ] }),
  'Ice Shatter': () => defaultSfx({ name: 'Ice Shatter', duration: 1, effects: [{ type: 'reverb', enabled: true, size: 0.4, damping: 0.2, predelay: 0.01, mix: 0.3 }, { type: 'eq', enabled: true, low: -6, mid: 0, high: 5, midFreq: 1000, midQ: 1 }], layers: [
    defaultLayer({ wave: 'sine', fm: { ratio: 3.5, index: 4 }, freq: [2600, 1800], gain: 0.4, length: 0.5, env: { a: 0.001, d: 0.3, s: 0, r: 0.15 } }),
    defaultLayer({ wave: 'sine', fm: { ratio: 2.7, index: 3 }, freq: [4100, 3000], gain: 0.25, start: 0.03, length: 0.4, env: { a: 0.001, d: 0.25, s: 0, r: 0.1 } }),
    defaultLayer({ type: 'noise', gain: 0.6, length: 0.3, env: { a: 0.001, d: 0.15, s: 0, r: 0.1 }, filter: { type: 'highpass', freq: [6500, 3500], q: 1.5 }, seed: 4 }) ] }),
  'Portal Whoosh': () => defaultSfx({ name: 'Portal Whoosh', duration: 1.6, effects: [{ type: 'flange', enabled: true, rate: 0.5, depth: 0.004, feedback: 0.6, mix: 0.7 }, { type: 'reverb', enabled: true, size: 0.6, damping: 0.4, predelay: 0.02, mix: 0.3 }], layers: [
    defaultLayer({ type: 'noise', noise: 'pink', gain: 0.9, length: 1.5, env: { a: 0.7, d: 0.2, s: 0.7, r: 0.5 }, filter: { type: 'bandpass', freq: [300, 3500], q: 2 } }),
    defaultLayer({ wave: 'saw', fm: { ratio: 0.5, index: 2 }, freq: [70, 220], curve: 1.5, gain: 0.3, length: 1.5, env: { a: 0.8, d: 0.2, s: 0.7, r: 0.4 }, filter: { type: 'lowpass', freq: [300, 2500], q: 1.5 } }) ] }),
  'Robot Voice': () => defaultSfx({ name: 'Robot Voice', duration: 0.8, effects: [{ type: 'chorus', enabled: true, rate: 1.2, depth: 0.006, mix: 0.6 }, { type: 'bitcrush', enabled: true, bits: 6, rate: 0.35 }, { type: 'tremolo', enabled: true, rate: 28, depth: 0.5 }], layers: [
    defaultLayer({ wave: 'saw', freq: [120, 90], gain: 0.6, length: 0.7, env: { a: 0.02, d: 0.2, s: 0.7, r: 0.2 }, filter: { type: 'lowpass', freq: [2200, 900], q: 3 }, vibrato: { rate: 5, depth: 0.04 } }) ] }),
  Footstep: () => defaultSfx({ name: 'Footstep', duration: 0.25, volume: 0.7, layers: [
    defaultLayer({ type: 'noise', noise: 'brown', gain: 1, length: 0.15, env: { a: 0.002, d: 0.08, s: 0, r: 0.05 }, filter: { type: 'lowpass', freq: [900, 300], q: 0.8 } }) ] }),
  'UI Click': () => defaultSfx({ name: 'UI Click', duration: 0.12, volume: 0.6, layers: [
    defaultLayer({ wave: 'square', freq: [1500, 900], gain: 0.4, length: 0.05, env: { a: 0.001, d: 0.04, s: 0, r: 0.01 } }) ] }),
};

export function validateSfx(d) {
  const e = [];
  if (!d || d.format !== SFX_FORMAT) return ['not a vyra-sfx document'];
  if (!(d.duration > 0 && d.duration <= 30)) e.push('duration 0..30 s');
  if (!Array.isArray(d.layers) || !d.layers.length) e.push('needs at least one layer');
  else d.layers.forEach((l, i) => {
    if (!['osc', 'noise', 'sample'].includes(l.type)) e.push(`layer ${i}: type`);
    if (!Array.isArray(l.freq) || l.freq.length !== 2 || l.freq.some(f => !(f > 0))) e.push(`layer ${i}: freq must be [from,to] > 0`);
    if (l.filter && !FILTERS.includes(l.filter.type)) e.push(`layer ${i}: filter type`);
  });
  e.push(...validateEffects(d.effects));
  return e;
}
export const normalizeSfx = d => ({ ...defaultSfx(), ...d, format: SFX_FORMAT, layers: (d.layers || []).map(l => defaultLayer(l)), echo: { ...defaultSfx().echo, ...(d.echo || {}) }, spatial: { ...defaultSfx().spatial, ...(d.spatial || {}) }, effects: d.effects || [] });

function adsr(t, len, { a, d, s, r }) {                  // t seconds since layer start; release happens at the end of `len`
  const rel = Math.max(1e-4, r), sus = Math.max(0, len - rel);
  let v = t < a ? t / Math.max(1e-4, a) : t < a + d ? 1 - (1 - s) * ((t - a) / Math.max(1e-4, d)) : s;
  if (t > sus) v *= clamp(1 - (t - sus) / rel);
  return v;
}

class Biquad {                                           // RBJ cookbook, recomputed each 32 samples while freq sweeps
  constructor(type, q, sr) { this.type = type; this.q = Math.max(0.1, q); this.sr = sr; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(1000); }
  set(f) {
    f = clamp(f, 20, this.sr * 0.45); const w = 2 * Math.PI * f / this.sr, c = Math.cos(w), al = Math.sin(w) / (2 * this.q); let b0, b1, b2;
    if (this.type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else if (this.type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al; this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * c / a0; this.a2 = (1 - al) / a0;
  }
  proc(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}

/** assets: { [assetId]: Float32Array (mono PCM at assetRate) } for 'sample' layers. Output length = duration + tail (reverb/echo tails are not cut). */
export function renderSfx(doc, sr = 44100, assets = null) {
  const dryN = Math.max(1, Math.round(doc.duration * sr)), tail = doc.tail ?? tailOf(doc.effects), n = dryN + Math.round(Math.max(0, tail) * sr), out = new Float32Array(n);
  for (const L of doc.layers) {
    const r = rng(L.seed || 1), i0 = Math.round(L.start * sr), len = Math.min(dryN - i0, Math.round(L.length * sr));
    if (len <= 0) continue;
    const bq = L.filter ? new Biquad(L.filter.type, L.filter.q, sr) : null;
    const lfoR = Array.from({ length: 64 }, () => r() * 2 - 1);
    let ph = 0, phm = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, k = i / len;
      let s, lv = 0;
      const LF = L.lfo, lfOn = LF && LF.target !== 'off';
      if (lfOn) { const q = t * LF.rate, fr = q - Math.floor(q); lv = LF.shape === 'triangle' ? 1 - 4 * Math.abs(fr - 0.5) : LF.shape === 'square' ? (fr < 0.5 ? 1 : -1) : LF.shape === 'saw' ? 2 * fr - 1 : LF.shape === 'random' ? (lfoR[Math.floor(q) & 63] ?? 0) : Math.sin(2 * Math.PI * q); }
      if (L.type === 'sample') {
        const a = assets?.[L.sample]; if (!a) { s = 0; } else { const rate = Math.pow(2, (L.semis || 0) / 12) * (a.rate || sr) / sr, pos = i * rate, k = Math.floor(pos), f = pos - k, N = a.pcm.length, kk = L.loop ? k % N : k;
          s = kk < N ? a.pcm[kk] * (1 - f) + a.pcm[L.loop ? (kk + 1) % N : Math.min(N - 1, kk + 1)] * f : 0; }
      } else if (L.type === 'noise') {
        const w = r() * 2 - 1;
        if (L.noise === 'pink') { b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; s = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; }
        else if (L.noise === 'brown') { br = (br + 0.02 * w) / 1.02; s = br * 3.5; } else s = w;
      } else {
        const f = L.freq[0] * Math.pow(L.freq[1] / L.freq[0], Math.pow(k, 1 / Math.max(0.05, L.curve)) ) * (1 + (L.vibrato.depth ? Math.sin(2 * Math.PI * L.vibrato.rate * t) * L.vibrato.depth : 0)) * (lfOn && LF.target === 'pitch' ? Math.pow(2, lv * LF.depth / 12) : 1);
        ph += f / sr; ph -= Math.floor(ph);
        let fmv = 0; if (L.fm?.index > 0 && L.fm.ratio > 0) { phm += f * L.fm.ratio / sr; phm -= Math.floor(phm); fmv = L.fm.index * Math.sin(2 * Math.PI * phm); }
        s = L.wave === 'sine' ? Math.sin(2 * Math.PI * ph + fmv) : L.wave === 'square' ? ((ph + fmv / (2 * Math.PI)) % 1 < (L.pw || 0.5) ? 1 : -1) : L.wave === 'saw' ? 2 * ph - 1 : 1 - 4 * Math.abs(ph - 0.5);
      }
      if (bq) { if ((i & 31) === 0) bq.set(L.filter.freq[0] * Math.pow(L.filter.freq[1] / L.filter.freq[0], k) * (lfOn && LF.target === 'filter' ? Math.pow(2, lv * LF.depth) : 1)); s = bq.proc(s); }
      if (L.drive) s = Math.tanh(s * (1 + L.drive * 3)) / Math.tanh(1 + L.drive * 3);
      out[i0 + i] += s * L.gain * adsr(t, L.length, L.env) * (lfOn && LF.target === 'gain' ? 1 - clamp(LF.depth, 0, 1) * (0.5 - 0.5 * lv) : 1);
    }
  }
  const e = doc.echo;
  if (e && e.mix > 0 && e.time > 0) {                    // feedback delay: w[i] = dry[i] + fb*w[i-d]; out = dry + mix*w[i-d]
    const d = Math.max(1, Math.round(e.time * sr)), dry = out.slice(), w = new Float32Array(n), fb = clamp(e.feedback, 0, 0.9);
    for (let i = 0; i < n; i++) { const dl = i >= d ? w[i - d] : 0; w[i] = dry[i] + fb * dl; out[i] = dry[i] + e.mix * dl; }
  }
  const wet = applyEffects(out, doc.effects, sr); if (wet !== out) out.set(wet);
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const g = peak > 1 ? doc.volume / peak : doc.volume;   // never clip; quiet sounds keep their authored level
  for (let i = 0; i < n; i++) out[i] *= g;
  const fade = Math.min(n, Math.round(sr * 0.004)); for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;   // no click at the tail
  return out;
}

export function encodeWav(pcm, sr = 44100) {              // 16-bit mono PCM
  const buf = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(buf), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.round(clamp(pcm[i], -1, 1) * 32767), true);
  return new Uint8Array(buf);
}

/* ---------- Souls-like / action-RPG set ---------- */
Object.assign(SFX_PRESETS, {
  'Parry Clang': () => defaultSfx({ name: 'Parry Clang', duration: 0.9, effects: [{ type: 'reverb', enabled: true, size: 0.4, damping: 0.4, predelay: 0.008, mix: 0.3 }, { type: 'compressor', enabled: true, threshold: -14, ratio: 5, attack: 0.001, release: 0.1, makeup: 2 }], layers: [
    defaultLayer({ type: 'noise', gain: 0.8, length: 0.08, env: { a: 0.0005, d: 0.05, s: 0, r: 0.03 }, filter: { type: 'highpass', freq: [3000, 3000], q: 1 } }),
    defaultLayer({ wave: 'square', freq: [1650, 1650], fm: { ratio: 2.76, index: 6 }, gain: 0.35, length: 0.8, env: { a: 0.0005, d: 0.6, s: 0, r: 0.2 } }),
    defaultLayer({ wave: 'sine', freq: [2430, 2430], fm: { ratio: 1.41, index: 3 }, gain: 0.25, length: 0.6, env: { a: 0.0005, d: 0.45, s: 0, r: 0.15 } }) ] }),
  'Heavy Swing': () => defaultSfx({ name: 'Heavy Swing', duration: 0.6, layers: [
    defaultLayer({ type: 'noise', noise: 'pink', gain: 0.8, length: 0.5, env: { a: 0.18, d: 0.15, s: 0.2, r: 0.2 }, filter: { type: 'bandpass', freq: [500, 2600], q: 1.4 } }),
    defaultLayer({ type: 'noise', noise: 'brown', gain: 0.5, start: 0.05, length: 0.45, env: { a: 0.2, d: 0.1, s: 0.2, r: 0.2 }, filter: { type: 'lowpass', freq: [300, 900], q: 0.8 } }) ] }),
  'Stone Footstep': () => defaultSfx({ name: 'Stone Footstep', duration: 0.35, effects: [{ type: 'reverb', enabled: true, size: 0.5, damping: 0.6, predelay: 0.01, mix: 0.2 }], layers: [
    defaultLayer({ wave: 'sine', freq: [110, 45], curve: 3, gain: 0.8, length: 0.15, env: { a: 0.001, d: 0.1, s: 0, r: 0.05 } }),
    defaultLayer({ type: 'noise', gain: 0.45, length: 0.12, env: { a: 0.001, d: 0.07, s: 0, r: 0.04 }, filter: { type: 'bandpass', freq: [2200, 900], q: 0.9 }, seed: 7 }) ] }),
  'Bonfire Crackle': () => defaultSfx({ name: 'Bonfire Crackle', duration: 3, layers: [
    defaultLayer({ type: 'noise', noise: 'brown', gain: 0.6, length: 3, env: { a: 0.3, d: 0.2, s: 0.8, r: 0.5 }, filter: { type: 'lowpass', freq: [700, 700], q: 0.7 } }),
    defaultLayer({ type: 'noise', gain: 0.5, length: 3, env: { a: 0.2, d: 0.2, s: 0.6, r: 0.4 }, filter: { type: 'bandpass', freq: [3800, 3800], q: 3 }, seed: 11 }),
    defaultLayer({ type: 'noise', gain: 0.35, start: 0.4, length: 2.5, env: { a: 0.01, d: 0.1, s: 0.3, r: 0.2 }, filter: { type: 'highpass', freq: [6500, 6500], q: 2 }, seed: 23 }) ] }),
  'Fog Gate Hum': () => defaultSfx({ name: 'Fog Gate Hum', duration: 2.5, effects: [{ type: 'reverb', enabled: true, size: 0.8, damping: 0.5, predelay: 0.02, mix: 0.45 }, { type: 'chorus', enabled: true, rate: 0.4, depth: 0.006, mix: 0.5 }], layers: [
    defaultLayer({ wave: 'saw', freq: [55, 55], gain: 0.35, length: 2.4, env: { a: 0.8, d: 0.3, s: 0.8, r: 0.8 }, filter: { type: 'lowpass', freq: [260, 500], q: 2 }, vibrato: { rate: 0.5, depth: 0.02 } }),
    defaultLayer({ wave: 'sine', freq: [110.5, 110.5], gain: 0.3, length: 2.4, env: { a: 1, d: 0.3, s: 0.8, r: 0.8 } }) ] }),
  'Estus Drink': () => defaultSfx({ name: 'Estus Drink', duration: 1.6, effects: [{ type: 'reverb', enabled: true, size: 0.5, damping: 0.3, predelay: 0.01, mix: 0.35 }], layers: [
    defaultLayer({ type: 'noise', gain: 0.35, length: 0.7, env: { a: 0.05, d: 0.3, s: 0.2, r: 0.2 }, filter: { type: 'bandpass', freq: [700, 1800], q: 2 }, seed: 3 }),
    defaultLayer({ wave: 'sine', freq: [660, 660], gain: 0.3, start: 0.7, length: 0.9, env: { a: 0.01, d: 0.7, s: 0, r: 0.2 } }),
    defaultLayer({ wave: 'sine', freq: [990, 990], gain: 0.22, start: 0.78, length: 0.8, env: { a: 0.01, d: 0.6, s: 0, r: 0.2 } }) ] }),
});
