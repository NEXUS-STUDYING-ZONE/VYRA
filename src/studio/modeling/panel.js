import { h, icon, clear } from '../ui/dom.js';
import { OPS } from './opsTable.js';
import { MODIFIERS } from '../mesh/modifiers.js';
import { FALLOFFS } from '../mesh/ops.js';
import { isEditable, getBase } from './meshObject.js';
import { ModifiersCommand } from './editMode.js';

/* "Mesh" dock tab. Controls commit on `change` (release) so a re-render never interrupts a slider drag. */
function control(p, value, onCommit) {
  if (p.type === 'bool') { const i = h('input', { type: 'checkbox' }); i.checked = !!value; i.addEventListener('change', () => onCommit(i.checked)); return h('label', { class: 'fld chk' }, i, h('span', { text: p.label })); }
  if (p.options) { const s = h('select', { class: 'field' }, p.options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, text: l, selected: String(v) === String(value) ? true : null }); })); s.addEventListener('change', () => onCommit(typeof p.options[0] === 'string' ? p.options.indexOf(s.value) : s.value)); if (typeof p.options[0] === 'string') s.selectedIndex = value; return h('label', { class: 'fld' }, h('span', { class: 'fl', text: p.label }), s); }
  const r = h('input', { class: 'range', type: 'range', min: p.min, max: p.max, step: p.step, value }), n = h('input', { class: 'field num', type: 'number', min: p.min, max: p.max, step: p.step, value, inputmode: 'decimal' });
  r.addEventListener('input', () => { n.value = r.value; }); r.addEventListener('change', () => onCommit(parseFloat(r.value)));
  n.addEventListener('change', () => { const v = parseFloat(n.value); if (Number.isFinite(v)) { r.value = v; onCommit(v); } });
  return h('label', { class: 'fld slider' }, h('span', { class: 'fl', text: p.label }), r, n);
}

export function renderMeshPanel(body, { studio, edit }) {
  clear(body);
  const obj = studio.active, inEdit = edit.active;
  const btn = (label, run, { ic, on, title, disabled } = {}) => h('button', { class: 'btn sm' + (on ? ' primary' : ''), type: 'button', title: title || label, disabled: disabled ? true : null, onclick: run }, ic ? icon(ic, 14) : null, ic ? ' ' : null, label);
  const seg = (opts, cur, on) => h('div', { class: 'seg' }, opts.map(([v, l]) => h('button', { class: 'sg' + (v === cur ? ' on' : ''), type: 'button', text: l, 'aria-pressed': String(v === cur), onclick: () => on(v) })));
  const grp = (t, ...kids) => h('div', { class: 'mesh-col' }, h('div', { class: 'grp-l', text: t }), ...kids);
  const op = (name, label) => btn(label || OPS[name].label, () => edit.run(name), { title: OPS[name].key ? `${OPS[name].label} (${OPS[name].key})` : OPS[name].label });
  const cols = [];

  if (!inEdit) {
    cols.push(grp('Edit mode',
      h('div', { class: 'note', text: isEditable(obj) ? `“${obj.name}” is an editable mesh.` : obj?.isSkinnedMesh ? 'Skinned meshes cannot be edited yet (editing would break skin weights).' : 'Select a mesh object to edit it.' }),
      h('div', { class: 'btn-row' }, btn('Enter Edit Mode (Tab)', () => edit.enter(), { ic: 'edit', on: true, disabled: !isEditable(obj) }))));
  } else {
    const st = edit.stats();
    cols.push(grp('Select',
      seg([['vert', 'Vertex'], ['edge', 'Edge'], ['face', 'Face']], edit.sel.mode, v => edit.setSelectMode(v)),
      h('div', { class: 'btn-row' }, btn('All', () => edit.selectAll()), btn('None', () => edit.selectNone()), btn('Invert', () => edit.invert()), btn('Grow', () => edit.grow()), btn('Shrink', () => edit.shrink())),
      h('div', { class: 'btn-row' }, btn('Loop', () => edit.selectLoop(), { title: 'Edge loop of the selected edges' }), btn('Ring', () => edit.selectRing()), btn('Linked', () => edit.selectLinkedAll(), { title: 'Select linked (L)' }),
        btn('X-Ray', () => { edit.xray = !edit.xray; edit.afterChange(); }, { on: edit.xray, title: 'Select through the mesh (Alt+Z)' }), btn('Extend', () => { edit.extend = !edit.extend; studio.emit('meshEdit'); }, { on: edit.extend, title: 'Add to selection (Shift-click on desktop)' })),
      h('div', { class: 'dim', text: `${st.selVerts} / ${st.verts} verts · ${st.selEdges} / ${st.edges} edges · ${st.selFaces} / ${st.faces} faces` })));
    cols.push(grp('Tools',
      h('div', { class: 'btn-row' }, btn('Box select (B)', () => edit.setSubtool('box'), { ic: 'box', on: edit.subtool === 'box' }), btn('Loop cut (Ctrl+R)', () => edit.setSubtool('loopcut'), { ic: 'loopcut', on: edit.subtool === 'loopcut' }), btn('Knife (K)', () => edit.setSubtool('knife'), { ic: 'knife', on: edit.subtool === 'knife' })),
      h('div', { class: 'dim', text: edit.subtool === 'loopcut' ? 'Tap an edge to cut its loop.' : edit.subtool === 'knife' ? 'Drag a line across the mesh to cut through it.' : edit.subtool === 'box' ? 'Drag a rectangle to select.' : 'Tap to select · Move / Rotate / Scale gizmo edits the selection.' }),
      h('div', { class: 'grp-l', text: 'Proportional editing (O)' }),
      h('div', { class: 'btn-row' }, btn(edit.prop.enabled ? 'On' : 'Off', () => edit.setProp({ enabled: !edit.prop.enabled }), { on: edit.prop.enabled }), btn('Connected only', () => edit.setProp({ connected: !edit.prop.connected }), { on: edit.prop.connected })),
      control({ label: 'Radius', min: 0.01, max: 10, step: 0.01 }, edit.prop.radius, v => edit.setProp({ radius: v })),
      control({ label: 'Falloff', options: Object.keys(FALLOFFS) }, Object.keys(FALLOFFS).indexOf(edit.prop.falloff), i => edit.setProp({ falloff: Object.keys(FALLOFFS)[i] }))));
    cols.push(grp('Mesh', h('div', { class: 'btn-row' }, ['extrude', 'inset', 'bevel', 'bridge', 'merge', 'removeDoubles', 'split', 'duplicate', 'dissolve', 'delete'].map(n => op(n)))),
      h('div', { class: 'grp-l', text: 'Normals & shading' }),
      h('div', { class: 'btn-row' }, ['flip', 'recalc', 'smooth', 'flat', 'markSharp', 'clearSharp', 'setNormal', 'clearNormals'].map(n => op(n))));
    const l = edit.last && OPS[edit.last.name];
    if (l && l.params.length) cols.push(grp(`Last operation — ${l.label}`, ...l.params.map(p => control(p, edit.params[p.key] ?? p.def, v => edit.redoLast({ [p.key]: v })))));
    cols.push(grp('Done', h('div', { class: 'btn-row' }, btn('Exit Edit Mode (Tab)', () => edit.exit(), { ic: 'edit', on: true }))));
  }

  // modifiers (available on any editable mesh, in or out of edit mode)
  if (isEditable(obj)) {
    const list = (obj.userData.vyraModifiers ||= []), apply = (next, name) => studio.execute(new ModifiersCommand(edit, obj, JSON.parse(JSON.stringify(obj.userData.vyraModifiers || [])), next, name));
    const rows = list.map((m, i) => {
      const def = MODIFIERS[m.type]; if (!def) return null; const params = { ...def.defaults, ...m.params };
      const set = (patch, name) => apply(list.map((x, j) => (j === i ? { ...x, params: { ...params, ...patch } } : x)), name || `${def.label}`);
      const en = h('input', { type: 'checkbox' }); en.checked = m.enabled !== false; en.addEventListener('change', () => apply(list.map((x, j) => (j === i ? { ...x, enabled: en.checked } : x)), `${en.checked ? 'Enable' : 'Disable'} ${def.label}`));
      return h('div', { class: 'mod' }, h('div', { class: 'mod-h' }, en, h('b', { text: def.label }), h('span', { class: 'grow' }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move up', disabled: i === 0 ? true : null, onclick: () => { const n = list.slice(); [n[i - 1], n[i]] = [n[i], n[i - 1]]; apply(n, 'Reorder modifiers'); }, text: '↑' }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Move down', disabled: i === list.length - 1 ? true : null, onclick: () => { const n = list.slice(); [n[i + 1], n[i]] = [n[i], n[i + 1]]; apply(n, 'Reorder modifiers'); }, text: '↓' }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Apply (bake into the mesh)', onclick: () => edit.applyModifier(obj, i), text: '✓' }),
        h('button', { class: 'icon-btn', type: 'button', title: 'Remove', onclick: () => apply(list.filter((_, j) => j !== i), `Remove ${def.label}`) }, icon('trash', 14))),
        ...def.params.map(p => control(p, params[p.key], v => set({ [p.key]: v }))));
    });
    const add = h('select', { class: 'field', 'aria-label': 'Add modifier' }, h('option', { value: '', text: 'Add modifier…' }), Object.entries(MODIFIERS).map(([k, d]) => h('option', { value: k, text: d.label })));
    add.addEventListener('change', () => { if (add.value) apply([...list, { type: add.value, enabled: true, params: { ...MODIFIERS[add.value].defaults } }], `Add ${MODIFIERS[add.value].label}`); });
    cols.push(grp('Modifiers (non-destructive)', add, ...rows.filter(Boolean), list.length ? null : h('div', { class: 'dim', text: 'None. Modifiers are evaluated top to bottom and exported as the final geometry.' })));
  }
  body.append(h('div', { class: 'mesh-grid' }, cols));
}
