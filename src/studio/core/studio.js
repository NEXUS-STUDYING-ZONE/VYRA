import * as THREE from 'three/webgpu';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Registry } from '../framework/registry.js';
import { Emitter } from './emitter.js';
import { History } from './history.js';
import {
  AddObjectCommand, RemoveObjectCommand, SetTransformCommand, SetPathCommand, ReparentCommand, MultiCommand,
  snapLocal, applyLocal, disposeTree,
} from './commands.js';
import { createPrimitive } from '../objects/primitives.js';
import { FxLibrary } from '../fx/library.js';
import { createLight, createCamera, createEmpty, createCollection, createGroup } from '../objects/sceneObjects.js';

export const FORMAT = 'vyra-studio';
export const VERSION = 1;

export const DEFAULT_ENV = () => ({ background: '#1d2025', ambient: 0.7, grid: true });
export const DEFAULT_SETTINGS = () => ({ space: 'world', snap: { enabled: false, move: 0.25, rotate: 15, scale: 0.1 } });

/** The document model of the Studio: one scene root, a selection, a command history, project metadata.
    The viewport / outliner / inspector only READ this and change it through methods (which create commands). */
export class Studio extends Emitter {
  constructor() {
    super();
    this.root = new THREE.Group();
    this.root.name = 'Scene';
    this.history = new History(this);
    this.registry = new Registry();                // extension points (workspaces, dock tabs, modifiers, object types…)
    this.workspace = 'layout';
    this.selection = [];
    this.env = DEFAULT_ENV();
    this.settings = DEFAULT_SETTINGS();
    this.tool = 'select';                         // select | move | rotate | scale
    this.mode = 'object';                         // object (edit mode arrives with Phase 3)
    this.project = { id: null, name: 'Untitled', dirty: false, savedAt: 0 };
    this.log = [];
    this.fx = new FxLibrary(this);                // VFX / SFX / Skill documents (saved in the project under `fx`)
  }

  /* ---------- tool + settings ---------- */
  setTool(t) { if (this.tool !== t) { this.tool = t; this.emit('toolChanged'); } }
  setSpace(sp) { this.settings.space = sp; this.emit('settingsChanged'); this.markDirty(); }
  setSnap(patch) { Object.assign(this.settings.snap, patch); this.emit('settingsChanged'); this.markDirty(); }
  setEnv(patch) { Object.assign(this.env, patch); this.emit('envChanged'); this.markDirty(); }

  /* ---------- diagnostics ---------- */
  report(level, msg) {
    const e = { t: Date.now(), level, msg: String(msg) };
    this.log.push(e);
    if (this.log.length > 300) this.log.shift();
    (level === 'error' ? console.error : level === 'warn' ? console.warn : console.info)(`[studio] ${msg}`);
    this.emit('log', e);
  }

  /* ---------- scene queries ---------- */
  contains(obj) { for (let o = obj; o; o = o.parent) if (o === this.root) return true; return false; }
  get active() { return this.selection[this.selection.length - 1] || null; }
  isLocked(o) { for (let p = o; p && p !== this.root; p = p.parent) if (p.userData.locked) return true; return false; }
  isCollection(o) { return !!o.userData.collection; }
  allObjects() { const a = []; this.root.traverse(o => { if (o !== this.root && !o.userData.internal) a.push(o); }); return a; }
  /** selected objects whose ancestors are not also selected (operations act on these) */
  topSelected() { return this.selection.filter(o => !this.selection.some(p => p !== o && isAncestor(p, o))); }

  uniqueName(base, ignore) {
    const used = new Set();
    this.root.traverse(o => { if (o !== ignore && o !== this.root) used.add(o.name); });
    if (!used.has(base)) return base;
    const stem = base.replace(/\.\d{3}$/, '');
    for (let i = 1; i < 10000; i++) { const n = `${stem}.${String(i).padStart(3, '0')}`; if (!used.has(n)) return n; }
    return base;
  }

  stats() {
    let objects = 0, meshes = 0, lights = 0, cameras = 0, vertices = 0, triangles = 0;
    this.root.traverse(o => {
      if (o === this.root || o.userData.internal) return;
      objects++;
      if (o.isLight) lights++;
      if (o.isCamera) cameras++;
      if (o.isMesh && o.geometry) {
        meshes++;
        const g = o.geometry, pos = g.attributes.position;
        if (pos) vertices += pos.count;
        triangles += (g.index ? g.index.count : pos ? pos.count : 0) / 3;
      }
    });
    return { objects, meshes, lights, cameras, vertices, triangles: Math.round(triangles) };
  }

  /* ---------- selection ---------- */
  select(objects, { additive = false, toggle = false } = {}) {
    const list = (Array.isArray(objects) ? objects : objects ? [objects] : []).filter(o => o && this.contains(o) && o !== this.root);
    let next;
    if (toggle) {
      next = [...this.selection];
      for (const o of list) { const i = next.indexOf(o); if (i >= 0) next.splice(i, 1); else next.push(o); }
    } else if (additive) {
      next = [...this.selection.filter(o => !list.includes(o)), ...list];
    } else next = list;
    if (next.length === this.selection.length && next.every((o, i) => o === this.selection[i])) return;
    this.selection = next;
    this.emit('selectionChanged');
  }
  selectAll() { this.select(this.allObjects().filter(o => o.parent === this.root || true).filter(o => !this.isCollection(o))); }
  deselectAll() { this.select([]); }
  invertSelection() {
    const sel = new Set(this.selection);
    this.select(this.allObjects().filter(o => !sel.has(o) && !this.isCollection(o)));
  }
  pruneSelection() {
    const keep = this.selection.filter(o => this.contains(o));
    if (keep.length !== this.selection.length) { this.selection = keep; this.emit('selectionChanged'); }
  }

  /* ---------- command plumbing ---------- */
  execute(cmd) { return this.history.execute(cmd); }
  undo() { return this.history.undo(); }
  redo() { return this.history.redo(); }
  markDirty() {
    if (!this.project.dirty) this.project.dirty = true;
    this.emit('projectChanged');
    this.emit('dirty');
  }

  /* ---------- creation ---------- */
  parentForNew() {
    const a = this.active;
    return a && this.isCollection(a) ? a : this.root;
  }
  addObject(obj, { parent = this.parentForNew(), select = true, label } = {}) {
    obj.name = this.uniqueName(obj.name || 'Object', obj);
    this.execute(new AddObjectCommand(this, obj, parent, -1, label || `Add ${obj.name}`));
    if (select) this.select(obj);
    return obj;
  }
  addPrimitive(id) { return this.addObject(createPrimitive(id)); }
  addEmpty() { return this.addObject(createEmpty()); }
  addCollection() { return this.addObject(createCollection(), { parent: this.root }); }
  addLight(type) { return this.addObject(createLight(type)); }
  addCamera() { return this.addObject(createCamera()); }

  /* ---------- object operations ---------- */
  deleteSelected() {
    const objs = this.topSelected().filter(o => {
      if (this.isLocked(o)) { this.report('warn', `"${o.name}" is locked and was not deleted`); return false; }
      return true;
    });
    if (!objs.length) return false;
    const cmds = objs.map(o => new RemoveObjectCommand(this, o));
    this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, `Delete ${cmds.length} objects`, cmds));
    return true;
  }

  duplicateSelected() {
    const objs = this.topSelected();
    if (!objs.length) return [];
    const copies = [], cmds = [];
    for (const o of objs) {
      const c = cloneDeep(o);
      c.name = this.uniqueName(o.name, null);
      c.traverse(ch => { if (ch !== c && ch.name) ch.name = ch.name; });
      if (!this.isCollection(o)) c.position.x += 0.4;
      c.updateMatrix();
      cmds.push(new AddObjectCommand(this, c, o.parent, -1, `Duplicate ${o.name}`));
      copies.push(c);
    }
    this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, `Duplicate ${cmds.length} objects`, cmds));
    this.select(copies);
    return copies;
  }

  rename(obj, name) {
    name = String(name).trim();
    if (!name || name === obj.name) return;
    this.execute(new SetPathCommand(this, obj, 'name', this.uniqueName(name, obj), `Rename ${obj.name}`));
  }
  setVisible(objs, v) {
    const cmds = objs.filter(o => o.visible !== v).map(o => new SetPathCommand(this, o, 'visible', v, `${v ? 'Show' : 'Hide'} ${o.name}`));
    if (cmds.length) this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, `${v ? 'Show' : 'Hide'} objects`, cmds));
  }
  setLocked(objs, v) {
    const cmds = objs.filter(o => !!o.userData.locked !== v).map(o => new SetPathCommand(this, o, 'userData.locked', v, `${v ? 'Lock' : 'Unlock'} ${o.name}`));
    if (cmds.length) this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, `${v ? 'Lock' : 'Unlock'} objects`, cmds));
  }
  showAll() {
    const hidden = this.allObjects().filter(o => !o.visible);
    this.setVisible(hidden, true);
  }

  /** move `obj` under `parent` keeping its world transform. Returns false for impossible moves (cycles, root). */
  canParent(obj, parent) { return obj !== this.root && parent !== obj && !isAncestor(obj, parent) && this.contains(parent); }
  reparent(objs, parent, index = -1) {
    const cmds = [];
    for (const o of objs) {
      if (!this.canParent(o, parent)) continue;
      if (this.isLocked(o)) { this.report('warn', `"${o.name}" is locked`); continue; }
      cmds.push(new ReparentCommand(this, o, parent, index, parent === this.root ? `Unparent ${o.name}` : `Parent ${o.name} to ${parent.name}`));
    }
    if (cmds.length) this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, `Parent ${cmds.length} objects`, cmds));
    return cmds.length;
  }
  parentToActive() {
    const a = this.active;
    if (!a || this.selection.length < 2) return 0;
    return this.reparent(this.topSelected().filter(o => o !== a), a);
  }
  unparent() { return this.reparent(this.topSelected().filter(o => o.parent !== this.root), this.root); }

  group() {
    const objs = this.topSelected().filter(o => !this.isLocked(o));
    if (!objs.length) return null;
    const g = createGroup();
    g.name = this.uniqueName('Group', g);
    const c = new THREE.Vector3(), v = new THREE.Vector3();
    objs.forEach(o => { o.updateWorldMatrix(true, false); c.add(o.getWorldPosition(v)); });
    c.divideScalar(objs.length);
    const parent = objs[0].parent && this.contains(objs[0].parent) ? objs[0].parent : this.root;
    parent.updateWorldMatrix(true, false);
    g.position.copy(parent.worldToLocal(c.clone()));
    g.updateMatrix();
    const cmds = [new AddObjectCommand(this, g, parent, -1, 'Add Group'), ...objs.map(o => new ReparentCommand(this, o, g, -1, `Group ${o.name}`))];
    this.execute(new MultiCommand(this, `Group ${objs.length} objects`, cmds));
    this.select(g);
    return g;
  }
  ungroup() {
    const groups = this.topSelected().filter(o => o.children.length && (o.userData.group || o.userData.collection || o.userData.empty));
    if (!groups.length) return false;
    const cmds = [];
    for (const g of groups) {
      for (const ch of [...g.children]) cmds.push(new ReparentCommand(this, ch, g.parent, -1, `Ungroup ${ch.name}`));
      cmds.push(new RemoveObjectCommand(this, g, `Remove ${g.name}`));
    }
    this.execute(new MultiCommand(this, 'Ungroup', cmds));
    return true;
  }

  setTransform(obj, newT, merge = true, name = 'Transform') {
    if (this.isLocked(obj)) return;
    this.execute(new SetTransformCommand(this, obj, snapLocal(obj), newT, name, merge));
  }
  resetTransform(objs = this.topSelected()) {
    const cmds = objs.filter(o => !this.isLocked(o)).map(o =>
      new SetTransformCommand(this, o, snapLocal(o), { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1) }, `Reset ${o.name}`, false));
    if (cmds.length) this.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this, 'Reset transforms', cmds));
  }
  setProp(target, path, value, name, merge = true) {
    this.execute(new SetPathCommand(this, target, path, value, name || `Set ${path}`, merge));
  }

  /* ---------- project (de)serialisation ---------- */
  serialize() {
    const animations = [];
    this.root.traverse(o => {
      if (o.animations && o.animations.length) animations.push({ owner: o.uuid, clips: o.animations.map(c => THREE.AnimationClip.toJSON(c)) });
    });
    return {
      format: FORMAT, version: VERSION,
      name: this.project.name, savedAt: Date.now(),
      env: { ...this.env }, settings: JSON.parse(JSON.stringify(this.settings)),
      scene: this.root.toJSON(), animations, fx: this.fx.toJSON(),
    };
  }

  /** replace the whole document. Throws (leaving the current document untouched) if `data` is not a valid project. */
  async load(data, meta = {}) {
    if (!data || data.format !== FORMAT || typeof data.version !== 'number' || !data.scene) throw new Error('Not a VYRA Studio project file');
    if (data.version > VERSION) throw new Error(`Project was saved by a newer Studio (v${data.version}); this build reads v${VERSION}`);
    const loaded = await new THREE.ObjectLoader().parseAsync(data.scene);   // may throw -> nothing changed yet
    for (const a of data.animations || []) {
      const owner = loaded.getObjectByProperty('uuid', a.owner) || (loaded.uuid === a.owner ? loaded : null);
      if (owner) owner.animations = a.clips.map(c => THREE.AnimationClip.parse(c));
    }
    // commit
    const old = this.root;
    this.history.clear();
    this.selection = [];
    for (const c of [...old.children]) old.remove(c);
    disposeTree(old, null);
    for (const c of [...loaded.children]) this.root.add(c);
    this.root.animations = loaded.animations || [];
    this.env = { ...DEFAULT_ENV(), ...(data.env || {}) };
    this.settings = { ...DEFAULT_SETTINGS(), ...(data.settings || {}), snap: { ...DEFAULT_SETTINGS().snap, ...(data.settings?.snap || {}) } };
    this.project = { id: meta.id ?? null, name: meta.name ?? data.name ?? 'Untitled', dirty: !!meta.dirty, savedAt: meta.savedAt ?? data.savedAt ?? 0 };
    this.root.updateMatrixWorld(true);
    const skipped = this.fx.load(data.fx);
    if (skipped.length) this.report('warn', `Skipped ${skipped.length} invalid FX document(s): ${skipped[0]}`);
    this.emit('selectionChanged'); this.emit('sceneReset'); this.emit('sceneChanged'); this.emit('historyChanged'); this.emit('projectChanged'); this.emit('envChanged');
  }
}

export function isAncestor(a, b) { for (let o = b.parent; o; o = o.parent) if (o === a) return true; return false; }

/** deep copy with independent geometry + materials (textures stay shared), skinned meshes keep a working skeleton */
export function cloneDeep(o) {
  let skinned = false;
  o.traverse(c => { if (c.isSkinnedMesh) skinned = true; });
  const c = skinned ? SkeletonUtils.clone(o) : o.clone(true);
  const src = [], dst = [];
  o.traverse(x => src.push(x)); c.traverse(x => dst.push(x));
  c.traverse(m => {
    if (!m.isMesh) return;
    if (!m.isSkinnedMesh && m.geometry) m.geometry = m.geometry.clone();
    m.material = Array.isArray(m.material) ? m.material.map(x => x.clone()) : m.material?.clone();
  });
  src.forEach((s, i) => { if (dst[i] && s.animations?.length) dst[i].animations = s.animations.map(a => a.clone()); });
  c.traverse(l => {                                   // Light.copy() clones its target OUT of the graph: point it back at the cloned child
    if (!l.isLight || !l.target) return;
    const child = l.children.find(x => x.userData.internal);
    if (child) l.target = child;
  });
  return c;
}
