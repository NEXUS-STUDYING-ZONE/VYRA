/* Scripting API of the Studio. ONE entry point, JSON in / JSON out: api.call(method, args).
   Python (Pyodide) and JavaScript (window.VYRA_API) use exactly the same methods, so a script written once works in both.
   Every change goes through studio.history (undoable) and the same validators as the UI. */
import * as THREE from 'three/webgpu';
import { FX_PRESETS, defaultEffect, defaultEmitter, EMITTER_TEMPLATES } from '../fx/fxdoc.js';
import { SFX_PRESETS, defaultSfx, defaultLayer, validateSfx } from '../fx/sfx.js';
import { SKILL_PRESETS, defaultSkill, defaultTrack, defaultClip, TRACK_TYPES, validateSkill } from '../fx/skill.js';
import { validateEffect } from '../fx/fxdoc.js';
import { getPath, setPath, mergePatch } from './paths.js';
import { PRIMITIVES } from '../objects/primitives.js';
import { LIGHT_TYPES } from '../objects/sceneObjects.js';
import { playSfx } from '../fx/runtime.js';
import { snapLocal } from '../core/commands.js';

const PRESETS = { effect: FX_PRESETS, sound: SFX_PRESETS, skill: SKILL_PRESETS };
const VALID = { effect: validateEffect, sound: validateSfx, skill: validateSkill };
const clone = o => JSON.parse(JSON.stringify(o));
const D2R = Math.PI / 180;

export const DOCS = {
  help: 'help() -> {method: description}',
  state: 'state() -> workspace, counts, current effect/sound/skill, scene objects, history size',
  presets: 'presets() -> {effect:[..], sound:[..], skill:[..]}',
  list: 'list(kind) -> names. kind = effect | sound | skill',
  get: 'get(kind, name) -> the full JSON document',
  add: 'add(kind, preset_or_doc) -> name. A preset name ("Fire"), a full document dict, or "empty" for a blank document to build yourself',
  set: 'set(kind, name, path, value) -> ok. path like "emitters.Flames.rate" / "layers.0.env.a" / "tracks.VFX.clips.0.t"',
  read: 'read(kind, name, path) -> value at path',
  patch: 'patch(kind, name, {..}) -> ok. Deep merge; for lists use {"emitters": {"Flames": {"rate": 80}}}',
  remove: 'remove(kind, name)', select: 'select(kind, name)', duplicate: 'duplicate(kind, name) -> new name',
  add_emitter: 'add_emitter(effect, {..fields}, template=None) -> emitter name; template is one of emitter_templates() (e.g. "Dust ring (expanding)"), fields override it',
  emitter_templates: 'emitter_templates() -> {name: description}', add_layer: 'add_layer(sound, {..fields}) -> layer index',
  add_track: 'add_track(skill, type, name=None) -> track name; type = vfx|sfx|anim|shake|flash|event',
  add_clip: 'add_clip(skill, track, {t, dur, ref, params}) -> ok. track = name or type',
  validate: 'validate(kind, name) -> list of problems ([] = ok)',
  play: 'play(kind, name): effect = preview, sound = play audio, skill = play on the timeline',
  stop: 'stop(): stop skill playback / audio',
  workspace: 'workspace(name) -> switches tab: layout | vfx | sfx | skill',
  scene_list: 'scene_list() -> [{name,type,position,rotation,scale}]',
  scene_add: 'scene_add(type, {name,position,rotation,scale,color}) -> name. type = cube, uvsphere, ... or light:point / camera / empty',
  scene_set: 'scene_set(name, {name,position,rotation(deg),scale,color,visible})',
  scene_remove: 'scene_remove(name)', scene_select: 'scene_select(name or [names])',
  undo: 'undo()', redo: 'redo()', save: 'save() -> saves the project', log: 'log(message, level="info")',
};

export class StudioApi {
  constructor({ studio, shell }) { this.s = studio; this.shell = shell; this.lib = studio.fx; }
  get ws() { return this.shell.workspaces; }

  call(method, args = {}) {
    const fn = this['m_' + method];
    if (!fn) throw new Error(`unknown method "${method}". Try help()`);
    return fn.call(this, args || {});
  }
  doc(kind, name) {
    if (!PRESETS[kind]) throw new Error(`kind must be effect | sound | skill (got "${kind}")`);
    const d = this.lib.list(kind).find(x => x.name === name || x.id === name);
    if (!d) throw new Error(`no ${kind} named "${name}" (have: ${this.lib.list(kind).map(x => x.name).join(', ') || 'none'})`);
    return d;
  }
  obj(name) {
    const o = this.s.allObjects().find(x => x.name === name || x.uuid === name);
    if (!o) throw new Error(`no scene object named "${name}" (have: ${this.s.allObjects().map(x => x.name).slice(0, 20).join(', ') || 'none'})`);
    return o;
  }
  _edit(kind, name, label, fn) {
    const d = this.doc(kind, name); this.lib.edit(kind, d.id, label, fn);
    const e = VALID[kind](this.lib.get(kind, d.id)); if (e.length) this.s.report('warn', `${kind} "${d.name}" is now invalid: ${e[0]}`);
    return this.lib.get(kind, d.id);
  }

  m_help() { return DOCS; }
  m_state() {
    const l = this.lib, c = k => l.current(k)?.name ?? null;
    return { workspace: this.ws.ws, effects: l.effects.length, sounds: l.sounds.length, skills: l.skills.length, current: { effect: c('effect'), sound: c('sound'), skill: c('skill') },
      scene: this.s.allObjects().map(o => o.name), selection: this.s.selection.map(o => o.name), undo: this.s.history.undos.length, redo: this.s.history.redos.length, project: this.s.project.name, dirty: this.s.project.dirty };
  }
  m_emitter_templates() { return Object.fromEntries(Object.entries(EMITTER_TEMPLATES).map(([k, t]) => [k, t.desc])); }
  m_presets() { return Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, Object.keys(v)])); }
  m_list({ kind }) { if (!PRESETS[kind]) throw new Error('kind must be effect | sound | skill'); return this.lib.list(kind).map(d => d.name); }
  m_get({ kind, name }) { return clone(this.doc(kind, name)); }
  m_add({ kind, doc }) {
    if (!PRESETS[kind]) throw new Error('kind must be effect | sound | skill');
    if (doc == null || doc === '' || /^(empty|blank|new)$/i.test(doc)) doc = { effect: defaultEffect, sound: defaultSfx, skill: defaultSkill }[kind]();   // empty document, build everything yourself
    const d = typeof doc === 'string' ? (PRESETS[kind][doc] ? PRESETS[kind][doc]() : (() => { throw new Error(`no ${kind} preset "${doc}" (have: ${Object.keys(PRESETS[kind]).join(', ')})`); })()) : doc;
    return this.lib.add(kind, d, 'Script add').name;
  }
  m_set({ kind, name, path, value }) { this._edit(kind, name, `Script set ${path}`, d => setPath(d, path, value)); return true; }
  m_read({ kind, name, path }) { return clone(getPath(this.doc(kind, name), path)); }
  m_patch({ kind, name, patch }) { this._edit(kind, name, 'Script patch', d => mergePatch(d, patch)); return true; }
  m_remove({ kind, name }) { this.lib.remove(kind, this.doc(kind, name).id); return true; }
  m_select({ kind, name }) { this.lib.select(kind, this.doc(kind, name).id); return true; }
  m_duplicate({ kind, name }) { return this.lib.duplicate(kind, this.doc(kind, name).id).name; }
  m_add_emitter({ effect, fields, template }) {
    let em; if (template) { const t = EMITTER_TEMPLATES[template]; if (!t) throw new Error(`unknown emitter template '${template}'. Available: ${Object.keys(EMITTER_TEMPLATES).join(', ')}`); em = t.make(); if (fields) mergePatch(em, fields); } else em = defaultEmitter({ ...(fields || {}) }); if (!fields?.name) em.name = 'Emitter ' + (this.doc('effect', effect).emitters.length + 1); this._edit('effect', effect, 'Script add emitter', d => d.emitters.push(em)); return em.name; }
  m_add_layer({ sound, fields }) { let i = 0; this._edit('sound', sound, 'Script add layer', d => { d.layers.push(defaultLayer({ seed: d.layers.length + 1, ...(fields || {}) })); i = d.layers.length - 1; }); return i; }
  m_add_track({ skill, type, name }) { if (!TRACK_TYPES.includes(type)) throw new Error(`track type must be one of ${TRACK_TYPES.join(', ')}`); const t = defaultTrack(type, { name: name || type.toUpperCase() }); this._edit('skill', skill, 'Script add track', d => d.tracks.push(t)); return t.name; }
  m_add_clip({ skill, track, clip }) {
    this._edit('skill', skill, 'Script add clip', d => {
      const t = d.tracks.find(x => x.name === track || x.id === track) || d.tracks.find(x => x.type === track); if (!t) throw new Error(`no track "${track}" (have: ${d.tracks.map(x => x.name).join(', ')})`);
      const c = defaultClip(t.type, clip || {}); c.params = { ...defaultClip(t.type).params, ...(clip?.params || {}) }; t.clips.push(c);
      if (c.t + c.dur > d.duration) d.duration = Math.ceil((c.t + c.dur) * 10) / 10;
    }); return true;
  }
  m_validate({ kind, name }) { return VALID[kind](this.doc(kind, name)); }
  m_play({ kind, name }) {
    const d = this.doc(kind, name);
    if (kind === 'effect') { this.lib.select('effect', d.id); this.ws.set('vfx'); this.ws.rt.restart(); }
    else if (kind === 'sound') playSfx(d);
    else { this.lib.select('skill', d.id); this.ws.set('skill'); const p = this.ws.panels.skill; p.stop(); p.play(); }
    return true;
  }
  m_stop() { this.ws.panels.skill.stop(); this.ws.panels.sfx.stop(); return true; }
  m_workspace({ name }) { if (!this.ws.defs.some(d => d[0] === name)) throw new Error(`workspace must be one of ${this.ws.defs.map(d => d[0]).join(', ')}`); this.ws.set(name); return true; }

  m_scene_list() { return this.s.allObjects().map(o => ({ name: o.name, type: o.userData.collection ? 'collection' : o.type, position: o.position.toArray().map(r3), rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map(x => r3(x / D2R)), scale: o.scale.toArray().map(r3) })); }
  m_scene_add({ type, fields }) {
    let o;
    if (type.startsWith('light:')) { if (!LIGHT_TYPES.some(l => l.id === type.slice(6))) throw new Error(`light types: ${LIGHT_TYPES.map(l => l.id).join(', ')}`); o = this.s.addLight(type.slice(6)); }
    else if (type === 'camera') o = this.s.addCamera(); else if (type === 'empty') o = this.s.addEmpty();
    else { if (!PRIMITIVES.some(p => p.id === type)) throw new Error(`primitive types: ${PRIMITIVES.map(p => p.id).join(', ')}, light:<type>, camera, empty`); o = this.s.addPrimitive(type); }
    if (fields && Object.keys(fields).length) this._setObj(o, fields); return o.name;
  }
  _setObj(o, f) {
    const s = this.s, old = snapLocal(o), nw = snapLocal(o);
    if (f.position) nw.p.fromArray(f.position); if (f.rotation) nw.q.setFromEuler(new THREE.Euler(f.rotation[0] * D2R, f.rotation[1] * D2R, f.rotation[2] * D2R)); if (f.scale) nw.s.fromArray(f.scale.length === 3 ? f.scale : [f.scale[0], f.scale[0], f.scale[0]]);
    if (f.position || f.rotation || f.scale) s.setTransform(o, nw, false, 'Script transform');
    if (f.color != null && o.material?.color) s.setProp(o.material, 'color', new THREE.Color(f.color), 'Script colour', false);
    if (f.visible != null) s.setVisible([o], !!f.visible);
    if (f.name && f.name !== o.name) s.rename(o, f.name);
  }
  m_scene_set({ name, fields }) { this._setObj(this.obj(name), fields || {}); return true; }
  m_scene_remove({ name }) { this.s.select([this.obj(name)]); this.s.deleteSelected(); return true; }
  m_scene_select({ name }) { this.s.select((Array.isArray(name) ? name : [name]).map(n => this.obj(n))); return true; }
  m_undo() { return this.s.undo(); } m_redo() { return this.s.redo(); }
  m_save() { this.shell.save(); return true; }
  m_log({ message, level }) { this.s.report(level || 'info', message); return true; }
}
const r3 = x => Math.round(x * 1000) / 1000;
