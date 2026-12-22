import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { gfx } from '../../gfx/state.js';
import { snapLocal, sameLocal, SetTransformCommand, MultiCommand } from '../core/commands.js';
import { kindOf } from '../objects/sceneObjects.js';

const VIEWS = {   // direction FROM the target TO the camera
  front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0],
};
const TAP_PX = 7, LONG_PRESS_MS = 520;

/** The 3D viewport: editor camera, grid, picking, transform gizmos, selection feedback and overlays.
    It renders through the renderer created by Account 2's src/gfx (WebGPU or WebGL2) — it never creates one. */
export class Viewport {
  constructor(studio, host) {
    this.studio = studio;
    this.host = host;
    this.scene = new THREE.Scene();
    this.persp = new THREE.PerspectiveCamera(50, 1, 0.05, 600);
    this.persp.position.set(7, 5.5, 9);
    this.ortho = new THREE.OrthographicCamera(-5, 5, 5, -5, -600, 600);
    this.camera = this.persp;
    this.isOrtho = false;
    this.orthoHalf = 5;
    this.target = new THREE.Vector3(0, 0.6, 0);
    this.shading = 'material';                  // solid | material | wire
    this.overlays = { grid: true, axes: true, outline: true, origins: true, helpers: true, stats: true };
    this.dirty = true;
    this.tickers = new Set();
    this.fps = 0; this._frames = 0; this._ft = performance.now();
    this.onContextMenu = null;
    this.afterRender = [];                      // overlay hooks: fn() called after every rendered frame
    this.onControls = [];                       // fn() called whenever the gizmo controls are (re)built
    this.modeHandler = null;                    // active edit mode (e.g. mesh edit): { ownsGizmo, pointerDown(e), pointerMove(e), pointerUp(e), tap(e) }

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.12;
    this.helperRoot = new THREE.Group(); this.helperRoot.name = '__helpers';
    this.helpers = new Map();                   // object uuid -> helper
    this.sel = new Map();                       // object uuid -> {box, origin}
    this.pivot = new THREE.Object3D();          // multi-selection gizmo pivot (not part of the document)
    this._multi = null;

    this._buildScene();
    this._buildNavGizmo();
    this._buildStats();
    this._makeControls();
    this._bindStudio();
    this._bindPointer();

    gfx.onRendererReplaced = r => this._rendererReplaced(r);
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(host);
    this.resize();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  get renderer() { return gfx.renderer; }
  get canvas() { return gfx.renderer.domElement; }
  invalidate() { this.dirty = true; }

  /* ---------------- scene furniture ---------------- */
  _buildScene() {
    const s = this.scene;
    s.background = new THREE.Color(this.studio.env.background);
    s.add(this.studio.root, this.helperRoot, this.pivot);
    this.grid = new THREE.GridHelper(40, 40, 0x59606c, 0x343941);
    this.grid.material.transparent = true; this.grid.material.opacity = 0.85;
    const ax = (c, a, b) => { const g = new THREE.BufferGeometry().setFromPoints([a, b]); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: c })); return l; };
    this.axes = new THREE.Group();
    this.axes.add(ax(0xd0453d, new THREE.Vector3(-20, 0.002, 0), new THREE.Vector3(20, 0.002, 0)), ax(0x3d7ad0, new THREE.Vector3(0, 0.002, -20), new THREE.Vector3(0, 0.002, 20)));
    s.add(this.grid, this.axes);
    this.hemi = new THREE.HemisphereLight(0xdfe8f5, 0x3a3630, 1);
    this.key = new THREE.DirectionalLight(0xffffff, 2.2); this.key.position.set(5, 9, 6);
    this.headlight = new THREE.DirectionalLight(0xffffff, 1.6);
    s.add(this.hemi, this.key, this.headlight, this.headlight.target);
    this._solidMat = new THREE.MeshStandardMaterial({ color: 0xb4b9c2, roughness: 0.85, metalness: 0 });
    this._wireMat = new THREE.MeshBasicMaterial({ color: 0x9fb0cc, wireframe: true });
    this.applyEnv();
  }
  applyEnv() {
    const e = this.studio.env;
    this.scene.background.set(e.background);
    this.hemi.intensity = e.ambient * 1.3;
    this.invalidate();
  }

  /* ---------------- controls ---------------- */
  _makeControls() {
    const dom = this.canvas;
    this.orbit?.dispose(); this.tc?.dispose();
    const o = this.orbit = new OrbitControls(this.camera, dom);
    o.target.copy(this.target);
    o.enableDamping = false;
    o.screenSpacePanning = true;
    o.zoomToCursor = true;
    o.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    o.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    o.addEventListener('change', () => { this.target.copy(o.target); this.invalidate(); });
    dom.style.touchAction = 'none';             // the editor owns every gesture on the canvas: no page scroll / pull-to-refresh

    const t = this.tc = new TransformControls(this.camera, dom);
    t.size = matchMedia('(pointer: coarse)').matches ? 1.25 : 0.9;
    t.addEventListener('dragging-changed', e => this._dragging(e.value));
    t.addEventListener('objectChange', () => { this._multiApply(); this.studio.emit('transformLive'); this.invalidate(); });
    if (this._tcHelper) this.scene.remove(this._tcHelper);
    this._tcHelper = t.getHelper();
    this.scene.add(this._tcHelper);
    this.syncGizmo();
    for (const f of this.onControls) f();
  }
  _rendererReplaced(r) {                         // after GPU device / context loss the canvas element is new
    this._makeControls();
    this.resize();
    this.studio.report('info', 'Viewport re-attached to the recovered renderer');
  }

  _dragging(on) {
    this.orbit.enabled = !on;
    this.draggingGizmo = on;
    const objs = this._multi ? this._multi.items.map(i => i.obj) : this.studio.active ? [this.studio.active] : [];
    if (on) {
      this._start = new Map(objs.map(o => [o, snapLocal(o)]));
      if (this._multi) this._multiBegin();
    } else if (this._start) {
      const cmds = [];
      for (const [o, old] of this._start) { const now = snapLocal(o); if (!sameLocal(old, now)) cmds.push(new SetTransformCommand(this.studio, o, old, now, `${this.tc.mode} ${o.name}`, false)); }
      this._start = null;
      if (cmds.length) this.studio.execute(cmds.length === 1 ? cmds[0] : new MultiCommand(this.studio, `${this.tc.mode} ${cmds.length} objects`, cmds));
      if (this._multi) this._placePivot();
    }
    this.studio.emit('gizmoDragging', on);
  }

  /** Attach the gizmo to the active object (or to a shared pivot for a multi-selection). */
  syncGizmo() {
    const s = this.studio, tc = this.tc;
    if (this.modeHandler?.ownsGizmo) { this.modeHandler.syncGizmo?.(); return; }
    const objs = s.topSelected().filter(o => !s.isLocked(o));
    this._multi = null;
    const mode = { move: 'translate', rotate: 'rotate', scale: 'scale' }[s.tool];
    if (!mode || !objs.length) { tc.detach(); this.invalidate(); return; }
    tc.setMode(mode);
    const snap = s.settings.snap;
    tc.setTranslationSnap(snap.enabled ? snap.move : null);
    tc.setRotationSnap(snap.enabled ? THREE.MathUtils.degToRad(snap.rotate) : null);
    tc.setScaleSnap(snap.enabled ? snap.scale : null);
    if (objs.length === 1) { tc.setSpace(s.settings.space); tc.attach(objs[0]); }
    else { this._multi = { items: objs.map(obj => ({ obj })) }; tc.setSpace('world'); this._placePivot(); tc.attach(this.pivot); }
    this.invalidate();
  }
  _placePivot() {
    const c = new THREE.Vector3(), v = new THREE.Vector3();
    this._multi.items.forEach(i => { i.obj.updateWorldMatrix(true, false); c.add(i.obj.getWorldPosition(v)); });
    c.divideScalar(this._multi.items.length);
    this.pivot.position.copy(c); this.pivot.quaternion.identity(); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld(true);
  }
  _multiBegin() {
    this.pivot.updateMatrixWorld(true);
    this._multi.pivot0 = this.pivot.matrixWorld.clone();
    for (const i of this._multi.items) { i.obj.updateWorldMatrix(true, false); i.world0 = i.obj.matrixWorld.clone(); }
  }
  _multiApply() {
    if (!this._multi || !this._multi.pivot0) return;
    this.pivot.updateMatrixWorld(true);
    const delta = new THREE.Matrix4().copy(this.pivot.matrixWorld).multiply(new THREE.Matrix4().copy(this._multi.pivot0).invert());
    const inv = new THREE.Matrix4();
    for (const i of this._multi.items) {
      const w = new THREE.Matrix4().multiplyMatrices(delta, i.world0);
      i.obj.parent.updateWorldMatrix(true, false);
      inv.copy(i.obj.parent.matrixWorld).invert();
      w.premultiply(inv).decompose(i.obj.position, i.obj.quaternion, i.obj.scale);
      i.obj.updateMatrix(); i.obj.updateMatrixWorld(true);
    }
  }

  /* ---------------- studio wiring ---------------- */
  _bindStudio() {
    const s = this.studio;
    s.on('selectionChanged', () => { this.syncGizmo(); this._rebuildSel(); });
    s.on('sceneChanged', () => { this._helpersDirty = true; this._rebuildSel(); this.syncGizmo(); this.invalidate(); });
    s.on('sceneReset', () => { this._helpersDirty = true; this.frameAll(); });
    s.on('envChanged', () => this.applyEnv());
    s.on('toolChanged', () => this.syncGizmo());
    s.on('settingsChanged', () => this.syncGizmo());
    s.on('transformLive', () => this.invalidate());
    this._helpersDirty = true;
  }

  /* ---------------- helpers for lights / cameras / empties ---------------- */
  _makeHelper(o) {
    const kind = kindOf(o), pts = [], P = (x, y, z) => new THREE.Vector3(x, y, z);
    const seg = (...p) => pts.push(...p);
    let color = 0xcfd5df;
    if (o.isPointLight) { const r = 0.22; for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) for (let i = 0; i < 24; i++) { const t0 = i / 24 * 6.2832, t1 = (i + 1) / 24 * 6.2832; const f = (t, k) => { const c = [Math.cos(t) * r, Math.sin(t) * r]; const v = [0, 0, 0]; v[a] = c[0]; v[b] = c[1]; return P(...v); }; seg(f(t0), f(t1)); } color = 0xf2d675; }
    else if (o.isDirectionalLight) { for (let i = 0; i < 16; i++) { const t0 = i / 16 * 6.2832, t1 = (i + 1) / 16 * 6.2832; seg(P(Math.cos(t0) * .25, Math.sin(t0) * .25, 0), P(Math.cos(t1) * .25, Math.sin(t1) * .25, 0)); } seg(P(0, 0, 0), P(0, 0, -1.2), P(0, 0, -1.2), P(.08, 0, -1.0), P(0, 0, -1.2), P(-.08, 0, -1.0)); color = 0xf2d675; }
    else if (o.isSpotLight) { const r = 0.45, d = 1.1; for (let i = 0; i < 16; i++) { const t0 = i / 16 * 6.2832, t1 = (i + 1) / 16 * 6.2832; seg(P(Math.cos(t0) * r, Math.sin(t0) * r, -d), P(Math.cos(t1) * r, Math.sin(t1) * r, -d)); } for (let i = 0; i < 4; i++) { const t = i * 1.5708; seg(P(0, 0, 0), P(Math.cos(t) * r, Math.sin(t) * r, -d)); } color = 0xf2d675; }
    else if (o.isHemisphereLight) { for (let i = 0; i < 16; i++) { const t0 = i / 16 * 3.1416, t1 = (i + 1) / 16 * 3.1416; seg(P(Math.cos(t0) * .35, Math.sin(t0) * .35, 0), P(Math.cos(t1) * .35, Math.sin(t1) * .35, 0)); } seg(P(-.35, 0, 0), P(.35, 0, 0)); color = 0xf2d675; }
    else if (o.isCamera) { const w = .45, h = .27, d = .6; const c = [P(-w, -h, -d), P(w, -h, -d), P(w, h, -d), P(-w, h, -d)]; for (let i = 0; i < 4; i++) { seg(P(0, 0, 0), c[i], c[i], c[(i + 1) % 4]); } seg(P(-w * .5, h, -d), P(0, h * 1.6, -d), P(0, h * 1.6, -d), P(w * .5, h, -d)); color = 0x8fb6ff; }
    else if (kind === 'empty') { const r = .4; seg(P(-r, 0, 0), P(r, 0, 0), P(0, -r, 0), P(0, r, 0), P(0, 0, -r), P(0, 0, r)); }
    else return null;
    const h = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
    h.matrixAutoUpdate = false; h.userData.target = o; h.frustumCulled = false;
    return h;
  }
  _syncHelpers() {
    const seen = new Set();
    this.studio.root.traverse(o => {
      if (o === this.studio.root || o.userData.internal) return;
      if (!(o.isLight || o.isCamera || o.userData.empty)) return;
      seen.add(o.uuid);
      if (!this.helpers.has(o.uuid)) { const h = this._makeHelper(o); if (h) { this.helpers.set(o.uuid, h); this.helperRoot.add(h); } }
    });
    for (const [id, h] of this.helpers) if (!seen.has(id)) { this.helperRoot.remove(h); h.geometry.dispose(); h.material.dispose(); this.helpers.delete(id); }
    this._helpersDirty = false;
  }
  _updateHelpers() {
    for (const h of this.helpers.values()) {
      const o = h.userData.target;
      let vis = this.overlays.helpers; for (let p = o; p && vis; p = p.parent) if (!p.visible) vis = false;
      h.visible = vis;
      h.material.color.setHex(this.studio.selection.includes(o) ? 0xffa83c : h.material.userData.base ?? (h.material.userData.base = h.material.color.getHex()));
      h.matrixWorld.copy(o.matrixWorld);
    }
  }

  /* ---------------- selection feedback ---------------- */
  _rebuildSel() {
    const want = new Set(this.studio.selection.map(o => o.uuid));
    for (const [id, e] of this.sel) if (!want.has(id)) { this.scene.remove(e.box, e.origin); e.box.geometry.dispose(); e.origin.geometry.dispose(); this.sel.delete(id); }
    for (const o of this.studio.selection) {
      if (this.sel.has(o.uuid)) continue;
      const box = new THREE.Box3Helper(new THREE.Box3(), 0xffa83c);
      const og = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-.12, 0, 0), new THREE.Vector3(.12, 0, 0), new THREE.Vector3(0, -.12, 0), new THREE.Vector3(0, .12, 0), new THREE.Vector3(0, 0, -.12), new THREE.Vector3(0, 0, .12)]);
      const origin = new THREE.LineSegments(og, new THREE.LineBasicMaterial({ color: 0xffd08a, depthTest: false, transparent: true }));
      origin.renderOrder = 10; box.frustumCulled = false; origin.frustumCulled = false;
      this.scene.add(box, origin);
      this.sel.set(o.uuid, { obj: o, box, origin });
    }
    this.invalidate();
  }
  _updateSel() {
    const tmp = new THREE.Box3(), v = new THREE.Vector3();
    for (const e of this.sel.values()) {
      const o = e.obj;
      o.updateWorldMatrix(true, true);
      const isGeo = !!(o.isMesh || o.children.length);
      tmp.makeEmpty();
      if (isGeo) tmp.setFromObject(o);
      e.box.visible = this.overlays.outline && isGeo && !tmp.isEmpty();
      if (e.box.visible) e.box.box.copy(tmp);
      e.origin.visible = this.overlays.origins;
      o.getWorldPosition(v); e.origin.position.copy(v);
    }
  }

  /* ---------------- picking ---------------- */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects([this.studio.root, this.helperRoot], true);
    for (const h of hits) {
      let vis = true;
      for (let p = h.object; p; p = p.parent) if (!p.visible) { vis = false; break; }
      if (!vis || h.object.userData.internal) continue;
      let target = h.object.userData.target || h.object;
      if (!h.object.userData.target) for (let p = h.object; p; p = p.parent) if (p.userData.assetRoot) { target = p; break; }
      if (this.studio.isLocked(target)) continue;
      return target;
    }
    return null;
  }

  _bindPointer() {
    const host = this.host;
    let down = null, timer = 0;
    const isCanvas = e => e.target === this.canvas;
    host.addEventListener('pointerdown', e => {
      if (!isCanvas(e)) return;
      this.canvas.focus({ preventScroll: true });
      if (this.modeHandler?.pointerDown?.(e)) { this.orbit.enabled = false; this._claimed = e.pointerId; down = null; return; }
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, button: e.button, moved: false, multi: false, gizmo: !!this.tc.axis };
      clearTimeout(timer);
      if (e.pointerType === 'touch') timer = setTimeout(() => { if (down && !down.moved && !down.multi) { this._ctx(down.x, down.y); down = null; } }, LONG_PRESS_MS);
    }, true);
    host.addEventListener('pointermove', e => {
      if (this._claimed === e.pointerId) { this.modeHandler?.pointerMove?.(e); return; }
      if (!down) return;
      if (e.pointerId !== down.id) { down.multi = true; clearTimeout(timer); return; }
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_PX) { down.moved = true; clearTimeout(timer); }
    }, true);
    const up = e => {
      clearTimeout(timer);
      if (this._claimed === e.pointerId) { this._claimed = null; this.orbit.enabled = true; this.modeHandler?.pointerUp?.(e); return; }
      const d = down; down = null;
      if (!d || e.pointerId !== d.id || !isCanvas(e)) return;
      if (d.moved || d.multi || d.gizmo || this.draggingGizmo || d.button !== 0) return;
      if (this.modeHandler?.tap) { this.modeHandler.tap(e); return; }
      const hit = this.pick(e.clientX, e.clientY);
      if (hit) this.studio.select(hit, { toggle: e.shiftKey || e.ctrlKey || e.metaKey });
      else if (!(e.shiftKey || e.ctrlKey || e.metaKey)) this.studio.deselectAll();
    };
    host.addEventListener('pointerup', up, true);
    host.addEventListener('pointercancel', () => { clearTimeout(timer); down = null; }, true);
    host.addEventListener('contextmenu', e => {
      if (!isCanvas(e)) return;
      e.preventDefault();
      if (!down || !down.moved) this._ctx(e.clientX, e.clientY);
    });
  }
  _ctx(x, y) {
    if (this.modeHandler?.contextMenu) { this.modeHandler.contextMenu(x, y); return; }
    const hit = this.pick(x, y);
    if (hit && !this.studio.selection.includes(hit)) this.studio.select(hit);
    this.onContextMenu?.(x, y, hit);
  }

  /** point on the ground plane (y = 0) under a screen position, or null when looking away from it */
  groundPoint(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  }

  /** abort the gizmo drag in progress: the object snaps back to where the drag began */
  cancelDrag() { if (this.draggingGizmo) { this.tc.reset(); this.invalidate(); } }

  /* ---------------- camera navigation ---------------- */
  _sync(cam) { cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion); }
  setView(name) {
    const d = VIEWS[name]; if (!d) return;
    const dist = Math.max(this.camera.position.distanceTo(this.target), 1);
    const dir = new THREE.Vector3(...d);
    this.camera.position.copy(this.target).addScaledVector(dir, this.isOrtho ? 60 : dist);
    this.camera.up.set(0, d[1] ? 0 : 1, d[1] ? (d[1] > 0 ? -1 : 1) : 0);
    this.camera.lookAt(this.target);
    this.orbit.update(); this.invalidate();
  }
  toggleOrtho() {
    const from = this.camera, to = this.isOrtho ? this.persp : this.ortho;
    const t = this.target;
    if (!this.isOrtho) {
      const dist = from.position.distanceTo(t);
      this.orthoHalf = Math.max(dist * Math.tan(THREE.MathUtils.degToRad(this.persp.fov) / 2), 0.05);
      to.zoom = 1;
      const dir = from.position.clone().sub(t).normalize();
      to.position.copy(t).addScaledVector(dir, 60);
    } else {
      const dist = this.orthoHalf / this.ortho.zoom / Math.tan(THREE.MathUtils.degToRad(this.persp.fov) / 2);
      const dir = from.position.clone().sub(t).normalize();
      to.position.copy(t).addScaledVector(dir, Math.max(dist, 0.5));
    }
    to.quaternion.copy(from.quaternion); to.up.copy(from.up);
    this.camera = to; this.isOrtho = !this.isOrtho;
    this.orbit.object = to; this.tc.camera = to;
    this.resize(); this.orbit.update(); this.studio.emit('viewChanged'); this.invalidate();
  }
  boundsOf(objs) {
    const b = new THREE.Box3(), tmp = new THREE.Box3();
    for (const o of objs) {
      o.updateWorldMatrix(true, true);
      tmp.setFromObject(o);
      if (tmp.isEmpty()) tmp.setFromCenterAndSize(o.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(1, 1, 1));
      b.union(tmp);
    }
    return b;
  }
  frame(objs) {
    const list = objs?.length ? objs : this.studio.root.children.filter(o => o.visible);
    if (!list.length) { this.target.set(0, 0.6, 0); this.orbit.target.copy(this.target); this._place(6); return; }
    const b = this.boundsOf(list), c = b.getCenter(new THREE.Vector3()), r = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 0.5);
    this.target.copy(c); this.orbit.target.copy(c);
    this._place(r / Math.sin(THREE.MathUtils.degToRad(this.persp.fov) / 2) * 0.95);
  }
  frameAll() { this.frame(null); }
  focusSelected() { this.studio.selection.length ? this.frame(this.studio.selection) : this.frameAll(); }
  _place(dist) {
    const dir = this.camera.position.clone().sub(this.orbit.target); if (dir.lengthSq() < 1e-6) dir.set(1, .7, 1.2);
    dir.normalize();
    if (this.isOrtho) { this.orthoHalf = dist * Math.tan(THREE.MathUtils.degToRad(this.persp.fov) / 2); this.ortho.zoom = 1; this.resize(); this.camera.position.copy(this.orbit.target).addScaledVector(dir, 60); }
    else this.camera.position.copy(this.orbit.target).addScaledVector(dir, Math.max(dist, 1));
    this.orbit.update(); this.invalidate();
  }

  /* ---------------- sizing ---------------- */
  resize() {
    const w = Math.max(this.host.clientWidth, 1), h = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, h, false);
    const a = w / h;
    this.persp.aspect = a; this.persp.updateProjectionMatrix();
    const hh = this.orthoHalf; Object.assign(this.ortho, { left: -hh * a, right: hh * a, top: hh, bottom: -hh }); this.ortho.updateProjectionMatrix();
    this.invalidate();
  }

  /* ---------------- overlays: nav gizmo + stats ---------------- */
  _buildNavGizmo() {
    const c = this.nav = document.createElement('canvas');
    c.className = 'nav-gizmo'; c.width = c.height = 220; c.setAttribute('aria-label', 'View orientation');
    this.host.appendChild(c);
    c.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 220, y = (e.clientY - r.top) / r.height * 220;
      let best = null, bd = 34;
      for (const a of this._navAxes || []) { const d = Math.hypot(a.x - x, a.y - y); if (d < bd) { bd = d; best = a; } }
      if (best) this.setView(best.view);
    });
  }
  _drawNav() {
    const c = this.nav, g = c.getContext('2d'); g.clearRect(0, 0, 220, 220);
    const q = this.camera.quaternion.clone().invert(), R = 70, cx = 110, cy = 110;
    const defs = [['right', 'X', [1, 0, 0], '#d0453d'], ['left', '', [-1, 0, 0], '#d0453d'], ['top', 'Y', [0, 1, 0], '#6fbf4a'], ['bottom', '', [0, -1, 0], '#6fbf4a'], ['front', 'Z', [0, 0, 1], '#3d7ad0'], ['back', '', [0, 0, -1], '#3d7ad0']];
    const list = defs.map(([view, label, v, col]) => { const p = new THREE.Vector3(...v).applyQuaternion(q); return { view, label, col, x: cx + p.x * R, y: cy - p.y * R, z: p.z }; }).sort((a, b) => a.z - b.z);
    g.fillStyle = 'rgba(30,33,39,.55)'; g.beginPath(); g.arc(cx, cy, 100, 0, 6.3); g.fill();
    for (const a of list) {
      if (a.label) { g.strokeStyle = a.col; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(a.x, a.y); g.stroke(); }
      g.fillStyle = a.label ? a.col : 'rgba(120,128,140,.55)'; g.globalAlpha = a.z < -0.2 ? 0.6 : 1;
      g.beginPath(); g.arc(a.x, a.y, a.label ? 22 : 15, 0, 6.3); g.fill(); g.globalAlpha = 1;
      if (a.label) { g.fillStyle = '#0d0f12'; g.font = '700 26px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.label, a.x, a.y + 1); }
    }
    this._navAxes = list;
  }
  _buildStats() {
    this.statsEl = document.createElement('div'); this.statsEl.className = 'vp-stats'; this.host.appendChild(this.statsEl);
  }
  _updateStats() {
    this.statsEl.hidden = !this.overlays.stats;
    if (!this.overlays.stats) return;
    const s = this.studio.stats(), i = this.renderer.info;
    this.statsEl.textContent = `${gfx.backend?.toUpperCase() || ''} · ${this.fps.toFixed(0)} fps · ${s.objects} obj · ${s.vertices.toLocaleString()} verts · ${s.triangles.toLocaleString()} tris · ${i.render?.calls ?? 0} calls`;
  }

  /* ---------------- render loop ---------------- */
  _loop() {
    requestAnimationFrame(this._loop);
    if (gfx.lost || !this.renderer) return;
    if (this.tickers.size) {                      // continuous consumers (VFX preview, skill playback): they report whether they need a frame
      const now = performance.now(), dt = Math.min(0.1, (now - (this._lt || now)) / 1000); this._lt = now;
      for (const t of this.tickers) if (t(dt, this.camera)) this.dirty = true;
    } else this._lt = 0;
    if (!this.dirty) return;
    this.dirty = false;
    this.render();
    this._frames++;
    const now = performance.now();
    if (now - this._ft > 700) { this.fps = this._frames * 1000 / (now - this._ft); this._frames = 0; this._ft = now; this._updateStats(); }
  }
  render() {
    const s = this.studio;
    if (this._helpersDirty) this._syncHelpers();
    s.root.updateMatrixWorld(true);
    this._updateHelpers(); this._updateSel();
    this.grid.visible = this.overlays.grid && s.env.grid; this.axes.visible = this.overlays.axes && s.env.grid;
    let userLights = false; s.root.traverse(o => { if (o.isLight && o.visible) userLights = true; });
    const solid = this.shading === 'solid';
    this.key.visible = solid || !userLights;
    this.headlight.visible = solid;
    this.headlight.position.copy(this.camera.position); this.headlight.target.position.copy(this.orbit.target);
    this.headlight.target.updateMatrixWorld(true);
    /* shading modes swap materials for the duration of ONE render call and restore them immediately,
       so serialisation / export / inspection never see the display materials */
    const swapped = [];
    if (this.shading !== 'material') {
      const m = solid ? this._solidMat : this._wireMat;
      s.root.traverse(o => { if (o.isMesh && o.visible) { swapped.push(o, o.material); o.material = m; } });
    }
    try { this.renderer.render(this.scene, this.camera); for (const f of this.afterRender) f(); }
    finally { for (let i = 0; i < swapped.length; i += 2) swapped[i].material = swapped[i + 1]; }
    this._drawNav();
  }
  setShading(m) { this.shading = m; this.studio.emit('viewChanged'); this.invalidate(); }
  setOverlay(k, v) { this.overlays[k] = v; this.studio.emit('viewChanged'); this._updateStats(); this.invalidate(); }

  dispose() { this._ro.disconnect(); this.orbit.dispose(); this.tc.dispose(); }
}
