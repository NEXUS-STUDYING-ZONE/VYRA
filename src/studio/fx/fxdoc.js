/* VFX document model: an Effect is a list of Emitters. Plain JSON, validated before save/export.
   Effect  : { format:'vyra-fx', version:1, id, name, duration, loop, emitters:[Emitter] }
   Emitter : see defaultEmitter(). All ranges are [min,max]. Curves/gradients are in curves.js. */
import { hex } from './curves.js';

export const FX_FORMAT = 'vyra-fx';
export const FX_VERSION = 1;
export const SHAPES = ['point', 'sphere', 'hemisphere', 'cone', 'box', 'disc', 'ring'];
export const TEXTURES = ['soft', 'spark', 'ring', 'smoke', 'star', 'streak'];
export const BLENDS = ['additive', 'normal'];

let _id = 0;
export const uid = p => `${p}${Date.now().toString(36)}${(_id++).toString(36)}`;
const G = (...stops) => stops.map(([t, c, a]) => ({ t, c: hex(c), a }));


export const ORIENTATIONS = ['camera', 'velocity', 'horizontal', 'vertical'];
export const FLIP_LAYOUTS = ['none', '2x2', '4x4', '8x8'];
export const FLIP_MODES = ['loop', 'oneshot', 'pingpong', 'random'];
export const SHAPE_STYLES = ['volume', 'surface'];
export const SHAPE_INOUT = ['outward', 'inward', 'both'];
/** the v2 fields with their defaults; `over` may override any of them (and `blend` maps to lightEmission when not given) */
function EMITTER_V2(over = {}) {
  return {
    lightEmission: over.lightEmission ?? ((over.blend || 'additive') === 'additive' ? 1 : 0),   // 0 = alpha blend, 1 = additive (Roblox LightEmission)
    orientation: 'camera', squash: [[0, 0], [1, 0]], zOffset: 0, direction: [0, 1, 0],
    acceleration: [0, 0, 0], velocityInheritance: 0, timeScale: 1, speedCurve: [[0, 1], [1, 1]], rateCurve: [[0, 1], [1, 1]],
    flipbook: { layout: 'none', mode: 'loop', fps: [12, 12], startRandom: false, blendFrames: true },
    noise: { strength: 0, frequency: 1 }, vortex: { strength: 0, axis: [0, 1, 0] }, attractor: { strength: 0, pos: [0, 2, 0], radius: 4 },
    ground: { enabled: false, y: 0, bounce: 0.4, friction: 0.2, kill: false },
    onDeath: { spawn: '', count: 1 },                                   // sub-emitter: name of another emitter in the same effect, bursts at the death position
    ...pick(over, ['orientation', 'squash', 'zOffset', 'direction', 'acceleration', 'velocityInheritance', 'timeScale', 'speedCurve', 'rateCurve', 'flipbook', 'noise', 'vortex', 'attractor', 'ground', 'onDeath']),
  };
}
const pick = (o, ks) => Object.fromEntries(ks.filter(k => k in o).map(k => [k, o[k]]));

export const defaultEmitter = (over = {}) => ({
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
});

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
