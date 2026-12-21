import * as THREE from 'three/webgpu';
import { TEMPLATES } from '../objects/sceneObjects.js';
import { createPrimitive } from '../objects/primitives.js';
import { DEFAULT_ENV, DEFAULT_SETTINGS } from '../core/studio.js';
import { disposeTree } from '../core/commands.js';
import * as db from './persist.js';

/** Save / open / new / autosave / recovery on top of Studio + persist.js */
export class ProjectManager {
  constructor(studio, { autosaveMs = 2500 } = {}) {
    this.studio = studio;
    this.autosaveMs = autosaveMs;
    this._timer = 0;
    studio.on('dirty', () => this._schedule());
  }

  _schedule() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.autosave(), this.autosaveMs);
  }
  async autosave() {
    const s = this.studio;
    if (!s.project.dirty) return;
    try { await db.saveAutosave(s.project.id, s.project.name, s.serialize(), s.project.savedAt); s.emit('autosaved', Date.now()); }
    catch (e) { s.report('warn', `Autosave failed: ${e.message}`); }
  }

  async newProject(templateId = 'empty') {
    const s = this.studio;
    const tpl = TEMPLATES[templateId];
    if (!tpl) throw new Error(`Unknown template: ${templateId}`);
    clearTimeout(this._timer);
    await db.clearAutosave().catch(() => {});
    const make = id => createPrimitive(id);
    const objs = tpl.build(make);
    const old = [...s.root.children];
    s.history.clear();
    s.selection = [];
    for (const c of old) { s.root.remove(c); disposeTree(c, null); }
    s.root.animations = [];
    s.fx.reset();
    objs.forEach(o => { o.name = s.uniqueName(o.name, o); s.root.add(o); });
    s.env = DEFAULT_ENV(); s.settings = DEFAULT_SETTINGS();
    s.project = { id: null, name: 'Untitled', dirty: false, savedAt: 0 };
    s.root.updateMatrixWorld(true);
    ['selectionChanged', 'sceneReset', 'sceneChanged', 'historyChanged', 'projectChanged', 'envChanged'].forEach(e => s.emit(e));
    s.fx.emit('fxChanged', 'all'); s.fx.emit('fxSelect', 'all');
    s.report('info', `New project: ${tpl.label}`);
  }

  /** Save to the current slot (a new slot is created for an unsaved project). Resolves with the stored record info. */
  async save(name) {
    const s = this.studio;
    if (name) s.project.name = name;
    const id = s.project.id || db.newId();
    const data = s.serialize();
    const rec = await db.saveProject(id, s.project.name, data);   // throws before touching state if the write fails
    s.project.id = id; s.project.dirty = false; s.project.savedAt = rec.updatedAt;
    await db.clearAutosave().catch(() => {});
    s.emit('projectChanged');
    s.report('info', `Saved "${s.project.name}" (${(rec.size / 1024).toFixed(0)} KB)`);
    return rec;
  }

  async open(id) {
    const rec = await db.loadProject(id);
    await this.studio.load(rec.data, { id: rec.id, name: rec.name, savedAt: rec.updatedAt, dirty: false });
    await db.clearAutosave().catch(() => {});
    this.studio.report('info', `Opened "${rec.name}"`);
  }

  /** returns the recoverable autosave record, or null when there is nothing newer than the stored project */
  async findRecovery() {
    const a = await db.loadAutosave();
    if (!a) return null;
    if (a.id) {
      const list = await db.listProjects().catch(() => []);
      const p = list.find(x => x.id === a.id);
      if (p && p.updatedAt >= a.savedAt) return null;
    }
    return a;
  }
  async recover(rec) {
    await this.studio.load(rec.data, { id: rec.id, name: rec.name, savedAt: rec.baseSavedAt, dirty: true });
    this.studio.report('info', `Recovered unsaved work from ${new Date(rec.savedAt).toLocaleString()}`);
    this.studio.markDirty();
  }
  discardRecovery() { return db.clearAutosave().catch(() => {}); }

  list() { return db.listProjects(); }
  remove(id) { return db.deleteProject(id); }
}
