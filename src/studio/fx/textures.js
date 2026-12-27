/* Procedural particle sprites + sprite sheets (canvas), and custom images stored in the project. Browser only.
   Sheets are 4x4 frame atlases (frame 0 top-left, row-major) for the flipbook module. */
import * as THREE from 'three/webgpu';

export const BUILTIN = {
  soft: { label: 'Soft glow' }, spark: { label: 'Spark' }, ring: { label: 'Ring' }, smoke: { label: 'Smoke' }, star: { label: 'Star' }, streak: { label: 'Streak' },
  glow: { label: 'Hot glow' }, crescent: { label: 'Slash crescent' }, bolt: { label: 'Lightning bolt' }, dust: { label: 'Dust' },
  flame: { label: 'Flame sheet', sheet: '4x4' }, burst: { label: 'Explosion sheet', sheet: '4x4' }, puff: { label: 'Smoke puff sheet', sheet: '4x4' }, billow: { label: 'Billowing dust sheet', sheet: '4x4' },
};
export const SHEET_LAYOUT = Object.fromEntries(Object.entries(BUILTIN).filter(([, v]) => v.sheet).map(([k, v]) => [k, v.sheet]));
export const textureNames = () => Object.keys(BUILTIN);

const cache = new Map();
let assetLookup = () => null;                         // set by the runtime: id -> { name, dataUrl }
export const setAssetLookup = fn => { assetLookup = fn; };

const mk = S => { const c = document.createElement('canvas'); c.width = c.height = S; return [c, c.getContext('2d')]; };
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

function blob(g, x, y, r, a, inner = 0) { const gr = g.createRadialGradient(x, y, r * inner, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }

function single(kind) {
  const S = 128, [c, g] = mk(S), m = S / 2;
  if (kind === 'soft') blob(g, m, m, m, 1);
  else if (kind === 'glow') { blob(g, m, m, m, 0.6); blob(g, m, m, m * 0.35, 1, 0.2); }
  else if (kind === 'spark') { blob(g, m, m, m, 0.35); blob(g, m, m, m * 0.22, 1); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(m, 6); g.lineTo(m, S - 6); g.moveTo(6, m); g.lineTo(S - 6, m); g.stroke(); }
  else if (kind === 'ring') { g.strokeStyle = '#fff'; g.lineWidth = 7; g.shadowColor = '#fff'; g.shadowBlur = 14; g.beginPath(); g.arc(m, m, S * 0.36, 0, 7); g.stroke(); }
  else if (kind === 'star') { g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 16; g.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? 9 : 54, a = i * Math.PI / 4 - Math.PI / 2; g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r); } g.fill(); blob(g, m, m, 34, 0.9); }
  else if (kind === 'streak') { const gr = g.createLinearGradient(0, 0, S, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, m - 8, S, 16); }
  else if (kind === 'smoke') { for (let i = 0; i < 14; i++) blob(g, m + (hash(i) - .5) * 44, m + (hash(i + 9) - .5) * 44, 26 + hash(i + 3) * 14, 0.4); }
  else if (kind === 'dust') { for (let i = 0; i < 30; i++) blob(g, m + (hash(i) - .5) * 80, m + (hash(i + 5) - .5) * 80, 3 + hash(i + 2) * 9, 0.7); }
  else if (kind === 'crescent') { g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 12; g.beginPath(); g.arc(m, m + 14, 52, Math.PI * 1.08, Math.PI * 1.92); g.arc(m, m + 34, 56, Math.PI * 1.9, Math.PI * 1.1, true); g.closePath(); g.fill(); }
  else if (kind === 'bolt') { g.strokeStyle = '#fff'; g.lineCap = 'round'; g.shadowColor = '#fff'; g.shadowBlur = 16; for (const [w, a] of [[8, .45], [3, 1]]) { g.lineWidth = w; g.globalAlpha = a; g.beginPath(); let x = m, y = 4; g.moveTo(x, y); for (let i = 1; i <= 8; i++) { x = m + (hash(i * 3.1) - .5) * 52; y = 4 + i * (S - 8) / 8; g.lineTo(x, y); } g.stroke(); } g.globalAlpha = 1; }
  return c;
}
/* Billowing dust: per-pixel 3D value-noise fbm (time = frame), lobed expanding cloud with baked top-left lighting (rgb = shade, alpha = density) */
const h3 = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = x - xi, v = y - yi, w = z - zi, f = t => t * t * (3 - 2 * t), a = f(u), b = f(v), c = f(w), L = (p, q, r) => p + (q - p) * r;
  return L(L(L(h3(xi, yi, zi), h3(xi + 1, yi, zi), a), L(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), a), b), L(L(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), a), L(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), a), b), c);
}
const fbm = (x, y, z) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < 5; o++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function billowSheet() {
  const F = 4, cell = 128, S = F * cell, [c, g] = mk(S), img = g.createImageData(S, S);
  const dens = (nx, ny, p) => {                               // nx,ny in -1..1
    const r = Math.hypot(nx, ny), R = 0.42 + 0.3 * Math.sqrt(p), n = fbm(nx * 2.6 + 11, ny * 2.6 + 5, p * 1.6), n2 = fbm(nx * 5.5 + 3, ny * 5.5 + 9, p * 2.2 + 4);
    const edge = R * (0.55 + 0.75 * n); return sstep(edge, edge * 0.35, r) * (0.55 + 0.6 * n2);
  };
  for (let f = 0; f < 16; f++) {
    const p = f / 15, ox = (f % F) * cell, oy = Math.floor(f / F) * cell, fade = 1 - 0.55 * p * p;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const nx = (x / cell) * 2 - 1, ny = (y / cell) * 2 - 1, d = Math.min(1, dens(nx, ny, p)), dl = Math.min(1, dens(nx - 0.07, ny - 0.07, p)), vign = sstep(1, 0.8, Math.hypot(nx, ny));
      const shade = Math.min(1, Math.max(0.28, 0.72 + 2.2 * (dl - d) + 0.18 * (-ny)));       // density toward the light = lit; core darker
      const o = ((oy + y) * S + ox + x) * 4, v = Math.round(255 * shade); img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = Math.round(255 * Math.min(1, d * fade * vign));
    }
  }
  g.putImageData(img, 0, 0); return c;
}
/** 4x4 sheet: each frame is built from the same seeds, evolving with progress p = f/15 */
function sheet(kind) {
  if (kind === 'billow') return billowSheet();
  const F = 4, S = 256, [c, g] = mk(S), cell = S / F;
  for (let f = 0; f < 16; f++) {
    const p = f / 15, cx = (f % F) * cell + cell / 2, cy = Math.floor(f / F) * cell + cell / 2;
    g.save(); g.beginPath(); g.rect((f % F) * cell, Math.floor(f / F) * cell, cell, cell); g.clip();
    if (kind === 'flame') {                                   // tapered body swaying along its height, loops seamlessly (phase = p * 2pi), licks vary per frame
      const ph = p * Math.PI * 2;
      for (let i = 0; i < 18; i++) { const t = i / 17, sway = Math.sin(ph + t * 3.2) * cell * 0.1 * t + Math.sin(ph * 2 + t * 5.1) * cell * 0.04 * t;
        blob(g, cx + sway, cy + cell * 0.4 - t * cell * 0.78, cell * (0.23 * Math.pow(1 - t, 0.75) + 0.025), 0.5 + 0.2 * (1 - t), 0.05); }
      for (let k = 0; k < 3; k++) { const a0 = Math.sin(ph * (k + 1) + k * 2.1), t = 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(ph + k * 2)); blob(g, cx + a0 * cell * 0.17, cy + cell * 0.4 - t * cell * 0.78, cell * 0.065, 0.55); }
      blob(g, cx, cy + cell * 0.3, cell * 0.2, 0.95, 0.25); }
    else if (kind === 'burst') { const R = cell * (0.1 + 0.4 * Math.sqrt(p)), a = 1 - p * p; for (let i = 0; i < 10; i++) { const an = hash(i) * 6.28; blob(g, cx + Math.cos(an) * R * 0.6, cy + Math.sin(an) * R * 0.6, R * (0.35 + 0.3 * hash(i + 2)), 0.5 * a); } blob(g, cx, cy, R * 0.8, 0.9 * (1 - p), 0.2); g.strokeStyle = `rgba(255,255,255,${0.8 * (1 - p)})`; g.lineWidth = 3 * (1 - p) + 0.5; g.beginPath(); g.arc(cx, cy, R * 1.05, 0, 7); g.stroke(); }
    else { for (let i = 0; i < 12; i++) { const an = hash(i) * 6.28, d = cell * 0.22 * p + hash(i + 7) * cell * 0.1; blob(g, cx + Math.cos(an) * d, cy + Math.sin(an) * d - p * cell * 0.1, cell * (0.18 + 0.12 * hash(i + 3)) * (0.6 + p * 0.6), 0.32 * (1 - p * 0.7)); } }
    g.restore();
  }
  return c;
}

/** THREE.Texture for a name ('soft', 'flame', ... or 'custom:<assetId>'); never throws, falls back to 'soft' */
export function particleTexture(name) {
  if (cache.has(name)) return cache.get(name);
  let t;
  if (name.startsWith('custom:')) {
    const a = assetLookup(name.slice(7));
    if (a) { t = new THREE.TextureLoader().load(a.dataUrl, () => { t.needsUpdate = true; }); t.colorSpace = THREE.SRGBColorSpace; }
    else return particleTexture('soft');
  } else {
    const k = BUILTIN[name] ? name : 'soft'; t = new THREE.CanvasTexture(BUILTIN[k].sheet ? sheet(k) : single(k)); t.colorSpace = THREE.SRGBColorSpace;
  }
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; cache.set(name, t); return t;
}
export const dropTexture = name => { cache.get(name)?.dispose(); cache.delete(name); };

/** read an image File into a downscaled (<=512 px) PNG data URL for storing in the project */
export async function imageToAsset(file, max = 512) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Not a readable image')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height)), [c, g] = [document.createElement('canvas'), null]; c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return { name: file.name.replace(/\.[^.]+$/, ''), w: c.width, h: c.height, dataUrl: c.toDataURL('image/png') };
  } finally { URL.revokeObjectURL(url); }
}
