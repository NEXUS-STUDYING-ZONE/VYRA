import { h, icon } from '../ui/dom.js';
import { openMenu } from '../ui/menu.js';
import { MeshEditMode } from './editMode.js';
import { renderMeshPanel } from './panel.js';
import { OPS } from './opsTable.js';
import { MODIFIERS } from '../mesh/modifiers.js';
import { isEditable } from './meshObject.js';

/* Registers everything modelling-related through the extension registry — the same way VFX, animation and map-design
   systems will plug in (see docs/STUDIO_ARCHITECTURE.md). */
export function registerModeling({ studio, viewport, shell }) {
  const edit = new MeshEditMode(studio, viewport), R = studio.registry;
  R.register('dockTab', 'mesh', { label: 'Mesh', order: 20, render: (body, ctx) => { renderMeshPanel(body, { ...ctx, edit }); (renderMeshPanel.live = () => renderMeshPanel(body, { ...ctx, edit })); } });
  for (const [k, d] of Object.entries(MODIFIERS)) R.register('modifier', k, d);

  /* Modeling is a Layout-based workspace: same outliner / inspector / dock, with the Mesh tab open and edit mode on.
     (Workspaces that are not built yet are deliberately NOT registered, so the UI never shows dead tabs.) */
  R.register('workspace', 'modeling', { label: 'Modeling', base: 'layout', order: 20,
    onEnter: () => { shell.setDock?.(true); shell.dock?.show('mesh'); if (!edit.active && isEditable(studio.active)) edit.enter(); },
    onExit: () => { if (edit.active) edit.exit(); shell.dock?.show('assets'); } });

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
