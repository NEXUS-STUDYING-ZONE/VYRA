import { h, icon } from './dom.js';
import { buildMenubar, buildHamburger, openMenu, closeMenus } from './menu.js';
import { dialog, promptText, confirmDialog, toast } from './dialogs.js';
import { Outliner } from './outliner.js';
import { Inspector } from './inspector.js';
import { Dock } from './dock.js';
import { Workspaces } from './workspaces.js';
import { StudioApi } from '../script/api.js';
import { ScriptPanel } from '../script/panel.js';
import { PRIMITIVES, createPrimitive } from '../objects/primitives.js';
import { LIGHT_TYPES, TEMPLATES, createLight, createCamera } from '../objects/sceneObjects.js';
import { importGLTF, exportGLB, verifyExport, exportWarnings, download } from '../io/gltf.js';

const TOOLS = [['select', 'Select', 'select', 'Q'], ['move', 'Move', 'move', 'W'], ['rotate', 'Rotate', 'rotate', 'E'], ['scale', 'Scale', 'scale', 'R']];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Ctrl';
const stamp = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Application shell: layout, menus, tool shelf, shortcuts, project / import / export flows, desktop + tablet layouts. */
export class Shell {
  /** The shell is built BEFORE the renderer exists (the renderer binds to the <canvas id="c"> created here);
      attach(viewport) completes the wiring afterwards. */
  constructor({ studio, project, root }) {
    this.studio = studio; this.project = project; this.vp = null; this.root = root;
    this.layout = { dock: true, labels: false };
    this.compactMQ = matchMedia('(max-width: 980px)');
    this.buildUI();
    this.buildShortcuts();
    this.bindStudio();
    this.bindDnD();
    this.compactMQ.addEventListener('change', () => this.applyCompact());
    this.applyCompact();
    this.updateAll();
    addEventListener('beforeunload', e => { if (studio.project.dirty) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ================= layout ================= */
  buildUI() {
    const s = this.studio, root = this.root;
    this.nameBtn = h('button', { class: 'pname', type: 'button', title: 'Rename project', onclick: () => this.renameProject() });
    this.status = h('span', { class: 'status' });
    this.undoBtn = this.ib('undo', 'Undo', () => s.undo(), `${MOD}+Z`);
    this.redoBtn = this.ib('redo', 'Redo', () => s.redo(), `${MOD}+Shift+Z`);
    this.saveBtn = this.ib('save', 'Save project', () => this.save(), `${MOD}+S`);
    this.shadeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Viewport shading' },
      [['solid', 'Solid'], ['material', 'Material'], ['wire', 'Wire']].map(([v, l]) => h('button', { class: 'sg', type: 'button', text: l, dataset: { v }, title: `${l} shading`, onclick: () => this.vp.setShading(v) })));
    this.overlayBtn = this.ib('layers', 'Viewport overlays', () => openMenu(this.overlayItems(), this.overlayBtn, { align: 'right' }));
    this.fullBtn = this.ib('full', 'Fullscreen', () => this.fullscreen());
    if (!document.fullscreenEnabled) this.fullBtn.hidden = true;
    this.outBtn = h('button', { class: 'btn sm compact-only', type: 'button', onclick: () => this.drawer('outliner') }, icon('sidebar', 15), ' Outliner');
    this.propBtn = h('button', { class: 'btn sm compact-only', type: 'button', onclick: () => this.drawer('inspector') }, icon('sliders', 15), ' Properties');

    this.menubar = buildMenubar(this.menus());
    this.burger = buildHamburger(this.menus());
    const top = h('header', { class: 'topbar' },
      h('div', { class: 'logo', title: 'VYRA Studio' }, h('b', { text: 'V' }), h('span', { text: 'Studio' })),
      this.burger, this.menubar,
      h('div', { class: 'proj' }, this.nameBtn, this.status),
      h('span', { class: 'grow' }),
      this.outBtn, this.propBtn, this.undoBtn, this.redoBtn, this.saveBtn, this.shadeSeg, this.overlayBtn, this.fullBtn);

    this.toolButtons = TOOLS.map(([id, label, ic, key]) => {
      const b = h('button', { class: 'tool', type: 'button', title: `${label} (${key})`, 'aria-label': label, 'aria-pressed': 'false', dataset: { tool: id }, onclick: () => s.setTool(id) }, icon(ic, 22), h('span', { class: 'tl', text: label }));
      return b;
    });
    this.spaceBtn = h('button', { class: 'tool sm', type: 'button', title: 'Toggle Global / Local transform space', onclick: () => s.setSpace(s.settings.space === 'world' ? 'local' : 'world') }, icon('space', 20), h('span', { class: 'tl' }));
    this.snapBtn = h('button', { class: 'tool sm', type: 'button', title: 'Toggle snapping to increments', onclick: () => s.setSnap({ enabled: !s.settings.snap.enabled }) }, icon('magnet', 20), h('span', { class: 'tl', text: 'Snap' }));
    this.shelf = h('aside', { class: 'toolshelf', 'aria-label': 'Tools' }, this.toolButtons, h('hr'), this.spaceBtn, this.snapBtn, h('span', { class: 'grow' }),
      h('button', { class: 'tool sm', type: 'button', title: 'Expand / collapse tool labels', 'aria-label': 'Toggle tool labels', onclick: () => { this.layout.labels = !this.layout.labels; root.classList.toggle('labels', this.layout.labels); } }, icon('chevron', 16)));

    this.vpEl = h('main', { class: 'vp', id: 'vp' }, h('canvas', { id: 'c', tabindex: '0', 'aria-label': '3D viewport' }));
    this.quick = h('div', { class: 'quickbar', role: 'toolbar', 'aria-label': 'Quick actions' },
      this.ib('undo', 'Undo', () => s.undo()), this.ib('redo', 'Redo', () => s.redo()),
      this.ib('copy', 'Duplicate', () => s.duplicateSelected()), this.ib('trash', 'Delete', () => s.deleteSelected()), this.ib('focus', 'Focus selected', () => this.vp.focusSelected()));

    this.outEl = h('div', { class: 'body' }); this.insEl = h('div', { class: 'body' });
    this.right = h('aside', { class: 'right', 'aria-label': 'Scene and properties' },
      h('div', { class: 'grip grip-l', title: 'Drag to resize' }),
      h('section', { class: 'panel outliner' }, h('header', {}, h('b', { text: 'Outliner' }), h('span', { class: 'grow' }), this.ib('plus', 'Add collection', () => s.addCollection()), h('button', { class: 'icon-btn compact-only', type: 'button', 'aria-label': 'Close panel', onclick: () => this.drawer(null) }, icon('close', 16))), this.outEl),
      h('div', { class: 'grip grip-h', title: 'Drag to resize' }),
      h('section', { class: 'panel inspector' }, h('header', {}, h('b', { text: 'Properties' }), h('span', { class: 'grow' }), h('button', { class: 'icon-btn compact-only', type: 'button', 'aria-label': 'Close panel', onclick: () => this.drawer(null) }, icon('close', 16))), this.insEl));

    this.dockEl = h('footer', { class: 'dock' }, h('div', { class: 'grip grip-t', title: 'Drag to resize' }));
    root.append(top, this.shelf, this.vpEl, this.right, this.dockEl, h('div', { class: 'scrim', onclick: () => this.drawer(null) }));
    root.querySelector('#vp').append(this.quick);

    this.input = h('input', { type: 'file', accept: '.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.ktx2', multiple: true, hidden: true });
    this.input.addEventListener('change', () => { this.importFiles([...this.input.files]); this.input.value = ''; });
    root.append(this.input);
    this.grips();
  }
  /** second construction phase: panels that need the viewport */
  attach(viewport) {
    const s = this.studio;
    this.vp = viewport;
    this.outliner = new Outliner(s, viewport, this.outEl);
    this.inspector = new Inspector(s, viewport, this.insEl);
    this.dock = new Dock(s, viewport, this.dockEl, { toggleDock: () => this.toggleDock(), importFiles: () => this.importFiles() });
    viewport.onContextMenu = (x, y, hit) => this.contextMenu(x, y, hit);
    this.workspaces = new Workspaces({ studio: s, viewport, root: this.root, topbar: this.root.querySelector('.topbar'), anchor: this.menubar });
    this.api = new StudioApi({ studio: s, shell: this });
    this.script = new ScriptPanel({ studio: s, api: this.api, root: this.root, topbar: this.root.querySelector('.topbar') });
    this.applyCompact();
    this.updateAll();
  }
  ib(ic, label, run, key) {
    return h('button', { class: 'icon-btn', type: 'button', title: key ? `${label} (${key})` : label, 'aria-label': label, onclick: run }, icon(ic, 19));
  }

  grips() {
    const root = this.root;
    const drag = (el, move) => el.addEventListener('pointerdown', e => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); document.body.classList.add('resizing');
      const mv = ev => move(ev), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); this.vp?.resize(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    drag(this.right.querySelector('.grip-l'), e => root.style.setProperty('--right-w', Math.max(240, Math.min(innerWidth * 0.6, innerWidth - e.clientX)) + 'px'));
    drag(this.dockEl.querySelector('.grip-t'), e => { this.setDock(true); root.style.setProperty('--dock-h', Math.max(110, Math.min(innerHeight * 0.7, innerHeight - e.clientY)) + 'px'); });
    drag(this.right.querySelector('.grip-h'), e => { const r = this.right.getBoundingClientRect(); this.right.querySelector('.outliner').style.flex = `0 0 ${Math.max(80, Math.min(r.height - 120, e.clientY - r.top))}px`; });
  }

  /* ================= responsive ================= */
  applyCompact() {
    const c = this.compactMQ.matches;
    this.root.classList.toggle('compact', c);
    this.root.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);
    this.menubar.hidden = c; this.burger.hidden = !c;
    if (c) { this.setDock(false); } else { this.drawer(null); this.setDock(true); }
    this.vp?.resize();
  }
  drawer(which) {
    this.right.dataset.show = which || '';
    this.root.classList.toggle('drawer-open', !!which);
    closeMenus();
    setTimeout(() => this.vp?.resize(), 0);
  }
  setDock(open) { this.layout.dock = open; this.root.classList.toggle('dock-collapsed', !open); setTimeout(() => this.vp?.resize(), 0); }
  toggleDock() { this.setDock(!this.layout.dock); }
  fullscreen() { try { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); } catch (e) { toast('Fullscreen is not available here', 'warn'); } }

  /* ================= state -> UI ================= */
  bindStudio() {
    const s = this.studio;
    for (const ev of ['historyChanged', 'projectChanged', 'toolChanged', 'settingsChanged', 'viewChanged', 'selectionChanged', 'autosaved']) s.on(ev, () => this.updateAll());
    s.on('gizmoDragging', on => document.body.classList.toggle('gizmo-drag', on));
    s.on('log', e => { if (e.level === 'error') toast(e.msg, 'error', 5200); else if (e.level === 'warn') toast(e.msg, 'warn'); });
    setInterval(() => this.updateStatus(), 15000);
  }
  updateAll() {
    const s = this.studio;
    this.undoBtn.disabled = !s.history.canUndo; this.redoBtn.disabled = !s.history.canRedo;
    this.quick.children[0].disabled = !s.history.canUndo; this.quick.children[1].disabled = !s.history.canRedo;
    this.quick.children[2].disabled = this.quick.children[3].disabled = this.quick.children[4].disabled = !s.selection.length;
    this.undoBtn.title = `Undo${s.history.undos.length ? ': ' + s.history.undos.at(-1).name : ''} (${MOD}+Z)`;
    this.redoBtn.title = `Redo${s.history.redos.length ? ': ' + s.history.redos.at(-1).name : ''} (${MOD}+Shift+Z)`;
    this.toolButtons.forEach(b => { const on = b.dataset.tool === s.tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    this.spaceBtn.querySelector('.tl').textContent = s.settings.space === 'world' ? 'Global' : 'Local';
    this.spaceBtn.classList.toggle('on', s.settings.space === 'local');
    this.snapBtn.classList.toggle('on', s.settings.snap.enabled); this.snapBtn.setAttribute('aria-pressed', String(s.settings.snap.enabled));
    this.shadeSeg.querySelectorAll('.sg').forEach(b => { const on = b.dataset.v === this.vp?.shading; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    this.updateStatus();
  }
  updateStatus() {
    const p = this.studio.project;
    this.nameBtn.textContent = p.name;
    document.title = `${p.dirty ? '• ' : ''}${p.name} — VYRA Studio`;
    this.status.className = 'status' + (p.dirty ? ' dirty' : '');
    this.status.textContent = p.dirty ? '● Unsaved changes' : p.savedAt ? `Saved ${stamp(p.savedAt)}` : 'New project';
  }

  /* ================= menus ================= */
  menus() {
    const s = this.studio, vp = this.vp, sel = () => !s.selection.length;
    const prim = PRIMITIVES.map(p => ({ label: p.label, run: () => s.addPrimitive(p.id) }));
    const views = [['Front', 'front', 'Numpad 1'], ['Back', 'back', ''], ['Right', 'right', 'Numpad 3'], ['Left', 'left', ''], ['Top', 'top', 'Numpad 7'], ['Bottom', 'bottom', '']];
    return [
      { label: 'File', items: () => [
        { label: 'New Project', children: Object.entries(TEMPLATES).map(([id, t]) => ({ label: t.label, run: () => this.newProject(id) })) },
        { label: 'Open Project…', run: () => this.openProject() },
        { label: 'Save', shortcut: `${MOD}+S`, run: () => this.save() },
        { label: 'Save As…', run: () => this.save(true) },
        { sep: true },
        { label: 'Import GLB / glTF…', run: () => this.importFiles() },
        { label: 'Export GLB…', run: () => this.exportGLB() },
      ] },
      { label: 'Edit', items: () => [
        { label: 'Undo', shortcut: `${MOD}+Z`, disabled: () => !s.history.canUndo, run: () => s.undo() },
        { label: 'Redo', shortcut: `${MOD}+Shift+Z`, disabled: () => !s.history.canRedo, run: () => s.redo() },
        { sep: true },
        { label: 'Duplicate', shortcut: `${MOD}+D`, disabled: sel, run: () => s.duplicateSelected() },
        { label: 'Delete', shortcut: 'Del', disabled: sel, run: () => s.deleteSelected() },
      ] },
      { label: 'Add', items: () => [
        { label: 'Mesh', children: prim },
        { label: 'Light', children: LIGHT_TYPES.map(l => ({ label: l.label, run: () => s.addLight(l.id) })) },
        { label: 'Camera', run: () => s.addCamera() },
        { label: 'Empty', run: () => s.addEmpty() },
        { label: 'Collection', run: () => s.addCollection() },
      ] },
      { label: 'Object', items: () => [
        { label: 'Group', shortcut: `${MOD}+G`, disabled: sel, run: () => s.group() },
        { label: 'Ungroup', shortcut: `${MOD}+Shift+G`, disabled: sel, run: () => s.ungroup() },
        { label: 'Parent to Active', shortcut: `${MOD}+P`, disabled: () => s.selection.length < 2, run: () => s.parentToActive() },
        { label: 'Unparent', shortcut: 'Alt+P', disabled: sel, run: () => s.unparent() },
        { sep: true },
        { label: 'Hide Selected', shortcut: 'H', disabled: sel, run: () => s.setVisible(s.selection, false) },
        { label: 'Show All', shortcut: 'Alt+H', run: () => s.showAll() },
        { label: 'Lock Selected', disabled: sel, run: () => s.setLocked(s.selection, true) },
        { label: 'Unlock Selected', disabled: sel, run: () => s.setLocked(s.selection, false) },
        { sep: true },
        { label: 'Reset Transform', disabled: sel, run: () => s.resetTransform() },
      ] },
      { label: 'Select', items: () => [
        { label: 'All', shortcut: `${MOD}+A`, run: () => s.selectAll() },
        { label: 'None', shortcut: 'Alt+A', disabled: sel, run: () => s.deselectAll() },
        { label: 'Invert', shortcut: `${MOD}+I`, run: () => s.invertSelection() },
        { sep: true },
        { label: 'Children', disabled: sel, run: () => { const out = []; s.topSelected().forEach(o => o.traverse(c => { if (c !== o && !c.userData.internal) out.push(c); })); s.select(out); } },
        { label: 'Parent', disabled: () => !s.active || s.active.parent === s.root, run: () => s.select(s.active.parent) },
      ] },
      { label: 'View', items: () => [
        { label: 'Frame Selected', shortcut: 'F', run: () => vp.focusSelected() },
        { label: 'Frame All', shortcut: 'Home', run: () => vp.frameAll() },
        { sep: true },
        { label: 'Viewpoint', children: views.map(([l, v, k]) => ({ label: l, shortcut: k, run: () => vp.setView(v) })) },
        { label: 'Orthographic', shortcut: 'Numpad 5', checked: () => vp.isOrtho, run: () => vp.toggleOrtho() },
        { label: 'Shading', children: [['solid', 'Solid'], ['material', 'Material Preview'], ['wire', 'Wireframe']].map(([v, l]) => ({ label: l, checked: () => vp.shading === v, run: () => vp.setShading(v) })) },
        { label: 'Overlays', children: this.overlayItems() },
        { sep: true },
        { label: 'Fullscreen', hidden: () => !document.fullscreenEnabled, run: () => this.fullscreen() },
      ] },
      { label: 'Window', items: () => [
        { label: 'Outliner', run: () => (this.compactMQ.matches ? this.drawer('outliner') : this.right.querySelector('.outliner').scrollIntoView()) },
        { label: 'Properties', run: () => (this.compactMQ.matches ? this.drawer('inspector') : this.right.querySelector('.inspector').scrollIntoView()) },
        { label: 'Bottom Dock', checked: () => this.layout.dock, run: () => this.toggleDock() },
        { label: 'Tool Labels', checked: () => this.layout.labels, run: () => { this.layout.labels = !this.layout.labels; this.root.classList.toggle('labels', this.layout.labels); } },
        { sep: true },
        { label: 'Reset Layout', run: () => { ['--right-w', '--dock-h'].forEach(k => this.root.style.removeProperty(k)); this.right.querySelector('.outliner').style.flex = ''; this.setDock(!this.compactMQ.matches); } },
      ] },
      { label: 'Help', items: () => [
        { label: 'Keyboard Shortcuts', run: () => this.shortcutHelp() },
        { label: 'About VYRA Studio', run: () => this.about() },
      ] },
    ];
  }
  overlayItems() {
    const vp = this.vp;
    return [['grid', 'Grid'], ['axes', 'Axis lines'], ['outline', 'Selection outlines'], ['origins', 'Object origins'], ['helpers', 'Lights, cameras & empties'], ['stats', 'Statistics']]
      .map(([k, l]) => ({ label: l, checked: () => vp.overlays[k], run: () => vp.setOverlay(k, !vp.overlays[k]) }));
  }
  contextMenu(x, y, hit) {
    const s = this.studio;
    const items = s.selection.length ? [
      { label: 'Duplicate', run: () => s.duplicateSelected() }, { label: 'Delete', run: () => s.deleteSelected() },
      { label: 'Focus', run: () => this.vp.focusSelected() }, { sep: true },
      { label: 'Group', run: () => s.group() }, { label: 'Parent to Active', disabled: () => s.selection.length < 2, run: () => s.parentToActive() }, { label: 'Unparent', run: () => s.unparent() },
      { sep: true }, { label: 'Hide', run: () => s.setVisible(s.selection, false) }, { label: 'Lock', run: () => s.setLocked(s.selection, true) },
      { label: 'Reset Transform', run: () => s.resetTransform() },
    ] : [
      { label: 'Add', children: [{ label: 'Mesh', children: PRIMITIVES.map(p => ({ label: p.label, run: () => s.addPrimitive(p.id) })) }, { label: 'Light', children: LIGHT_TYPES.map(l => ({ label: l.label, run: () => s.addLight(l.id) })) }, { label: 'Camera', run: () => s.addCamera() }, { label: 'Empty', run: () => s.addEmpty() }] },
      { label: 'Frame All', run: () => this.vp.frameAll() }, { label: 'Show All', run: () => s.showAll() },
    ];
    openMenu(items, null, { x, y });
  }

  /* ================= shortcuts ================= */
  buildShortcuts() {
    const s = this.studio, vp = this.vp;
    const D = (code, mods, label, text, run) => ({ code, ...mods, label, text, run });
    this.keys = [
      D('KeyZ', { mod: 1 }, 'Undo', `${MOD}+Z`, () => s.undo()),
      D('KeyZ', { mod: 1, shift: 1 }, 'Redo', `${MOD}+Shift+Z`, () => s.redo()),
      D('KeyY', { mod: 1 }, 'Redo', `${MOD}+Y`, () => s.redo()),
      D('KeyS', { mod: 1 }, 'Save', `${MOD}+S`, () => this.save()),
      D('KeyS', { mod: 1, shift: 1 }, 'Save As', `${MOD}+Shift+S`, () => this.save(true)),
      D('KeyD', { mod: 1 }, 'Duplicate', `${MOD}+D`, () => s.duplicateSelected()),
      D('KeyA', { mod: 1 }, 'Select all', `${MOD}+A`, () => s.selectAll()),
      D('KeyA', { alt: 1 }, 'Deselect all', 'Alt+A', () => s.deselectAll()),
      D('KeyI', { mod: 1 }, 'Invert selection', `${MOD}+I`, () => s.invertSelection()),
      D('KeyG', { mod: 1 }, 'Group', `${MOD}+G`, () => s.group()),
      D('KeyG', { mod: 1, shift: 1 }, 'Ungroup', `${MOD}+Shift+G`, () => s.ungroup()),
      D('KeyP', { mod: 1 }, 'Parent to active', `${MOD}+P`, () => s.parentToActive()),
      D('KeyP', { alt: 1 }, 'Unparent', 'Alt+P', () => s.unparent()),
      D('Delete', {}, 'Delete', 'Del', () => s.deleteSelected()), D('Backspace', {}, 'Delete', 'Backspace', () => s.deleteSelected()), D('KeyX', {}, 'Delete', 'X', () => s.deleteSelected()),
      D('KeyH', {}, 'Hide selected', 'H', () => s.setVisible(s.selection, false)), D('KeyH', { alt: 1 }, 'Show all', 'Alt+H', () => s.showAll()),
      D('KeyQ', {}, 'Select tool', 'Q', () => s.setTool('select')), D('KeyW', {}, 'Move tool', 'W', () => s.setTool('move')),
      D('KeyE', {}, 'Rotate tool', 'E', () => s.setTool('rotate')), D('KeyR', {}, 'Scale tool', 'R', () => s.setTool('scale')),
      D('KeyF', {}, 'Frame selected', 'F', () => vp.focusSelected()), D('Home', {}, 'Frame all', 'Home', () => vp.frameAll()),
      D('Numpad1', {}, 'Front view', 'Numpad 1', () => vp.setView('front')), D('Numpad1', { mod: 1 }, 'Back view', `${MOD}+Numpad 1`, () => vp.setView('back')),
      D('Numpad3', {}, 'Right view', 'Numpad 3', () => vp.setView('right')), D('Numpad3', { mod: 1 }, 'Left view', `${MOD}+Numpad 3`, () => vp.setView('left')),
      D('Numpad7', {}, 'Top view', 'Numpad 7', () => vp.setView('top')), D('Numpad7', { mod: 1 }, 'Bottom view', `${MOD}+Numpad 7`, () => vp.setView('bottom')),
      D('Numpad5', {}, 'Toggle perspective / orthographic', 'Numpad 5', () => vp.toggleOrtho()),
      D('Escape', {}, 'Cancel the gizmo drag in progress', 'Esc', () => vp.cancelDrag()),
    ];
    addEventListener('keydown', e => {
      if (document.querySelector('.dialog-back')) return;
      if (e.target.closest?.('input,textarea,select,[contenteditable="true"]')) return;
      if (e.isComposing) return;
      const mod = e.ctrlKey || e.metaKey, shift = e.shiftKey, alt = e.altKey;
      const hit = this.keys.find(k => k.code === e.code && !!k.mod === mod && !!k.shift === shift && !!k.alt === alt);
      if (!hit) return;
      e.preventDefault(); hit.run();
    });
  }
  shortcutHelp() {
    const seen = new Set(), rows = [];
    for (const k of this.keys) { const key = k.label; if (seen.has(key + k.text)) continue; seen.add(key + k.text); rows.push([k.label, k.text]); }
    const merged = new Map(); rows.forEach(([l, t]) => merged.set(l, [...(merged.get(l) || []), t]));
    dialog({ title: 'Keyboard shortcuts', width: 520, body: [h('dl', { class: 'info keys' }, [...merged].flatMap(([l, t]) => [h('dt', { text: l }), h('dd', { text: t.join('  /  ') })])),
      h('p', { class: 'note', text: 'Touch: tap to select, drag a gizmo handle to transform, one finger orbits, two fingers pan and pinch to zoom, long-press for the context menu. Every action above is also in the menus or the quick-action bar.' })] });
  }
  about() {
    dialog({ title: 'VYRA Studio', width: 520, body: [
      h('p', { class: 'dlg-text', text: 'A browser 3D creation workspace built on the VYRA renderer (three.js, WebGPU with WebGL2 fallback).' }),
      h('div', { class: 'grp-l', text: 'Working now' }),
      h('p', { class: 'dlg-text', text: 'Mesh edit mode (Tab: vertex / edge / face select, extrude, inset, bevel, loop cut, knife, bridge, merge, dissolve, proportional editing, normals) with a non-destructive modifier stack (subdivision, mirror, array, solidify), scene editing (primitives, lights, cameras, empties, collections, groups, parenting), move / rotate / scale gizmos with snapping, multi-selection, undo / redo, numeric Inspector, basic material properties, project save / autosave / recovery, GLB / glTF import and verified GLB export, touch navigation.' }),
      h('div', { class: 'grp-l', text: 'Not implemented yet' }),
      h('p', { class: 'dlg-text', text: 'Sculpting, UV editor, vertex bevel / loose-edge tools, texture assignment UI, node materials, animation / map workspaces. They are intentionally absent from the interface rather than shown as non-working buttons.' })] });
  }

  /* ================= project ================= */
  async ensureDiscard(action) {
    if (!this.studio.project.dirty) return true;
    return confirmDialog('Unsaved changes', `"${this.studio.project.name}" has unsaved changes. ${action} and discard them?`, 'Discard changes', true);
  }
  async newProject(template) {
    if (!(await this.ensureDiscard('Create a new project'))) return;
    try { await this.project.newProject(template); this.vp.frameAll(); } catch (e) { this.studio.report('error', `New project failed: ${e.message}`); }
  }
  async renameProject() {
    const v = await promptText('Project name', 'Name', this.studio.project.name, 'Rename');
    if (v) { this.studio.project.name = v; this.studio.markDirty(); }
  }
  async save(as = false) {
    const s = this.studio;
    try {
      let name = s.project.name;
      if (as || !s.project.id) { const v = await promptText(as ? 'Save project as' : 'Save project', 'Project name', name === 'Untitled' ? 'My Scene' : name, 'Save'); if (!v) return; name = v; }
      if (as) s.project.id = null;
      await this.project.save(name);
      toast(`Saved "${name}"`, 'ok');
    } catch (e) { s.report('error', `Save failed: ${e.message}`); }
  }
  async openProject() {
    let list;
    try { list = await this.project.list(); } catch (e) { this.studio.report('error', `Cannot read saved projects: ${e.message}`); return; }
    const body = h('div', { class: 'proj-list' });
    let dlgClose;
    const draw = () => {
      body.replaceChildren(...(list.length ? list.map(p => h('div', { class: 'pl' },
        h('button', { class: 'pl-main', type: 'button', onclick: async () => { if (!(await this.ensureDiscard('Open another project'))) return; document.querySelector('.dialog-back .icon-btn')?.click(); try { await this.project.open(p.id); this.vp.frameAll(); } catch (e) { this.studio.report('error', `Open failed: ${e.message}`); } } },
          h('b', { text: p.name }), h('span', { class: 'dim', text: `${new Date(p.updatedAt).toLocaleString()} · ${(p.size / 1024).toFixed(0)} KB` })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${p.name}`, title: 'Delete project', onclick: async () => { if (await confirmDialog('Delete project', `Delete "${p.name}" permanently?`, 'Delete', true)) { await this.project.remove(p.id); list = list.filter(x => x.id !== p.id); if (this.studio.project.id === p.id) this.studio.project.id = null; draw(); } } }, icon('trash', 16))))
        : [h('div', { class: 'note', text: 'No saved projects yet. Use File > Save.' })]));
    };
    draw();
    dialog({ title: 'Open project', body, buttons: [{ label: 'Close', primary: true }], width: 480 });
  }
  async offerRecovery() {
    try {
      const rec = await this.project.findRecovery();
      if (!rec) return;
      const ok = await confirmDialog('Recover unsaved work?', `An autosave of "${rec.name}" from ${new Date(rec.savedAt).toLocaleString()} was found. Restore it?`, 'Restore');
      if (ok) await this.project.recover(rec); else await this.project.discardRecovery();
      this.vp.frameAll();
    } catch (e) { this.studio.report('warn', `Recovery check failed: ${e.message}`); }
  }

  /* ================= import / export ================= */
  importFiles(files) {
    if (!files) { this.input.click(); return; }
    return this._import(files);
  }
  async _import(files, at) {
    const s = this.studio;
    const resources = new Map(files.map(f => [f.name, f]));
    const models = files.filter(f => /\.(glb|gltf)$/i.test(f.name));
    if (!models.length) { s.report('error', `Unsupported file${files.length > 1 ? 's' : ''}: ${files.map(f => f.name).join(', ')}. Studio imports .glb and .gltf.`); return; }
    for (const f of models) {
      s.report('info', `Importing ${f.name} (${(f.size / 1048576).toFixed(1)} MB)…`);
      toast(`Importing ${f.name}…`, 'info', 1800);
      const r = await importGLTF(f, f.name, resources);
      if (!r.ok) { s.report('error', `Import failed — ${f.name}: ${r.error}`); continue; }
      if (at) r.root.position.set(at.x, 0, at.z);
      r.root.updateMatrix();
      s.addObject(r.root, { parent: s.root, label: `Import ${r.root.name}` });
      this.vp.frame([r.root]);
      const m = r.summary;
      s.report('info', `Imported ${r.root.name}: ${m.meshes} meshes${m.skinned ? ` (${m.skinned} skinned, ${m.bones} bones)` : ''}, ${m.triangles.toLocaleString()} triangles, ${m.clips} animation clips`);
      if (m.missingTextures) s.report('warn', `${r.root.name}: ${m.missingTextures} texture(s) could not be loaded (add the texture files to the same drop)`);
      toast(`Imported ${r.root.name}`, 'ok');
    }
  }
  async exportGLB() {
    const s = this.studio;
    if (!s.allObjects().some(o => o.isMesh || o.isLight || o.isCamera)) { s.report('warn', 'Nothing to export: the scene has no meshes, lights or cameras.'); return; }
    const warn = exportWarnings(s.root);
    const status = h('div', { class: 'note', text: 'Exporting and verifying by re-importing the result…' });
    let result = null;
    const body = [status, warn.length ? h('ul', { class: 'warn-list' }, warn.map(w => h('li', { text: w }))) : null];
    const done = dialog({ title: 'Export GLB', body, width: 520, buttons: [{ label: 'Close' }, { label: 'Download GLB', primary: true, run: () => { if (!result) return false; download(result.data, `${s.project.name.replace(/[^\w\- ]+/g, '').trim() || 'scene'}.glb`, 'model/gltf-binary'); return false; } }] });
    try {
      const data = await exportGLB(s.root);
      const v = await verifyExport(s.root, data);
      result = { data };
      status.className = 'note ' + (v.ok ? 'ok' : 'bad');
      status.textContent = v.ok
        ? `Verified: re-importing the file gave the same ${v.after.m} meshes, ${v.after.v.toLocaleString()} vertices, ${v.after.t.toLocaleString()} triangles${v.after.sk ? `, ${v.after.sk} skinned meshes, ${v.after.b} bones` : ''} (${(data.byteLength / 1024).toFixed(0)} KB).`
        : `Exported (${(data.byteLength / 1024).toFixed(0)} KB) but the re-import differs: ${v.problems.join('; ')}. Review before using this file.`;
      s.report(v.ok ? 'info' : 'warn', `GLB export ${v.ok ? 'verified' : 'has differences'}: ${v.ok ? 'round-trip OK' : v.problems.join('; ')}`);
    } catch (e) {
      status.className = 'note bad'; status.textContent = `Export failed: ${e.message}`;
      s.report('error', `GLB export failed: ${e.message}`);
    }
    await done;
  }

  /* ================= drag & drop ================= */
  bindDnD() {
    const vp = this.vpEl, s = this.studio;
    vp.addEventListener('dragover', e => { const t = e.dataTransfer?.types || []; if (t.includes('Files') || t.includes('text/vyra-add')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; vp.classList.add('dropping'); } });
    vp.addEventListener('dragleave', e => { if (e.target === vp || e.target.id === 'c') vp.classList.remove('dropping'); });
    vp.addEventListener('drop', async e => {
      e.preventDefault(); vp.classList.remove('dropping');
      const at = this.vp.groundPoint(e.clientX, e.clientY);
      const add = e.dataTransfer.getData('text/vyra-add');
      if (add) {
        const [kind, id] = add.split(':');
        const o = kind === 'prim' ? createPrimitive(id) : kind === 'light' ? createLight(id) : kind === 'camera' ? createCamera() : null;
        if (!o) return;
        if (at) { o.position.x = at.x; o.position.z = at.z; o.updateMatrix(); }
        s.addObject(o, { parent: s.root });
      } else if (e.dataTransfer.files?.length) await this._import([...e.dataTransfer.files], at);
    });
  }
}
