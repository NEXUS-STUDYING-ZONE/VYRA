/* Thin wrapper over the inline controller in index.html (window.__vyraLoad). Falls back to no-ops if it is missing (e.g. tests). */
const L = globalThis.__vyraLoad || { log() {}, stage() {}, item() {}, progress() {}, complete() {}, warn() {}, fail() {}, done() {}, booted: () => true };

export const STAGES = {
  caps: 'فحص قدرات الجهاز',
  renderer: 'تجهيز محرك الرسوميات',
  code: 'تحميل ملفات اللعبة',
  character: 'تحميل الشخصية',
  physics: 'تجهيز محرك الفيزياء',
  frame: 'رسم أول إطار',
};

export const loading = {
  stage: id => L.stage(id, STAGES[id]),
  item: text => L.item(text),
  progress: (id, f) => L.progress(id, f),
  complete: id => L.complete(id),
  warn: msg => L.warn(msg),
  fail: (msg, detail) => L.fail(msg, detail),
  log: msg => L.log(msg),
};

export function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`انتهت مهلة ${what} (${Math.round(ms / 1000)} ث)`)), ms); })])
    .finally(() => clearTimeout(t));
}
