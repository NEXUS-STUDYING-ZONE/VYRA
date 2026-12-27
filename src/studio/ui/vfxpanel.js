/* VFX workspace UI: effect library, emitter stack, emitter properties (right panel) and playback + curves + gradient (dock). */
import { h, icon, clear } from './dom.js';
import { hex, toHex } from '../fx/curves.js';
import { fileButtons, num, range2, vec3, select, check, text, section, btn, curveEditor, gradientEditor } from './fxui.js';
import { openMenu } from './menu.js';
import { FX_PRESETS, defaultEffect, defaultEmitter, SHAPES, ORIENTATIONS, FLIP_LAYOUTS, FLIP_MODES, SHAPE_STYLES, RENDERERS, MESH_SHAPES, SHAPE_INOUT, EMITTER_TEMPLATES, uid } from '../fx/fxdoc.js';
import { BUILTIN, SHEET_LAYOUT, imageToAsset } from '../fx/textures.js';
import { toast } from './dialogs.js';

const uniqueName = (n, names) => { if (!names.includes(n)) return n; let i = 2; while (names.includes(`${n} ${i}`)) i++; return `${n} ${i}`; };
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
  addEmitter(n) { this.em = n.id; this.edit('Add emitter', d => d.emitters.push(n), true); }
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
      h('header', {}, h('b', { text: 'Effect' }), h('span', { class: 'grow' }), eb('plus', 'Add emitter (blank or from a template)', ev => openMenu([{ label: 'Blank emitter', run: () => this.addEmitter(defaultEmitter({ name: 'Emitter ' + (f.emitters.length + 1) })) }, ...Object.entries(EMITTER_TEMPLATES).map(([k, t]) => ({ label: k, run: () => { const n = t.make(); n.name = uniqueName(n.name, f.emitters.map(x => x.name)); this.addEmitter(n); } }))], ev.currentTarget)),
        eb('copy', 'Duplicate emitter', () => { const c = JSON.parse(JSON.stringify(em)); c.id = uid('em'); c.name += ' Copy'; this.em = c.id; this.edit('Duplicate emitter', d => d.emitters.push(c), true); }, !em),
        eb('trash', 'Delete emitter', () => { this.em = null; this.edit('Delete emitter', d => { d.emitters = d.emitters.filter(x => x.id !== em.id); }, true); }, !em)),
      h('div', { class: 'body pad' },
        text('Name', () => this.fx.name, v => this.edit('Rename effect', d => { d.name = v; }, true)),
        h('div', { class: 'grp-l', text: 'Level of detail (big levels)' }), check('Distance LOD', () => this.fx.lod?.enabled, v => this.edit('LOD', d => { d.lod = { ...(d.lod || {}), enabled: v }; }, true)),
        ...(this.fx.lod?.enabled ? ['fadeStart:Thin out from (m):0:500:1', 'cullDistance:Hide beyond (m):1:1000:1', 'minAmount:Min amount:0:1:0.01'].map(spec => { const [k, l, mn, mx, st] = spec.split(':'); return num(l, () => this.fx.lod[k], v => this.edit('LOD ' + k, d => { d.lod[k] = v; }), { min: +mn, max: +mx, step: +st }); }) : []),
        num('Duration', () => this.fx.duration, v => this.edit('Effect duration', d => { d.duration = v; }), { min: 0.05, max: 60, step: 0.05, unit: 's' }),
        check('Loop', () => this.fx.loop, v => this.edit('Effect loop', d => { d.loop = v; })),
        h('div', { class: 'grp-l', text: 'Emitters' }), stack, em ? this.emitterProps(em) : h('div', { class: 'note', text: 'Add an emitter to start.' }))));
  }
  emitterProps(e) {
    const G = (k, l, o) => num(l, () => this.emitter[k], v => this.editEm(l, x => { x[k] = v; }), o);
    const R = (k, l, o) => range2(l, () => this.emitter[k], v => this.editEm(l, x => { x[k] = v; }), o);
    const SUB = (grp, k, l, o) => num(l, () => this.emitter[grp][k], v => this.editEm(`${grp} ${l}`, x => { x[grp][k] = v; }), o);
    const V3 = (get, setf, l, o) => vec3(l, () => get(this.emitter), v => this.editEm(l, x => setf(x, v)), o);
    const SEL = (get, setf, l, opts, rebuild) => select(l, () => get(this.emitter), v => this.editEm(l, x => setf(x, v), rebuild), opts);
    const burst = h('div', { class: 'bursts' }, e.bursts.map((b, i) => h('div', { class: 'burst' },
      num('t', () => this.emitter.bursts[i]?.t ?? 0, v => this.editEm('Burst time', x => { x.bursts[i].t = v; }), { min: 0, step: 0.05, unit: 's' }),
      num('n', () => this.emitter.bursts[i]?.count ?? 0, v => this.editEm('Burst count', x => { x.bursts[i].count = Math.round(v); }), { min: 1, max: 5000, step: 1 }),
      h('button', { class: 'ib', type: 'button', text: '×', 'aria-label': 'Remove burst', title: 'Remove burst', onclick: () => this.editEm('Remove burst', x => x.bursts.splice(i, 1), true) }))),
      btn('+ Burst', () => this.editEm('Add burst', x => x.bursts.push({ t: 0, count: 30 }), true), '', 'Emit a batch of particles at a time'));
    const others = ['', ...this.fx.emitters.filter(x => x.id !== e.id).map(x => x.name)];
    const assets = this.lib.assets, texOpts = [...Object.keys(BUILTIN), ...assets.map(a => 'custom:' + a.id)];
    const texSel = h('select', { class: 'field', 'aria-label': 'Texture' }, texOpts.map(o => h('option', { value: o, text: o.startsWith('custom:') ? '🖼 ' + (this.lib.asset(o.slice(7))?.name || o) : BUILTIN[o].label })));
    texSel.value = e.texture; texSel.addEventListener('change', () => { const v = texSel.value, lay = SHEET_LAYOUT[v]; this.editEm('Texture', x => { x.texture = v; if (lay) { x.flipbook.layout = lay; } else if (x.flipbook.layout !== 'none' && !v.startsWith('custom:')) x.flipbook.layout = 'none'; }, true); });
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { const a = this.lib.addAsset(await imageToAsset(f)); this.editEm('Custom texture', x => { x.texture = 'custom:' + a.id; }, true); toast(`Imported ${a.name} (${a.w}×${a.h})`, 'ok'); } catch (err) { toast('Image import failed: ' + err.message, 'error', 5000); } });
    return h('div', {},
      text('Emitter', () => this.emitter.name, v => this.editEm('Rename emitter', x => { x.name = v; }, true)),
      section('Emission', [G('start', 'Start', { min: 0, step: 0.05, unit: 's' }), G('duration', 'Length', { min: 0.05, step: 0.05, unit: 's' }), check('Loop emitter', () => this.emitter.loop, v => this.editEm('Emitter loop', x => { x.loop = v; })),
        G('rate', 'Rate', { min: 0, max: 5000, step: 1, unit: '/s' }), G('maxParticles', 'Max', { min: 1, max: 20000, step: 10 }), G('seed', 'Seed', { min: 0, max: 99999, step: 1 }),
        select('Space', () => this.emitter.space, v => this.editEm('Space', x => { x.space = v; }), ['local', 'world']), burst,
        h('div', { class: 'grp-l', text: 'On death → spawn' }), SEL(x => x.onDeath.spawn, (x, v) => { x.onDeath.spawn = v; }, 'Emitter', others), SUB('onDeath', 'count', 'Count', { min: 1, max: 100, step: 1 })]),
      section('Shape & direction', [select('Type', () => this.emitter.shape.type, v => this.editEm('Shape', x => { x.shape.type = v; }, true), SHAPES),
        SEL(x => x.shape.style, (x, v) => { x.shape.style = v; }, 'Style', SHAPE_STYLES), SEL(x => x.shape.inout, (x, v) => { x.shape.inout = v; }, 'Direction', SHAPE_INOUT),
        num('Radius', () => this.emitter.shape.radius, v => this.editEm('Shape radius', x => { x.shape.radius = v; }), { min: 0, step: 0.01 }), num('Partial', () => this.emitter.shape.partial, v => this.editEm('Shape partial', x => { x.shape.partial = v; }), { min: 0.01, max: 1, step: 0.01 }),
        ...(e.shape.type === 'cone' ? [num('Angle', () => this.emitter.shape.angle, v => this.editEm('Cone angle', x => { x.shape.angle = v; }), { min: 0, max: 90, step: 1, unit: '°' })] : []),
        ...(e.shape.type === 'box' ? [vec3('Size', () => this.emitter.shape.size, v => this.editEm('Box size', x => { x.shape.size = v; }), { min: 0, step: 0.05 })] : []),
        V3(x => x.direction, (x, v) => { x.direction = v; }, 'Axis', { step: 0.1 })], false),
      section('Particle', [R('life', 'Life', { min: 0.01, step: 0.05, unit: 's' }), R('speed', 'Speed', { step: 0.1 }), R('size', 'Size', { min: 0, step: 0.01 }), R('rotation', 'Rotation', { step: 5, unit: '°' }), R('spin', 'Spin', { step: 5, unit: '°/s' }),
        G('velocityInheritance', 'Inherit vel', { min: 0, max: 2, step: 0.05 }), G('timeScale', 'Time scale', { min: 0, max: 5, step: 0.05 })]),
      section('Forces', [G('gravity', 'Gravity', { step: 0.1 }), V3(x => x.acceleration, (x, v) => { x.acceleration = v; }, 'Accel', { step: 0.1 }), G('drag', 'Drag', { min: 0, max: 20, step: 0.05 }), G('turbulence', 'Wobble', { min: 0, max: 10, step: 0.05 }),
        h('div', { class: 'grp-l', text: 'Noise field' }), SEL(x => x.noise.mode || 'value', (x, v) => { x.noise.mode = v; }, 'Mode', ['value', 'curl']), SUB('noise', 'strength', 'Strength', { min: 0, max: 30, step: 0.1 }), SUB('noise', 'frequency', 'Frequency', { min: 0.05, max: 10, step: 0.05 }),
        h('div', { class: 'grp-l', text: 'Vortex' }), SUB('vortex', 'strength', 'Strength', { min: -20, max: 20, step: 0.1 }), V3(x => x.vortex.axis, (x, v) => { x.vortex.axis = v; }, 'Axis', { step: 0.1 }),
        h('div', { class: 'grp-l', text: 'Attractor' }), SUB('attractor', 'strength', 'Strength', { min: -50, max: 50, step: 0.1 }), SUB('attractor', 'radius', 'Radius', { min: 0.1, max: 50, step: 0.1 }), V3(x => x.attractor.pos, (x, v) => { x.attractor.pos = v; }, 'Position', { step: 0.1 })], false),
      section('By speed', [check('Colour by speed', () => this.emitter.colorBySpeed.enabled, v => this.editEm('Colour by speed', x => { x.colorBySpeed.enabled = v; })), SUB('colorBySpeed', 'max', 'Max speed', { min: 0.1, max: 60, step: 0.1 }),
        text('Slow colour', () => toHex(this.emitter.colorBySpeed.gradient[0].c), v => this.editEm('Slow colour', x => { x.colorBySpeed.gradient[0].c = hex(v); })), text('Fast colour', () => toHex(this.emitter.colorBySpeed.gradient.at(-1).c), v => this.editEm('Fast colour', x => { x.colorBySpeed.gradient.at(-1).c = hex(v); })),
        check('Size by speed', () => this.emitter.sizeBySpeed.enabled, v => this.editEm('Size by speed', x => { x.sizeBySpeed.enabled = v; })), SUB('sizeBySpeed', 'max', 'Max speed ', { min: 0.1, max: 60, step: 0.1 }),
        num('Size at rest', () => this.emitter.sizeBySpeed.scale[0], v => this.editEm('Size at rest', x => { x.sizeBySpeed.scale[0] = v; }), { min: 0, max: 5, step: 0.05 }), num('Size at max', () => this.emitter.sizeBySpeed.scale[1], v => this.editEm('Size at max', x => { x.sizeBySpeed.scale[1] = v; }), { min: 0, max: 5, step: 0.05 })]),
      section('Trail', [check('Ribbon trail', () => this.emitter.trail.enabled, v => this.editEm('Trail', x => { x.trail.enabled = v; }, true)), SUB('trail', 'segments', 'Segments', { min: 2, max: 48, step: 1 }), SUB('trail', 'interval', 'Interval', { min: 0.005, max: 0.2, step: 0.005, unit: 's' }), SUB('trail', 'width', 'Width', { min: 0, max: 4, step: 0.05 }), SUB('trail', 'fade', 'Fade', { min: 0.1, max: 5, step: 0.05 })]),
      section('Light', [check('Emit light', () => this.emitter.light.enabled, v => this.editEm('Light', x => { x.light.enabled = v; }, true)), text('Colour', () => this.emitter.light.color, v => this.editEm('Light colour', x => { x.light.color = v; })), SUB('light', 'intensity', 'Intensity', { min: 0, max: 20, step: 0.1 }), SUB('light', 'range', 'Range', { min: 0.5, max: 50, step: 0.5, unit: 'm' }), SUB('light', 'flicker', 'Flicker', { min: 0, max: 1, step: 0.01 })]),
      section('Collision', [check('Collide with scene objects', () => this.emitter.collide.enabled, v => this.editEm('Scene collision', x => { x.collide.enabled = v; }, true)), SUB('collide', 'bounce', 'Scene bounce', { min: 0, max: 1, step: 0.01 }), SUB('collide', 'friction', 'Scene friction', { min: 0, max: 1, step: 0.01 }), check('Die on scene hit', () => this.emitter.collide.kill, v => this.editEm('Scene kill', x => { x.collide.kill = v; })),h('div', { class: 'grp-l', text: 'On ground hit → spawn' }), SEL(x => x.onCollision.spawn, (x, v) => { x.onCollision.spawn = v; }, 'Emitter', others), SUB('onCollision', 'count', 'Count', { min: 1, max: 100, step: 1 }), check('Ground plane', () => this.emitter.ground.enabled, v => this.editEm('Ground', x => { x.ground.enabled = v; })), SUB('ground', 'y', 'Height', { step: 0.05 }), SUB('ground', 'bounce', 'Bounce', { min: 0, max: 1, step: 0.01 }), SUB('ground', 'friction', 'Friction', { min: 0, max: 1, step: 0.01 }), check('Kill on hit', () => this.emitter.ground.kill, v => this.editEm('Ground kill', x => { x.ground.kill = v; }))], false),
      section('Renderer', [SEL(x => x.renderer || 'sprite', (x, v) => { x.renderer = v; }, 'Type', RENDERERS, true), ...(e.renderer === 'mesh' ? [SEL(x => x.mesh.shape, (x, v) => { x.mesh.shape = v; }, 'Shape', MESH_SHAPES, true), check('Lit (reacts to lights)', () => this.emitter.mesh.lit, v => this.editEm('Mesh lit', x => { x.mesh.lit = v; }, true)), SUB('mesh', 'tumble', 'Tumble', { min: 0, max: 10, step: 0.1 }), SUB('mesh', 'irregular', 'Irregular', { min: 0, max: 1, step: 0.01 }), SUB('mesh', 'colorVar', 'Colour var', { min: 0, max: 1, step: 0.01 })] : [])]),
      section('Render', [num('Soft particles (m)', () => this.emitter.softDistance, v => this.editEm('Soft distance', x => { x.softDistance = v; }), { min: 0, max: 5, step: 0.05 }),h('label', { class: 'fld' }, h('span', { class: 'fl', text: 'Texture' }), texSel), h('div', { class: 'btn-row' }, btn('Import image…', () => file.click(), '', 'Use your own PNG/JPG as a particle sprite (downscaled to 512 px, saved in the project)'), file),
        SEL(x => x.orientation, (x, v) => { x.orientation = v; }, 'Facing', ORIENTATIONS), num('Emission', () => this.emitter.lightEmission, v => this.editEm('Light emission', x => { x.lightEmission = v; }), { min: 0, max: 1, step: 0.01 }),
        G('intensity', 'Brightness', { min: 0, max: 10, step: 0.05 }), G('stretch', 'Stretch', { min: 0, max: 2, step: 0.01 }), G('zOffset', 'Z offset', { min: -5, max: 5, step: 0.05 })]),
      section('Flipbook', [SEL(x => x.flipbook.layout, (x, v) => { x.flipbook.layout = v; }, 'Layout', FLIP_LAYOUTS), SEL(x => x.flipbook.mode, (x, v) => { x.flipbook.mode = v; }, 'Mode', FLIP_MODES),
        range2('FPS', () => this.emitter.flipbook.fps, v => this.editEm('Flipbook fps', x => { x.flipbook.fps = v; }), { min: 0, max: 60, step: 1 }),
        check('Random start frame', () => this.emitter.flipbook.startRandom, v => this.editEm('Flipbook start', x => { x.flipbook.startRandom = v; })), check('Blend frames', () => this.emitter.flipbook.blendFrames, v => this.editEm('Flipbook blend', x => { x.flipbook.blendFrames = v; }))], false));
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
      curveEditor('Squash over life (− wide · + tall)', () => this.emitter.squash, (v, l) => this.editEm(l, x => { x.squash = v; }), { min: -1, max: 1 }),
      curveEditor('Speed over life', () => this.emitter.speedCurve, (v, l) => this.editEm(l, x => { x.speedCurve = v; }), { max: 3 }),
      curveEditor('Rate over emitter time', () => this.emitter.rateCurve, (v, l) => this.editEm(l, x => { x.rateCurve = v; }), { max: 3 }),
      gradientEditor('Colour over life', () => this.emitter.gradient, (v, l) => this.editEm(l, x => { x.gradient = v; })));
    d.append(bar, body); this.updatePlay(); this.updateStats();
  }
  updatePlay() { if (this.playBtn) this.playBtn.textContent = this.rt.running ? '⏸ Pause' : '▶ Play'; }
  updateStats() { if (this.stats) { const t = this.rt.preview?.sim.time || 0; this.stats.textContent = `${this.rt.liveCount} particles · t ${t.toFixed(2)}s`; this.updatePlay(); } }
}
