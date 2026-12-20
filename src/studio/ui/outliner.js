import { h, icon, clear } from './dom.js';
import { kindOf } from '../objects/sceneObjects.js';
import { openMenu } from './menu.js';
import { promptText } from './dialogs.js';

/* Scene hierarchy. Rows ARE the real scene objects (no placeholder data). */
export class Outliner {
  constructor(studio, viewport, el) {
    this.studio = studio; this.vp = viewport; this.el = el;
    this.collapsed = new Set();
    this.seen = new Set();
    this.list = h('div', { class: 'tree', role: 'tree', 'aria-label': 'Scene hierarchy' });
    this.search = h('input', { class: 'field wide', type: 'search', placeholder: 'Filter objects…', 'aria-label': 'Filter objects', oninput: () => this.render() });
    el.append(h('div', { class: 'panel-tools' }, this.search), this.list);
    this.list.addEventListener('dragover', e => { if (this._drag) { e.preventDefault(); } });
    this.list.addEventListener('drop', e => { if (e.target === this.list && this._drag) { e.preventDefault(); this.studio.reparent(this._drag, this.studio.root); this._drag = null; } });
    for (const ev of ['sceneChanged', 'selectionChanged', 'sceneReset']) studio.on(ev, () => this.schedule());
  }
  schedule() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this.render(); }); }

  render() {
    const s = this.studio, q = this.search.value.trim().toLowerCase();
    const sel = new Set(s.selection);
    clear(this.list);
    const out = [];
    /* depth-first; a row is reserved before its children so it precedes them, and dropped again if a filter hides the whole branch */
    const walk = (o, depth) => {
      if (o.userData.internal) return false;
      const kids = o.children.filter(c => !c.userData.internal);
      if (!this.seen.has(o.uuid)) { this.seen.add(o.uuid); if (o.userData.assetRoot || o.isBone) this.collapsed.add(o.uuid); }
      const match = !q || o.name.toLowerCase().includes(q), open = !!q || !this.collapsed.has(o.uuid);
      const mark = out.length;
      out.push(null);
      let any = false;
      if (kids.length && open) for (const k of kids) any = walk(k, depth + 1) || any;
      if (q && !match && !any) { out.length = mark; return false; }
      out[mark] = this.row(o, depth, kids.length, sel.has(o), open);
      return true;
    };
    for (const c of s.root.children) walk(c, 0);
    if (!out.length) this.list.append(h('div', { class: 'empty', text: q ? 'No matching objects' : 'The scene is empty. Use Add to create an object.' }));
    for (const r of out) if (r) this.list.append(r);
    this.list.querySelector('.row.active')?.scrollIntoView?.({ block: 'nearest' });   // keep the active row visible after a viewport pick
  }

  row(o, depth, nKids, selected, open) {
    const s = this.studio, kind = kindOf(o), locked = !!o.userData.locked;
    const r = h('div', { class: 'row' + (selected ? ' sel' : '') + (o === s.active ? ' active' : '') + (!o.visible ? ' dim' : ''), role: 'treeitem', 'aria-selected': String(selected), 'aria-level': depth + 1, draggable: 'true', dataset: { uuid: o.uuid } });
    r.style.paddingLeft = 6 + depth * 14 + 'px';
    const tw = h('button', { class: 'tw' + (nKids ? '' : ' none') + (open ? ' open' : ''), type: 'button', tabindex: '-1', 'aria-label': open ? 'Collapse' : 'Expand' }, nKids ? icon('chevron', 12) : null);
    tw.addEventListener('click', e => { e.stopPropagation(); open ? this.collapsed.add(o.uuid) : this.collapsed.delete(o.uuid); this.render(); });
    const name = h('span', { class: 'nm', text: o.name || '(unnamed)' });
    const vis = h('button', { class: 'ib' + (o.visible ? '' : ' off'), type: 'button', 'aria-label': o.visible ? 'Hide' : 'Show', title: o.visible ? 'Hide' : 'Show', 'aria-pressed': String(!o.visible) }, icon(o.visible ? 'eye' : 'eyeoff', 15));
    const lock = h('button', { class: 'ib' + (locked ? ' on' : ''), type: 'button', 'aria-label': locked ? 'Unlock' : 'Lock', title: locked ? 'Unlock' : 'Lock', 'aria-pressed': String(locked) }, icon(locked ? 'lock' : 'unlock', 15));
    vis.addEventListener('click', e => { e.stopPropagation(); s.setVisible([o], !o.visible); });
    lock.addEventListener('click', e => { e.stopPropagation(); s.setLocked([o], !locked); });
    r.append(tw, h('span', { class: 'ki k-' + kind }, icon(kind === 'collection' ? 'folder' : kind, 15)), name, lock, vis);
    r.addEventListener('click', e => s.select(o, { toggle: e.ctrlKey || e.metaKey, additive: e.shiftKey }));
    r.addEventListener('dblclick', e => { if (!e.target.closest('.ib,.tw')) this.rename(o); });
    r.addEventListener('contextmenu', e => { e.preventDefault(); this.menuFor(o, e.clientX, e.clientY); });
    this._longPress(r, o);
    r.addEventListener('dragstart', e => { this._drag = s.selection.includes(o) ? s.topSelected() : [o]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', o.name); });
    r.addEventListener('dragend', () => { this._drag = null; this.list.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
    r.addEventListener('dragover', e => { if (!this._drag || this._drag.some(d => !s.canParent(d, o))) return; e.preventDefault(); r.classList.add('drop'); });
    r.addEventListener('dragleave', () => r.classList.remove('drop'));
    r.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); r.classList.remove('drop'); if (this._drag) { s.reparent(this._drag, o); this._drag = null; } });
    return r;
  }
  _longPress(r, o) {
    let t = 0, x0 = 0, y0 = 0;
    r.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; x0 = e.clientX; y0 = e.clientY; t = setTimeout(() => { this.studio.select(o); this.menuFor(o, x0, y0); }, 520); });
    const stop = e => { if (!e || Math.hypot((e.clientX || x0) - x0, (e.clientY || y0) - y0) > 8 || e.type !== 'pointermove') clearTimeout(t); };
    r.addEventListener('pointermove', stop); r.addEventListener('pointerup', () => clearTimeout(t)); r.addEventListener('pointercancel', () => clearTimeout(t));
  }

  async rename(o) {
    const v = await promptText('Rename', 'Name', o.name, 'Rename');
    if (v) this.studio.rename(o, v);
  }

  menuFor(o, x, y) {
    const s = this.studio;
    if (!s.selection.includes(o)) s.select(o);
    const cols = s.allObjects().filter(c => s.isCollection(c));
    openMenu([
      { label: 'Rename…', run: () => this.rename(o) },
      { label: 'Duplicate', run: () => s.duplicateSelected() },
      { label: 'Delete', run: () => s.deleteSelected() },
      { sep: true },
      { label: 'Focus', run: () => this.vp.focusSelected() },
      { label: o.visible ? 'Hide' : 'Show', run: () => s.setVisible(s.selection, !o.visible) },
      { label: o.userData.locked ? 'Unlock' : 'Lock', run: () => s.setLocked(s.selection, !o.userData.locked) },
      { sep: true },
      { label: 'Parent to Active', disabled: () => s.selection.length < 2, run: () => s.parentToActive() },
      { label: 'Unparent', disabled: () => o.parent === s.root, run: () => s.unparent() },
      { label: 'Move to Collection', disabled: () => !cols.length, children: cols.map(c => ({ label: c.name, run: () => s.reparent(s.topSelected(), c) })) },
    ], null, { x, y });
  }
}
