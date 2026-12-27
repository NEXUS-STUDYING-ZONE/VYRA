/* SFX workspace UI: waveform + transport (main area), sound library + master (right), layer cards (dock). */
import { h, icon, clear } from './dom.js';
import { fileButtons, num, check, range2, select, text, section, btn } from './fxui.js';
import { openMenu } from './menu.js';
import { toast } from './dialogs.js';
import { SFX_PRESETS, defaultSfx, defaultLayer, WAVES, NOISES, FILTERS, renderSfx } from '../fx/sfx.js';
import { EFFECT_TYPES, defaultEffectOf } from '../fx/dsp.js';
import { spectrogram } from '../fx/analysis.js';
import { fileToAudioAsset } from '../fx/audioimport.js';
import { audioCtx } from '../fx/runtime.js';
import { playSfx, sfxWav } from '../fx/runtime.js';

export class SfxPanel {
  constructor(studio, main, right, dock) {
    this.s = studio; this.lib = studio.fx; this.main = main; this.right = right; this.dock = dock; this.self = false; this.src = null; this.t0 = 0; this.raf = 0;
    this.lib.on('fxChanged', k => { if (k !== 'sound' && k !== 'all') return; if (this.self) { this.drawWave(); return; } if (this.active) this.render(); });
    this.lib.on('fxSelect', k => { if ((k === 'sound' || k === 'all') && this.active) this.render(); });
  }
  get snd() { return this.lib.current('sound'); }
  edit(label, fn, rebuild = false) { const f = this.snd; if (!f) return; this.self = !rebuild; try { this.lib.edit('sound', f.id, label, fn); } finally { this.self = false; } if (rebuild) this.render(); }
  editL(i, label, fn, rebuild) { this.edit(label, d => { if (d.layers[i]) fn(d.layers[i], d); }, rebuild); }
  show(on) { this.active = on; if (on) this.render(); else this.stop(); }

  render() { this.renderMain(); this.renderRight(); this.renderDock(); }
  renderMain() {
    const m = this.main; clear(m); const f = this.snd;
    this.canvas = h('canvas', { class: 'wave', 'aria-label': 'Waveform' });
    this.timeEl = h('span', { class: 'dim mono' });
    const bar = h('div', { class: 'sfx-bar' },
      h('button', { class: 'btn sm primary', type: 'button', disabled: !f, onclick: () => this.play() }, icon('chevron', 14), ' Play'), btn('Stop', () => this.stop()),
      h('button', { class: 'btn sm', type: 'button', disabled: !f, 'aria-pressed': String(this.view === 'spec'), title: 'Switch between waveform and spectrogram (frequency over time)', onclick: () => { this.view = this.view === 'spec' ? 'wave' : 'spec'; this.render(); } }, this.view === 'spec' ? 'Waveform' : 'Spectrogram'),
      h('button', { class: 'btn sm', type: 'button', disabled: !f, onclick: () => this.exportWav() }, icon('export', 14), ' Export WAV'), h('span', { class: 'grow' }), this.timeEl);
    m.append(bar, f ? this.canvas : h('div', { class: 'note big', text: 'No sound yet. Press + in the Sounds panel and pick a preset (Sword Hit, Fireball Cast, Heal Chime…).' }));
    if (f) { new ResizeObserver(() => this.drawWave()).observe(this.canvas); requestAnimationFrame(() => this.drawWave()); }
  }
  drawWave(head = -1) {
    const c = this.canvas, f = this.snd; if (!c || !f || !c.isConnected) return;
    const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.max(50, r.width), H = Math.max(50, r.height);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#101216'; g.fillRect(0, 0, W, H);
    const sr = this.view === 'spec' ? 22050 : 11025, pcm = renderSfx(f, sr, this.lib.audioMap()), n = pcm.length, mid = H / 2;
    if (this.view === 'spec') { this.drawSpec(g, pcm, sr, W, H, f, head); return; }
    g.strokeStyle = '#2a2f37'; g.beginPath(); g.moveTo(0, mid); g.lineTo(W, mid); g.stroke();
    for (let t = 0; t <= f.duration + 1e-6; t += f.duration > 4 ? 1 : f.duration > 1 ? 0.25 : 0.05) { const x = t / f.duration * W; g.strokeStyle = '#1d2128'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    g.fillStyle = '#4cc9a6';
    for (let x = 0; x < W; x++) { const a = Math.floor(x / W * n), b = Math.max(a + 1, Math.floor((x + 1) / W * n)); let lo = 0, hi = 0; for (let i = a; i < b && i < n; i++) { if (pcm[i] < lo) lo = pcm[i]; if (pcm[i] > hi) hi = pcm[i]; } g.fillRect(x, mid - hi * mid * 0.95, 1, Math.max(1, (hi - lo) * mid * 0.95)); }
    g.fillStyle = '#ffffff99'; g.font = '11px system-ui'; g.fillText(`${f.duration.toFixed(2)} s`, W - 52, 14);
    if (head >= 0) { g.fillStyle = '#ffa83c'; g.fillRect(head / f.duration * W, 0, 2, H); }
  }
  drawSpec(g, pcm, sr, W, H, f, head) {
    const S = spectrogram(pcm, { size: 512, hop: 256 }), img = g.createImageData(Math.max(1, Math.floor(W)), Math.max(1, Math.floor(H))), iw = img.width, ih = img.height, ny = sr / 2, fmax = Math.min(ny, 10000), kmax = Math.floor(S.bins * fmax / ny);
    const ramp = v => { const t = Math.min(1, Math.max(0, (v + 80) / 80)); return [Math.round(255 * Math.min(1, t * 2.2)), Math.round(255 * Math.max(0, Math.min(1, (t - 0.35) * 2.2))), Math.round(255 * Math.max(0, Math.min(1, (t - 0.75) * 4)) + 40 * (1 - t))]; };
    for (let y = 0; y < ih; y++) { const k = Math.min(kmax - 1, Math.floor((1 - y / ih) * kmax)); for (let x = 0; x < iw; x++) { const fr = Math.min(S.frames - 1, Math.floor(x / iw * S.frames)), c = ramp(S.data[fr * S.bins + k]), o = (y * iw + x) * 4; img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255; } }
    g.putImageData(img, 0, 0); g.fillStyle = '#ffffffb0'; g.font = '11px system-ui';
    [1000, 2000, 4000, 8000].filter(hz => hz < fmax).forEach(hz => { const y = (1 - hz / fmax) * H; g.fillStyle = '#ffffff22'; g.fillRect(0, y, W, 1); g.fillStyle = '#ffffffb0'; g.fillText(hz / 1000 + ' kHz', 4, y - 2); });
    g.fillText(`${f.duration.toFixed(2)} s · 0–${(fmax / 1000).toFixed(0)} kHz`, W - 120, 14);
    if (head >= 0) { g.fillStyle = '#ffa83c'; g.fillRect(head / f.duration * W, 0, 2, H); }
  }
  play() {
    const f = this.snd; if (!f) return; this.stop();
    try { this.src = playSfx(f); } catch (e) { toast('Audio could not start: ' + e.message, 'error'); return; }
    this.t0 = performance.now(); const tick = () => { const t = (performance.now() - this.t0) / 1000; if (t > f.duration || !this.src) { this.drawWave(); this.timeEl.textContent = ''; return; } this.drawWave(t); this.timeEl.textContent = t.toFixed(2) + ' s'; this.raf = requestAnimationFrame(tick); }; tick();
  }
  stop() { try { this.src?.stop(); } catch (_) {} this.src = null; cancelAnimationFrame(this.raf); this.drawWave(); }
  exportWav() {
    const f = this.snd; if (!f) return; const wav = sfxWav(f), a = h('a', { href: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), download: `${f.name.replace(/[^\w\- ]+/g, '').trim() || 'sound'}.wav` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(`Exported ${a.download} (${(wav.length / 1024).toFixed(0)} KB)`, 'ok');
  }

  renderRight() {
    const r = this.right; clear(r); const f = this.snd, lib = this.lib;
    const presets = () => [{ label: 'Empty sound', run: () => lib.add('sound', defaultSfx()) }, { sep: true }, ...Object.keys(SFX_PRESETS).map(k => ({ label: k, run: () => lib.add('sound', SFX_PRESETS[k]()) }))];
    const ib = (ic, t, run, dis) => h('button', { class: 'icon-btn', type: 'button', title: t, 'aria-label': t, disabled: dis, onclick: run }, icon(ic, 16));
    r.append(h('section', { class: 'panel' }, h('header', {}, h('b', { text: 'Sounds' }), h('span', { class: 'grow' }), ...fileButtons(lib, 'sound'), ib('plus', 'New sound from preset', e => openMenu(presets(), e.currentTarget)), ib('copy', 'Duplicate sound', () => lib.duplicate('sound', f.id), !f), ib('trash', 'Delete sound', () => lib.remove('sound', f.id), !f)),
      h('div', { class: 'fx-list' }, lib.sounds.length ? lib.sounds.map(s => h('button', { class: 'fx-item' + (s.id === f?.id ? ' on' : ''), type: 'button', onclick: () => lib.select('sound', s.id) }, icon('light', 15), h('span', { class: 'nm', text: s.name }), h('span', { class: 'dim', text: s.duration.toFixed(1) + 's' }))) : h('div', { class: 'note', text: 'No sounds yet.' }))));
    if (!f) return;
    r.append(h('section', { class: 'panel scroll' }, h('header', {}, h('b', { text: 'Master' })), h('div', { class: 'body pad' },
      text('Name', () => this.snd.name, v => this.edit('Rename sound', d => { d.name = v; }, true)),
      num('Duration', () => this.snd.duration, v => this.edit('Sound duration', d => { d.duration = v; }), { min: 0.05, max: 30, step: 0.05, unit: 's' }),
      num('Volume', () => this.snd.volume, v => this.edit('Sound volume', d => { d.volume = v; }), { min: 0, max: 1, step: 0.01 }),
      section('Echo', [num('Time', () => this.snd.echo.time, v => this.edit('Echo time', d => { d.echo.time = v; }), { min: 0, max: 1, step: 0.01, unit: 's' }), num('Feedback', () => this.snd.echo.feedback, v => this.edit('Echo feedback', d => { d.echo.feedback = v; }), { min: 0, max: 0.9, step: 0.01 }), num('Mix', () => this.snd.echo.mix, v => this.edit('Echo mix', d => { d.echo.mix = v; }), { min: 0, max: 1, step: 0.01 })]),
      this.effectsUI(),
      section('3D audio', [select('Rolloff', () => this.snd.spatial.rolloff, v => this.edit('Rolloff', d => { d.spatial.rolloff = v; }), ['inverse', 'linear']), num('Min distance', () => this.snd.spatial.minDist, v => this.edit('Min distance', d => { d.spatial.minDist = v; }), { min: 0.1, max: 100, step: 0.1, unit: 'm' }), num('Max distance', () => this.snd.spatial.maxDist, v => this.edit('Max distance', d => { d.spatial.maxDist = v; }), { min: 1, max: 1000, step: 1, unit: 'm' }),
        h('div', { class: 'dim hint', text: 'Used when a Skill plays the sound at the caster.' })], false))));
  }
  effectsUI() {
    const f = this.snd, R = { size: [0, 1, 0.01], damping: [0, 1, 0.01], predelay: [0, 0.2, 0.005], mix: [0, 1, 0.01], time: [0.01, 1, 0.01], feedback: [-0.95, 0.95, 0.01], rate: [0.05, 40, 0.05], depth: [0, 0.02, 0.0005], drive: [0.5, 20, 0.1], level: [0, 1.5, 0.01], tone: [0, 1, 0.01],
      low: [-18, 18, 0.5], mid: [-18, 18, 0.5], high: [-18, 18, 0.5], midFreq: [100, 8000, 10], midQ: [0.2, 10, 0.1], threshold: [-60, 0, 1], ratio: [1, 20, 0.1], attack: [0.0005, 0.2, 0.0005], release: [0.01, 1, 0.01], makeup: [0, 24, 0.5], semitones: [-24, 24, 0.5], bits: [1, 16, 1] };
    const list = f.effects.map((e, i) => {
      const P = Object.keys(EFFECT_TYPES[e.type]).map(k => { const [lo, hi, st] = R[k] || [-1e3, 1e3, 0.01]; return num(k, () => this.snd.effects[i]?.[k] ?? 0, v => this.edit(`${e.type} ${k}`, d => { d.effects[i][k] = v; }), { min: lo, max: hi, step: st }); });
      const mv = d => h('button', { class: 'ib', type: 'button', title: d < 0 ? 'Move up' : 'Move down', 'aria-label': d < 0 ? 'Move up' : 'Move down', disabled: i + d < 0 || i + d >= f.effects.length, text: d < 0 ? '↑' : '↓', onclick: () => this.edit('Reorder effect', x => { const [m] = x.effects.splice(i, 1); x.effects.splice(i + d, 0, m); }, true) });
      return h('div', { class: 'fxcard' }, h('div', { class: 'layer-h' }, h('input', { type: 'checkbox', checked: e.enabled !== false, 'aria-label': `Enable ${e.type}`, onchange: ev => this.edit('Toggle effect', x => { x.effects[i].enabled = ev.target.checked; }) }), h('b', { text: ' ' + e.type }), h('span', { class: 'grow' }), mv(-1), mv(1),
        h('button', { class: 'ib', type: 'button', title: 'Remove effect', 'aria-label': 'Remove effect', onclick: () => this.edit('Remove effect', x => x.effects.splice(i, 1), true) }, icon('trash', 14))), ...P);
    });
    const add = btn('+ Effect', e => openMenu(Object.keys(EFFECT_TYPES).map(t => ({ label: t[0].toUpperCase() + t.slice(1), run: () => this.edit('Add effect', x => x.effects.push(defaultEffectOf(t)), true) })), e.currentTarget), '', 'Add an effect to the end of the chain');
    return section('Effects chain', [...list, add, h('div', { class: 'dim hint', text: 'Applied in order, top to bottom. Tails (reverb, echo) extend the sound automatically.' })]);
  }
  renderDock() {
    const d = this.dock; clear(d); const f = this.snd;
    d.append(h('div', { class: 'dock-head' }, h('b', { text: 'Layers' }), btn('+ Layer', () => this.edit('Add layer', x => x.layers.push(defaultLayer({ seed: x.layers.length + 1 })), true), '', 'Add an oscillator layer'),
      btn('+ Noise', () => this.edit('Add noise layer', x => x.layers.push(defaultLayer({ type: 'noise', seed: x.layers.length + 1 })), true), '', 'Add a noise layer'), h('span', { class: 'grow' }), h('span', { class: 'dim', text: f ? `${f.layers.length} layer${f.layers.length === 1 ? '' : 's'}` : '' })));
    const body = h('div', { class: 'dock-body layers' }); d.append(body);
    if (!f) { body.append(h('div', { class: 'note', text: 'Select a sound to edit its layers.' })); return; }
    f.layers.forEach((L, i) => {
      const N = (k, l, o, sub) => num(l, () => (sub ? this.snd.layers[i][sub][k] : this.snd.layers[i][k]), v => this.editL(i, l, x => { (sub ? x[sub] : x)[k] = v; }), o);
      const F = (l, idx, o) => num(l, () => this.snd.layers[i].filter?.freq[idx] ?? 1000, v => this.editL(i, 'Filter ' + l, x => { if (x.filter) x.filter.freq[idx] = v; }), o);
      const flt = L.filter;
      body.append(h('div', { class: 'layer' }, h('div', { class: 'layer-h' }, h('b', { text: `${i + 1} · ${L.type === 'noise' ? 'Noise' : L.type === 'sample' ? 'Sample' : 'Osc'}` }), h('span', { class: 'grow' }),
        h('button', { class: 'ib', type: 'button', title: 'Duplicate layer', 'aria-label': 'Duplicate layer', onclick: () => this.edit('Duplicate layer', x => x.layers.splice(i + 1, 0, JSON.parse(JSON.stringify(x.layers[i]))), true) }, icon('copy', 14)),
        h('button', { class: 'ib', type: 'button', title: 'Delete layer', 'aria-label': 'Delete layer', disabled: f.layers.length < 2, onclick: () => this.edit('Delete layer', x => x.layers.splice(i, 1), true) }, icon('trash', 14))),
        select('Source', () => this.snd.layers[i].type, v => this.editL(i, 'Layer source', x => { x.type = v; }, true), ['osc', 'noise', 'sample']),
        L.type === 'noise' ? select('Noise', () => this.snd.layers[i].noise, v => this.editL(i, 'Noise type', x => { x.noise = v; }), NOISES) : L.type === 'osc' ? select('Wave', () => this.snd.layers[i].wave, v => this.editL(i, 'Waveform', x => { x.wave = v; }, true), WAVES) : this.sampleUI(i, L),
        ...(L.type === 'osc' ? [N('ratio', 'FM ratio', { min: 0, max: 16, step: 0.01 }, 'fm'), N('index', 'FM depth', { min: 0, max: 20, step: 0.1 }, 'fm'), ...(L.wave === 'square' ? [N('pw', 'Pulse width', { min: 0.05, max: 0.95, step: 0.01 })] : [])] : []),
        ...(L.type === 'sample' ? [N('semis', 'Pitch', { min: -24, max: 24, step: 0.5, unit: 'st' }), check('Loop', () => this.snd.layers[i].loop, v => this.editL(i, 'Sample loop', x => { x.loop = v; }))] : []),
        ...(L.type === 'osc' ? [range2('Pitch Hz', () => this.snd.layers[i].freq, v => this.editL(i, 'Pitch sweep', x => { x.freq = v; }), { min: 20, max: 12000, step: 5 }), N('curve', 'Sweep', { min: 0.1, max: 6, step: 0.05 }), N('rate', 'Vib Hz', { min: 0, max: 30, step: 0.5 }, 'vibrato'), N('depth', 'Vib', { min: 0, max: 0.3, step: 0.005 }, 'vibrato')] : []),
        N('gain', 'Gain', { min: 0, max: 1.5, step: 0.01 }), N('start', 'Start', { min: 0, max: 30, step: 0.01, unit: 's' }), N('length', 'Length', { min: 0.01, max: 30, step: 0.01, unit: 's' }), N('drive', 'Drive', { min: 0, max: 10, step: 0.1 }),
        h('div', { class: 'grp-l', text: 'LFO' }), select('Target', () => this.snd.layers[i].lfo?.target || 'off', v => this.editL(i, 'LFO target', x => { x.lfo = { ...(x.lfo || { shape: 'sine', rate: 5, depth: 1 }), target: v }; }, true), ['off', 'pitch', 'gain', 'filter']),
        ...(L.lfo && L.lfo.target !== 'off' ? [select('Shape', () => this.snd.layers[i].lfo.shape, v => this.editL(i, 'LFO shape', x => { x.lfo.shape = v; }), ['sine', 'triangle', 'square', 'saw', 'random']), N('rate', 'LFO Hz', { min: 0.05, max: 40, step: 0.05 }, 'lfo'), N('depth', L.lfo.target === 'pitch' ? 'Depth st' : L.lfo.target === 'filter' ? 'Depth oct' : 'Depth', { min: 0, max: L.lfo.target === 'gain' ? 1 : 24, step: 0.05 }, 'lfo')] : []),
        h('div', { class: 'grp-l', text: 'Envelope' }), N('a', 'Attack', { min: 0, max: 5, step: 0.005, unit: 's' }, 'env'), N('d', 'Decay', { min: 0, max: 5, step: 0.005, unit: 's' }, 'env'), N('s', 'Sustain', { min: 0, max: 1, step: 0.01 }, 'env'), N('r', 'Release', { min: 0, max: 5, step: 0.005, unit: 's' }, 'env'),
        h('div', { class: 'grp-l', text: 'Filter' }),
        select('Type', () => this.snd.layers[i].filter?.type || 'off', v => this.editL(i, 'Filter type', x => { x.filter = v === 'off' ? null : { type: v, freq: x.filter?.freq || [2000, 2000], q: x.filter?.q || 1 }; }, true), ['off', ...FILTERS]),
        ...(flt ? [F('From Hz', 0, { min: 20, max: 20000, step: 10 }), F('To Hz', 1, { min: 20, max: 20000, step: 10 }), N('q', 'Q', { min: 0.1, max: 20, step: 0.1 }, 'filter')] : [])));
    });
  }
  sampleUI(i, L) {
    const a = this.lib.audio, sel = h('select', { class: 'field', 'aria-label': 'Sample' }, h('option', { value: '', text: a.length ? 'Choose sample…' : 'No samples yet' }), a.map(x => h('option', { value: x.id, text: `${x.name} (${x.seconds}s)` })));
    sel.value = L.sample; sel.addEventListener('change', () => this.editL(i, 'Sample', x => { x.sample = sel.value; const m = this.lib.audioAsset(sel.value); if (m) x.length = Math.min(30, m.seconds); }, true));
    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true });
    file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { const as = this.lib.addAudio(await fileToAudioAsset(f, audioCtx())); this.editL(i, 'Sample', x => { x.sample = as.id; x.length = Math.min(30, as.seconds); }, true); toast(`Imported ${as.name} (${as.seconds}s${as.truncated ? ', trimmed to 10 s' : ''})`, 'ok'); } catch (e) { toast('Audio import failed: ' + e.message, 'error', 5000); } });
    return h('div', { class: 'fld2' }, h('label', { class: 'fld' }, h('span', { class: 'fl', text: 'Sample' }), sel), btn('Import audio…', () => file.click(), '', 'WAV / MP3 / OGG / M4A, mixed to mono, max 10 s, saved in the project'), file);
  }
}
