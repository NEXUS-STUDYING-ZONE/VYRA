import * as THREE from 'three/webgpu';
import { Command, MultiCommand } from './history.js';

export { MultiCommand };

/* ---------- helpers ---------- */
export const snapLocal = o => ({ p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
export function applyLocal(o, t) {
  o.position.copy(t.p); o.quaternion.copy(t.q); o.scale.copy(t.s);
  o.updateMatrix(); o.updateMatrixWorld(true);
}
export const sameLocal = (a, b, e = 1e-9) =>
  a.p.distanceToSquared(b.p) < e && a.s.distanceToSquared(b.s) < e && Math.abs(a.q.dot(b.q)) > 1 - e;

/** insert `obj` under `parent` at `index` (-1 = append), detaching it from its previous parent first */
export function insertAt(parent, obj, index = -1) {
  if (obj.parent) obj.parent.remove(obj);
  parent.add(obj);
  if (index >= 0 && index < parent.children.length - 1) {
    parent.children.pop();
    parent.children.splice(index, 0, obj);
  }
}

const mats = o => (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []);
function eachTexture(m, fn) { for (const k in m) { const v = m[k]; if (v && v.isTexture) fn(v); } }

/** free GPU resources of a subtree that left the scene. Textures that another live object still uses are kept. */
export function disposeTree(root, studio) {
  const live = new Set();
  studio?.root.traverse(o => { for (const m of mats(o)) eachTexture(m, t => live.add(t)); });
  root.traverse(o => {
    o.geometry?.dispose?.();
    o.skeleton?.dispose?.();
    for (const m of mats(o)) { eachTexture(m, t => { if (!live.has(t)) t.dispose(); }); m.dispose(); }
  });
}

/* ---------- commands ---------- */
export class AddObjectCommand extends Command {
  constructor(studio, object, parent = studio.root, index = -1, name = `Add ${object.name || 'object'}`) {
    super(studio);
    this.type = 'AddObject'; this.name = name;
    this.object = object; this.parent = parent; this.index = index;
  }
  execute() { insertAt(this.parent, this.object, this.index); }
  undo() { this.object.parent?.remove(this.object); }
  dispose() { if (!this.studio.contains(this.object)) disposeTree(this.object, this.studio); }
}

export class RemoveObjectCommand extends Command {
  constructor(studio, object, name = `Delete ${object.name || 'object'}`) {
    super(studio);
    this.type = 'RemoveObject'; this.name = name;
    this.object = object; this.parent = object.parent; this.index = -1;
  }
  execute() {
    this.parent = this.object.parent;                       // recorded at execute time so multi-delete undoes in the right order
    this.index = this.parent ? this.parent.children.indexOf(this.object) : -1;
    this.parent?.remove(this.object);
  }
  undo() { insertAt(this.parent, this.object, this.index); }
  dispose() { if (!this.studio.contains(this.object)) disposeTree(this.object, this.studio); }
}

export class SetTransformCommand extends Command {
  /** oldT / newT are snapshots from snapLocal(); merge=false for gizmo drags (one drag = one step regardless of timing) */
  constructor(studio, object, oldT, newT = snapLocal(object), name = 'Transform', merge = true) {
    super(studio);
    this.type = 'SetTransform'; this.name = name;
    this.object = object; this.oldT = oldT; this.newT = newT;
    this.updatable = merge; this.key = object.uuid;
  }
  execute() { applyLocal(this.object, this.newT); }
  undo() { applyLocal(this.object, this.oldT); }
  update(c) { this.newT = c.newT; }
}

/** generic property setter. `path` may be nested ("userData.locked"). */
export class SetPathCommand extends Command {
  constructor(studio, target, path, value, name = `Set ${path}`, merge = false) {
    super(studio);
    this.type = 'SetPath'; this.name = name;
    this.target = target; this.path = path.split('.'); this.newV = value;
    this.oldV = this._get();
    this.updatable = merge; this.key = `${target.uuid || target.id || ''}:${path}`;
  }
  _get() { let o = this.target; for (const k of this.path) o = o?.[k]; return o; }
  _set(v) { let o = this.target; for (let i = 0; i < this.path.length - 1; i++) o = o[this.path[i]]; o[this.path[this.path.length - 1]] = v; }
  execute() { this._set(this.newV); this._touch(); }
  undo() { this._set(this.oldV); this._touch(); }
  update(c) { this.newV = c.newV; }
  _touch() { if (this.target.isMaterial) this.target.needsUpdate = true; }
}

/** colour attribute of an object/material/light (stored as a sRGB hex so history never holds shared Color instances) */
export class SetColorCommand extends Command {
  constructor(studio, target, attr, hex, name = `Set ${attr}`, merge = true) {
    super(studio);
    this.type = 'SetColor'; this.name = name;
    this.target = target; this.attr = attr; this.newHex = hex;
    this.oldHex = target[attr].getHex(THREE.SRGBColorSpace);
    this.updatable = merge; this.key = `${target.uuid}:${attr}`;
  }
  execute() { this.target[this.attr].setHex(this.newHex, THREE.SRGBColorSpace); }
  undo() { this.target[this.attr].setHex(this.oldHex, THREE.SRGBColorSpace); }
  update(c) { this.newHex = c.newHex; }
}

export class ReparentCommand extends Command {
  /** keeps the object's WORLD transform (like Blender's "Keep Transform" parenting) */
  constructor(studio, object, newParent, newIndex = -1, name = `Parent ${object.name || 'object'}`) {
    super(studio);
    this.type = 'Reparent'; this.name = name;
    this.object = object; this.newParent = newParent; this.newIndex = newIndex;
    this.oldParent = object.parent; this.oldIndex = -1; this.oldT = null;
  }
  execute() {
    const o = this.object;
    this.oldParent = o.parent;
    this.oldIndex = this.oldParent ? this.oldParent.children.indexOf(o) : -1;
    this.oldT = snapLocal(o);
    o.updateWorldMatrix(true, false);
    const world = o.matrixWorld.clone();
    this.newParent.updateWorldMatrix(true, false);
    const local = new THREE.Matrix4().copy(this.newParent.matrixWorld).invert().multiply(world);
    insertAt(this.newParent, o, this.newIndex);
    local.decompose(o.position, o.quaternion, o.scale);
    o.updateMatrix(); o.updateMatrixWorld(true);
  }
  undo() {
    insertAt(this.oldParent, this.object, this.oldIndex);
    applyLocal(this.object, this.oldT);
  }
}
