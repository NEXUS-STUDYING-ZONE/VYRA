import * as THREE from 'three/webgpu';
import { h, icon, clear } from './dom.js';
import { kindOf } from '../objects/sceneObjects.js';
import { SetColorCommand } from '../core/commands.js';
import { mapSkeleton } from '../../rig/joint-map.js';

const fmt = (v, d = 4) => (Number.isFinite(v) ? String(+v.toFixed(d)) : '0');
const RAD = Math.PI / 180;

/** Context-sensitive properties. Every edit is a history command applied to the REAL object. */
export class Inspector {
  constructor(studio, viewport, el) {
    this.studio = studio; this.vp = viewport; this.el = el;
    this.bind = [];
    for (const ev of ['selectionChanged', 'sceneReset']) studio.on(ev, () => this.render());
    for (const ev of ['historyChanged', 'sceneChanged', 'transformLive']) studio.on(ev, () => this.refresh());
    studio.on('historyChanged', () => { if (this._structKey !== this._key()) this.render(); });
    this.render();
  }

  _key() { const o = this.studio.active; return o ? `${o.uuid}|${o.name}|${o.parent?.uuid}|${o.userData.locked}|${o.visible}|${o.isMesh ? (Array.isArray(o.material) ? o.material.length : 1) : 0}` : ''; }

  refresh() {
    for (const apply of this.bind) apply();
  }

  /* ---------- field builders (each registers a binding so refresh() keeps it in sync) ---------- */
  num(label, get, set, { step = 0.1, min, max, unit, disabled } = {}) {
    const input = h('input', { class: 'field num', type: 'number', step: String(step), inputmode: 'decimal', 'aria-label': label, disabled });
    if (min != null) input.min = min; if (max != null) input.max = max;
    const read = () => fmt(get());
    input.value = read();
    input.addEventListener('change', () => { const v = parseFloat(input.value); if (!Number.isFinite(v)) { input.value = read(); return; } set(min != null ? Math.max(min, max != null ? Math.min(max, v) : v) : max != null ? Math.min(max, v) : v); input.value = read(); });
    this.bind.push(() => { if (document.activeElement !== input) input.value = read(); });
    return h('label', { class: 'fld' }, h('span', { class: 'fl', text: label }), input, unit ? h('span', { class: 'fu', text: unit }) : null);
  }
  slider(label, get, set, { min = 0, max = 1, step = 0.01, disabled } = {}) {
    const rng = h('input', { class: 'range', type: 'range', min, max, step, 'aria-label': label, disabled });
    const num = h('input', { class: 'field num sm', type: 'number', min, max, step, inputmode: 'decimal', 'aria-label': label + ' value', disabled });
    const read = () => fmt(get(), 3);
    rng.value = num.value = read();
    rng.addEventListener('input', () => { num.value = rng.value; set(parseFloat(rng.value)); });
    num.addEventListener('change', () => { const v = parseFloat(num.value); if (!Number.isFinite(v)) { num.value = read(); return; } set(THREE.MathUtils.clamp(v, min, max)); });
    this.bind.push(() => { if (document.activeElement !== num) num.value = read(); if (document.activeElement !== rng) rng.value = read(); });
    return h('div', { class: 'fld slider' }, h('span', { class: 'fl', text: label }), rng, num);
  }
  color(label, getHex, set, disabled) {
    const input = h('input', { class: 'color', type: 'color', 'aria-label': label, disabled });
    const read = () => '#' + getHex().toString(16).padStart(6, '0');
    input.value = read();
    input.addEventListener('input', () => set(parseInt(input.value.slice(1), 16)));
    this.bind.push(() => { if (document.activeElement !== input) input.value = read(); });
    return h('label', { class: 'fld' }, h('span', { class: 'fl', text: label }), input);
  }
  check(label, get, set, disabled) {
    const input = h('input', { type: 'checkbox', 'aria-label': label, disabled });
    const read = () => !!get();
    input.checked = read();
    input.addEventListener('change', () => set(input.checked));
    this.bind.push(() => { input.checked = read(); });
    return h('label', { class: 'fld chk' }, input, h('span', { text: label }));
  }
  section(title, ...kids) {
    const d = h('details', { class: 'sect', open: true }, h('summary', {}, h('span', { text: title }), icon('chevron', 12)));
    d.append(h('div', { class: 'sect-body' }, kids));
    return d;
  }
  row3(...kids) { return h('div', { class: 'row3' }, kids); }
  info(rows) { return h('dl', { class: 'info' }, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })])); }

  /* ---------- panels ---------- */
  render() {
    const s = this.studio, o = s.active;
    this.bind = [];
    clear(this.el);
    this._structKey = this._key();
    if (!o) { this.el.append(h('div', { class: 'empty', text: 'Nothing selected.\nSelect an object in the viewport or the Outliner.' })); return; }
    const locked = s.isLocked(o), kind = kindOf(o);
    const nameIn = h('input', { class: 'field wide', value: o.name, 'aria-label': 'Object name', disabled: false });
    nameIn.addEventListener('change', () => { s.rename(o, nameIn.value); nameIn.value = o.name; });
    this.el.append(
      h('div', { class: 'ins-head' }, h('span', { class: 'ki k-' + kind }, icon(kind === 'collection' ? 'folder' : kind, 20)), nameIn,
        s.selection.length > 1 ? h('span', { class: 'badge', text: `+${s.selection.length - 1}`, title: `${s.selection.length} objects selected` }) : null));

    this.el.append(this.section('Object',
      this.info([['Type', o.type + (o.userData.primitive ? ` · ${o.userData.primitive}` : '')], ['Parent', o.parent === s.root ? 'Scene' : o.parent?.name || '—'], ['Children', o.children.filter(c => !c.userData.internal).length]]),
      this.check('Visible', () => o.visible, v => s.setVisible([o], v)),
      this.check('Locked', () => o.userData.locked, v => s.setLocked([o], v))));

    /* transform */
    const T = (key, i) => ({ get: () => (key === 'p' ? o.position.getComponent(i) : key === 's' ? o.scale.getComponent(i) : [o.rotation.x, o.rotation.y, o.rotation.z][i] / RAD) });
    const commit = () => {
      const g = n => parseFloat(this.el.querySelector(`[data-tf="${n}"]`).value);
      const sc = ['sx', 'sy', 'sz'].map(n => { const v = g(n); return Math.abs(v) < 1e-6 ? 1e-6 : v; });
      const t = { p: new THREE.Vector3(g('px'), g('py'), g('pz')), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(g('rx') * RAD, g('ry') * RAD, g('rz') * RAD, o.rotation.order)), s: new THREE.Vector3(...sc) };
      if ([...t.p.toArray(), ...t.s.toArray()].every(Number.isFinite) && t.q.toArray().every(Number.isFinite)) s.setTransform(o, t, true);
    };
    const tf = (n, label, key, i, step, unit) => { const f = this.num(label, T(key, i).get, commit, { step, unit, disabled: locked }); f.querySelector('input').dataset.tf = n; return f; };
    const tsec = this.section('Transform',
      h('div', { class: 'grp-l', text: 'Location' }), this.row3(tf('px', 'X', 'p', 0, 0.1, 'm'), tf('py', 'Y', 'p', 1, 0.1, 'm'), tf('pz', 'Z', 'p', 2, 0.1, 'm')),
      h('div', { class: 'grp-l', text: 'Rotation' }), this.row3(tf('rx', 'X', 'r', 0, 5, '°'), tf('ry', 'Y', 'r', 1, 5, '°'), tf('rz', 'Z', 'r', 2, 5, '°')),
      h('div', { class: 'grp-l', text: 'Scale' }), this.row3(tf('sx', 'X', 's', 0, 0.1), tf('sy', 'Y', 's', 1, 0.1), tf('sz', 'Z', 's', 2, 0.1)));
    if (o.isMesh || o.children.length) {
      const dim = () => { const b = new THREE.Box3().setFromObject(o); const v = b.getSize(new THREE.Vector3()); return b.isEmpty() ? '—' : `${fmt(v.x, 3)} × ${fmt(v.y, 3)} × ${fmt(v.z, 3)} m`; };
      const dd = h('dd', { text: dim() }); this.bind.push(() => { dd.textContent = dim(); });
      tsec.querySelector('.sect-body').append(h('dl', { class: 'info' }, h('dt', { text: 'Dimensions' }), dd));
    }
    tsec.querySelector('.sect-body').append(h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', disabled: locked, text: 'Reset transform', onclick: () => s.resetTransform([o]) })));
    if (locked) tsec.querySelector('.sect-body').prepend(h('div', { class: 'note', text: 'Locked — unlock the object to edit its transform.' }));
    this.el.append(tsec);

    if (o.isMesh) this.el.append(this.geometrySection(o), ...this.materialSections(o, locked));
    if (o.isSkinnedMesh) this.el.append(this.rigSection(o));
    if (o.isLight) this.el.append(this.lightSection(o, locked));
    if (o.isCamera) this.el.append(this.cameraSection(o, locked));
  }

  /** Humanoid role detection (hips / upper body / head / aim chain / legs) by name + hierarchy; read-only. */
  rigSection(o) {
    const bones = o.skeleton.bones, names = bones.map(b => b.name), parents = bones.map(b => bones.indexOf(b.parent));
    const v = new THREE.Vector3();
    o.updateWorldMatrix(true, true);
    const pos = i => { bones[i].getWorldPosition(v); o.worldToLocal(v); return [v.x, v.y, v.z]; };   // mesh space: +X = left when facing +Z
    const r = mapSkeleton(names, parents, pos);
    if (!r.ok) return this.section('Rig', h('div', { class: 'note', text: `Not recognised as a humanoid: ${r.error}` }), this.info([['Bones', bones.length]]));
    const n = i => names[i], leg = l => (l ? `${n(l.hip)} › ${n(l.knee)} › ${n(l.ankle)}` : '—');
    return this.section('Rig', this.info([
      ['Bones', bones.length], ['Hips / root', n(r.hips)], ['Upper body from', n(r.upperRoot)], ['Head', n(r.head)],
      ['Aim chain', `${r.aimChain.length} joints (${n(r.aimChain[0])} … ${n(r.aimChain[r.aimChain.length - 1])})`],
      ['Left leg', leg(r.legs.L)], ['Right leg', leg(r.legs.R)]]));
  }

  geometrySection(o) {
    const g = o.geometry, pos = g.attributes.position, idx = g.index;
    const tris = Math.round((idx ? idx.count : pos.count) / 3);
    const rows = [['Geometry', g.type], ['Vertices', pos.count.toLocaleString()], ['Triangles', tris.toLocaleString()], ['Indexed', idx ? 'yes' : 'no'],
      ['Normals', g.attributes.normal ? 'yes' : 'missing'], ['UV0', g.attributes.uv ? 'yes' : 'missing'], ['UV1', g.attributes.uv1 ? 'yes' : 'no']];
    if (o.isSkinnedMesh) rows.push(['Skinning', `${o.skeleton.bones.length} bones`], ['Skin attributes', g.attributes.skinIndex && g.attributes.skinWeight ? 'present' : 'MISSING']);
    const mt = g.morphAttributes?.position?.length; if (mt) rows.push(['Morph targets', mt]);
    return this.section('Geometry', this.info(rows));
  }

  materialSections(o, locked) {
    const s = this.studio, list = Array.isArray(o.material) ? o.material : [o.material];
    return list.map((m, i) => {
      if (!m) return null;
      const used = (() => { let n = 0; s.root.traverse(x => { if (x.isMesh && (Array.isArray(x.material) ? x.material.includes(m) : x.material === m)) n++; }); return n; })();
      const P = (path, v, name, merge = true) => s.setProp(m, path, v, name, merge);
      const kids = [];
      const nm = h('input', { class: 'field wide', value: m.name || '', 'aria-label': 'Material name', placeholder: 'Material' });
      nm.addEventListener('change', () => P('name', nm.value.trim(), 'Rename material', false));
      kids.push(h('label', { class: 'fld' }, h('span', { class: 'fl', text: 'Name' }), nm));
      if (used > 1) kids.push(h('div', { class: 'note', text: `Shared by ${used} objects — edits affect all of them.` }));
      if (m.color) kids.push(this.color('Base color', () => m.color.getHex(THREE.SRGBColorSpace), hex => s.execute(new SetColorCommand(s, m, 'color', hex, 'Base color'))));
      if ('roughness' in m) kids.push(this.slider('Roughness', () => m.roughness, v => P('roughness', v, 'Roughness')));
      if ('metalness' in m) kids.push(this.slider('Metallic', () => m.metalness, v => P('metalness', v, 'Metallic')));
      if (m.emissive) {
        kids.push(this.color('Emissive', () => m.emissive.getHex(THREE.SRGBColorSpace), hex => s.execute(new SetColorCommand(s, m, 'emissive', hex, 'Emissive color'))));
        kids.push(this.slider('Emissive intensity', () => m.emissiveIntensity, v => P('emissiveIntensity', v, 'Emissive intensity'), { min: 0, max: 10, step: 0.05 }));
      }
      kids.push(this.slider('Opacity', () => m.opacity, v => { if (v < 1 && !m.transparent) P('transparent', true, 'Enable transparency', false); P('opacity', v, 'Opacity'); }));
      kids.push(this.check('Transparent', () => m.transparent, v => P('transparent', v, 'Transparency', false)));
      kids.push(this.check('Double sided', () => m.side === THREE.DoubleSide, v => P('side', v ? THREE.DoubleSide : THREE.FrontSide, 'Double sided', false)));
      const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'].filter(k => m[k]);
      kids.push(h('div', { class: 'grp-l', text: 'Texture slots' }), slots.length
        ? this.info(slots.map(k => { const im = m[k].image, w = im?.width || im?.videoWidth; return [k, w ? `${w} × ${im.height}` : 'no image data']; }))
        : h('div', { class: 'note', text: 'No textures assigned.' }));
      return this.section(list.length > 1 ? `Material ${i + 1}` : 'Material', ...kids);
    }).filter(Boolean);
  }

  lightSection(o, locked) {
    const s = this.studio, P = (path, v, n) => s.setProp(o, path, v, n);
    const k = [this.color('Color', () => o.color.getHex(THREE.SRGBColorSpace), hex => s.execute(new SetColorCommand(s, o, 'color', hex, 'Light color')), locked)];
    if (o.isHemisphereLight) k.push(this.color('Ground color', () => o.groundColor.getHex(THREE.SRGBColorSpace), hex => s.execute(new SetColorCommand(s, o, 'groundColor', hex, 'Ground color'))));
    k.push(this.slider('Intensity', () => o.intensity, v => P('intensity', v, 'Light intensity'), { min: 0, max: o.isDirectionalLight || o.isHemisphereLight ? 20 : 500, step: o.isDirectionalLight || o.isHemisphereLight ? 0.05 : 1, disabled: locked }));
    if (o.isPointLight || o.isSpotLight) k.push(this.num('Range', () => o.distance, v => P('distance', Math.max(0, v), 'Light range'), { step: 1, min: 0, unit: 'm' }));
    if (o.isSpotLight) {
      k.push(this.slider('Cone angle', () => o.angle / RAD, v => P('angle', v * RAD, 'Spot angle'), { min: 1, max: 89, step: 1 }));
      k.push(this.slider('Penumbra', () => o.penumbra, v => P('penumbra', v, 'Spot penumbra')));
    }
    if (o.isDirectionalLight || o.isSpotLight || o.isPointLight) k.push(this.check('Cast shadow', () => o.castShadow, v => s.setProp(o, 'castShadow', v, 'Shadow', false)));
    return this.section('Light', ...k);
  }

  cameraSection(o, locked) {
    const s = this.studio, P = (path, v, n) => { s.setProp(o, path, v, n); o.updateProjectionMatrix(); };
    return this.section('Camera',
      this.slider('Field of view', () => o.fov, v => P('fov', v, 'Camera FOV'), { min: 5, max: 140, step: 1 }),
      this.num('Near', () => o.near, v => P('near', Math.max(0.001, v), 'Near clip'), { step: 0.05, min: 0.001, unit: 'm' }),
      this.num('Far', () => o.far, v => P('far', Math.max(o.near + 0.01, v), 'Far clip'), { step: 10, min: 0.1, unit: 'm' }));
  }
}
