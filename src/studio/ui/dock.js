import { h, icon, clear } from './dom.js';
import { PRIMITIVES } from '../objects/primitives.js';
import { LIGHT_TYPES } from '../objects/sceneObjects.js';

/* Bottom dock. Tabs: Assets, History, Console, Tool Settings. Everything shown is real project state. */
export class Dock {
  constructor(studio, viewport, el, actions) {
    this.studio = studio; this.vp = viewport; this.el = el; this.actions = actions;
    this.tab = 'assets';
    this.builtin = [['assets', 'Asset Browser'], ['history', 'Object History'], ['console', 'Console'], ['tool', 'Tool Settings']];
    this.bar = h('div', { class: 'dock-tabs', role: 'tablist' });
    this.buildBar();
    studio.registry.on('changed', k => k === 'dockTab' && this.buildBar());
    this.body = h('div', { class: 'dock-body', role: 'tabpanel' });
    this.collapseBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Collapse dock', title: 'Collapse / expand dock', onclick: () => actions.toggleDock() }, icon('chevron', 16));
    el.append(h('div', { class: 'dock-head' }, this.bar, h('span', { class: 'grow' }), this.collapseBtn), this.body);
    studio.on('historyChanged', () => this.tab === 'history' && this.render());
    studio.on('log', () => this.tab === 'console' && this.render());
    studio.on('sceneChanged', () => this.tab === 'assets' && this.render());
    studio.on('settingsChanged', () => this.tab === 'tool' && this.render());
    studio.on('sceneReset', () => this.tab === 'tool' && this.render());   // NOT envChanged: re-rendering would cut a slider drag short
    this.show('assets');
  }
  /** built-in tabs + tabs contributed through the extension registry (workspaces, tools, future systems) */
  buildBar() {
    clear(this.bar);
    this.tabs = [...this.builtin, ...this.studio.registry.list('dockTab').map(t => [t.id, t.label])];
    for (const [id, label] of this.tabs) this.bar.append(h('button', { class: 'tab' + (id === this.tab ? ' on' : ''), role: 'tab', 'aria-selected': String(id === this.tab), type: 'button', text: label, dataset: { tab: id }, onclick: () => this.show(id) }));
  }
  show(id) {
    this.tab = id;
    this.bar.querySelectorAll('.tab').forEach(b => { const on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    this.render();
  }
  render() {
    clear(this.body);
    const b = { assets: () => this.assets(), history: () => this.history(), console: () => this.consoleTab(), tool: () => this.toolSettings() }[this.tab];
    if (b) b(); else this.studio.registry.get('dockTab', this.tab)?.render(this.body, { studio: this.studio, viewport: this.vp, dock: this });
  }

  assets() {
    const s = this.studio;
    const card = (label, ic, onadd, drag) => {
      const c = h('button', { class: 'card', type: 'button', draggable: 'true', title: `Add ${label} (or drag into the viewport)` }, h('span', { class: 'thumb' }, icon(ic, 28)), h('span', { class: 'cl', text: label }));
      c.addEventListener('click', onadd);
      c.addEventListener('dragstart', e => { e.dataTransfer.setData('text/vyra-add', drag); e.dataTransfer.effectAllowed = 'copy'; });
      return c;
    };
    const imported = s.allObjects().filter(o => o.userData.assetRoot);
    this.body.append(
      h('div', { class: 'assets' },
        h('div', { class: 'asset-col' }, h('div', { class: 'grp-l', text: 'Primitives' }),
          h('div', { class: 'cards' }, PRIMITIVES.map(p => card(p.label, p.id === 'cube' ? 'cube' : 'mesh', () => s.addPrimitive(p.id), 'prim:' + p.id)))),
        h('div', { class: 'asset-col' }, h('div', { class: 'grp-l', text: 'Lights & cameras' }),
          h('div', { class: 'cards' }, [...LIGHT_TYPES.map(l => card(l.label.replace(' Light', ''), 'light', () => s.addLight(l.id), 'light:' + l.id)), card('Camera', 'camera', () => s.addCamera(), 'camera')])),
        h('div', { class: 'asset-col wide' }, h('div', { class: 'grp-l', text: 'Imported assets' }),
          h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => this.actions.importFiles() }, icon('import', 14), ' Import GLB / glTF…'),
            h('span', { class: 'dim', text: 'or drop a .glb / .gltf file onto the viewport' })),
          imported.length ? h('div', { class: 'imp-list' }, imported.map(a => {
            const d = a.userData.asset || {}; let m = 0, sk = 0, b = 0; a.traverse(x => { if (x.isMesh) m++; if (x.isSkinnedMesh) sk++; if (x.isBone) b++; });
            return h('button', { class: 'imp', type: 'button', onclick: () => { s.select(a); this.vp.focusSelected(); } },
              h('b', { text: a.name }), h('span', { class: 'dim', text: `${d.format || 'gltf'} · ${m} meshes${sk ? ` · ${sk} skinned · ${b} bones` : ''}${a.animations?.length ? ` · ${a.animations.length} clips` : ''}` }));
          })) : h('div', { class: 'note', text: 'No imported assets in this scene yet.' }))));
  }

  history() {
    const hist = this.studio.history, undos = hist.undos, redos = [...hist.redos].reverse();
    const list = h('div', { class: 'hist', role: 'listbox', 'aria-label': 'Edit history' });
    const item = (label, n, state) => h('button', { class: 'hi ' + state, type: 'button', role: 'option', 'aria-selected': String(state === 'cur'), onclick: () => hist.jumpTo(n) }, h('span', { class: 'hn', text: String(n) }), h('span', { text: label }));
    list.append(item('Original', 0, undos.length === 0 ? 'cur' : 'done'));
    undos.forEach((c, i) => list.append(item(c.name, i + 1, i === undos.length - 1 ? 'cur' : 'done')));
    redos.forEach((c, i) => list.append(item(c.name, undos.length + i + 1, 'redo')));
    this.body.append(h('div', { class: 'hist-wrap' }, list, h('div', { class: 'dim hist-meta', text: `${undos.length} step${undos.length === 1 ? '' : 's'} · ${redos.length} redo · limit ${hist.limit}` })));
    list.querySelector('.cur')?.scrollIntoView?.({ block: 'nearest' });
  }

  consoleTab() {
    const log = this.studio.log;
    const box = h('div', { class: 'console', role: 'log', 'aria-live': 'off' });
    if (!log.length) box.append(h('div', { class: 'dim', text: 'No messages.' }));
    for (const e of log.slice(-120)) box.append(h('div', { class: 'ln ' + e.level }, h('time', { text: new Date(e.t).toLocaleTimeString() }), h('span', { text: e.msg })));
    this.body.append(h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', text: 'Clear', onclick: () => { this.studio.log.length = 0; this.render(); } })), box);
    box.scrollTop = box.scrollHeight;
  }

  toolSettings() {
    const s = this.studio, sn = s.settings.snap;
    const field = (label, ctl) => h('label', { class: 'fld' }, h('span', { class: 'fl', text: label }), ctl);
    const seg = (opts, cur, on) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { class: 'sg' + (v === cur ? ' on' : ''), type: 'button', text: l, 'aria-pressed': String(v === cur), onclick: () => on(v) })));
    const nf = (get, set, step, min) => { const i = h('input', { class: 'field num', type: 'number', step, min, value: get(), inputmode: 'decimal' }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (Number.isFinite(v) && v >= min) set(v); else i.value = get(); }); return i; };
    const chk = (get, set, label) => { const i = h('input', { type: 'checkbox' }); i.checked = get(); i.addEventListener('change', () => set(i.checked)); return h('label', { class: 'fld chk' }, i, h('span', { text: label })); };
    this.body.append(h('div', { class: 'tool-grid' },
      h('div', {}, h('div', { class: 'grp-l', text: 'Transform' }),
        field('Space', seg([['world', 'Global'], ['local', 'Local']], s.settings.space, v => s.setSpace(v))),
        chk(() => sn.enabled, v => s.setSnap({ enabled: v }), 'Snap to increments'),
        field('Move step (m)', nf(() => sn.move, v => s.setSnap({ move: v }), 0.05, 0.001)),
        field('Rotate step (°)', nf(() => sn.rotate, v => s.setSnap({ rotate: v }), 1, 0.1)),
        field('Scale step', nf(() => sn.scale, v => s.setSnap({ scale: v }), 0.05, 0.001))),
      h('div', {}, h('div', { class: 'grp-l', text: 'Environment' }),
        field('Background', (() => { const i = h('input', { class: 'color', type: 'color', value: s.env.background }); i.addEventListener('input', () => s.setEnv({ background: i.value })); return i; })()),
        field('Ambient', (() => { const i = h('input', { class: 'range', type: 'range', min: 0, max: 3, step: 0.05, value: s.env.ambient }); i.addEventListener('input', () => s.setEnv({ ambient: parseFloat(i.value) })); return i; })()),
        chk(() => s.env.grid, v => s.setEnv({ grid: v }), 'Show ground grid'))));
  }
}
