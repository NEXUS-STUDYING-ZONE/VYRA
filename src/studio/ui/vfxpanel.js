/* VFX workspace UI: effect library, emitter stack, emitter properties (right panel) and playback + curves + gradient (dock). */
import { h, icon, clear } from './dom.js';
import { fileButtons, num, range2, vec3, select, check, text, section, btn, curveEditor, gradientEditor } from './fxui.js';
import { openMenu } from './menu.js';
import { FX_PRESETS, defaultEffect, defaultEmitter, SHAPES, TEXTURES, BLENDS, uid } from '../fx/fxdoc.js';

export class VfxPanel {
  constructor(studio, runtime, right, dock) {
    this.s = studio; this.lib = studio.fx; this.rt = runtime; this.right = right; this.dock = dock; this.em = null; this.self = false;
    this.lib.on('fxChanged', (k) => { if (k !== 'effect' && k !== 'all') return; if (this.self) { this.updateStats(); return; } this.render(); });
    this.lib.on('fxSelect', k => { if (k === 'effect' || k === 'all') this.render(); });
    this.timer = setInterval(() => this.updateStats(), 200);
  }
  get fx() { return this.lib.current('effect'); }
  get emitter() { const f = this.fx; return f ? f.emitters.find(e => e.id === this.em) || f.emitters[0] || null : null; }
  /** run an edit on the current effect / emitter without rebuilding the whole panel (keeps a scrub or drag alive) */
  edit(label, fn, rebuild = false) {
    const f = this.fx; if (!f) return; this.self = !rebuild;
    try { this.lib.edit('effect', f.id, label, fn); } finally { this.self = false; }
    if (rebuild) this.render();
  }
  editEm(label, fn, rebuild = false) { const id = this.emitter?.id; this.edit(label, d => { const e = d.emitters.find(x => x.id === id); if (e) fn(e, d); }, rebuild); }

  render() {
    this.renderRight(); this.renderDock(); this.rt.rebuild(this.fx?.id);
  }
  /* ------------------------------ right panel ------------------------------ */
  renderRight() {
    const r = this.right; clear(r); const f = this.fx, lib = this.lib;
    const presets = () => [{ label: 'Empty effect', run: () => lib.add('effect', defaultEffect()) }, { sep: true }, ...Object.keys(FX_PRESETS).map(k => ({ label: k, run: () => lib.add('effect', FX_PRESETS[k]()) }))];
    const add = h('button', { class: 'icon-btn', type: 'button', title: 'New effect from preset', 'aria-label': 'New effect', onclick: e => openMenu(presets(), e.currentTarget) }, icon('plus', 16));
    const dup = h('button', { class: 'icon-btn', type: 'button', title: 'Duplicate effect', 'aria-label': 'Duplicate effect', disabled: !f, onclick: () => lib.duplicate('effect', f.id) }, icon('copy', 16));
    const del = h('button', { class: 'icon-btn', type: 'button', title: 'Delete effect', 'aria-label': 'Delete effect', disabled: !f, onclick: () => lib.remove('effect', f.id) }, icon('trash', 16));
    const list = h('div', { class: 'fx-list', role: 'listbox', 'aria-label': 'Effects' }, lib.effects.length ? lib.effects.map(e => h('button', { class: 'fx-item' + (e.id === f?.id ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': String(e.id === f?.id), onclick: () => lib.select('effect', e.id) }, icon('light', 15), h('span', { class: 'nm', text: e.name }), h('span', { class: 'dim', text: `${e.emitters.length} em` })))
      : h('div', { class: 'note', text: 'No effects yet. Press + and pick a preset (Fire, Magic Burst, Heal Aura, Slash Hit…).' }));
    r.append(h('section', { class: 'panel' }, h('header', {}, h('b', { text: 'Effects' }), h('span', { class: 'grow' }), ...fileButtons(lib, 'effect'), add, dup, del), list));
    if (!f) return;
    const em = this.emitter;
    const stack = h('div', { class: 'fx-list' }, f.emitters.map(e => h('div', { class: 'fx-item' + (e.id === em?.id ? ' on' : '') },
      h('input', { type: 'checkbox', checked: e.enabled, 'aria-label': `Enable ${e.name}`, onchange: ev => { this.em = e.id; this.edit('Toggle emitter', d => { d.emitters.find(x => x.id === e.id).enabled = ev.target.checked; }); } }),
      h('button', { class: 'nm linkbtn', type: 'button', text: e.name, onclick: () => { this.em = e.id; this.render(); } }))));
    const eb = (ic, t, run, dis) => h('button', { class: 'icon-btn', type: 'button', title: t, 'aria-label': t, disabled: dis, onclick: run }, icon(ic, 16));
    r.append(h('section', { class: 'panel scroll' },
      h('header', {}, h('b', { text: 'Effect' }), h('span', { class: 'grow' }), eb('plus', 'Add emitter', () => { const n = defaultEmitter({ name: 'Emitter ' + (f.emitters.length + 1) }); this.em = n.id; this.edit('Add emitter', d => d.emitters.push(n), true); }),
        eb('copy', 'Duplicate emitter', () => { const c = JSON.parse(JSON.stringify(em)); c.id = uid('em'); c.name += ' Copy'; this.em = c.id; this.edit('Duplicate emitter', d => d.emitters.push(c), true); }, !em),
        eb('trash', 'Delete emitter', () => { this.em = null; this.edit('Delete emitter', d => { d.emitters = d.emitters.filter(x => x.id !== em.id); }, true); }, !em)),
      h('div', { class: 'body pad' },
        text('Name', () => this.fx.name, v => this.edit('Rename effect', d => { d.name = v; }, true)),
        num('Duration', () => this.fx.duration, v => this.edit('Effect duration', d => { d.duration = v; }), { min: 0.05, max: 60, step: 0.05, unit: 's' }),
        check('Loop', () => this.fx.loop, v => this.edit('Effect loop', d => { d.loop = v; })),
        h('div', { class: 'grp-l', text: 'Emitters' }), stack, em ? this.emitterProps(em) : h('div', { class: 'note', text: 'Add an emitter to start.' }))));
  }
  emitterProps(e) {
    const G = (k, l, o) => num(l, () => this.emitter[k], v => this.editEm(l, x => { x[k] = v; }), o);
    const R = (k, l, o) => range2(l, () => this.emitter[k], v => this.editEm(l, x => { x[k] = v; }), o);
    const S = (k, l, o) => num(l, () => this.emitter.shape[k], v => this.editEm('Shape ' + l, x => { x.shape[k] = v; }), o);
    const burst = h('div', { class: 'bursts' }, e.bursts.map((b, i) => h('div', { class: 'burst' },
      num('t', () => this.emitter.bursts[i]?.t ?? 0, v => this.editEm('Burst time', x => { x.bursts[i].t = v; }), { min: 0, step: 0.05, unit: 's' }),
      num('n', () => this.emitter.bursts[i]?.count ?? 0, v => this.editEm('Burst count', x => { x.bursts[i].count = Math.round(v); }), { min: 1, max: 5000, step: 1 }),
      h('button', { class: 'ib', type: 'button', text: '×', 'aria-label': 'Remove burst', title: 'Remove burst', onclick: () => this.editEm('Remove burst', x => x.bursts.splice(i, 1), true) }))),
      btn('+ Burst', () => this.editEm('Add burst', x => x.bursts.push({ t: 0, count: 30 }), true), '', 'Emit a batch of particles at a time'));
    return h('div', {},
      text('Emitter', () => this.emitter.name, v => this.editEm('Rename emitter', x => { x.name = v; }, true)),
      section('Emission', [G('start', 'Start', { min: 0, step: 0.05, unit: 's' }), G('duration', 'Length', { min: 0.05, step: 0.05, unit: 's' }), check('Loop emitter', () => this.emitter.loop, v => this.editEm('Emitter loop', x => { x.loop = v; })),
        G('rate', 'Rate', { min: 0, max: 2000, step: 1, unit: '/s' }), G('maxParticles', 'Max', { min: 1, max: 20000, step: 10 }), G('seed', 'Seed', { min: 0, max: 99999, step: 1 }),
        select('Space', () => this.emitter.space, v => this.editEm('Space', x => { x.space = v; }), ['local', 'world']), burst]),
      section('Shape', [select('Type', () => this.emitter.shape.type, v => this.editEm('Shape', x => { x.shape.type = v; }, true), SHAPES), S('radius', 'Radius', { min: 0, step: 0.01 }),
        ...(e.shape.type === 'cone' ? [S('angle', 'Angle', { min: 0, max: 90, step: 1, unit: '°' })] : []), ...(e.shape.type === 'box' ? [vec3('Size', () => this.emitter.shape.size, v => this.editEm('Box size', x => { x.shape.size = v; }), { min: 0, step: 0.05 })] : [])]),
      section('Particle', [R('life', 'Life', { min: 0.01, step: 0.05, unit: 's' }), R('speed', 'Speed', { step: 0.1 }), R('size', 'Size', { min: 0, step: 0.01 }), R('rotation', 'Rotation', { step: 5, unit: '°' }), R('spin', 'Spin', { step: 5, unit: '°/s' })]),
      section('Forces', [G('gravity', 'Gravity', { step: 0.1 }), G('drag', 'Drag', { min: 0, max: 20, step: 0.05 }), G('turbulence', 'Turbulence', { min: 0, max: 10, step: 0.05 }), G('stretch', 'Stretch', { min: 0, max: 2, step: 0.01 })], false),
      section('Render', [select('Texture', () => this.emitter.texture, v => this.editEm('Texture', x => { x.texture = v; }, true), TEXTURES), select('Blend', () => this.emitter.blend, v => this.editEm('Blend', x => { x.blend = v; }, true), BLENDS), G('intensity', 'Intensity', { min: 0, max: 10, step: 0.05 })]));
  }

  /* ------------------------------ dock: playback + curves ------------------------------ */
  renderDock() {
    const d = this.dock; clear(d); const f = this.fx, em = this.emitter;
    this.playBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => { this.rt.togglePlay(); this.updatePlay(); } });
    this.stats = h('span', { class: 'dim mono' });
    const bar = h('div', { class: 'dock-head' }, h('b', { text: 'Effect Preview' }), this.playBtn,
      h('button', { class: 'btn sm', type: 'button', onclick: () => { this.rt.restart(); this.updatePlay(); } }, icon('rotate', 14), ' Restart'), h('span', { class: 'grow' }), this.stats);
    const body = h('div', { class: 'dock-body fxdock-body' });
    if (!f || !em) body.append(h('div', { class: 'note', text: 'Select an effect and an emitter to edit its size / alpha curves and colour gradient.' }));
    else body.append(
      curveEditor('Size over life', () => this.emitter.sizeCurve, (v, l) => this.editEm(l, x => { x.sizeCurve = v; }), { max: 2 }),
      curveEditor('Alpha over life', () => this.emitter.alphaCurve, (v, l) => this.editEm(l, x => { x.alphaCurve = v; }), { max: 1 }),
      gradientEditor('Colour over life', () => this.emitter.gradient, (v, l) => this.editEm(l, x => { x.gradient = v; })));
    d.append(bar, body); this.updatePlay(); this.updateStats();
  }
  updatePlay() { if (this.playBtn) this.playBtn.textContent = this.rt.running ? '⏸ Pause' : '▶ Play'; }
  updateStats() { if (this.stats) { const t = this.rt.preview?.sim.time || 0; this.stats.textContent = `${this.rt.liveCount} particles · t ${t.toFixed(2)}s`; this.updatePlay(); } }
}
