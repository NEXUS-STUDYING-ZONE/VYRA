import { EditMesh } from './editmesh.js';
import { add, sub, mul, norm, ekey, lerp2 } from './vec.js';
import { vertexNormal } from './ops.js';

/* Non-destructive modifiers: pure functions EditMesh -> new EditMesh. The stack is evaluated top to bottom. */
const avg = ps => { let c = [0, 0, 0]; for (const p of ps) c = add(c, p); return mul(c, 1 / ps.length); };
const avgUV = us => (us.every(Boolean) ? [us.reduce((a, u) => a + u[0], 0) / us.length, us.reduce((a, u) => a + u[1], 0) / us.length] : null);

export function catmullClarkOnce(src) {
  const out = new EditMesh(), E = src.edges(), facePt = new Map(), edgePt = new Map(), vertPt = new Map();
  for (const f of src.faces.values()) facePt.set(f.id, out.addVert(avg(f.v.map(v => src.P(v)))));
  const fP = id => out.P(facePt.get(id));
  for (const e of E.values()) {
    const pa = src.P(e.a), pb = src.P(e.b), crease = src.sharp.has(e.key) || e.faces.length !== 2;
    edgePt.set(e.key, out.addVert(crease ? avg([pa, pb]) : avg([pa, pb, fP(e.faces[0]), fP(e.faces[1])])));
  }
  const used = new Set(); for (const f of src.faces.values()) for (const v of f.v) used.add(v);
  for (const v of used) {
    const P = src.P(v), ek = src.edgesOfVert(v), faces = [...new Set(src.facesOfVert(v))];
    const crease = ek.filter(k => src.sharp.has(k) || E.get(k).faces.length !== 2);
    let p;
    if (crease.length >= 3) p = P;
    else if (crease.length === 2) { const o = crease.map(k => { const [a, b] = [E.get(k).a, E.get(k).b]; return src.P(a === v ? b : a); }); p = mul(add(mul(P, 6), add(o[0], o[1])), 1 / 8); }
    else { const n = ek.length, F = avg(faces.map(fP)), R = avg(ek.map(k => avg([src.P(E.get(k).a), src.P(E.get(k).b)]))); p = mul(add(add(F, mul(R, 2)), mul(P, n - 3)), 1 / n); }
    vertPt.set(v, out.addVert(p));
  }
  for (const f of src.faces.values()) {
    const n = f.v.length, fp = facePt.get(f.id), cuv = f.uv && avgUV(f.uv);
    for (let i = 0; i < n; i++) {
      const v = f.v[i], nx = f.v[(i + 1) % n], pv = f.v[(i + n - 1) % n];
      out.addFace([vertPt.get(v), edgePt.get(ekey(v, nx)), fp, edgePt.get(ekey(pv, v))],
        f.uv ? [f.uv[i], avgUV([f.uv[i], f.uv[(i + 1) % n]]), cuv, avgUV([f.uv[(i + n - 1) % n], f.uv[i]])] : null, { smooth: true, mat: f.mat });
    }
  }
  for (const k of src.sharp) { const e = E.get(k); if (!e) continue; const ep = edgePt.get(k); out.sharp.add(ekey(vertPt.get(e.a), ep)); out.sharp.add(ekey(ep, vertPt.get(e.b))); }
  return out;
}

export const MODIFIERS = {
  subsurf: { label: 'Subdivision Surface', defaults: { levels: 1 }, params: [{ key: 'levels', label: 'Levels', min: 0, max: 4, step: 1 }],
    apply(m, { levels }) { let r = m; for (let i = 0; i < Math.min(levels, 4); i++) r = catmullClarkOnce(r); return r; } },
  mirror: { label: 'Mirror', defaults: { axis: 0, merge: true, threshold: 0.0001 }, params: [{ key: 'axis', label: 'Axis', options: ['X', 'Y', 'Z'] }, { key: 'merge', label: 'Merge on plane', type: 'bool' }, { key: 'threshold', label: 'Merge distance', min: 0, max: 0.1, step: 0.0001 }],
    apply(m, { axis, merge, threshold }) {
      const out = m.clone(), map = new Map();
      for (const [id, v] of m.verts) {
        if (merge && Math.abs(v.p[axis]) <= threshold) { map.set(id, id); out.verts.get(id).p[axis] = 0; continue; }
        const q = v.p.slice(); q[axis] = -q[axis]; const n = v.n && v.n.slice(); if (n) n[axis] = -n[axis]; map.set(id, out.addVert(q, n));
      }
      for (const f of m.faces.values()) { const nv = f.v.map(v => map.get(v)).reverse(); if (new Set(nv).size >= 3) out.addFace(nv, f.uv && f.uv.map(u => [1 - u[0], u[1]]).reverse(), f); }
      for (const k of m.sharp) { const [a, b] = k.split('_').map(Number); out.sharp.add(ekey(map.get(a), map.get(b))); }
      return out;
    } },
  array: { label: 'Array', defaults: { count: 2, x: 1.1, y: 0, z: 0 }, params: [{ key: 'count', label: 'Count', min: 1, max: 64, step: 1 }, { key: 'x', label: 'Offset X', min: -20, max: 20, step: 0.01 }, { key: 'y', label: 'Offset Y', min: -20, max: 20, step: 0.01 }, { key: 'z', label: 'Offset Z', min: -20, max: 20, step: 0.01 }],
    apply(m, { count, x, y, z }) {
      const out = m.clone();
      for (let c = 1; c < Math.min(count, 64); c++) { const map = new Map(), o = [x * c, y * c, z * c];
        for (const [id, v] of m.verts) map.set(id, out.addVert(add(v.p, o), v.n));
        for (const f of m.faces.values()) out.addFace(f.v.map(v => map.get(v)), f.uv, f);
        for (const k of m.sharp) { const [a, b] = k.split('_').map(Number); out.sharp.add(ekey(map.get(a), map.get(b))); } }
      return out;
    } },
  solidify: { label: 'Solidify', defaults: { thickness: 0.1 }, params: [{ key: 'thickness', label: 'Thickness', min: -2, max: 2, step: 0.005 }],
    apply(m, { thickness }) {
      const out = m.clone(), map = new Map(), E = m.edges();
      for (const [id, v] of m.verts) map.set(id, out.addVert(sub(v.p, mul(vertexNormal(m, id), thickness))));
      for (const f of m.faces.values()) out.addFace(f.v.map(v => map.get(v)).reverse(), f.uv && f.uv.slice().reverse(), f);
      for (const f of m.faces.values()) { const n = f.v.length;
        for (let i = 0; i < n; i++) { const a = f.v[i], b = f.v[(i + 1) % n]; if (E.get(ekey(a, b)).faces.length === 1) out.addFace([b, a, map.get(a), map.get(b)], null, f); } }
      return out;
    } },
};

export function evaluateStack(base, mods) {
  let m = base;
  for (const md of mods || []) { if (md.enabled === false) continue; const def = MODIFIERS[md.type]; if (!def) continue; m = def.apply(m, { ...def.defaults, ...md.params }); }
  return m;
}
