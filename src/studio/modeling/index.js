import { h, icon } from '../ui/dom.js';
import { openMenu } from '../ui/menu.js';
import { MeshEditMode } from './editMode.js';
import { renderMeshPanel } from './panel.js';
import { OPS } from './opsTable.js';
import { MODIFIERS } from '../mesh/modifiers.js';

/* Registers everything modelling-related through the extension registry — the same way VFX, animation and map-design
   systems will plug in (see docs/STUDIO_ARCHITECTURE.md). */
export function registerModeling({ studio, viewport, shell }) {
  const edit = new MeshEditMode(studio, viewport), R = studio.registry;
  R.register('dockTab', 'mesh', { label: 'Mesh', order: 20, render: (body, ctx) => { renderMeshPanel(body, { ...ctx, edit }); (renderMeshPanel.live = () => renderMeshPanel(body, { ...ctx, edit })); } });
  for (const [k, d] of Object.entries(MODIFIERS)) R.register('modifier', k, d);

  /* workspaces: 'ready' ones switch real UI; 'planned' ones are declared so the extension point exists, but stay disabled */
  const WS = [
    ['layout', 'Layout', 'ready', 10], ['modeling', 'Modeling', 'ready', 20], ['uv', 'UV', 'planned', 30], ['shading', 'Shading', 'planned', 40],
    ['animation', 'Animation', 'planned', 50], ['vfx', 'VFX', 'planned', 60], ['map', 'Map', 'planned', 70],
  ];
  for (const [id, label, status, order] of WS) R.register('workspace', id, { label, status, order });
  const setWorkspace = id => {
    const w = R.get('workspace', id); if (!w || w.status !== 'ready') return;
    studio.workspace = id;
    if (id === 'modeling') { shell.setDock(true); shell.dock.show('mesh'); if (!edit.active) edit.enter(); }
    else if (id === 'layout') { if (edit.active) edit.exit(); shell.dock.show('assets'); }
    studio.emit('workspaceChanged');
  };
  const wsBar = h('nav', { class: 'workspaces', 'aria-label': 'Workspaces' });
  const drawWs = () => { wsBar.replaceChildren(...R.list('workspace').map(w => h('button', { class: 'ws' + (studio.workspace === w.id ? ' on' : ''), type: 'button', text: w.label, disabled: w.status !== 'ready' ? true : null,
    title: w.status === 'ready' ? w.label : `${w.label} — planned (extension point registered, not built yet)`, 'aria-pressed': String(studio.workspace === w.id), onclick: () => setWorkspace(w.id) }))); };
  drawWs(); studio.on('workspaceChanged', drawWs); R.on('changed', k => k === 'workspace' && drawWs());
  shell.root.querySelector('.topbar')?.insertBefore(wsBar, shell.root.querySelector('.topbar .proj'));

  /* tool shelf: Edit-mode toggle + edit tools (the latter only visible in edit mode) */
  const shelf = shell.shelf, hr = shelf.querySelector('hr');
  const mk = (ic, label, run, extra = {}) => h('button', { class: 'tool', type: 'button', title: label, 'aria-label': label, 'aria-pressed': 'false', onclick: run, ...extra }, icon(ic, 22), h('span', { class: 'tl', text: label.replace(/ \(.*\)/, '') }));
  const editBtn = mk('edit', 'Edit Mode (Tab)', () => edit.toggle(), { dataset: { role: 'editmode' } });
  const tools = h('div', { class: 'edit-tools' }, mk('box', 'Box Select (B)', () => edit.setSubtool('box'), { dataset: { sub: 'box' } }), mk('loopcut', 'Loop Cut (Ctrl+R)', () => edit.setSubtool('loopcut'), { dataset: { sub: 'loopcut' } }), mk('knife', 'Knife (K)', () => edit.setSubtool('knife'), { dataset: { sub: 'knife' } }));
  shelf.insertBefore(editBtn, hr); shelf.insertBefore(tools, hr);
  const syncUI = () => {
    shell.root.classList.toggle('edit-mode', edit.active);
    editBtn.classList.toggle('on', edit.active); editBtn.setAttribute('aria-pressed', String(edit.active));
    tools.querySelectorAll('[data-sub]').forEach(b => { const on = edit.subtool === b.dataset.sub; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    if (edit.active && studio.workspace !== 'modeling' && false) setWorkspace('modeling');
  };
  const refreshPanel = () => { if (shell.dock?.tab === 'mesh') renderMeshPanel.live?.(); };
  for (const ev of ['modeChanged', 'meshEdit', 'selectionChanged', 'historyChanged']) studio.on(ev, () => { syncUI(); if (ev !== 'historyChanged') refreshPanel(); else refreshPanel(); });
  studio.on('toolChanged', syncUI); syncUI();

  /* right-click / long-press menu while editing */
  edit.contextMenu = (x, y) => {
    const it = n => ({ label: OPS[n].label, shortcut: OPS[n].key, run: () => edit.run(n) });
    openMenu([{ label: 'Select mode', children: [['vert', 'Vertex (1)'], ['edge', 'Edge (2)'], ['face', 'Face (3)']].map(([m, l]) => ({ label: l, checked: () => edit.sel.mode === m, run: () => edit.setSelectMode(m) })) }, { sep: true },
      it('extrude'), it('inset'), it('bevel'), it('bridge'), { sep: true }, it('merge'), it('split'), it('dissolve'), it('delete'), { sep: true },
      { label: 'Loop Cut', shortcut: 'Ctrl+R', run: () => edit.setSubtool('loopcut') }, { label: 'Knife', shortcut: 'K', run: () => edit.setSubtool('knife') }, { sep: true }, it('flip'), it('recalc'), it('smooth'), it('flat')], null, { x, y });
  };
  return edit;
}
