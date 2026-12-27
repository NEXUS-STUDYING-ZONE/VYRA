import * as THREE from 'three/webgpu';
import { Command } from '../core/history.js';
import { MeshSelection, selectedVerts, selectAll, invert, growSelection, shrinkSelection, selectLinked, edgeLoop } from '../mesh/selection.js';
import { edgeRing, pivotOf, proportionalWeights } from '../mesh/ops.js';
import { ekeyVerts, ekey, sub, dot, norm, cross } from '../mesh/vec.js';
import { getBase, setBase, rebuild, isEditable } from './meshObject.js';
import { evaluateStack } from '../mesh/modifiers.js';
import { OPS, defaultParams } from './opsTable.js';

const COARSE = () => matchMedia('(pointer: coarse)').matches;
const snapSel = s => ({ mode: s.mode, verts: [...s.verts], edges: [...s.edges], faces: [...s.faces], active: s.active });
function applySel(m, snap) {
  const s = new MeshSelection(snap.mode);
  for (const v of snap.verts) if (m.verts.has(v)) s.verts.add(v);
  for (const f of snap.faces) if (m.faces.has(f)) s.faces.add(f);
  const E = m.edges(); for (const k of snap.edges) if (E.has(k)) s.edges.add(k);
  s.active = snap.active; return s;
}

export class MeshEditCommand extends Command {
  constructor(ctl, obj, before, beforeSel, after, afterSel, name) {
    super(ctl.studio); this.type = 'MeshEdit'; this.name = name; this.ctl = ctl; this.obj = obj;
    this.before = before; this.beforeSel = beforeSel; this.after = after; this.afterSel = afterSel;
  }
  execute() { this.ctl.restore(this.obj, this.after, this.afterSel); }
  undo() { this.ctl.restore(this.obj, this.before, this.beforeSel); }
}
export class ModifiersCommand extends Command {
  constructor(ctl, obj, before, after, name) { super(ctl.studio); this.type = 'Modifiers'; this.name = name; this.ctl = ctl; this.obj = obj; this.before = before; this.after = after; }
  execute() { this.ctl.setModifiers(this.obj, this.after); }
  undo() { this.ctl.setModifiers(this.obj, this.before); }
}

export class MeshEditMode {
  constructor(studio, viewport) {
    this.studio = studio; this.vp = viewport;
    this.obj = null; this.mesh = null; this.sel = new MeshSelection('vert');
    this.subtool = null;                                  // null | 'box' | 'loopcut' | 'knife'
    this.xray = false; this.extend = false;
    this.prop = { enabled: false, radius: 0.5, falloff: 'smooth', connected: false };
    this.last = null; this.params = {};                   // last operator + its parameters (redo panel)
    this.ownsGizmo = true;
    this.pivot = new THREE.Object3D(); this.drag = null; this.gesture = null; this.hover = null; this.P = new Map(); this.front = new Map();
    this.cv = document.createElement('canvas');
    Object.assign(this.cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: 4, display: 'none' });
    this.cv.setAttribute('aria-hidden', 'true'); this.cv.dataset.role = 'edit-overlay';
    viewport.host.append(this.cv); this.ctx = this.cv.getContext('2d');
    viewport.afterRender.push(() => this.draw());
    viewport.onControls.push(() => this.bindControls());
    this.bindControls(); this._keys = e => this.onKey(e); addEventListener('keydown', this._keys, true);
    this._hover = e => this.onHover(e); viewport.host.addEventListener('pointermove', this._hover);
    studio.on('selectionChanged', () => { if (this.obj && studio.active !== this.obj) this.exit(); });
    studio.on('sceneReset', () => this.exit());
    studio.on('toolChanged', () => { if (this.obj) { if (['move', 'rotate', 'scale', 'select'].includes(studio.tool)) this.subtool = null; this.vp.syncGizmo(); this.studio.emit('meshEdit'); } });
  }
  get active() { return !!this.obj; }

  /* ---------------- enter / exit ---------------- */
  enter(obj = this.studio.active) {
    if (this.obj) return true;
    if (!isEditable(obj)) { this.studio.report('warn', obj?.isSkinnedMesh ? 'Skinned meshes cannot be edited yet (it would break the skin weights).' : 'Select a mesh object to edit.'); return false; }
    this.obj = obj; this.mesh = getBase(obj); this.sel = new MeshSelection('vert'); this.subtool = null;
    this.vp.scene.add(this.pivot); this.studio.mode = 'edit'; this.vp.modeHandler = this; this.cv.style.display = 'block';
    if (['select'].includes(this.studio.tool)) this.studio.setTool('move');
    this.vp.syncGizmo(); this.vp.invalidate(); this.studio.emit('modeChanged'); this.studio.emit('meshEdit');
    return true;
  }
  exit() {
    if (!this.obj) return;
    this.obj = null; this.mesh = null; this.drag = null; this.subtool = null;
    this.studio.mode = 'object'; this.vp.modeHandler = null; this.cv.style.display = 'none';
    this.vp.tc.detach(); this.vp.scene.remove(this.pivot); this.vp.syncGizmo(); this.vp.invalidate(); this.studio.emit('modeChanged'); this.studio.emit('meshEdit');
  }
  toggle() { this.obj ? this.exit() : this.enter(); }
  setSubtool(t) { this.subtool = this.subtool === t ? null : t; this.gesture = null; this.hover = null; this.vp.syncGizmo(); this.vp.invalidate(); this.studio.emit('meshEdit'); }
  setSelectMode(mode) { if (!this.obj) return; this.sel.convert(this.mesh, mode); this.afterChange(); }

  /* ---------------- history integration ---------------- */
  restore(obj, mesh, selSnap) {
    const m = mesh.clone(); setBase(obj, m); rebuild(obj);
    if (this.obj === obj) { this.mesh = m; this.sel = applySel(m, selSnap); this.afterChange(); }
    else this.vp.invalidate();
  }
  setModifiers(obj, list) {
    getBase(obj); obj.userData.vyraModifiers = JSON.parse(JSON.stringify(list)); rebuild(obj);
    this.vp.invalidate(); this.studio.emit('meshEdit'); this.studio.emit('sceneChanged');
  }
  /* bake modifier i (and the ones above it) into the cage: undoable */
  applyModifier(obj, i) {
    const mods = obj.userData.vyraModifiers || [], upto = mods.slice(0, i + 1), rest = mods.slice(i + 1);
    const before = getBase(obj).clone(), mBefore = JSON.parse(JSON.stringify(mods)), result = evaluateStack(getBase(obj), upto);
    const after = result.clone(), self = this;
    const cmd = new (class extends Command { constructor() { super(self.studio); this.type = 'ApplyModifier'; this.name = 'Apply modifier'; }
      execute() { setBase(obj, after.clone()); obj.userData.vyraModifiers = JSON.parse(JSON.stringify(rest)); rebuild(obj); self.afterApply(obj); }
      undo() { setBase(obj, before.clone()); obj.userData.vyraModifiers = JSON.parse(JSON.stringify(mBefore)); rebuild(obj); self.afterApply(obj); } })();
    this.studio.execute(cmd);
  }
  afterApply(obj) { if (this.obj === obj) { this.mesh = getBase(obj); this.sel = new MeshSelection(this.sel.mode); this.afterChange(); } else { this.vp.invalidate(); this.studio.emit('meshEdit'); } }
  commit(name, before, beforeSel, after, afterSel) {
    const cmd = new MeshEditCommand(this, this.obj, before, beforeSel, after, afterSel, name); this.studio.execute(cmd); return cmd;
  }
  afterChange() {
    this.vp.syncGizmo(); this.vp.invalidate(); this.studio.emit('meshEdit');
  }

  /* ---------------- operators ---------------- */
  run(name, over = {}, { remember = true } = {}) {
    const def = OPS[name]; if (!this.obj || !def) return { error: 'Not in edit mode.' };
    const params = { ...defaultParams(name), ...(remember && this.last?.name === name ? this.params : {}), ...over };
    const before = this.mesh.clone(), beforeSel = snapSel(this.sel), work = before.clone();
    const sel = applySel(work, beforeSel), res = def.run(work, sel, params);
    if (res.error) { this.studio.report('warn', res.error); this.studio.emit('meshEdit'); return res; }
    work.dirty();
    const ns = res.select ? this.selectionAfter(work, sel, res.select) : sel;
    const cmd = this.commit(def.label, before, beforeSel, work, snapSel(ns));
    if (res.tool && !['move', 'rotate', 'scale'].includes(this.studio.tool)) this.studio.setTool(res.tool);
    if (res.msg) this.studio.report('info', res.msg);
    this.last = { name, redoable: def.params.length > 0 }; this.params = params; this.lastCmd = cmd;
    this.studio.emit('meshEdit'); return { ok: true };
  }
  /* Adjust Last Operation: undo the previous step and run it again with new parameters */
  redoLast(over) {
    if (!this.last || this.studio.history.undos[this.studio.history.undos.length - 1] !== this.lastCmd) return;
    const name = this.last.name, p = { ...this.params, ...over }; this.studio.history.undo(); this.params = p; this.last = { name, redoable: true };
    this.run(name, p);
  }
  selectionAfter(m, old, s) {
    const n = new MeshSelection(s.mode ?? old.mode);
    if (s.keep) { n.mode = old.mode; n.verts = old.verts; n.edges = old.edges; n.faces = old.faces; }
    else if (s.verts) s.verts.forEach(v => n.verts.add(v)); if (s.edges) s.edges.forEach(k => n.edges.add(k)); if (s.faces) s.faces.forEach(f => n.faces.add(f));
    const E = m.edges(); for (const v of [...n.verts]) if (!m.verts.has(v)) n.verts.delete(v); for (const f of [...n.faces]) if (!m.faces.has(f)) n.faces.delete(f); for (const k of [...n.edges]) if (!E.has(k)) n.edges.delete(k);
    return n;
  }
  selOp(fn, label) {                       // selection changes are not undoable steps (like Blender's default select ops)
    if (!this.obj) return; fn(this.mesh, this.sel); this.afterChange();
  }
  selectAll() { this.selOp((m, s) => selectAll(m, s)); } selectNone() { this.selOp((m, s) => s.clear()); }
  invert() { this.selOp((m, s) => invert(m, s)); } grow() { this.selOp((m, s) => growSelection(m, s)); } shrink() { this.selOp((m, s) => shrinkSelection(m, s)); }
  selectLoop() {
    this.selOp((m, s) => { const e = s.mode === 'edge' ? [...s.edges] : []; if (!e.length) return this.studio.report('warn', 'Select an edge (edge mode) first.'); for (const k of e) edgeLoop(m, k).forEach(x => s.edges.add(x)); });
  }
  selectRing() { this.selOp((m, s) => { const e = s.mode === 'edge' ? [...s.edges] : []; if (!e.length) return this.studio.report('warn', 'Select an edge (edge mode) first.'); for (const k of e) edgeRing(m, k).edges.forEach(x => s.edges.add(x)); }); }
  selectLinkedAll() {
    this.selOp((m, s) => { const seeds = selectedVerts(m, s); if (!seeds.length) return; const all = new Set(); seeds.forEach(v => selectLinked(m, s, v).forEach(x => all.add(x)));
      s.clear(); if (s.mode === 'vert') all.forEach(v => s.verts.add(v)); else if (s.mode === 'face') m.faces.forEach(f => f.v.every(v => all.has(v)) && s.faces.add(f.id)); else m.edges().forEach((e, k) => all.has(e.a) && all.has(e.b) && s.edges.add(k)); });
  }
  setProp(o) { Object.assign(this.prop, o); this.studio.emit('meshEdit'); this.vp.invalidate(); }
  stats() { const v = this.mesh ? selectedVerts(this.mesh, this.sel).length : 0; return { verts: this.mesh?.verts.size ?? 0, edges: this.mesh?.edges().size ?? 0, faces: this.mesh?.faces.size ?? 0, selVerts: v, selEdges: this.sel.edges.size, selFaces: this.sel.faces.size }; }

  /* ---------------- gizmo (moves the selected vertices) ---------------- */
  bindControls() {
    const t = this.vp.tc; if (!t || t.__meshBound === this) return; t.__meshBound = this;
    t.addEventListener('dragging-changed', e => (this.obj ? this.onDrag(e.value) : null));
    t.addEventListener('objectChange', () => { if (this.obj && this.drag) this.applyDrag(); });
  }
  gizmoPivotWorld() {
    const v = selectedVerts(this.mesh, this.sel); if (!v.length) return null;
    const c = pivotOf(this.mesh, v, 'median'); return new THREE.Vector3(...c).applyMatrix4(this.obj.matrixWorld);
  }
  syncGizmo() {
    const tc = this.vp.tc, s = this.studio, mode = { move: 'translate', rotate: 'rotate', scale: 'scale' }[s.tool];
    const p = this.mesh && !this.subtool ? this.gizmoPivotWorld() : null;
    if (!mode || !p) { tc.detach(); return; }
    this.pivot.position.copy(p); this.pivot.quaternion.identity(); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld(true);
    tc.setMode(mode); tc.setSpace('world');
    const sn = s.settings.snap; tc.setTranslationSnap(sn.enabled ? sn.move : null); tc.setRotationSnap(sn.enabled ? THREE.MathUtils.degToRad(sn.rotate) : null); tc.setScaleSnap(sn.enabled ? sn.scale : null);
    tc.attach(this.pivot);
  }
  onDrag(on) {
    if (on) {
      const ids = selectedVerts(this.mesh, this.sel); if (!ids.length) return;
      this.obj.updateWorldMatrix(true, false);
      const sc = new THREE.Vector3().setFromMatrixScale(this.obj.matrixWorld), k = (sc.x + sc.y + sc.z) / 3 || 1;
      const weights = this.prop.enabled ? proportionalWeights(this.mesh, ids, { radius: this.prop.radius / k, falloff: this.prop.falloff, connected: this.prop.connected }) : null;
      this.pivot.updateMatrixWorld(true);
      this.drag = { before: this.mesh.clone(), beforeSel: snapSel(this.sel), ids, weights, p0: new Map(ids.map(i => [i, this.mesh.P(i).slice()])),
        m0: this.pivot.matrixWorld.clone(), inv: this.obj.matrixWorld.clone().invert(), mw: this.obj.matrixWorld.clone() };
      if (weights) for (const [id] of weights) if (!this.drag.p0.has(id)) this.drag.p0.set(id, this.mesh.P(id).slice());
    } else if (this.drag) {
      const d = this.drag; this.drag = null;
      const moved = [...d.p0].some(([id, p]) => { const q = this.mesh.P(id); return Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) > 1e-9; });
      if (moved) { const after = this.mesh.clone(); this.commit({ move: 'Move', rotate: 'Rotate', scale: 'Scale' }[this.studio.tool] + ' vertices', d.before, d.beforeSel, after, snapSel(this.sel)); }
      this.syncGizmo();
    }
  }
  applyDrag() {
    const d = this.drag; this.pivot.updateMatrixWorld(true);
    const delta = this.pivot.matrixWorld.clone().multiply(d.m0.clone().invert()), v = new THREE.Vector3(), tr = d.inv.clone();
    for (const [id, p0] of d.p0) {
      const w = d.weights ? (d.weights.get(id) ?? 0) : (d.ids.includes(id) ? 1 : 0); if (w === 0) continue;
      v.set(...p0).applyMatrix4(d.mw).applyMatrix4(delta).applyMatrix4(tr);
      const vert = this.mesh.verts.get(id); vert.p = [p0[0] + (v.x - p0[0]) * w, p0[1] + (v.y - p0[1]) * w, p0[2] + (v.z - p0[2]) * w];
    }
    this.mesh.dirty();
    if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; if (this.obj) { rebuild(this.obj, { persist: false }); this.vp.invalidate(); this.studio.emit('transformLive'); } });
  }

  /* ---------------- projection + picking ---------------- */
  project() {
    const vp = this.vp, cam = vp.camera, el = vp.canvas, W = el.clientWidth, H = el.clientHeight;
    cam.updateMatrixWorld(); this.obj.updateWorldMatrix(true, false);
    const mw = this.obj.matrixWorld, flip = mw.determinant() < 0, v = new THREE.Vector3(), cp = cam.getWorldPosition(new THREE.Vector3()), fwd = cam.getWorldDirection(new THREE.Vector3());
    const P = this.P = new Map(); this.W = W; this.H = H; this.cp = cp; this.fwd = fwd;
    for (const [id, vert] of this.mesh.verts) { v.set(vert.p[0], vert.p[1], vert.p[2]).applyMatrix4(mw); const d = v.clone().sub(cp).dot(fwd); const w = v.clone();
      v.project(cam); P.set(id, { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, d, w, ok: d > cam.near }); }
    this.front = new Map(); this.vVis = new Set(); this.eVis = new Set();
    const nm = new THREE.Matrix3().getNormalMatrix(mw), ortho = vp.isOrtho;
    for (const f of this.mesh.faces.values()) {
      const n = new THREE.Vector3(...this.mesh.faceNormal(f)).applyMatrix3(nm).normalize(); if (flip) n.negate();
      const c = new THREE.Vector3(...this.mesh.faceCenter(f)).applyMatrix4(mw);
      const dir = ortho ? fwd.clone().negate() : cp.clone().sub(c); const fr = n.dot(dir) > 0; this.front.set(f.id, { fr, n, c });
      if (fr || this.xray) { for (let i = 0; i < f.v.length; i++) { this.vVis.add(f.v[i]); this.eVis.add(ekey(f.v[i], f.v[(i + 1) % f.v.length])); } }
    }
  }
  inPoly(f, x, y) {
    let inside = false; const n = f.v.length;
    for (let i = 0, j = n - 1; i < n; j = i++) { const a = this.P.get(f.v[i]), b = this.P.get(f.v[j]); if (!a.ok || !b.ok) return false;
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
    return inside;
  }
  rayAt(x, y) {
    const r = this.vp.canvas.getBoundingClientRect(); const rc = this.vp.raycaster; rc.setFromCamera(new THREE.Vector2((x / this.W) * 2 - 1, -(y / this.H) * 2 + 1), this.vp.camera); return rc.ray.clone();
  }
  faceDepthAt(x, y) {                       // view depth of the nearest front face under the pixel (Infinity if none)
    const ray = this.rayAt(x, y), best = { d: Infinity, id: null };
    for (const f of this.mesh.faces.values()) { const e = this.front.get(f.id); if (!e.fr || !this.inPoly(f, x, y)) continue;
      const den = e.n.dot(ray.direction); if (Math.abs(den) < 1e-9) continue; const t = e.n.dot(e.c.clone().sub(ray.origin)) / den; if (t < 0) continue;
      const d = t * ray.direction.dot(this.fwd); if (d < best.d) { best.d = d; best.id = f.id; } }
    return best;
  }
  pickAt(x, y, mode = this.sel.mode, thr = COARSE() ? 28 : 13) {
    this.project(); const fd = this.xray ? { d: Infinity, id: null } : this.faceDepthAt(x, y);
    const hidden = d => !this.xray && d > fd.d + 0.05 * fd.d + 0.02;
    if (mode === 'face') { const b = this.faceDepthAt(x, y); if (this.xray) { let best = null; for (const f of this.mesh.faces.values()) if (this.inPoly(f, x, y)) { const c = this.P.get(f.v[0]).d; if (!best || c < best.d) best = { id: f.id, d: c }; } return best && { kind: 'face', id: best.id }; } return b.id != null ? { kind: 'face', id: b.id } : null; }
    if (mode === 'vert') { let best = null; for (const [id, p] of this.P) { if (!p.ok || (!this.vVis.has(id))) continue; const dd = Math.hypot(p.x - x, p.y - y); if (dd < thr && (!best || dd < best.dd) && !hidden(p.d)) best = { id, dd }; } return best && { kind: 'vert', id: best.id }; }
    let best = null;
    for (const [k, e] of this.mesh.edges()) { if (!this.eVis.has(k)) continue; const a = this.P.get(e.a), b = this.P.get(e.b); if (!a.ok || !b.ok) continue;
      const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1e-9; let t = ((x - a.x) * vx + (y - a.y) * vy) / L; t = Math.max(0, Math.min(1, t));
      const dd = Math.hypot(a.x + vx * t - x, a.y + vy * t - y); if (dd < thr && (!best || dd < best.dd) && !hidden(a.d + (b.d - a.d) * t)) best = { id: k, dd }; }
    return best && { kind: 'edge', id: best.id };
  }
  boxSelect(x0, y0, x1, y1, add) {
    this.project(); const lo = [Math.min(x0, x1), Math.min(y0, y1)], hi = [Math.max(x0, x1), Math.max(y0, y1)], m = this.mesh, s = this.sel;
    const inside = id => { const p = this.P.get(id); return p.ok && p.x >= lo[0] && p.x <= hi[0] && p.y >= lo[1] && p.y <= hi[1] && (this.xray || this.vVis.has(id)); };
    if (!add) s.clear();
    if (s.mode === 'vert') { for (const id of m.verts.keys()) if (inside(id)) s.verts.add(id); }
    else if (s.mode === 'edge') { for (const [k, e] of m.edges()) if (inside(e.a) && inside(e.b)) s.edges.add(k); }
    if (s.mode === 'face') for (const f of m.faces.values()) { const c = this.front.get(f.id); const ctr = new THREE.Vector3(...m.faceCenter(f)).applyMatrix4(this.obj.matrixWorld).project(this.vp.camera); const px = (ctr.x * 0.5 + 0.5) * this.W, py = (-ctr.y * 0.5 + 0.5) * this.H; if ((this.xray || c.fr) && px >= lo[0] && px <= hi[0] && py >= lo[1] && py <= hi[1]) s.faces.add(f.id); }
    this.afterChange();
  }
  local(e) { const r = this.vp.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  /* ---------------- pointer protocol used by the viewport ---------------- */
  pointerDown(e) {
    if (!this.obj || e.button !== 0 || this.vp.tc.axis) return false;
    if (this.subtool === 'box' || this.subtool === 'knife') { const [x, y] = this.local(e); this.gesture = { kind: this.subtool, x0: x, y0: y, x1: x, y1: y, add: e.shiftKey || this.extend }; this.vp.invalidate(); return true; }
    return false;
  }
  pointerMove(e) { if (!this.gesture) return; [this.gesture.x1, this.gesture.y1] = this.local(e); this.vp.invalidate(); }
  pointerUp(e) {
    const g = this.gesture; this.gesture = null; if (!g) return; [g.x1, g.y1] = this.local(e); this.vp.invalidate();
    if (Math.hypot(g.x1 - g.x0, g.y1 - g.y0) < 8) { if (g.kind === 'box') this.tap(e); return; }
    if (g.kind === 'box') this.boxSelect(g.x0, g.y0, g.x1, g.y1, g.add);
    else {
      this.project(); const r0 = this.rayAt(g.x0, g.y0), r1 = this.rayAt(g.x1, g.y1), n = cross([r0.direction.x, r0.direction.y, r0.direction.z], [r1.direction.x, r1.direction.y, r1.direction.z]);
      const inv = this.obj.matrixWorld.clone().invert(), o = r0.origin.clone().applyMatrix4(inv), nl = new THREE.Vector3(...n).transformDirection(new THREE.Matrix4().copy(inv).transpose()).normalize();
      this.run('knife', { plane: { point: [o.x, o.y, o.z], normal: [nl.x, nl.y, nl.z] } }, { remember: false });
    }
  }
  tap(e) {
    if (!this.obj) return; const [x, y] = this.local(e), add = e.shiftKey || e.ctrlKey || e.metaKey || this.extend;
    if (this.subtool === 'loopcut') { const hit = this.pickAt(x, y, 'edge'); if (hit) this.run('loopcut', { edge: hit.id }); return; }
    const hit = this.pickAt(x, y), s = this.sel;
    if (!hit) { if (!add) { s.clear(); this.afterChange(); } return; }
    const set = hit.kind === 'vert' ? s.verts : hit.kind === 'edge' ? s.edges : s.faces;
    if (e.altKey && hit.kind === 'edge') { if (!add) s.clear(); edgeLoop(this.mesh, hit.id).forEach(k => s.edges.add(k)); s.active = hit.id; this.afterChange(); return; }
    if (add) { set.has(hit.id) ? set.delete(hit.id) : set.add(hit.id); } else { s.clear(); set.add(hit.id); }
    s.active = hit.id; this.afterChange();
  }
  onHover(e) {
    if (!this.obj || this.subtool !== 'loopcut' || e.pointerType === 'touch') return; const [x, y] = this.local(e);
    const hit = this.pickAt(x, y, 'edge'); const key = hit?.id ?? null; if (key === this.hover?.key) return;
    this.hover = key ? { key, ring: edgeRing(this.mesh, key) } : null; this.vp.invalidate();
  }

  /* ---------------- keyboard ---------------- */
  onKey(e) {
    if (document.querySelector('.dialog-back') || e.target.closest?.('input,textarea,select,[contenteditable="true"]') || e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey, c = e.code, s = this.studio;
    if (c === 'Tab' && !mod && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); if (this.obj) this.exit(); else this.enter(); return; }
    if (!this.obj) return;
    const eat = fn => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
    const sh = e.shiftKey, alt = e.altKey;
    if (!mod && !sh && !alt) {
      const k = { Digit1: () => this.setSelectMode('vert'), Digit2: () => this.setSelectMode('edge'), Digit3: () => this.setSelectMode('face'),
        KeyE: () => this.run('extrude'), KeyI: () => this.run('inset'), KeyX: () => this.run('delete'), Delete: () => this.run('delete'), Backspace: () => this.run('delete'),
        KeyM: () => this.run('merge'), KeyY: () => this.run('split'), KeyK: () => this.setSubtool('knife'), KeyB: () => this.setSubtool('box'),
        KeyG: () => s.setTool('move'), KeyR: () => s.setTool('rotate'), KeyS: () => s.setTool('scale'), KeyA: () => this.selectAll(), KeyL: () => this.selectLinkedAll(), KeyO: () => this.setProp({ enabled: !this.prop.enabled }),
        Escape: () => { if (this.drag) this.vp.cancelDrag(); else if (this.subtool) this.setSubtool(this.subtool); else this.exit(); } }[c];
      if (k) return eat(k);
    }
    if (mod && !sh && !alt) { const k = { KeyB: () => this.run('bevel'), KeyR: () => this.setSubtool('loopcut'), KeyX: () => this.run('dissolve'), KeyI: () => this.invert(), KeyD: () => {}, KeyG: () => {}, KeyP: () => {}, NumpadAdd: () => this.grow(), NumpadSubtract: () => this.shrink() }[c]; if (k) return eat(k); }
    if (sh && !mod && !alt) { const k = { KeyD: () => this.run('duplicate'), KeyN: () => this.run('recalc'), KeyG: () => {} }[c]; if (k) return eat(k); }
    if (alt && !mod && !sh) { const k = { KeyA: () => this.selectNone(), KeyZ: () => { this.xray = !this.xray; this.afterChange(); } }[c]; if (k) return eat(k); }
  }

  /* ---------------- drawing ---------------- */
  draw() {
    if (!this.obj || !this.mesh) return;
    const cv = this.cv, dpr = Math.min(devicePixelRatio || 1, 2), W = this.vp.canvas.clientWidth, H = this.vp.canvas.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = this.ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    this.project(); const m = this.mesh, s = this.sel, P = this.P, mode = s.mode, coarse = COARSE();
    const poly = (ids, fill) => { g.beginPath(); ids.forEach((id, i) => { const p = P.get(id); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); g.fill(); };
    // selected faces
    g.fillStyle = 'rgba(255,168,60,0.32)';
    for (const id of s.faces) { const f = m.faces.get(id); if (f && f.v.every(v => P.get(v).ok) && (this.xray || this.front.get(id).fr)) poly(f.v, true); }
    // edges
    g.lineJoin = 'round'; g.lineCap = 'round';
    const seg = (a, b) => { g.moveTo(P.get(a).x, P.get(a).y); g.lineTo(P.get(b).x, P.get(b).y); };
    g.lineWidth = 1; g.strokeStyle = this.xray ? 'rgba(255,255,255,0.35)' : 'rgba(10,12,16,0.75)'; g.beginPath();
    for (const [k, e] of m.edges()) if (this.eVis.has(k) && P.get(e.a).ok && P.get(e.b).ok && !s.edges.has(k) && !m.sharp.has(k)) seg(e.a, e.b); g.stroke();
    g.strokeStyle = '#38d4e8'; g.lineWidth = 2; g.beginPath(); for (const k of m.sharp) { const e = m.edges().get(k); if (e && this.eVis.has(k) && P.get(e.a).ok && P.get(e.b).ok && !s.edges.has(k)) seg(e.a, e.b); } g.stroke();
    g.strokeStyle = '#ffa83c'; g.lineWidth = 2.5; g.beginPath(); for (const k of s.edges) { const e = m.edges().get(k); if (e && P.get(e.a).ok && P.get(e.b).ok) seg(e.a, e.b); } g.stroke();
    if (mode === 'face') { g.strokeStyle = 'rgba(255,168,60,0.9)'; g.lineWidth = 1.6; g.beginPath(); for (const id of s.faces) { const f = m.faces.get(id); if (!f) continue; f.v.forEach((v, i) => seg(v, f.v[(i + 1) % f.v.length])); } g.stroke(); }
    // proportional weights while dragging
    if (this.drag?.weights) { for (const [id, w] of this.drag.weights) { const p = P.get(id); if (!p?.ok) continue; g.fillStyle = `rgba(255,168,60,${0.15 + 0.7 * w})`; g.beginPath(); g.arc(p.x, p.y, 3 + 3 * w, 0, 6.3); g.fill(); } }
    // vertices / face dots
    const r = coarse ? 4 : 3;
    if (mode === 'vert') { for (const [id, p] of P) { if (!p.ok || !this.vVis.has(id)) continue; const on = s.verts.has(id); g.fillStyle = on ? '#ffa83c' : '#d9dde4'; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1; g.beginPath(); g.arc(p.x, p.y, on ? r + 1.5 : r - 0.5, 0, 6.3); g.fill(); g.stroke(); } }
    else { const ids = mode === 'edge' ? [...new Set([...s.edges].flatMap(k => ekeyVerts(k)))] : []; for (const id of ids) { const p = P.get(id); if (!p?.ok) continue; g.fillStyle = '#ffa83c'; g.beginPath(); g.arc(p.x, p.y, r, 0, 6.3); g.fill(); }
      if (mode === 'face') for (const f of m.faces.values()) { if (!this.xray && !this.front.get(f.id).fr) continue; const c = new THREE.Vector3(...m.faceCenter(f)).applyMatrix4(this.obj.matrixWorld).project(this.vp.camera); const x = (c.x * 0.5 + 0.5) * this.W, y = (-c.y * 0.5 + 0.5) * this.H; g.fillStyle = s.faces.has(f.id) ? '#ffa83c' : 'rgba(217,221,228,0.8)'; g.beginPath(); g.arc(x, y, s.faces.has(f.id) ? r : r - 1, 0, 6.3); g.fill(); } }
    // loop cut preview
    if (this.hover?.ring) { g.strokeStyle = '#38d4e8'; g.lineWidth = 2.5; g.beginPath(); const R = new Set(this.hover.ring.edges);
      for (const fid of this.hover.ring.faces) { const f = m.faces.get(fid); if (!f) continue; const mids = []; for (let i = 0; i < f.v.length; i++) { const a = f.v[i], b = f.v[(i + 1) % f.v.length]; if (R.has(ekey(a, b))) mids.push([(P.get(a).x + P.get(b).x) / 2, (P.get(a).y + P.get(b).y) / 2]); } if (mids.length >= 2) { g.moveTo(mids[0][0], mids[0][1]); g.lineTo(mids[1][0], mids[1][1]); } } g.stroke(); }
    // gesture feedback
    const ge = this.gesture; if (ge) { if (ge.kind === 'box') { g.fillStyle = 'rgba(91,155,255,0.15)'; g.strokeStyle = '#5b9bff'; g.lineWidth = 1; g.setLineDash([5, 4]); g.fillRect(ge.x0, ge.y0, ge.x1 - ge.x0, ge.y1 - ge.y0); g.strokeRect(ge.x0, ge.y0, ge.x1 - ge.x0, ge.y1 - ge.y0); g.setLineDash([]); } else { g.strokeStyle = '#ffd24a'; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(ge.x0, ge.y0); g.lineTo(ge.x1, ge.y1); g.stroke(); g.setLineDash([]); } }
    if (this.xray) { g.fillStyle = 'rgba(217,221,228,0.7)'; g.font = '11px system-ui'; g.fillText('X-Ray', 10, H - 10); }
  }
}
