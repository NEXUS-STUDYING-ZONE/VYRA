/* Effect chain for the SFX synth. Pure DSP on mono Float32Array, deterministic, no DOM: runs in Node and in the browser.
   The nine effect types mirror the dynamic sound effects of Roblox Studio (chorus, compressor, distortion, echo, equalizer, flange,
   pitch shift, reverb, tremolo) plus a bit crusher. Parameter names/ranges are ours (standard DSP definitions), not Roblox's.
   An effect is { type, enabled, ...params }; applyEffects runs them in order. */
import { clamp } from './curves.js';

export const EFFECT_TYPES = {
  reverb: { size: 0.5, damping: 0.5, predelay: 0.01, mix: 0.3 },                 // size 0..1 = decay length, damping 0..1 = darker tail, predelay s
  echo: { time: 0.25, feedback: 0.4, mix: 0.35 },
  chorus: { rate: 0.8, depth: 0.004, mix: 0.5 },                                   // depth in seconds of delay modulation
  flange: { rate: 0.3, depth: 0.002, feedback: 0.5, mix: 0.5 },
  tremolo: { rate: 6, depth: 0.6 },
  distortion: { drive: 4, level: 0.8, tone: 0.7 },                                 // tone 0..1 = low-pass cutoff of the distorted signal
  eq: { low: 0, mid: 0, high: 0, midFreq: 1000, midQ: 1 },                         // gains in dB; shelves at 200 Hz / 4 kHz
  compressor: { threshold: -18, ratio: 4, attack: 0.005, release: 0.12, makeup: 0 }, // dB, ratio:1, seconds, dB
  pitch: { semitones: 0 },                                                         // keeps duration (granular overlap-add)
  bitcrush: { bits: 8, rate: 0.5 },                                                // rate 1 = full sample rate, 0.1 = hold each sample 10x
};
export const defaultEffectOf = type => ({ type, enabled: true, ...EFFECT_TYPES[type] });
/** extra seconds the chain needs after the dry sound ends so tails are not cut */
export const tailOf = (effects = []) => effects.filter(e => e.enabled !== false).reduce((t, e) => Math.max(t, e.type === 'reverb' ? 0.4 + e.size * 3.2 + (e.predelay || 0) : e.type === 'echo' ? e.time * Math.min(8, Math.ceil(Math.log(0.02) / Math.log(Math.max(0.05, Math.min(0.95, e.feedback || 0.05))))) : e.type === 'flange' || e.type === 'chorus' ? 0.05 : 0), 0);

export function validateEffects(list = []) {
  const e = []; list.forEach((x, i) => { if (!EFFECT_TYPES[x?.type]) e.push(`effect ${i}: unknown type "${x?.type}"`); else for (const k of Object.keys(EFFECT_TYPES[x.type])) if (!Number.isFinite(x[k])) e.push(`effect ${i} (${x.type}): ${k} must be a number`); }); return e;
}

class Biquad {                                                                     // RBJ cookbook
  constructor(type, f, sr, q = 0.707, gainDb = 0) {
    const A = Math.pow(10, gainDb / 40), w = 2 * Math.PI * clamp(f, 20, sr * 0.45) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q); let b0, b1, b2, a0, a1, a2;
    if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else { const sq = 2 * Math.sqrt(A) * al, sg = type === 'lowshelf' ? 1 : -1;
      b0 = A * ((A + 1) - sg * (A - 1) * c + sq); b1 = sg * 2 * A * ((A - 1) - sg * (A + 1) * c); b2 = A * ((A + 1) - sg * (A - 1) * c - sq);
      a0 = (A + 1) + sg * (A - 1) * c + sq; a1 = -sg * 2 * ((A - 1) + sg * (A + 1) * c); a2 = (A + 1) + sg * (A - 1) * c - sq; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  proc(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}

const FX = {
  reverb(x, p, sr) {                                                               // Freeverb: 8 damped comb filters in parallel -> 4 allpass in series
    const C = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(n => Math.round(n * sr / 44100)), A = [556, 441, 341, 225].map(n => Math.round(n * sr / 44100));
    const fb = 0.7 + 0.28 * p.size, damp = 0.1 + 0.8 * p.damping, out = new Float32Array(x.length), pre = Math.round(p.predelay * sr);
    const combs = C.map(n => ({ buf: new Float32Array(n), i: 0, s: 0 })), aps = A.map(n => ({ buf: new Float32Array(n), i: 0 }));
    for (let i = 0; i < x.length; i++) {
      const inp = (i >= pre ? x[i - pre] : 0) * 0.015; let y = 0;
      for (const c of combs) { const o = c.buf[c.i]; c.s = o * (1 - damp) + c.s * damp; c.buf[c.i] = inp + c.s * fb; if (++c.i >= c.buf.length) c.i = 0; y += o; }
      for (const a of aps) { const o = a.buf[a.i]; a.buf[a.i] = y + o * 0.5; y = o - y; if (++a.i >= a.buf.length) a.i = 0; }
      out[i] = x[i] * (1 - p.mix * 0.5) + y * p.mix * 3;
    }
    return out;
  },
  echo(x, p, sr) { const d = Math.max(1, Math.round(p.time * sr)), w = new Float32Array(x.length), o = new Float32Array(x.length), fb = clamp(p.feedback, 0, 0.95); for (let i = 0; i < x.length; i++) { const dl = i >= d ? w[i - d] : 0; w[i] = x[i] + fb * dl; o[i] = x[i] + p.mix * dl; } return o; },
  chorus(x, p, sr) { const o = new Float32Array(x.length), base = 0.02 * sr, dep = p.depth * sr; for (let i = 0; i < x.length; i++) { let w = 0; for (let v = 0; v < 3; v++) { const d = base + dep * Math.sin(2 * Math.PI * p.rate * (1 + v * 0.17) * i / sr + v * 2.1), j = i - d, k = Math.floor(j), f = j - k; w += (k >= 0 ? x[k] * (1 - f) + (x[k + 1] ?? 0) * f : 0) / 3; } o[i] = x[i] * (1 - p.mix * 0.5) + w * p.mix; } return o; },
  flange(x, p, sr) { const o = new Float32Array(x.length), buf = new Float32Array(x.length), base = 0.003 * sr, dep = p.depth * sr, fb = clamp(p.feedback, -0.95, 0.95); for (let i = 0; i < x.length; i++) { const d = base + dep * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.rate * i / sr)) + 1, j = i - d, k = Math.floor(j), f = j - k, dl = k >= 0 ? buf[k] * (1 - f) + buf[k + 1] * f : 0; buf[i] = x[i] + fb * dl; o[i] = x[i] * (1 - p.mix * 0.5) + dl * p.mix; } return o; },
  tremolo(x, p, sr) { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * (1 - p.depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.rate * i / sr))); return o; },
  distortion(x, p, sr) { const o = new Float32Array(x.length), t = Math.tanh(p.drive), lp = new Biquad('lowpass', 800 + 14000 * p.tone * p.tone, sr); for (let i = 0; i < x.length; i++) o[i] = lp.proc(Math.tanh(x[i] * p.drive) / (t || 1)) * p.level; return o; },
  eq(x, p, sr) { const f = [new Biquad('lowshelf', 200, sr, 0.707, p.low), new Biquad('peak', p.midFreq, sr, Math.max(0.1, p.midQ), p.mid), new Biquad('highshelf', 4000, sr, 0.707, p.high)], o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) { let v = x[i]; for (const b of f) v = b.proc(v); o[i] = v; } return o; },
  compressor(x, p, sr) {
    const o = new Float32Array(x.length), ak = Math.exp(-1 / (Math.max(1e-4, p.attack) * sr)), rl = Math.exp(-1 / (Math.max(1e-3, p.release) * sr)), mk = Math.pow(10, p.makeup / 20); let env = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); env = a > env ? ak * env + (1 - ak) * a : rl * env + (1 - rl) * a; const db = 20 * Math.log10(Math.max(1e-6, env)), over = db - p.threshold, gr = over > 0 ? -over * (1 - 1 / Math.max(1, p.ratio)) : 0; o[i] = x[i] * Math.pow(10, gr / 20) * mk; }
    return o;
  },
  pitch(x, p, sr) {                                                                // two-tap granular overlap-add: resample by 'ratio' inside 50 ms windows
    const r = Math.pow(2, p.semitones / 12); if (Math.abs(r - 1) < 1e-4) return x; const W = Math.round(0.05 * sr), o = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) { let y = 0; for (let t = 0; t < 2; t++) { const ph = ((i + t * W / 2) % W) / W, w = 0.5 - 0.5 * Math.cos(2 * Math.PI * ph), src = i - (ph * W) * (1 - r) - W; const k = Math.floor(src), f = src - k; if (k >= 0 && k + 1 < x.length) y += w * (x[k] * (1 - f) + x[k + 1] * f); } o[i] = y; }
    return o;
  },
  bitcrush(x, p) { const o = new Float32Array(x.length), q = Math.pow(2, clamp(p.bits, 1, 16) - 1), hold = Math.max(1, Math.round(1 / clamp(p.rate, 0.01, 1))); let h = 0; for (let i = 0; i < x.length; i++) { if (i % hold === 0) h = Math.round(x[i] * q) / q; o[i] = h; } return o; },
};

export function applyEffects(pcm, effects = [], sr = 44100) {
  let x = pcm; for (const e of effects) { if (e.enabled === false || !FX[e.type]) continue; x = FX[e.type](x, { ...EFFECT_TYPES[e.type], ...e }, sr); } return x;
}
