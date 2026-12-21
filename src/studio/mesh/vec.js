/* Tiny vec3 helpers on plain arrays (no THREE dependency, so the mesh core runs headless in Node). */
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = (a, fb = [0, 1, 0]) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : fb.slice(); };
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dist = (a, b) => len(sub(a, b));
export const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export function rotateAxis(p, axis, ang) {            // Rodrigues
  const k = norm(axis), c = Math.cos(ang), s = Math.sin(ang), kd = dot(k, p);
  const kc = cross(k, p);
  return [p[0] * c + kc[0] * s + k[0] * kd * (1 - c), p[1] * c + kc[1] * s + k[1] * kd * (1 - c), p[2] * c + kc[2] * s + k[2] * kd * (1 - c)];
}
export const ekey = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
export const ekeyVerts = k => k.split('_').map(Number);
