/* VFX document model: an Effect is a list of Emitters. Plain JSON, validated before save/export.
   Effect  : { format:'vyra-fx', version:1, id, name, duration, loop, emitters:[Emitter] }
   Emitter : see defaultEmitter(). All ranges are [min,max]. Curves/gradients are in curves.js. */
import { hex } from './curves.js';

export const FX_FORMAT = 'vyra-fx';
export const FX_VERSION = 1;
export const SHAPES = ['point', 'sphere', 'hemisphere', 'cone', 'box', 'disc', 'ring'];
export const TEXTURES = ['soft', 'glow', 'spark', 'ring', 'smoke', 'star', 'streak', 'crescent', 'bolt', 'dust', 'flame', 'burst', 'puff', 'billow'];   // + 'custom:<assetId>' (imported images)
export const BLENDS = ['additive', 'normal'];

let _id = 0;
export const uid = p => `${p}${Date.now().toString(36)}${(_id++).toString(36)}`;
const G = (...stops) => stops.map(([t, c, a]) => ({ t, c: hex(c), a }));


export const ORIENTATIONS = ['camera', 'velocity', 'horizontal', 'vertical'];
export const FLIP_LAYOUTS = ['none', '2x2', '4x4', '8x8'];
export const FLIP_MODES = ['loop', 'oneshot', 'pingpong', 'random'];
export const RENDERERS = ['sprite', 'mesh'];
export const MESH_SHAPES = ['rock', 'chunk', 'cube', 'sphere', 'shard', 'cone', 'ico'];
export const SHAPE_STYLES = ['volume', 'surface'];
export const SHAPE_INOUT = ['outward', 'inward', 'both'];
/** the v2 fields with their defaults; `over` may override any of them (and `blend` maps to lightEmission when not given) */
function EMITTER_V2(over = {}) {
  return {
    lightEmission: over.lightEmission ?? ((over.blend || 'additive') === 'additive' ? 1 : 0),   // 0 = alpha blend, 1 = additive (Roblox LightEmission)
    orientation: 'camera', squash: [[0, 0], [1, 0]], zOffset: 0, direction: [0, 1, 0],
    acceleration: [0, 0, 0], velocityInheritance: 0, timeScale: 1, speedCurve: [[0, 1], [1, 1]], rateCurve: [[0, 1], [1, 1]],
    flipbook: { layout: 'none', mode: 'loop', fps: [12, 12], startRandom: false, blendFrames: true },
    noise: { strength: 0, frequency: 1, mode: 'value' },                  // mode 'curl' = divergence-free swirling field (smoke, magic)
    colorBySpeed: { enabled: false, max: 8, gradient: G([0, '#5a8cff', 1], [1, '#ffffff', 1]) },   // gradient replaces colour by speed/max
    sizeBySpeed: { enabled: false, max: 8, scale: [0.4, 1.6] },
    onCollision: { spawn: '', count: 3 }, vortex: { strength: 0, axis: [0, 1, 0] }, attractor: { strength: 0, pos: [0, 2, 0], radius: 4 },
    ground: { enabled: false, y: 0, bounce: 0.4, friction: 0.2, kill: false },
    trail: { enabled: false, segments: 10, interval: 0.03, width: 1, fade: 1 },                // ribbon behind each particle (segments x interval = trail length in seconds)
    light: { enabled: false, color: '#ffaa55', intensity: 3, range: 6, flicker: 0.2 },        // one point light at the particle centroid, strength follows particle alpha
    collide: { enabled: false, bounce: 0.3, friction: 0.4, kill: false },                       // collide with scene colliders (boxes / spheres supplied by the host)
    softDistance: 0,                                                                             // >0 fades sprites near opaque geometry (metres of depth); 0 = off
    renderer: 'sprite', mesh: { shape: 'cube', lit: true, tumble: 1, irregular: 0, colorVar: 0 },                          // renderer 'mesh' draws instanced 3D shapes (debris, shards) instead of billboards
    onDeath: { spawn: '', count: 1 },                                   // sub-emitter: name of another emitter in the same effect, bursts at the death position
    ...pick(over, ['orientation', 'squash', 'zOffset', 'direction', 'acceleration', 'velocityInheritance', 'timeScale', 'speedCurve', 'rateCurve', 'flipbook', 'noise', 'colorBySpeed', 'sizeBySpeed', 'onCollision', 'vortex', 'attractor', 'ground', 'trail', 'light', 'renderer', 'mesh', 'collide', 'softDistance', 'onDeath']),
  };
}
const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));

const isPlain = v => v && typeof v === 'object' && !Array.isArray(v);
const fillDeep = (base, over) => { const o = { ...base }; for (const [k, v] of Object.entries(over)) o[k] = isPlain(base[k]) && isPlain(v) ? fillDeep(base[k], v) : v; return o; };
/** Partial nested objects are completed with defaults: { mesh: { shape: 'rock' } } keeps mesh.lit / tumble, { shape: { type: 'ring' } } keeps the other shape fields. */
export const defaultEmitter = (over = {}) => { const base = rawEmitter({}), out = rawEmitter(over); for (const k of Object.keys(base)) if (isPlain(base[k]) && isPlain(over[k])) out[k] = fillDeep(base[k], over[k]); return out; };
const rawEmitter = (over = {}) => ({
  id: uid('em'), name: 'Emitter', enabled: true,
  start: 0, duration: 1, loop: true, rate: 40, bursts: [],           // bursts:[{t,count}]
  maxParticles: 400, seed: 1, space: 'local',                        // local: moves with the effect, world: stays behind
  shape: { type: 'cone', radius: 0.2, angle: 25, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 },
  life: [0.6, 1.2], speed: [1, 2.5], size: [0.15, 0.3], rotation: [0, 360], spin: [-90, 90],
  gravity: 0, drag: 0, turbulence: 0, stretch: 0,                    // stretch: velocity-aligned length (sparks, streaks)
  sizeCurve: [[0, 0.2], [0.15, 1], [1, 0]], alphaCurve: [[0, 0], [0.1, 1], [1, 0]],
  gradient: G([0, '#ffffff', 1], [1, '#ffffff', 1]), intensity: 1,
  texture: 'soft', blend: 'additive', ...over,
  /* --- v2 (Roblox ParticleEmitter + Niagara-style modules). Every field optional in old files: normalizeEmitter fills defaults --- */
  ...EMITTER_V2(over),
});

export const defaultEffect = (over = {}) => ({
  format: FX_FORMAT, version: FX_VERSION, id: uid('fx'), name: 'New Effect', duration: 2, loop: true, emitters: [defaultEmitter()], ...over,
  lod: { enabled: false, fadeStart: 25, cullDistance: 60, minAmount: 0.2, ...(over.lod || {}) },        // distance level of detail for big levels: emission thins from fadeStart, nothing is drawn past cullDistance
});
/** distance -> { visible, amount (0..1 emission multiplier) } */
export function lodFactor(lod, dist) {
  if (!lod?.enabled) return { visible: true, amount: 1 };
  if (dist >= lod.cullDistance) return { visible: false, amount: 0 };
  if (dist <= lod.fadeStart) return { visible: true, amount: 1 };
  const t = (dist - lod.fadeStart) / Math.max(1e-6, lod.cullDistance - lod.fadeStart); return { visible: true, amount: 1 - t * (1 - lod.minAmount) };
}

/* ---------- presets (starting points the artist tweaks, not baked results) ---------- */
export const FX_PRESETS = {
  Fire: () => defaultEffect({ name: 'Fire', emitters: [
    defaultEmitter({ name: 'Flames', rate: 60, shape: { type: 'disc', radius: 0.25, angle: 0, size: [1, 1, 1] }, life: [0.5, 1], speed: [0.8, 1.6], size: [0.25, 0.5], gravity: -1.2, turbulence: 0.6,
      gradient: G([0, '#fff3b0', 1], [0.35, '#ff9a1f', 1], [0.75, '#c8210a', 1], [1, '#300500', 1]), sizeCurve: [[0, 0.4], [0.2, 1], [1, 0]], intensity: 1.6 }),
    defaultEmitter({ name: 'Embers', rate: 10, shape: { type: 'disc', radius: 0.3, angle: 0, size: [1, 1, 1] }, life: [1, 2], speed: [0.6, 1.4], size: [0.03, 0.06], gravity: -0.8, turbulence: 1.2, texture: 'spark', gradient: G([0, '#ffd27a', 1], [1, '#ff4a0a', 1]), intensity: 2 }),
  ] }),
  'Magic Burst': () => defaultEffect({ name: 'Magic Burst', duration: 1.5, loop: false, emitters: [
    defaultEmitter({ name: 'Core', rate: 0, loop: false, bursts: [{ t: 0, count: 120 }], shape: { type: 'sphere', radius: 0.1, angle: 0, size: [1, 1, 1] }, life: [0.5, 1], speed: [2, 5], size: [0.08, 0.18], drag: 2.5, texture: 'star',
      gradient: G([0, '#ffffff', 1], [0.3, '#9ad0ff', 1], [1, '#7a3cff', 1]), intensity: 2.2 }),
    defaultEmitter({ name: 'Ring', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1] }, life: [0.5, 0.5], speed: [0, 0], size: [2.4, 2.4], rotation: [0, 0], spin: [0, 0], texture: 'ring',
      sizeCurve: [[0, 0.1], [1, 1]], gradient: G([0, '#cfe8ff', 1], [1, '#6a3cff', 1]), intensity: 1.5 }),
  ] }),
  'Heal Aura': () => defaultEffect({ name: 'Heal Aura', duration: 2, emitters: [
    defaultEmitter({ name: 'Motes', rate: 25, shape: { type: 'ring', radius: 0.6, angle: 0, size: [1, 1, 1] }, life: [1, 1.6], speed: [0.5, 1], size: [0.06, 0.12], gravity: -0.5, turbulence: 0.4, texture: 'soft',
      gradient: G([0, '#d6ffd0', 1], [1, '#3bd16f', 1]), intensity: 1.8 }),
  ] }),
  'Slash Hit': () => defaultEffect({ name: 'Slash Hit', duration: 0.6, loop: false, emitters: [
    defaultEmitter({ name: 'Sparks', rate: 0, loop: false, bursts: [{ t: 0, count: 40 }], shape: { type: 'cone', radius: 0.02, angle: 55, size: [1, 1, 1] }, life: [0.2, 0.45], speed: [4, 9], size: [0.03, 0.05], stretch: 0.12, gravity: 9, drag: 1, texture: 'streak',
      gradient: G([0, '#ffffff', 1], [0.4, '#ffd35a', 1], [1, '#ff6a00', 1]), intensity: 2.4 }),
    defaultEmitter({ name: 'Flash', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1] }, life: [0.12, 0.12], speed: [0, 0], size: [0.9, 0.9], texture: 'soft', gradient: G([0, '#ffffff', 1], [1, '#ffcc66', 1]), intensity: 2.5 }),
  ] }),
  'Smoke Plume': () => defaultEffect({ name: 'Smoke Plume', duration: 3, emitters: [
    defaultEmitter({ name: 'Smoke', rate: 14, shape: { type: 'disc', radius: 0.2, angle: 0, size: [1, 1, 1] }, life: [2, 3.5], speed: [0.3, 0.7], size: [0.5, 0.9], gravity: -0.3, turbulence: 0.5, texture: 'smoke', blend: 'normal',
      sizeCurve: [[0, 0.4], [1, 1.6]], alphaCurve: [[0, 0], [0.15, 0.55], [1, 0]], gradient: G([0, '#6b6b72', 1], [1, '#2c2c30', 1]), intensity: 1 }),
  ] }),
  'Torch Flame': () => defaultEffect({ name: 'Torch Flame', duration: 2, emitters: [
    defaultEmitter({ name: 'Flame', texture: 'flame', rotation: [0, 0], spin: [0, 0], light: { enabled: true, color: '#ff9a3a', intensity: 4, range: 7, flicker: 0.35 }, rate: 14, life: [0.5, 0.8], speed: [0.1, 0.25], size: [0.7, 1], shape: { type: 'disc', radius: 0.05, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, flipbook: { layout: '4x4', mode: 'loop', fps: [16, 16], startRandom: true, blendFrames: true },
      lightEmission: 0.9, intensity: 1.2, alphaCurve: [[0, 0], [0.1, 1], [0.8, 0.8], [1, 0]], sizeCurve: [[0, 0.8], [1, 0.5]], gradient: G([0, '#fff1b8', 1], [0.5, '#ff9a2a', 1], [1, '#d6370a', 1]) }),
    defaultEmitter({ name: 'Sparks', texture: 'spark', rate: 7, life: [0.8, 1.6], speed: [0.4, 1.2], size: [0.03, 0.06], acceleration: [0, 0.8, 0], noise: { strength: 2.5, frequency: 1.2 }, shape: { type: 'disc', radius: 0.12, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, gradient: G([0, '#ffe08a', 1], [1, '#ff4a0a', 1]), intensity: 2.2 }),
    defaultEmitter({ name: 'Smoke', texture: 'puff', rate: 3, life: [1.8, 2.6], speed: [0.2, 0.4], size: [0.5, 0.8], lightEmission: 0, flipbook: { layout: '4x4', mode: 'oneshot', fps: [10, 10], startRandom: false, blendFrames: true }, acceleration: [0, 0.5, 0], start: 0,
      alphaCurve: [[0, 0], [0.25, 0.5], [1, 0]], sizeCurve: [[0, 0.5], [1, 1.5]], gradient: G([0, '#555a62', 1], [1, '#1f2227', 1]), shape: { type: 'disc', radius: 0.1, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
  ] }),
  'Fire Explosion': () => defaultEffect({ name: 'Fire Explosion', duration: 2.5, loop: false, emitters: [
    defaultEmitter({ name: 'Blast', texture: 'burst', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.7, 0.7], speed: [0, 0], size: [3, 3], rotation: [0, 360], spin: [0, 0], flipbook: { layout: '4x4', mode: 'oneshot', fps: [16, 16], startRandom: false, blendFrames: true }, lightEmission: 1, intensity: 2.2, alphaCurve: [[0, 1], [0.7, 1], [1, 0]], sizeCurve: [[0, 1], [1, 1]], gradient: G([0, '#fff3c4', 1], [1, '#ff6a1a', 1]), shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Fireballs', texture: 'flame', rate: 0, loop: false, bursts: [{ t: 0, count: 18 }], life: [0.6, 1.1], speed: [3, 7], size: [0.6, 1.1], drag: 2.2, acceleration: [0, 1.5, 0], flipbook: { layout: '4x4', mode: 'loop', fps: [18, 18], startRandom: true, blendFrames: true }, lightEmission: 0.9, intensity: 1.5, gradient: G([0, '#ffe9a0', 1], [0.4, '#ff8a22', 1], [1, '#4a1204', 1]), shape: { type: 'sphere', radius: 0.2, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Debris', renderer: 'mesh', mesh: { shape: 'shard', lit: true, tumble: 3 }, texture: 'spark', rate: 0, loop: false, bursts: [{ t: 0, count: 40 }], life: [1.2, 2], speed: [4, 10], size: [0.05, 0.1], acceleration: [0, -14, 0], stretch: 0.06, orientation: 'velocity', ground: { enabled: true, y: 0, bounce: 0.35, friction: 0.3, kill: false }, gradient: G([0, '#ffd27a', 1], [1, '#ff4a0a', 1]), intensity: 2.4, shape: { type: 'hemisphere', radius: 0.2, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Shockwave', texture: 'ring', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.5, 0.5], speed: [0, 0], size: [6, 6], spin: [0, 0], rotation: [0, 0], orientation: 'horizontal', sizeCurve: [[0, 0.1], [1, 1]], alphaCurve: [[0, 1], [1, 0]], gradient: G([0, '#ffffff', 1], [1, '#ffb066', 1]), intensity: 1.6, shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Smoke', texture: 'puff', rate: 0, loop: false, bursts: [{ t: 0.1, count: 14 }], life: [1.5, 2.4], speed: [0.8, 2.2], size: [1.2, 2], drag: 1.5, acceleration: [0, 0.8, 0], lightEmission: 0, flipbook: { layout: '4x4', mode: 'oneshot', fps: [10, 10], startRandom: false, blendFrames: true }, alphaCurve: [[0, 0], [0.15, 0.7], [1, 0]], sizeCurve: [[0, 0.5], [1, 1.4]], gradient: G([0, '#46484e', 1], [1, '#16181c', 1]), shape: { type: 'sphere', radius: 0.4, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
  ] }),
  'Slash Arc': () => defaultEffect({ name: 'Slash Arc', duration: 0.5, loop: false, emitters: [
    defaultEmitter({ name: 'Arc', texture: 'crescent', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.22, 0.22], speed: [0, 0], size: [2.6, 2.6], rotation: [-20, -20], spin: [0, 0], orientation: 'vertical', sizeCurve: [[0, 0.6], [0.4, 1], [1, 1.15]], alphaCurve: [[0, 0], [0.15, 1], [1, 0]], squash: [[0, 0], [1, -0.5]], gradient: G([0, '#ffffff', 1], [1, '#79b8ff', 1]), intensity: 2.6, shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Sparks', texture: 'streak', rate: 0, loop: false, bursts: [{ t: 0.05, count: 26 }], trail: { enabled: true, segments: 8, interval: 0.02, width: 0.6, fade: 1.2 }, life: [0.15, 0.35], speed: [5, 11], size: [0.04, 0.07], stretch: 0.14, orientation: 'velocity', drag: 2, gradient: G([0, '#ffffff', 1], [1, '#79b8ff', 1]), intensity: 2.8, shape: { type: 'cone', radius: 0.02, angle: 70, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
  ] }),
  'Lightning Strike': () => defaultEffect({ name: 'Lightning Strike', duration: 0.8, loop: false, emitters: [
    defaultEmitter({ name: 'Bolt', texture: 'bolt', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }, { t: 0.08, count: 1 }, { t: 0.16, count: 1 }], life: [0.09, 0.09], speed: [0, 0], size: [7, 7], rotation: [0, 0], spin: [0, 0], orientation: 'vertical', squash: [[0, 0.6], [1, 0.6]], gradient: G([0, '#ffffff', 1], [1, '#8fc4ff', 1]), intensity: 3.2, shape: { type: 'box', radius: 0, angle: 0, size: [0.8, 0, 0.8], style: 'volume', inout: 'outward', partial: 1  } }),
    defaultEmitter({ name: 'Flash', texture: 'glow', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.25, 0.25], speed: [0, 0], size: [5, 5], gradient: G([0, '#ffffff', 1], [1, '#7ab8ff', 1]), intensity: 2.5, alphaCurve: [[0, 1], [1, 0]], shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
    defaultEmitter({ name: 'Ground Sparks', texture: 'spark', rate: 0, loop: false, bursts: [{ t: 0, count: 30 }], life: [0.4, 0.9], speed: [2, 6], size: [0.04, 0.08], acceleration: [0, -12, 0], ground: { enabled: true, y: 0, bounce: 0.5, friction: 0.2, kill: false }, gradient: G([0, '#ffffff', 1], [1, '#5aa0ff', 1]), intensity: 2.8, shape: { type: 'hemisphere', radius: 0.1, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
  ] }),
  'Lightning Arc': () => defaultEffect({ name: 'Lightning Arc', duration: 0.5, loop: true, emitters: [
    defaultEmitter({ name: 'Bolts', rate: 90, shape: { type: 'sphere', radius: 0.35, angle: 0, size: [1, 1, 1] }, life: [0.05, 0.12], speed: [0, 0.3], size: [0.5, 0.9], stretch: 0.8, texture: 'streak', turbulence: 0.2,
      gradient: G([0, '#ffffff', 1], [1, '#7ab8ff', 1]), intensity: 3 }),
  ] }),
};

/* ---------- validation / normalisation ---------- */
const isRange = r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite);
export function validateEffect(fx) {
  const err = [];
  if (!fx || fx.format !== FX_FORMAT) err.push('not a vyra-fx document');
  else {
    if (!Number.isFinite(fx.duration) || fx.duration <= 0) err.push('duration must be > 0');
    if (!Array.isArray(fx.emitters)) err.push('emitters must be an array');
    else fx.emitters.forEach((e, i) => {
      const p = `emitter ${i} (${e.name})`;
      for (const k of ['life', 'speed', 'size', 'rotation', 'spin']) if (!isRange(e[k])) err.push(`${p}: ${k} must be [min,max]`);
      if (!SHAPES.includes(e.shape?.type)) err.push(`${p}: unknown shape`);
      if (!TEXTURES.includes(e.texture) && !/^custom:/.test(e.texture)) err.push(`${p}: unknown texture`);
      if (!BLENDS.includes(e.blend)) err.push(`${p}: unknown blend`);
      if (e.orientation && !ORIENTATIONS.includes(e.orientation)) err.push(`${p}: unknown orientation`);
      if (e.flipbook && (!FLIP_LAYOUTS.includes(e.flipbook.layout) || !FLIP_MODES.includes(e.flipbook.mode))) err.push(`${p}: bad flipbook`);
      if (e.onDeath?.spawn && !fx.emitters.some(x => x.name === e.onDeath.spawn)) err.push(`${p}: onDeath target "${e.onDeath.spawn}" not found`);
      if (e.onDeath?.spawn === e.name) err.push(`${p}: onDeath cannot spawn itself`);
      if (!(e.maxParticles >= 1 && e.maxParticles <= 20000)) err.push(`${p}: maxParticles 1..20000`);
      if (!Array.isArray(e.gradient) || !e.gradient.length) err.push(`${p}: gradient needs at least one stop`);
    });
  }
  return err;
}

/** fills missing fields (older files / hand edits) from defaults so the editor never crashes on a partial document */
export function normalizeEffect(fx) {
  const base = defaultEffect();
  const out = { ...base, ...fx, format: FX_FORMAT, version: FX_VERSION };
  out.emitters = (fx.emitters || []).map(e => { const d = defaultEmitter(e.lightEmission == null && e.blend ? { blend: e.blend } : {}); const m = { ...d, ...e, shape: { ...d.shape, ...(e.shape || {}) } };
    for (const k of ['flipbook', 'noise', 'vortex', 'attractor', 'ground', 'onDeath']) m[k] = { ...d[k], ...(e[k] || {}) }; if (e.lightEmission == null) m.lightEmission = d.lightEmission; return m; });
  return out;
}
export const cloneEffect = fx => JSON.parse(JSON.stringify(fx));

/* ---------- Souls-like / action-RPG set ---------- */
Object.assign(FX_PRESETS, {
  'Bonfire': () => defaultEffect({ name: 'Bonfire', duration: 2, emitters: [
    defaultEmitter({ name: 'Flame', texture: 'flame', rate: 12, rotation: [0, 0], spin: [0, 0], flipbook: { layout: '4x4', mode: 'loop', fps: [16, 16], startRandom: true, blendFrames: true },  life: [0.7, 1.1], speed: [0.2, 0.5], size: [0.45, 0.75], shape: { type: 'disc', radius: 0.25, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, acceleration: [0, 0.6, 0], lightEmission: 0.85, intensity: 0.55, alphaCurve: [[0, 0], [0.15, 0.8], [0.8, 0.5], [1, 0]], sizeCurve: [[0, 0.9], [1, 0.3]], gradient: G([0, '#ffd27a', 1], [0.5, '#ff7a1a', 1], [1, '#c92a08', 1]), light: { enabled: true, color: '#ff8a3a', intensity: 5, range: 10, flicker: 0.4 } }),
    defaultEmitter({ name: 'Embers', texture: 'spark', rate: 9, life: [1.5, 3], speed: [0.4, 1.2], size: [0.02, 0.05], acceleration: [0, 0.9, 0], noise: { strength: 3, frequency: 1 }, shape: { type: 'disc', radius: 0.3, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, gradient: G([0, '#ffe08a', 1], [1, '#ff4a00', 1]), intensity: 2.5 }),
    defaultEmitter({ name: 'Smoke', texture: 'puff', rate: 4, life: [2.5, 3.5], speed: [0.3, 0.6], size: [0.6, 1], lightEmission: 0, acceleration: [0, 0.5, 0], alphaCurve: [[0, 0], [0.3, 0.3], [1, 0]], sizeCurve: [[0, 0.5], [1, 1.8]], gradient: G([0, '#4a4a4f', 1], [1, '#202024', 1]), shape: { type: 'disc', radius: 0.2, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } }),
  ] }),
  'Estus Heal': () => defaultEffect({ name: 'Estus Heal', duration: 2.2, loop: false, emitters: [
    defaultEmitter({ name: 'Motes', texture: 'soft', rate: 40, loop: false, duration: 2, shape: { type: 'ring', radius: 0.5, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, life: [1, 1.6], speed: [0.2, 0.5], size: [0.05, 0.1], acceleration: [0, 1.2, 0], vortex: { strength: 1.5, axis: [0, 1, 0] }, gradient: G([0, '#fff3b0', 1], [1, '#ffb52e', 1]), intensity: 2.2, light: { enabled: true, color: '#ffc04a', intensity: 3, range: 6, flicker: 0.1 } }),
    defaultEmitter({ name: 'Glow', texture: 'glow', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [1.6, 1.6], speed: [0, 0], size: [2.2, 2.2], spin: [0, 0], alphaCurve: [[0, 0], [0.3, 0.8], [1, 0]], gradient: G([0, '#ffe9a0', 1], [1, '#ff9a2a', 1]), intensity: 1.2 }),
  ] }),
  'Parry Spark': () => defaultEffect({ name: 'Parry Spark', duration: 0.5, loop: false, emitters: [
    defaultEmitter({ name: 'Flash', texture: 'burst', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.1, 0.1], speed: [0, 0], size: [1.4, 1.4], spin: [0, 0], gradient: G([0, '#ffffff', 1], [1, '#bfe3ff', 1]), intensity: 3 }),
    defaultEmitter({ name: 'Sparks', texture: 'streak', rate: 0, loop: false, bursts: [{ t: 0, count: 36 }], shape: { type: 'cone', radius: 0.02, angle: 70, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, life: [0.15, 0.4], speed: [5, 12], size: [0.03, 0.06], stretch: 0.12, orientation: 'velocity', drag: 2, acceleration: [0, -6, 0], gradient: G([0, '#ffffff', 1], [0.5, '#ffe29a', 1], [1, '#ff8a2a', 1]), intensity: 3, trail: { enabled: true, segments: 6, interval: 0.015, width: 0.5, fade: 1.3 } }),
  ] }),
  'Soul Absorb': () => defaultEffect({ name: 'Soul Absorb', duration: 1.8, loop: false, emitters: [
    defaultEmitter({ name: 'Souls', texture: 'soft', rate: 60, loop: false, duration: 1.2, shape: { type: 'sphere', radius: 2, angle: 0, size: [1, 1, 1], style: 'surface', inout: 'inward', partial: 1 }, life: [0.8, 1.2], speed: [1, 2], size: [0.3, 0.5], alphaCurve: [[0, 0], [0.1, 1], [1, 1]], attractor: { strength: 22, pos: [0, 1, 0], radius: 6 }, drag: 0.6, gradient: G([0, '#d6f0ff', 1], [1, '#6a8cff', 1]), intensity: 3, trail: { enabled: true, segments: 10, interval: 0.03, width: 0.5, fade: 1 }, light: { enabled: true, color: '#7aa8ff', intensity: 3, range: 6, flicker: 0.15 } }),
  ] }),
  'Fog Gate': () => defaultEffect({ name: 'Fog Gate', duration: 4, emitters: [
    defaultEmitter({ name: 'Fog', texture: 'smoke', rate: 14, life: [3, 4.5], speed: [0.05, 0.2], size: [0.6, 1], lightEmission: 0, shape: { type: 'box', radius: 0, angle: 0, size: [3, 3.5, 0.2], style: 'volume', inout: 'outward', partial: 1 }, noise: { strength: 0.6, frequency: 0.6 }, alphaCurve: [[0, 0], [0.3, 0.14], [0.7, 0.14], [1, 0]], sizeCurve: [[0, 0.8], [1, 1.2]], gradient: G([0, '#dfe5f2', 1], [1, '#8d9ab8', 1]), maxParticles: 300 }),
  ] }),
  'Roll Dust': () => defaultEffect({ name: 'Roll Dust', duration: 0.8, loop: false, emitters: [
    defaultEmitter({ name: 'Dust', texture: 'dust', rate: 0, loop: false, bursts: [{ t: 0, count: 14 }], shape: { type: 'disc', radius: 0.25, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, life: [0.5, 0.9], speed: [0.8, 1.8], size: [0.3, 0.5], drag: 2.5, acceleration: [0, 0.4, 0], lightEmission: 0, alphaCurve: [[0, 0], [0.15, 0.45], [1, 0]], sizeCurve: [[0, 0.5], [1, 1.6]], gradient: G([0, '#a89c88', 1], [1, '#6f665a', 1]), orientation: 'camera' }),
  ] }),
});

/* ---------- impact reference effect: organised ring of dust + believable rock debris ---------- */
Object.assign(FX_PRESETS, {
  'Ground Slam': () => defaultEffect({ name: 'Ground Slam', duration: 3.5, loop: false, emitters: [
    defaultEmitter({ name: 'Dust Ring', texture: 'billow', softDistance: 0.6, rate: 0, loop: false, bursts: [{ t: 0, count: 26 }], maxParticles: 80, shape: { type: 'ring', radius: 0.35, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 },
      life: [1.6, 2.4], speed: [3.2, 4.6], size: [1.1, 1.7], rotation: [0, 360], spin: [-12, 12], drag: 2.6, acceleration: [0, 0.35, 0], lightEmission: 0, noise: { strength: 1.4, frequency: 0.7, mode: 'curl' }, flipbook: { layout: '4x4', mode: 'oneshot', fps: [8, 8], startRandom: false, blendFrames: true },
      sizeCurve: [[0, 0.55], [0.3, 1], [1, 1.45]], alphaCurve: [[0, 0], [0.08, 0.9], [0.45, 0.6], [1, 0]], gradient: G([0, '#a08566', 1], [0.5, '#7f6a50', 1], [1, '#5a4c3b', 1]), intensity: 1 }),
    defaultEmitter({ name: 'Dust Plume', texture: 'billow', softDistance: 0.6, rate: 0, loop: false, bursts: [{ t: 0.02, count: 12 }], maxParticles: 40, shape: { type: 'disc', radius: 0.45, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 },
      life: [1.8, 2.8], speed: [0.7, 1.8], size: [1.2, 1.9], rotation: [0, 360], spin: [-10, 10], drag: 1.4, acceleration: [0, 0.5, 0], lightEmission: 0, noise: { strength: 1.8, frequency: 0.6, mode: 'curl' }, flipbook: { layout: '4x4', mode: 'oneshot', fps: [8, 8], startRandom: false, blendFrames: true },
      sizeCurve: [[0, 0.5], [1, 1.7]], alphaCurve: [[0, 0], [0.12, 0.75], [0.5, 0.45], [1, 0]], gradient: G([0, '#a8906f', 1], [1, '#625240', 1]), intensity: 1 }),
    defaultEmitter({ name: 'Fine Dust', texture: 'dust', rate: 0, loop: false, bursts: [{ t: 0.02, count: 70 }], maxParticles: 120, shape: { type: 'disc', radius: 0.6, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 },
      life: [1.4, 3], speed: [1, 5], size: [0.07, 0.16], drag: 2.2, acceleration: [0, 0.2, 0], lightEmission: 0, noise: { strength: 2, frequency: 1.2, mode: 'curl' }, alphaCurve: [[0, 0], [0.1, 0.7], [1, 0]], gradient: G([0, '#b3a68f', 1], [1, '#7a6f5f', 1]), intensity: 1 }),
    defaultEmitter({ name: 'Rocks', renderer: 'mesh', mesh: { shape: 'rock', lit: true, tumble: 1.4, irregular: 0.45, colorVar: 0.3 }, texture: 'soft', rate: 0, loop: false, bursts: [{ t: 0, count: 16 }], maxParticles: 40,
      shape: { type: 'cone', radius: 0.3, angle: 48, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, life: [2.6, 3.2], speed: [4.5, 9], size: [0.1, 0.36], rotation: [0, 360], spin: [-420, 420], drag: 0.15, acceleration: [0, -24, 0],
      ground: { enabled: true, y: 0, bounce: 0.32, friction: 0.45, kill: false }, onCollision: { spawn: 'Rock Puff', count: 1 }, sizeCurve: [[0, 1], [1, 1]], alphaCurve: [[0, 1], [0.8, 1], [1, 0]], gradient: G([0, '#4b443a', 1], [1, '#332d26', 1]), intensity: 1.15 }),
    defaultEmitter({ name: 'Rock Puff', texture: 'billow', rate: 0, loop: false, bursts: [], maxParticles: 120, shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 },
      life: [0.7, 1.1], speed: [0.2, 0.7], size: [0.3, 0.5], rotation: [0, 360], spin: [-20, 20], drag: 2, acceleration: [0, 0.4, 0], lightEmission: 0, flipbook: { layout: '4x4', mode: 'oneshot', fps: [8, 8], startRandom: false, blendFrames: true },
      sizeCurve: [[0, 0.6], [1, 1.3]], alphaCurve: [[0, 0], [0.1, 0.6], [1, 0]], gradient: G([0, '#9b8c76', 1], [1, '#665c4d', 1]), intensity: 1 }),
    defaultEmitter({ name: 'Shock Ring', texture: 'ring', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.35, 0.35], speed: [0, 0], size: [7, 7], rotation: [0, 0], spin: [0, 0], orientation: 'horizontal', zOffset: 0, sizeCurve: [[0, 0.1], [1, 1]], alphaCurve: [[0, 0.7], [1, 0]], gradient: G([0, '#e8dcc6', 1], [1, '#b8a98e', 1]), intensity: 1.2, lightEmission: 0.25 }),
    defaultEmitter({ name: 'Flash', texture: 'glow', rate: 0, loop: false, bursts: [{ t: 0, count: 1 }], life: [0.14, 0.14], speed: [0, 0], size: [3, 3], spin: [0, 0], gradient: G([0, '#fff2d6', 1], [1, '#ffbf70', 1]), intensity: 1.6, light: { enabled: true, color: '#ffc880', intensity: 4, range: 9, flicker: 0 } }),
  ] }),
});

/* ---------- emitter templates: building blocks anyone can drop into any effect (menu "Add emitter", script add_emitter(template=...)).
   Each is a normal emitter taken from a reference effect: after adding, every property is editable in the panels. ---------- */
const T = (preset, name, desc) => ({ desc, make: () => { const e = FX_PRESETS[preset]().emitters.find(x => x.name === name); e.id = uid('em'); return e; } });
export const EMITTER_TEMPLATES = {
  'Dust ring (expanding)': T('Ground Slam', 'Dust Ring', 'Billow dust shot outward in a ring, slows with drag, curl-noise swirl'),
  'Dust plume (rising)': T('Ground Slam', 'Dust Plume', 'Dust cloud that rises and grows'),
  'Fine dust (particles)': T('Ground Slam', 'Fine Dust', 'Small grains that hang in the air'),
  'Rock debris (bouncing)': T('Ground Slam', 'Rocks', 'Irregular rock meshes: ballistic, bounce, roll to a stop; fires "On ground hit"'),
  'Impact puff (small)': T('Ground Slam', 'Rock Puff', 'Small dust puff, meant as the target of "On ground hit → spawn"'),
  'Shock ring (ground)': T('Ground Slam', 'Shock Ring', 'Flat ring that expands across the ground'),
  'Flash + light': T('Ground Slam', 'Flash', 'Short glow with a point light'),
  'Spark burst (trails)': T('Parry Spark', 'Sparks', 'Fast streaks with ribbon trails'),
  'Flame (looping)': T('Bonfire', 'Flame', 'Looping flame sprite with light'),
  'Embers (rising)': T('Bonfire', 'Embers', 'Sparks drifting up with a noise field'),
  'Smoke (soft)': T('Bonfire', 'Smoke', 'Slow rising smoke'),
};
