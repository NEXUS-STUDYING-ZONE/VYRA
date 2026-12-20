/* Minimal event emitter used by the Studio model. A listener that throws never breaks the others. */
export class Emitter {
  constructor() { this._l = new Map(); }
  on(type, fn) {
    let s = this._l.get(type);
    if (!s) this._l.set(type, (s = new Set()));
    s.add(fn);
    return () => s.delete(fn);
  }
  off(type, fn) { this._l.get(type)?.delete(fn); }
  emit(type, ...args) {
    const s = this._l.get(type);
    if (!s) return;
    for (const fn of [...s]) {
      try { fn(...args); } catch (e) { console.error(`[studio] listener for "${type}" failed`, e); }
    }
  }
}
