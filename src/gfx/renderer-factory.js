import * as THREE from 'three/webgpu';
import { gfx } from './state.js';
import { loading, withTimeout } from '../loader/loading.js';
import { detectCapabilities } from './capabilities.js';
import { PROFILES, TIERS, effectivePixelRatio } from './quality.js';

const WEBGPU_AUTO = true;
const INIT_TIMEOUT_MS = 12000;   // a hung WebGPU init must fall through to WebGL2, never block the loading screen
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Order in which backends are tried. WebGPU is only attempted when an adapter was actually found. */
function plan(caps) {
  const o = caps.overrides.renderer;
  if (o === 'webgl2') return ['webgl2'];
  if (o === 'webgpu') return ['webgpu', 'webgl2'];
  const list = [];
  // WebGPU first when an adapter exists; ?renderer=webgl2 forces the fallback.
  if (WEBGPU_AUTO && caps.webgpu && !caps.webgpu.isFallback) list.push('webgpu');
  if (caps.webgl2) list.push('webgl2');
  return list;
}

/** A canvas that has failed to give us a context cannot be reused for another API: swap in an identical one. */
function freshCanvas(old) {
  const c = document.createElement('canvas');
  for (const a of old.attributes) c.setAttribute(a.name, a.value);
  old.replaceWith(c);
  return c;
}

function configure(r, tier) {
  const p = PROFILES[tier];
  r.setPixelRatio(effectivePixelRatio(p));
  r.toneMapping = THREE.NeutralToneMapping;     // ACES washed everything towards a yellow haze; Neutral keeps hue and contrast
  r.toneMappingExposure = 1.15;
  r.shadowMap.enabled = p.shadows;
  r.shadowMap.type = THREE.PCFShadowMap;       // PCFSoftShadowMap was removed from WebGPURenderer
  return r;
}

async function build(backend, canvas, tier) {
  const opts = { canvas, antialias: true, powerPreference: 'high-performance' };
  {
    const r = new THREE.WebGPURenderer({ ...opts, forceWebGL: backend === 'webgl2' });
    try { await withTimeout(r.init(), INIT_TIMEOUT_MS, `تهيئة ${backend}`); } catch (e) { try { r.dispose(); } catch (_) {} throw e; }
    const isGPU = !!r.backend?.isWebGPUBackend;
    if (backend === 'webgpu' && !isGPU) { r.dispose(); throw new Error('WebGPU backend not available'); }
    return configure(r, tier);
  }
}

async function createFirstWorking(caps, tier) {
  let canvas = document.getElementById('c'), lastErr = null, first = true;
  for (const backend of plan(caps)) {
    try {
      if (!first) canvas = freshCanvas(canvas);
      first = false;
      loading.item(backend === 'webgpu' ? 'تهيئة WebGPU…' : 'تهيئة WebGL2…');
      const renderer = await build(backend, canvas, tier);
      return { renderer, backend, canvas };
    } catch (e) {
      lastErr = e; console.warn(`[gfx] backend "${backend}" failed:`, e);
      loading.warn(`تعذّر ${backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}: ${e?.message || e}`);
    }
  }
  throw lastErr || new Error('No usable graphics backend (WebGPU / WebGL2 unavailable)');
}

/* ---------- device / context loss ---------- */
function overlay(show) {
  let el = document.getElementById('gpuLost');
  if (!el && show) {
    el = document.createElement('div'); el.id = 'gpuLost';
    el.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#000c;color:#fff;font:600 18px Cairo,system-ui,sans-serif;z-index:99';
    el.textContent = 'تمت إعادة تهيئة بطاقة الرسوم…';
    document.body.appendChild(el);
  }
  if (el) el.style.display = show ? 'grid' : 'none';
}

let recovering = false;
async function recover(caps) {
  if (recovering) return; recovering = true;
  gfx.lost = true; overlay(true);
  for (let attempt = 1; attempt <= 5; attempt++) {
    await sleep(400 * attempt);
    try {
      const old = gfx.renderer, oldCanvas = old.domElement;
      const canvas = freshCanvas(oldCanvas);
      const renderer = await build(gfx.backend, canvas, gfx.tier);
      try { old.dispose(); } catch (_) {}
      gfx.renderer = renderer; watch(renderer, caps);
      gfx.onRendererReplaced?.(renderer);
      gfx.lost = false; recovering = false; overlay(false);
      console.info('[gfx] renderer recovered');
      return;
    } catch (e) { console.warn(`[gfx] recovery attempt ${attempt} failed`, e); }
  }
  recovering = false;
  overlay(true);
  document.getElementById('gpuLost').textContent = 'تعذّر استعادة بطاقة الرسوم. أعد تحميل الصفحة.';
}

function watch(renderer, caps) {
  // WebGPURenderer reports both WebGPU device loss and WebGL2 context loss through this hook
  renderer.onDeviceLost = () => recover(caps);
}

/* ---------- public entry ---------- */
export async function initGraphics() {
  loading.stage('caps'); loading.item('البحث عن بطاقة الرسوم…');
  const caps = await detectCapabilities();
  loading.complete('caps');
  loading.stage('renderer'); loading.progress('renderer', .1);
  const { renderer, backend } = await createFirstWorking(caps, caps.tier);
  loading.item(`المحرك: ${backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}`); loading.complete('renderer');
  Object.assign(gfx, { renderer, backend, caps, tier: caps.tier, profile: PROFILES[caps.tier] });
  watch(renderer, caps);

  /** Apply a tier (resolution + shadow-map size). Point-light count is fixed when the scene is built. */
  gfx.setTier = (tier, sun) => {
    if (!PROFILES[tier]) return false;
    gfx.tier = tier; gfx.profile = PROFILES[tier];
    gfx.renderer.setPixelRatio(effectivePixelRatio(gfx.profile));
    if (sun) {
      const n = gfx.profile.shadowMap;
      if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; }
      const e = gfx.profile.shadowExtent, c = sun.shadow.camera;
      Object.assign(c, { left: -e, right: e, top: e, bottom: -e }); c.updateProjectionMatrix();
    }
    return true;
  };
  /** Step one tier down; at the bottom, shadows are switched off. Returns false when nothing is left to cut. */
  gfx.degrade = sun => {
    const i = TIERS.indexOf(gfx.tier);
    if (i < TIERS.length - 1) return gfx.setTier(TIERS[i + 1], sun);
    if (sun && sun.castShadow) { sun.castShadow = false; return true; }
    return false;
  };
  console.info(`[gfx] backend=${backend} tier=${caps.tier} three r${THREE.REVISION}`, caps);
  return gfx;
}
