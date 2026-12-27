/* Skill workspace UI: skill library + clip properties (right), multi-track timeline (dock), playback in the 3D viewport.
   A skill fires VFX, SFX, light flashes, camera shake, character animation clips and gameplay events from one timeline. */
import * as THREE from 'three/webgpu';
import { h, icon, clear } from './dom.js';
import { fileButtons, num, select, text, vec3, section, btn } from './fxui.js';
import { openMenu } from './menu.js';
import { SKILL_PRESETS, defaultSkill, defaultTrack, defaultClip, TRACK_TYPES, TRACK_COLORS, SkillPlayer, shakeAt, validateSkill } from '../fx/skill.js';
import { playSfx, setListener } from '../fx/runtime.js';

const LABEL_W = 110;
export class SkillPanel {
  constructor(studio, runtime, viewport, right, dock) {
    this.s = studio; this.lib = studio.fx; this.rt = runtime; this.vp = viewport; this.right = right; this.dock = dock;
    this.self = false; this.sel = null; this.pps = 160; this.player = null; this.active = false; this.mixers = []; this.flashes = []; this.lastEvent = '';
    this.lib.on('fxChanged', k => { if (!this.active) return; if (k === 'skill' || k === 'all') { if (this.self) { this.refreshTimeline(); return; } this.render(); } else if (k === 'effect' || k === 'sound') this.refreshTimeline(); });
    this.lib.on('fxSelect', k => { if (this.active && (k === 'skill' || k === 'all')) { this.stop(); this.render(); } });
    viewport.tickers.add(dt => this.tick(dt));
  }
  get skill() { return this.lib.current('skill'); }
  edit(label, fn, rebuild = false) { const f = this.skill; if (!f) return; this.self = !rebuild; try { this.lib.edit('skill', f.id, label, fn); } finally { this.self = false; } if (rebuild) this.render(); }
  findClip(id, d = this.skill) { for (const t of d?.tracks || []) { const c = t.clips.find(x => x.id === id); if (c) return { t, c }; } return null; }
  editClip(id, label, fn, rebuild) { this.edit(label, d => { const r = this.findClip(id, d); if (r) fn(r.c, r.t, d); }, rebuild); }
  show(on) { this.active = on; if (on) this.render(); else this.stop(); }

  /* ---------------- playback ---------------- */
  ensurePlayer() {
    const f = this.skill; if (!f) return null;
    if (!this.player || this.player.skill !== f) {
      this.player = new SkillPlayer(f, { onStart: x => this.fire(x), onEnd: x => this.end(x), onFinish: () => { this.playing = false; this.syncButtons(); } });
    }
    this.player.loop = this.loop; return this.player;
  }
  caster() { const o = this.s.active; return o ? o.getWorldPosition(new THREE.Vector3()).toArray() : [0, 0, 0]; }
  byName(kind, name) { return this.lib.list(kind).find(d => d.name === name); }
  fire({ track, clip }) {
    const p = clip.params || {};
    if (track.type === 'vfx') { const fx = this.byName('effect', clip.ref); if (fx) { const o = this.caster(), off = p.offset || [0, 0, 0]; this.rt.spawn(fx, [o[0] + off[0], o[1] + off[1], o[2] + off[2]], { scale: p.scale ?? 1, intensity: p.intensity ?? 1, speed: p.speed ?? 1, rate: p.rate ?? 1 }); } }
    else if (track.type === 'sfx') { const sn = this.byName('sound', clip.ref); if (sn) try { setListener(this.vp.camera); playSfx(sn, { volume: p.volume ?? 1, pitch: p.pitch ?? 1, position: p.spatial === false ? null : this.caster() }); } catch (_) {} }
    else if (track.type === 'flash') { const l = new THREE.PointLight(new THREE.Color(p.color || '#fff'), p.intensity ?? 3, p.range ?? 6, 2); l.position.fromArray(this.caster()).add(new THREE.Vector3(0, 1.2, 0)); this.rt.root.add(l); this.flashes.push({ l, clip, base: (p.intensity ?? 3) * 40 }); l.intensity = this.flashes.at(-1).base; }
    else if (track.type === 'anim') this.playAnim(clip.ref, p.speed || 1);
    else if (track.type === 'event') { this.lastEvent = clip.ref; this.s.report('info', `Skill event: ${clip.ref}`); }
  }
  end({ track, clip }) { for (const f of this.flashes) if (f.clip === clip) f.dead = true; }
  playAnim(name, speed) {
    let owner = null, clip = null; this.s.root.traverse(o => { if (!clip && o.animations?.length) { const c = o.animations.find(a => a.name === name); if (c) { owner = o; clip = c; } } });
    if (!clip) { this.s.report('warn', `Skill: no animation clip named "${name}" in the scene`); return; }
    const m = new THREE.AnimationMixer(owner); const a = m.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.play(); this.mixers.push(m);
  }
  play() { const p = this.ensurePlayer(); if (!p) return; if (p.time >= this.skill.duration - 1e-3) p.seek(0); this.rt.active = false; p.play(); this.playing = true; this.syncButtons(); this.vp.invalidate(); }
  pause() { this.player?.pause(); this.playing = false; this.syncButtons(); }
  stop() {
    if (this.player) { this.player.stop(); } this.playing = false; this.rt.clearShots(); for (const f of this.flashes) f.l.removeFromParent(); this.flashes = [];
    this.mixers.forEach(m => m.stopAllAction()); this.mixers = []; this.vp.canvas && (this.vp.canvas.style.transform = ''); this.syncButtons(); this.updatePlayhead(); this.vp.invalidate();
  }
  tick(dt) {
    if (!this.active) return false;
    let need = false; const p = this.player;
    if (p && this.playing) {
      p.update(dt); need = true;
      const [sx, sy] = shakeAt(this.skill, p.time); if (this.vp.canvas) this.vp.canvas.style.transform = sx || sy ? `translate(${(sx * 60).toFixed(1)}px, ${(sy * 60).toFixed(1)}px)` : '';
    }
    for (const f of this.flashes) { const k = f.clip.dur ? Math.min(1, ((p?.time || 0) - f.clip.t) / f.clip.dur) : 1; f.l.intensity = f.base * (1 - k) * (1 - k); if (f.dead || k >= 1) { f.l.removeFromParent(); f.gone = true; } }
    this.flashes = this.flashes.filter(f => !f.gone);
    for (const m of this.mixers) { m.update(dt); need = true; }
    if (this.mixers.length) this.s.root.updateMatrixWorld(true);
    if (this.rt.shots.size) need = true;
    if (p) this.updatePlayhead();
    return need;
  }

  /* ---------------- right panel ---------------- */
  render() { this.renderRight(); this.renderDock(); }
  renderRight() {
    const r = this.right; clear(r); const f = this.skill, lib = this.lib;
    const presets = () => [{ label: 'Empty skill', run: () => lib.add('skill', defaultSkill()) }, { sep: true }, ...Object.keys(SKILL_PRESETS).map(k => ({ label: k, run: () => lib.add('skill', SKILL_PRESETS[k]()) }))];
    const ib = (ic, t, run, dis) => h('button', { class: 'icon-btn', type: 'button', title: t, 'aria-label': t, disabled: dis, onclick: run }, icon(ic, 16));
    r.append(h('section', { class: 'panel' }, h('header', {}, h('b', { text: 'Skills' }), h('span', { class: 'grow' }), ...fileButtons(lib, 'skill'), ib('plus', 'New skill from preset', e => openMenu(presets(), e.currentTarget)), ib('copy', 'Duplicate skill', () => lib.duplicate('skill', f.id), !f), ib('trash', 'Delete skill', () => lib.remove('skill', f.id), !f)),
      h('div', { class: 'fx-list' }, lib.skills.length ? lib.skills.map(s => h('button', { class: 'fx-item' + (s.id === f?.id ? ' on' : ''), type: 'button', onclick: () => lib.select('skill', s.id) }, icon('light', 15), h('span', { class: 'nm', text: s.name }), h('span', { class: 'dim', text: s.duration.toFixed(1) + 's' }))) : h('div', { class: 'note', text: 'No skills yet. Press + and pick "Fireball" for a full example (animation, VFX, SFX, light, shake, gameplay event).' }))));
    if (!f) return;
    const errs = validateSkill(f);
    const missing = f.tracks.flatMap(t => t.clips.filter(c => (t.type === 'vfx' && !this.byName('effect', c.ref)) || (t.type === 'sfx' && !this.byName('sound', c.ref))).map(c => `${t.type.toUpperCase()}: "${c.ref}" not found in this project`));
    r.append(h('section', { class: 'panel scroll' }, h('header', {}, h('b', { text: 'Skill' })), h('div', { class: 'body pad' },
      text('Name', () => this.skill.name, v => this.edit('Rename skill', d => { d.name = v; }, true)),
      num('Duration', () => this.skill.duration, v => this.edit('Skill duration', d => { d.duration = v; }, true), { min: 0.1, max: 120, step: 0.1, unit: 's' }),
      ...[...errs, ...missing].slice(0, 4).map(e => h('div', { class: 'warnline', text: '⚠ ' + e })),
      this.clipProps())));
  }
  clipProps() {
    const r = this.sel && this.findClip(this.sel); if (!r) return h('div', { class: 'note', text: 'Select a clip in the timeline to edit it. Double-click a lane to add one.' });
    const { c, t } = r, id = c.id, P = (k, l, o) => num(l, () => this.findClip(id)?.c.params[k] ?? 0, v => this.editClip(id, l, x => { x.params[k] = v; }), o);
    const names = t.type === 'vfx' ? this.lib.effects.map(e => e.name) : t.type === 'sfx' ? this.lib.sounds.map(e => e.name) : null;
    const refEl = names ? select('Asset', () => this.findClip(id)?.c.ref || '', v => this.editClip(id, 'Clip asset', x => { x.ref = v; }, true), ['', ...names]) : t.type === 'anim' || t.type === 'event' ? text(t.type === 'anim' ? 'Clip name' : 'Event', () => this.findClip(id)?.c.ref || '', v => this.editClip(id, 'Clip ref', x => { x.ref = v; })) : null;
    const extra = { shake: [P('amount', 'Amount', { min: 0, max: 2, step: 0.01 }), P('freq', 'Frequency', { min: 1, max: 80, step: 1 })], flash: [P('intensity', 'Intensity', { min: 0, max: 30, step: 0.1 }), P('range', 'Range', { min: 0.5, max: 40, step: 0.5 }),
      h('label', { class: 'fld' }, h('span', { class: 'fl', text: 'Colour' }), Object.assign(h('input', { class: 'color', type: 'color' }), { value: c.params.color || '#ffffff', oninput: e => this.editClip(id, 'Flash colour', x => { x.params.color = e.target.value; }) }))],
      vfx: [vec3('Offset', () => this.findClip(id)?.c.params.offset || [0, 0, 0], v => this.editClip(id, 'VFX offset', x => { x.params.offset = v; }), { step: 0.1 }), P('scale', 'Scale', { min: 0.1, max: 10, step: 0.05 }), P('intensity', 'Intensity', { min: 0, max: 5, step: 0.05 }), P('speed', 'Speed', { min: 0.1, max: 5, step: 0.05 }), P('rate', 'Amount', { min: 0, max: 5, step: 0.05 })], sfx: [P('volume', 'Volume', { min: 0, max: 2, step: 0.05 }), P('pitch', 'Pitch', { min: 0.25, max: 4, step: 0.05 })], anim: [P('speed', 'Speed', { min: 0.1, max: 4, step: 0.05 })], event: [] }[t.type];
    return section(`${t.type.toUpperCase()} clip`, [refEl, num('Start', () => this.findClip(id)?.c.t ?? 0, v => this.editClip(id, 'Clip start', x => { x.t = v; }), { min: 0, max: 120, step: 0.01, unit: 's' }),
      t.type === 'event' ? null : num('Length', () => this.findClip(id)?.c.dur ?? 0, v => this.editClip(id, 'Clip length', x => { x.dur = v; }), { min: 0.02, max: 120, step: 0.01, unit: 's' }), ...extra,
      btn('Delete clip', () => { this.sel = null; this.edit('Delete clip', d => { d.tracks.forEach(tt => { tt.clips = tt.clips.filter(x => x.id !== id); }); }, true); }, 'danger')]);
  }

  /* ---------------- timeline (dock) ---------------- */
  renderDock() {
    const d = this.dock; clear(d); const f = this.skill;
    this.btnPlay = h('button', { class: 'btn sm primary', type: 'button', onclick: () => (this.playing ? this.pause() : this.play()) });
    this.timeEl = h('span', { class: 'dim mono' });
    const addTrack = e => openMenu(TRACK_TYPES.map(t => ({ label: `${t[0].toUpperCase()}${t.slice(1)} track`, run: () => this.edit('Add track', x => x.tracks.push(defaultTrack(t, { name: t.toUpperCase() })), true) })), e.currentTarget);
    const zoom = h('input', { class: 'range', type: 'range', min: 60, max: 420, step: 10, value: this.pps, 'aria-label': 'Timeline zoom', style: { width: '90px' }, oninput: e => { this.pps = +e.target.value; this.refreshTimeline(); } });
    d.append(h('div', { class: 'dock-head' }, h('b', { text: 'Timeline' }), this.btnPlay, btn('■ Stop', () => this.stop()),
      Object.assign(h('label', { class: 'fld chk' }, h('input', { type: 'checkbox', checked: !!this.loop, onchange: e => { this.loop = e.target.checked; if (this.player) this.player.loop = this.loop; } }), h('span', { text: 'Loop' })), {}),
      btn('+ Track', addTrack, '', 'Add a track'), h('span', { class: 'grow' }), this.timeEl, h('span', { class: 'dim', text: 'Zoom' }), zoom));
    this.tl = h('div', { class: 'dock-body tl' }); d.append(this.tl);
    if (!f) { this.tl.append(h('div', { class: 'note', text: 'Select or create a skill to see its timeline.' })); this.syncButtons(); return; }
    this.refreshTimeline(); this.syncButtons();
  }
  syncButtons() { if (this.btnPlay) this.btnPlay.textContent = this.playing ? '⏸ Pause' : '▶ Play'; }
  refreshTimeline() {
    const f = this.skill, tl = this.tl; if (!tl || !f) return; const keep = tl.scrollLeft, top = tl.scrollTop; clear(tl);
    const W = Math.max(f.duration * this.pps + 40, 300), ruler = h('div', { class: 'tl-ruler', style: { width: W + LABEL_W + 'px' } }, h('div', { class: 'tl-corner' }));
    const lane0 = h('div', { class: 'tl-rl', style: { width: W + 'px' } }); const step = this.pps >= 200 ? 0.25 : this.pps >= 100 ? 0.5 : 1;
    for (let t = 0; t <= f.duration + 1e-6; t += step) lane0.append(h('span', { class: 'tick' + (Math.abs(t % 1) < 1e-6 ? ' major' : ''), style: { left: t * this.pps + 'px' }, text: Math.abs(t % 1) < 1e-6 ? t + 's' : '' }));
    const seek = e => { const r = lane0.getBoundingClientRect(); const t = Math.max(0, Math.min(f.duration, (e.clientX - r.left) / this.pps)); const p = this.ensurePlayer(); p.seek(t); this.updatePlayhead(); };
    lane0.addEventListener('pointerdown', e => { lane0.setPointerCapture(e.pointerId); seek(e); const mv = ev => seek(ev), up = () => { lane0.removeEventListener('pointermove', mv); lane0.removeEventListener('pointerup', up); }; lane0.addEventListener('pointermove', mv); lane0.addEventListener('pointerup', up); });
    ruler.append(lane0); tl.append(ruler);
    f.tracks.forEach((tr, ti) => {
      const lane = h('div', { class: 'tl-lane', style: { width: W + 'px' } });
      lane.addEventListener('dblclick', e => { if (e.target !== lane) return; const r = lane.getBoundingClientRect(), t = Math.round((e.clientX - r.left) / this.pps * 20) / 20, nc = defaultClip(tr.type, { t, dur: tr.type === 'event' ? 0 : Math.min(0.5, Math.max(0.05, f.duration - t)) });
        const first = tr.type === 'vfx' ? this.lib.effects[0]?.name : tr.type === 'sfx' ? this.lib.sounds[0]?.name : ''; nc.ref = first || (tr.type === 'event' ? 'event' : tr.type === 'anim' ? 'Cast' : '');
        this.sel = nc.id; this.edit('Add clip', d => d.tracks[ti].clips.push(nc), true); });
      for (const c of tr.clips) lane.append(this.clipEl(tr, c));
      const col = TRACK_COLORS[tr.type];
      const label = h('div', { class: 'tl-label', style: { borderLeftColor: col } }, h('span', { class: 'nm', text: tr.name, title: tr.type }),
        h('button', { class: 'ib' + (tr.mute ? ' off' : ''), type: 'button', title: tr.mute ? 'Unmute track' : 'Mute track', 'aria-pressed': String(!!tr.mute), 'aria-label': 'Mute track', onclick: () => this.edit('Mute track', d => { d.tracks[ti].mute = !d.tracks[ti].mute; }, true) }, icon(tr.mute ? 'eyeoff' : 'eye', 14)),
        h('button', { class: 'ib', type: 'button', title: 'Delete track', 'aria-label': 'Delete track', onclick: () => this.edit('Delete track', d => d.tracks.splice(ti, 1), true) }, icon('trash', 14)));
      tl.append(h('div', { class: 'tl-row' }, label, lane));
    });
    this.head = h('div', { class: 'tl-head' }); tl.append(this.head); tl.scrollLeft = keep; tl.scrollTop = top; this.updatePlayhead();
  }
  clipEl(tr, c) {
    const col = TRACK_COLORS[tr.type], miss = (tr.type === 'vfx' && !this.byName('effect', c.ref)) || (tr.type === 'sfx' && !this.byName('sound', c.ref));
    const w = tr.type === 'event' ? 14 : Math.max(10, c.dur * this.pps);
    const el = h('div', { class: 'clip' + (c.id === this.sel ? ' sel' : '') + (miss ? ' miss' : '') + (tr.type === 'event' ? ' ev' : ''), style: { left: c.t * this.pps + 'px', width: w + 'px', background: col }, title: `${c.ref || tr.type} · ${c.t.toFixed(2)}s${c.dur ? ' · ' + c.dur.toFixed(2) + 's' : ''}${miss ? ' · MISSING ASSET' : ''}`, tabindex: '0' },
      h('span', { class: 'cl', text: c.ref || tr.type }), tr.type === 'event' ? null : h('span', { class: 'rz' }));
    const id = c.id; el.addEventListener('pointerdown', e => {
      e.stopPropagation(); const resize = e.target.classList.contains('rz'); el.setPointerCapture(e.pointerId); const x0 = e.clientX, t0 = c.t, d0 = c.dur; let moved = false;
      if (this.sel !== id) { this.sel = id; this.renderRight(); this.tl.querySelectorAll('.clip.sel').forEach(n => n.classList.remove('sel')); el.classList.add('sel'); }
      const mv = ev => { const dx = (ev.clientX - x0) / this.pps; if (Math.abs(ev.clientX - x0) > 2) moved = true; if (!moved) return; const sn = v => Math.round(v * 100) / 100, dur = this.skill.duration;
        this.editClip(id, resize ? 'Resize clip' : 'Move clip', x => { if (resize) x.dur = Math.max(0.02, Math.min(sn(d0 + dx), dur - x.t)); else x.t = Math.max(0, Math.min(sn(t0 + dx), dur - x.dur)); }); };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); if (moved) this.renderRight(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Delete' || e.key === 'Backspace') { this.sel = null; this.edit('Delete clip', d => { d.tracks.forEach(t => { t.clips = t.clips.filter(x => x.id !== id); }); }, true); } });
    return el;
  }
  updatePlayhead() {
    const t = this.player?.time || 0; if (this.head?.isConnected) { this.head.style.left = LABEL_W + t * this.pps + 'px'; }
    if (this.timeEl) this.timeEl.textContent = `${t.toFixed(2)} / ${(this.skill?.duration || 0).toFixed(2)} s${this.lastEvent ? ' · event: ' + this.lastEvent : ''}`;
  }
}
