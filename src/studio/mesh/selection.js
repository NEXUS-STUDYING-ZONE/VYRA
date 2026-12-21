import { ekey, ekeyVerts } from './vec.js';

export class MeshSelection {
  constructor(mode = 'vert') { this.mode = mode; this.verts = new Set(); this.edges = new Set(); this.faces = new Set(); this.active = null; }
  clear() { this.verts.clear(); this.edges.clear(); this.faces.clear(); this.active = null; }
  set(kind, ids) { this.clear(); for (const i of ids) this[kind].add(i); }
  /* switch mode, keeping what can be kept (Blender rules: vert->edge/face needs complete elements) */
  convert(m, mode) {
    const E = m.edges(), v = new Set(), e = new Set(), f = new Set();
    if (this.mode === 'vert') { for (const x of this.verts) v.add(x); }
    else if (this.mode === 'edge') for (const k of this.edges) for (const x of ekeyVerts(k)) v.add(x);
    else for (const id of this.faces) for (const x of m.faces.get(id).v) v.add(x);
    if (mode === 'vert') { this.clear(); for (const x of v) this.verts.add(x); }
    else if (mode === 'edge') { const keep = new Set(this.mode === 'face' ? [...this.faces].flatMap(id => faceEdgeKeys(m, id)) : [...E.keys()].filter(k => ekeyVerts(k).every(x => v.has(x)))); this.clear(); for (const k of keep) this.edges.add(k); }
    else { const keep = [...m.faces.values()].filter(fc => fc.v.every(x => v.has(x))).map(fc => fc.id); this.clear(); for (const id of keep) this.faces.add(id); }
    this.mode = mode;
  }
  vertIds(m) { this.convertTemp = null; return selectedVerts(m, this); }
}
export function faceEdgeKeys(m, id) { const f = m.faces.get(id); return f.v.map((a, i) => ekey(a, f.v[(i + 1) % f.v.length])); }
export function selectedVerts(m, s) {
  if (s.mode === 'vert') return [...s.verts];
  const out = new Set(); if (s.mode === 'edge') for (const k of s.edges) ekeyVerts(k).forEach(x => out.add(x)); else for (const id of s.faces) m.faces.get(id)?.v.forEach(x => out.add(x));
  return [...out];
}
export function selectAll(m, s) { s.clear(); if (s.mode === 'vert') for (const v of m.verts.keys()) s.verts.add(v); else if (s.mode === 'edge') for (const k of m.edges().keys()) s.edges.add(k); else for (const f of m.faces.keys()) s.faces.add(f); }
export function invert(m, s) {
  if (s.mode === 'vert') { const n = new Set(); for (const v of m.verts.keys()) if (!s.verts.has(v)) n.add(v); s.verts = n; }
  else if (s.mode === 'edge') { const n = new Set(); for (const k of m.edges().keys()) if (!s.edges.has(k)) n.add(k); s.edges = n; }
  else { const n = new Set(); for (const f of m.faces.keys()) if (!s.faces.has(f)) n.add(f); s.faces = n; }
}
export function selectLinked(m, s, seedVert) {                   // everything connected to a vertex through faces
  const seen = new Set([seedVert]), st = [seedVert];
  while (st.length) { const v = st.pop(); for (const f of m.facesOfVert(v)) for (const o of m.faces.get(f).v) if (!seen.has(o)) { seen.add(o); st.push(o); } }
  return seen;
}
export function growSelection(m, s) { const v = new Set(selectedVerts(m, s)); for (const x of [...v]) for (const f of m.facesOfVert(x)) { if (s.mode === 'face') s.faces.add(f); else m.faces.get(f).v.forEach(o => v.add(o)); } if (s.mode === 'vert') s.verts = v; }
export function shrinkSelection(m, s) {
  if (s.mode === 'vert') { const E = m.edges(); for (const x of [...s.verts]) if (m.edgesOfVert(x).some(k => !ekeyVerts(k).every(o => s.verts.has(o)))) s.verts.delete(x); }
  else if (s.mode === 'face') { const E = m.edges(); for (const id of [...s.faces]) if (faceEdgeKeys(m, id).some(k => E.get(k).faces.some(o => !s.faces.has(o)))) s.faces.delete(id); }
}
/* edge loop (Alt-click): follow straight through valence-4 vertices, or along the boundary */
export function edgeLoop(m, startKey) {
  const E = m.edges(), out = new Set([startKey]);
  const step = (v, fromKey) => {
    const ks = m.edgesOfVert(v), e = E.get(fromKey);
    if (e.faces.length === 1) { const b = ks.filter(k => k !== fromKey && E.get(k).faces.length === 1); return b.length === 1 ? b[0] : null; }
    if (ks.length !== 4) return null;
    return ks.find(k => k !== fromKey && !E.get(k).faces.some(f => e.faces.includes(f))) ?? null;
  };
  for (const end of ekeyVerts(startKey)) { let v = end, k = startKey, guard = 0;
    while (guard++ < 100000) { const nk = step(v, k); if (!nk || out.has(nk)) break; out.add(nk); const [a, b] = ekeyVerts(nk); v = a === v ? b : a; k = nk; } }
  return [...out];
}
