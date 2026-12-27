/* Small widget kit for the FX workspaces (Blender-style: drag a label to scrub a number, curve + gradient editors).
   Every widget takes get/set closures; set() is expected to go through studio.fx.edit so it is undoable. */
import { h } from './dom.js';
import { sampleCurve, hex, toHex, clamp } from '../fx/curves.js';

const fmt = (v, d = 3) => (Number.isFinite(v) ? String(+v.toFixed(d)) : '0');

/** number field; dragging the label scrubs the value (hold Shift = fine) */
export function num(label, get, set, { min = -1e9, max = 1e9, step = 0.01, unit = '', drag } = {}) {
  const input = h('input', { class: 'field num', type: 'number', step, inputmode: 'decimal', 'aria-label': label });
  const read = () => fmt(get()); input.value = read();
  const commit = v => { v = clamp(v, min, max); set(v); input.value = fmt(v); };
  input.addEventListener('change', () => { const v = parseFloat(input.value); Number.isFinite(v) ? commit(v) : (input.value = read()); });
  const lab = h('span', { class: 'fl scrub', text: label, title: 'Drag to change' });
  lab.addEventListener('pointerdown', e => {
    e.preventDefault(); lab.setPointerCapture(e.pointerId); const x0 = e.clientX, v0 = get(), k = drag ?? step * 2;
    const mv = ev => commit(v0 + (ev.clientX - x0) * k * (ev.shiftKey ? 0.1 : 1) / 4), up = () => { lab.removeEventListener('pointermove', mv); lab.removeEventListener('pointerup', up); };
    lab.addEventListener('pointermove', mv); lab.addEventListener('pointerup', up);
  });
  return h('label', { class: 'fld' }, lab, input, unit ? h('span', { class: 'fu', text: unit }) : null);
}
export function range2(label, get, set, o = {}) {
  const a = num('min', () => get()[0], v => set([v, Math.max(v, get()[1])]), o), b = num('max', () => get()[1], v => set([Math.min(v, get()[0]), v]), o);
  return h('div', { class: 'fld2' }, h('span', { class: 'fl', text: label }), h('div', { class: 'pair' }, a, b));
}
export function vec3(label, get, set, o = {}) {
  return h('div', { class: 'fld2' }, h('span', { class: 'fl', text: label }), h('div', { class: 'pair3' }, [0, 1, 2].map(i => num('XYZ'[i], () => get()[i], v => { const a = [...get()]; a[i] = v; set(a); }, o))));
}
export function select(label, get, set, options) {
  const s = h('select', { class: 'field', 'aria-label': label }, options.map(o => h('option', { value: o, text: o })));
  s.value = get(); s.addEventListener('change', () => set(s.value));
  return h('label', { class: 'fld' }, h('span', { class: 'fl', text: label }), s);
}
export function check(label, get, set) {
  const c = h('input', { type: 'checkbox', 'aria-label': label }); c.checked = !!get(); c.addEventListener('change', () => set(c.checked));
  return h('label', { class: 'fld chk' }, c, h('span', { text: label }));
}
export function text(label, get, set) {
  const i = h('input', { class: 'field', type: 'text', 'aria-label': label }); i.value = get(); i.addEventListener('change', () => set(i.value));
  return h('label', { class: 'fld' }, h('span', { class: 'fl', text: label }), i);
}
export const section = (title, kids, open = true) => h('details', { class: 'sect', open }, h('summary', {}, h('span', { text: title })), h('div', { class: 'sect-body' }, kids));
export const btn = (label, run, cls = '', title = '') => h('button', { class: 'btn sm ' + cls, type: 'button', title: title || label, onclick: run, text: label });

/** curve editor: click empty = add point, drag = move, double-click / right-click a point = delete. Ends fixed at t=0 and t=1. */
export function curveEditor(label, get, set, { max = 2, min = 0 } = {}) {
  const W = 260, H = 90, c = h('canvas', { class: 'curve', width: W * 2, height: H * 2, style: { width: '100%', maxWidth: W + 'px', height: H + 'px' }, 'aria-label': label + ' curve editor', tabindex: '0' });
  const g = c.getContext('2d'); g.scale(2, 2);
  const X = t => 8 + t * (W - 16), Y = v => H - 8 - ((v - min) / (max - min)) * (H - 16), invT = x => clamp((x - 8) / (W - 16)), invV = y => min + clamp((H - 8 - y) / (H - 16)) * (max - min);
  let drag = -1;
  const draw = () => {
    const cv = get(); g.clearRect(0, 0, W, H); g.fillStyle = '#16181c'; g.fillRect(0, 0, W, H); g.strokeStyle = '#2b3037'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(X(i / 4), 4); g.lineTo(X(i / 4), H - 4); g.stroke(); g.beginPath(); g.moveTo(8, Y(min + i / 4 * (max - min))); g.lineTo(W - 8, Y(min + i / 4 * (max - min))); g.stroke(); }
    g.strokeStyle = '#ffa83c'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 80; i++) { const t = i / 80, v = sampleCurve(cv, t); i ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v)); } g.stroke();
    cv.forEach((p, i) => { g.fillStyle = i === drag ? '#fff' : '#5b9bff'; g.beginPath(); g.arc(X(p[0]), Y(p[1]), 4.5, 0, 7); g.fill(); });
  };
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  const hit = (x, y) => get().findIndex(p => Math.hypot(X(p[0]) - x, Y(p[1]) - y) < 9);
  c.addEventListener('pointerdown', e => {
    if (e.button === 2) return; const [x, y] = pos(e); let i = hit(x, y);
    if (i < 0) { const cv = get().map(p => [...p]); cv.push([invT(x), invV(y)]); cv.sort((a, b) => a[0] - b[0]); set(cv, 'Add curve point'); i = hit(x, y); }
    drag = i; c.setPointerCapture(e.pointerId); draw();
  });
  c.addEventListener('pointermove', e => {
    if (drag < 0) return; const [x, y] = pos(e), cv = get().map(p => [...p]), last = cv.length - 1;
    const lo = drag === 0 ? 0 : cv[drag - 1][0] + 0.001, hi = drag === last ? 1 : cv[drag + 1][0] - 0.001;
    cv[drag][0] = drag === 0 ? 0 : drag === last ? 1 : clamp(invT(x), lo, hi); cv[drag][1] = invV(y); set(cv, 'Edit curve'); draw();
  });
  c.addEventListener('pointerup', () => { drag = -1; draw(); });
  c.addEventListener('dblclick', e => { const [x, y] = pos(e), i = hit(x, y), cv = get(); if (i > 0 && i < cv.length - 1) set(cv.filter((_, k) => k !== i), 'Delete curve point'); });
  c.addEventListener('contextmenu', e => { e.preventDefault(); const [x, y] = pos(e), i = hit(x, y), cv = get(); if (i > 0 && i < cv.length - 1) set(cv.filter((_, k) => k !== i), 'Delete curve point'); });
  draw();
  return h('div', { class: 'curvebox' }, h('div', { class: 'grp-l', text: label }), c, h('div', { class: 'dim hint', text: 'Click add · drag move · double-click delete' }));
}

/** gradient editor: bar with colour stops. Click bar = add stop, pick colour with the swatch, alpha slider per stop. */
export function gradientEditor(label, get, set) {
  const bar = h('div', { class: 'grad-bar', role: 'group', 'aria-label': label });
  const list = h('div', { class: 'grad-list' }), box = h('div', { class: 'curvebox' }, h('div', { class: 'grp-l', text: label }), bar, list);
  const css = g => `linear-gradient(90deg, ${g.map(s => `rgba(${s.c.map(x => Math.round(x * 255)).join(',')},${s.a}) ${s.t * 100}%`).join(',')})`;
  const mut = (fn, name = 'Edit gradient') => { const g = get().map(s => ({ ...s, c: [...s.c] })); fn(g); g.sort((a, b) => a.t - b.t); set(g, name); render(); };
  function render() {
    const g = get(); bar.style.background = `${css(g)}, repeating-conic-gradient(#555 0 25%, #333 0 50%) 0 0/10px 10px`;
    bar.replaceChildren(...g.map((s, i) => { const m = h('span', { class: 'stop', style: { left: s.t * 100 + '%', background: toHex(s.c) }, title: `Stop ${i + 1}: drag to move` });
      m.addEventListener('pointerdown', e => { e.stopPropagation(); m.setPointerCapture(e.pointerId); const r = bar.getBoundingClientRect();
        const mv = ev => mut(gg => { gg[i].t = clamp((ev.clientX - r.left) / r.width); }); const up = () => { m.removeEventListener('pointermove', mv); m.removeEventListener('pointerup', up); }; m.addEventListener('pointermove', mv); m.addEventListener('pointerup', up); }); return m; }));
    list.replaceChildren(...g.map((s, i) => { const col = h('input', { class: 'color', type: 'color', value: toHex(s.c), 'aria-label': `Stop ${i + 1} colour` }); col.addEventListener('input', () => mut(gg => { gg[i].c = hex(col.value); }));
      const al = h('input', { class: 'range', type: 'range', min: 0, max: 1, step: 0.01, value: s.a, 'aria-label': `Stop ${i + 1} alpha` }); al.addEventListener('input', () => mut(gg => { gg[i].a = parseFloat(al.value); }));
      const del = h('button', { class: 'ib', type: 'button', title: 'Remove stop', 'aria-label': 'Remove stop', text: '×', disabled: g.length < 2, onclick: () => mut(gg => gg.splice(i, 1), 'Delete gradient stop') });
      return h('div', { class: 'grad-row' }, col, h('span', { class: 'dim', text: Math.round(s.t * 100) + '%' }), al, del); }));
  }
  bar.addEventListener('pointerdown', e => { const r = bar.getBoundingClientRect(), t = clamp((e.clientX - r.left) / r.width); mut(g => { const prev = [...g].reverse().find(s => s.t <= t) || g[0]; g.push({ t, c: [...prev.c], a: prev.a }); }, 'Add gradient stop'); });
  render(); return box;
}

/** Export / Import buttons for one FX kind ('effect' | 'sound' | 'skill'): plain JSON files the game or a teammate can load. Invalid files are rejected with the reason. */
import { icon } from './dom.js';
import { toast } from './dialogs.js';
export function fileButtons(lib, kind) {
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  input.addEventListener('change', async () => {
    const f = input.files[0]; input.value = ''; if (!f) return;
    try { const d = JSON.parse(await f.text()); const doc = lib.add(kind, d, 'Import'); toast(`Imported ${doc.name}`, 'ok'); } catch (e) { toast(`Import failed: ${e.message}`, 'error', 5000); }
  });
  const ex = h('button', { class: 'icon-btn', type: 'button', title: `Export ${kind} as JSON`, 'aria-label': `Export ${kind}`, disabled: !lib.current(kind), onclick: () => {
    const d = lib.current(kind); if (!d) return; const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })), download: `${d.name.replace(/[^\w\- ]+/g, '').trim() || kind}.${kind}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(`Exported ${a.download}`, 'ok'); } }, icon('export', 16));
  const im = h('button', { class: 'icon-btn', type: 'button', title: `Import ${kind} JSON`, 'aria-label': `Import ${kind}`, onclick: () => input.click() }, icon('import', 16));
  return [im, ex, input];
}
