/* Curves and gradients shared by VFX emitters and SFX envelopes. Pure functions, no DOM / three.js.
   Curve    : [[t, v], ...] sorted by t in 0..1, linear (or 'smooth' when s=true on a point: [t, v, 1])
   Gradient : [{ t, c:[r,g,b] (0..1), a }] sorted by t */
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;

export function sampleCurve(curve, t) {
  const n = curve.length;
  if (!n) return 1;
  if (t <= curve[0][0]) return curve[0][1];
  if (t >= curve[n - 1][0]) return curve[n - 1][1];
  for (let i = 1; i < n; i++) {
    if (t <= curve[i][0]) {
      const a = curve[i - 1], b = curve[i], span = b[0] - a[0] || 1e-9;
      let k = (t - a[0]) / span;
      if (a[2]) k = k * k * (3 - 2 * k);
      return lerp(a[1], b[1], k);
    }
  }
  return curve[n - 1][1];
}

export function sampleGradient(grad, t, out = [0, 0, 0, 1]) {
  const n = grad.length;
  if (!n) { out[0] = out[1] = out[2] = out[3] = 1; return out; }
  let a = grad[0], b = grad[n - 1], k = 0;
  if (t <= grad[0].t) b = a;
  else if (t >= grad[n - 1].t) a = b;
  else for (let i = 1; i < n; i++) if (t <= grad[i].t) { a = grad[i - 1]; b = grad[i]; k = (t - a.t) / ((b.t - a.t) || 1e-9); break; }
  out[0] = lerp(a.c[0], b.c[0], k); out[1] = lerp(a.c[1], b.c[1], k); out[2] = lerp(a.c[2], b.c[2], k); out[3] = lerp(a.a, b.a, k);
  return out;
}

export const hex = h => { const s = h.replace('#', ''); const v = parseInt(s.length === 3 ? s.replace(/./g, '$&$&') : s, 16); return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]; };
export const toHex = c => '#' + c.slice(0, 3).map(x => Math.round(clamp(x) * 255).toString(16).padStart(2, '0')).join('');

/** deterministic RNG (mulberry32): same seed -> same effect every time, so previews match the game */
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  return f;
}
