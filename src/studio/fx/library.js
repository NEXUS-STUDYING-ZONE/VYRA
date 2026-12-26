/* FX library of a Studio project: effects (VFX), sounds (SFX), skills (timelines). Lives in the project file under `fx`.
   Every edit goes through Studio.history (snapshot command, merged while dragging) so VFX/SFX/Skill work is undoable like the 3D scene. */
import { Emitter } from '../core/emitter.js';
import { Command } from '../core/history.js';
import { validateEffect, normalizeEffect, uid } from './fxdoc.js';
import { validateSfx, normalizeSfx } from './sfx.js';
import { validateSkill } from './skill.js';
import { pcmFromAsset } from './audioimport.js';

export const KINDS = { effect: 'effects', sound: 'sounds', skill: 'skills' };
const clone = o => JSON.parse(JSON.stringify(o));
const CHECK = { effect: validateEffect, sound: validateSfx, skill: validateSkill };
const NORM = { effect: normalizeEffect, sound: normalizeSfx, skill: d => d };

class FxEditCommand extends Command {
  constructor(lib, kind, id, before, after, label) {
    super(lib.studio); this.type = 'FxEdit'; this.name = label; this.updatable = true; this.key = kind + id;
    this.lib = lib; this.kind = kind; this.id = id; this.before = before; this.after = after;
  }
  execute() { this.lib._apply(this.kind, this.id, this.after); }
  undo() { this.lib._apply(this.kind, this.id, this.before); }
  update(c) { this.after = c.after; this.name = c.name; }
}
class FxListCommand extends Command {                    // add / remove a whole document
  constructor(lib, kind, doc, add, label) { super(lib.studio); this.type = 'FxList'; this.name = label; this.lib = lib; this.kind = kind; this.doc = doc; this.add = add; this.idx = -1; }
  execute() { this.add ? this.lib._insert(this.kind, this.doc, this.idx) : (this.idx = this.lib._remove(this.kind, this.doc.id)); }
  undo() { this.add ? this.lib._remove(this.kind, this.doc.id) : this.lib._insert(this.kind, this.doc, this.idx); }
}

export class FxLibrary extends Emitter {
  constructor(studio) { super(); this.studio = studio; this.reset(); }
  reset() { this.effects = []; this.sounds = []; this.skills = []; this.assets = []; this.audio = []; this._pcm = new Map(); this.cur = { effect: null, sound: null, skill: null }; }
  list(kind) { return this[KINDS[kind]]; }
  get(kind, id) { return this.list(kind).find(d => d.id === id) || null; }
  current(kind) { return this.get(kind, this.cur[kind]) || null; }
  select(kind, id) { if (this.cur[kind] !== id) { this.cur[kind] = id; this.emit('fxSelect', kind); } }
  _changed(kind, id) { this.studio.markDirty?.(); this.emit('fxChanged', kind, id); }

  _apply(kind, id, json) {                               // replace content in place so references held by views stay valid
    const d = this.get(kind, id); if (!d) return;
    for (const k of Object.keys(d)) delete d[k]; Object.assign(d, clone(json)); this._changed(kind, id);
  }
  _insert(kind, doc, idx = -1) { const l = this.list(kind); idx < 0 || idx > l.length ? l.push(doc) : l.splice(idx, 0, doc); if (!this.current(kind)) this.cur[kind] = doc.id; this._changed(kind, doc.id); }
  _remove(kind, id) {
    const l = this.list(kind), i = l.findIndex(d => d.id === id); if (i < 0) return -1;
    l.splice(i, 1); if (this.cur[kind] === id) this.cur[kind] = l[Math.min(i, l.length - 1)]?.id || null; this._changed(kind, id); return i;
  }

  /** change a document: `mutate(draft)` edits a copy, the result becomes ONE undo step (merged while dragging) */
  edit(kind, id, label, mutate) {
    const d = this.get(kind, id); if (!d) return;
    const before = clone(d), after = clone(d); mutate(after);
    this.studio.history.execute(new FxEditCommand(this, kind, id, before, after, label));
  }
  add(kind, doc, label = 'Add') { doc = NORM[kind](clone(doc)); doc.id = uid(kind[0]); const e = CHECK[kind](doc); if (e.length) throw new Error(e[0]); this.studio.history.execute(new FxListCommand(this, kind, doc, true, `${label} ${doc.name}`)); this.cur[kind] = doc.id; this.emit('fxSelect', kind); return doc; }
  remove(kind, id) { const d = this.get(kind, id); if (d) this.studio.history.execute(new FxListCommand(this, kind, d, false, `Delete ${d.name}`)); }
  duplicate(kind, id) { const d = this.get(kind, id); if (!d) return null; const c = clone(d); c.name = d.name + ' Copy'; if (c.emitters) c.emitters.forEach(e => e.id = uid('em')); return this.add(kind, c, 'Duplicate'); }

  /** custom textures (imported images, <=512 px PNG data URLs) saved inside the project; referenced by emitters as texture:'custom:<id>' */
  addAsset(a) { const asset = { id: uid('a'), ...a }; this.assets.push(asset); this._changed('asset', asset.id); return asset; }
  removeAsset(id) { this.assets = this.assets.filter(a => a.id !== id); this._changed('asset', id); }
  asset(id) { return this.assets.find(a => a.id === id) || null; }

  /** audio samples for 'sample' layers (see audioimport.js) */
  addAudio(a) { const asset = { id: uid('au'), ...a }; this.audio.push(asset); this._changed('audio', asset.id); return asset; }
  removeAudio(id) { this.audio = this.audio.filter(a => a.id !== id); this._pcm.delete(id); this._changed('audio', id); }
  audioAsset(id) { return this.audio.find(a => a.id === id) || null; }
  /** { id: {pcm: Float32Array, rate} } for every sample asset, decoded once */
  audioMap() { const m = {}; for (const a of this.audio) { if (!this._pcm.has(a.id)) this._pcm.set(a.id, pcmFromAsset(a)); m[a.id] = this._pcm.get(a.id); } return m; }

  toJSON() { return { version: 1, assets: clone(this.assets), audio: clone(this.audio), effects: clone(this.effects), sounds: clone(this.sounds), skills: clone(this.skills), cur: { ...this.cur } }; }
  /** replaces the library with `data`; invalid documents are skipped and reported, never fatal */
  load(data) {
    this.reset(); const skipped = []; for (const a of data?.audio || []) if (a?.id && typeof a.pcm16 === 'string' && a.rate > 0) this.audio.push(a); for (const a of data?.assets || []) if (a?.id && typeof a.dataUrl === 'string' && a.dataUrl.startsWith('data:image/')) this.assets.push(a);
    for (const kind of Object.keys(KINDS)) for (const d of data?.[KINDS[kind]] || []) {
      const n = NORM[kind](clone(d)), e = CHECK[kind](n);
      if (e.length) skipped.push(`${kind} "${d.name}": ${e[0]}`); else this.list(kind).push(n);
    }
    for (const k of Object.keys(KINDS)) this.cur[k] = this.get(k, data?.cur?.[k]) ? data.cur[k] : this.list(k)[0]?.id || null;
    this.emit('fxChanged', 'all'); this.emit('fxSelect', 'all'); return skipped;
  }
}
