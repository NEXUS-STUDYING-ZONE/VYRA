/* Workspace switcher (Blender-style tabs in the top bar). Each workspace re-purposes the same shell regions:
   Layout = the 3D scene tools, VFX / SFX / Skill = FX authoring. Only workspaces that really exist are listed. */
import { h } from './dom.js';
import { FxRuntime } from '../fx/runtime.js';
import { VfxPanel } from './vfxpanel.js';
import { SfxPanel } from './sfxpanel.js';
import { SkillPanel } from './skillpanel.js';

export class Workspaces {
  constructor({ studio, viewport, root, topbar, anchor }) {
    this.s = studio; this.vp = viewport; this.root = root; this.ws = 'layout';
    this.rt = new FxRuntime(studio, viewport);
    this.right = h('aside', { class: 'right fxright', 'aria-label': 'FX panels' });
    this.dock = h('footer', { class: 'dock fxdock' });
    this.main = h('main', { class: 'sfxmain', 'aria-label': 'Sound editor' });
    root.append(this.right, this.dock, this.main);
    this.panels = { vfx: new VfxPanel(studio, this.rt, this.right, this.dock), sfx: new SfxPanel(studio, this.main, this.right, this.dock), skill: new SkillPanel(studio, this.rt, viewport, this.right, this.dock) };
    /* built-in FX workspaces + workspaces contributed through studio.registry ('workspace': { label, base?:'layout', onEnter, onExit }) */
    this.tabs = h('nav', { class: 'ws-tabs', role: 'tablist', 'aria-label': 'Workspaces' });
    this.buildTabs();
    studio.registry.on('changed', k => { if (k === 'workspace') { this.buildTabs(); this.mark(); } });
    anchor.after(this.tabs);
    this.panelBtn = h('button', { class: 'btn sm compact-only ws-panelbtn', type: 'button', text: 'Panels', onclick: () => this.right.classList.toggle('open') });
    this.tabs.after(this.panelBtn);
    try { const w = localStorage.getItem('vyra.studio.ws'); if (w && this.defs.some(d => d[0] === w) && !this.s.registry.get('workspace', w)) this.set(w); else this.set('layout'); } catch (_) { this.set('layout'); }
  }
  buildTabs() {
    const ext = this.s.registry.list('workspace');
    this.defs = [['layout', 'Layout'], ...ext.map(w => [w.id, w.label]), ['vfx', 'VFX'], ['sfx', 'SFX'], ['skill', 'Skill']];
    this.tabs.replaceChildren(...this.defs.map(([id, label]) => h('button', { class: 'ws-tab', role: 'tab', type: 'button', text: label, dataset: { ws: id }, onclick: () => this.set(id) })));
  }
  mark() { this.tabs.querySelectorAll('.ws-tab').forEach(b => { const on = b.dataset.ws === this.ws; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }); }
  set(id) {
    const prev = this.s.registry.get('workspace', this.ws), next = this.s.registry.get('workspace', id), base = next?.base ?? id;
    if (prev && prev.id !== id) prev.onExit?.();
    this.ws = id; this.s.workspace = id; this.root.dataset.ws = base; this.root.dataset.sub = id; this.right.classList.remove('open');
    this.mark();
    this.rt.setActive(base === 'vfx');
    this.panels.sfx.show(base === 'sfx'); this.panels.skill.show(base === 'skill');
    if (base === 'vfx') this.panels.vfx.render();
    if (next && (!prev || prev.id !== id)) next.onEnter?.();
    this.s.emit('workspaceChanged');
    try { localStorage.setItem('vyra.studio.ws', id); } catch (_) {}
    setTimeout(() => this.vp.resize(), 0);
  }
}
