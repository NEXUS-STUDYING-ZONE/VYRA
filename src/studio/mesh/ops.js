import { EditMesh } from './editmesh.js';
import { sub, add, mul, dot, cross, norm, len, lerp, lerp2, dist, ekey, ekeyVerts, rotateAxis } from './vec.js';

const uvOf = (f, v) => f.uv ? f.uv[f.v.indexOf(v)] : null;
const rot = (arr, i) => arr.slice(i).concat(arr.slice(0, i));

/* ============================== delete ============================== */
export function deleteVerts(m, ids) { const s = new Set(ids); for (const f of [...m.faces.values()]) if (f.v.some(v => s.has(v))) m.faces.delete(f.id); for (const v of s) m.verts.delete(v); m.dirty(); m.removeLooseVerts(); }
export function deleteEdges(m, keys) { const E = m.edges(); for (const k of keys) { const e = E.get(k); if (e) for (const f of e.faces) m.faces.delete(f); } m.dirty(); for (const k of keys) m.sharp.delete(k); m.removeLooseVerts(); }
export function deleteFaces(m, ids) { for (const f of ids) m.faces.delete(f); m.dirty(); m.removeLooseVerts(); }

/* ============================== helpers ============================== */
export function faceComponents(m, ids) {         // groups of selected faces connected through shared edges
  const set = new Set(ids), seen = new Set(), out = [], E = m.edges();
  for (const id of set) {
    if (seen.has(id)) continue; const comp = [], st = [id]; seen.add(id);
    while (st.length) { const c = st.pop(); comp.push(c); const f = m.faces.get(c);
      for (let i = 0; i < f.v.length; i++) for (const o of E.get(ekey(f.v[i], f.v[(i + 1) % f.v.length])).faces) if (set.has(o) && !seen.has(o)) { seen.add(o); st.push(o); } }
    out.push(comp);
  }
  return out;
}
/* directed boundary half-edges of a face set (edge whose other side is not in the set) */
function boundaryHalfEdges(m, ids) {
  const set = new Set(ids), E = m.edges(), out = [];
  for (const id of set) { const f = m.faces.get(id), n = f.v.length;
    for (let i = 0; i < n; i++) { const a = f.v[i], b = f.v[(i + 1) % n], e = E.get(ekey(a, b));
      if (!e.faces.some(o => o !== id && set.has(o))) out.push({ a, b, face: id, uvA: f.uv && f.uv[i], uvB: f.uv && f.uv[(i + 1) % n] }); } }
  return out;
}
function regionNormal(m, ids) { let n = [0, 0, 0]; for (const id of ids) n = add(n, mul(m.faceNormal(id), m.faceArea(id) + 1e-12)); return norm(n); }

/* ============================== dissolve ============================== */
export function dissolveFaces(m, ids) {
  const created = [];
  for (const comp of faceComponents(m, ids)) {
    const he = boundaryHalfEdges(m, comp), byStart = new Map(); for (const h of he) (byStart.get(h.a) ?? byStart.set(h.a, []).get(h.a)).push(h);
    const used = new Set(), loops = [];
    for (const h0 of he) { if (used.has(h0)) continue; const loop = []; let h = h0;
      while (h && !used.has(h)) { used.add(h); loop.push(h); h = (byStart.get(h.b) || []).find(x => !used.has(x)); }
      loops.push(loop); }
    if (!loops.length) continue;
    const area = l => { let x = 0, y = 0, z = 0; for (const h of l) { const p = m.P(h.a), q = m.P(h.b); x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); } return len([x, y, z]); };
    const best = loops.reduce((a, b) => (area(b) > area(a) ? b : a));
    const hasUV = best.every(h => h.uvA);
    const smooth = m.faces.get(comp[0]).smooth, mat = m.faces.get(comp[0]).mat;
    for (const id of comp) m.faces.delete(id);
    created.push(m.addFace(best.map(h => h.a), hasUV ? best.map(h => h.uvA) : null, { smooth, mat }));
  }
  m.dirty(); m.removeLooseVerts(); return created;
}
export function dissolveEdges(m, keys) {
  const touched = new Set();
  for (const k of keys) {
    const e = m.edges().get(k); if (!e || e.faces.length !== 2 || e.faces[0] === e.faces[1]) continue;
    const f1 = m.faces.get(e.faces[0]), f2 = m.faces.get(e.faces[1]); let a = e.a, b = e.b;
    if (m.dirIndex(f1, a, b) < 0) [a, b] = [b, a];                    // f1 has a->b, f2 has b->a
    const i1 = f1.v.indexOf(b), r1 = rot(f1.v, i1), u1 = f1.uv && rot(f1.uv, i1);       // [b ... a]
    const i2 = f2.v.indexOf(a), r2 = rot(f2.v, i2), u2 = f2.uv && rot(f2.uv, i2);       // [a ... b]
    const v = r1.concat(r2.slice(1, -1)), uv = u1 && u2 ? u1.concat(u2.slice(1, -1)) : null;
    m.faces.delete(f1.id); m.faces.delete(f2.id); m.dirty(); m.sharp.delete(k);
    touched.add(m.addFace(v, uv, { smooth: f1.smooth, mat: f1.mat }));
  }
  for (const f of touched) m.cleanFace(f); m.removeLooseVerts(); return [...touched].filter(f => m.faces.has(f));
}
export function dissolveVerts(m, ids) {
  for (const v of ids) {
    const faces = [...new Set(m.facesOfVert(v))], eks = m.edgesOfVert(v), E = m.edges();
    const boundary = eks.some(k => E.get(k).faces.length < 2);
    if (!faces.length) continue;
    if (boundary || eks.length === 2) {            // just remove the corner from each face
      for (const fid of faces) { const f = m.faces.get(fid), i = f.v.indexOf(v); f.v.splice(i, 1); if (f.uv) f.uv.splice(i, 1); m.cleanFace(fid); }
    } else dissolveFaces(m, faces);
    m.dirty();
  }
  m.removeLooseVerts();
}

/* ============================== extrude ============================== */
export function extrudeFaces(m, ids, { offset = 0, individual = false } = {}) {
  const res = { faces: [], verts: [], sides: [] };
  const groups = individual ? ids.map(i => [i]) : faceComponents(m, ids);
  for (const comp of groups) {
    const N = regionNormal(m, comp), he = boundaryHalfEdges(m, comp), map = new Map();
    for (const id of comp) for (const v of m.faces.get(id).v) if (!map.has(v)) { const nv = m.addVert(add(m.P(v), mul(N, offset))); map.set(v, nv); res.verts.push(nv); }
    for (const h of he) { const f = m.faces.get(h.face); res.sides.push(m.addFace([h.a, h.b, map.get(h.b), map.get(h.a)], h.uvA ? [h.uvA, h.uvB, h.uvB, h.uvA] : null, { smooth: f.smooth, mat: f.mat })); }
    for (const id of comp) { const f = m.faces.get(id); f.v = f.v.map(v => map.get(v)); res.faces.push(id); }
  }
  m.dirty(); m.removeLooseVerts(); return res;
}
/* extrude boundary edges into a quad strip (edges with 2 faces are skipped: they would make non-manifold geometry) */
export function extrudeEdges(m, keys, offset = [0, 0, 0]) {
  const res = { faces: [], verts: [], edges: [] }, map = new Map(), E = m.edges();
  const dup = v => { if (!map.has(v)) { const nv = m.addVert(add(m.P(v), offset)); map.set(v, nv); res.verts.push(nv); } return map.get(v); };
  for (const k of keys) { const e = E.get(k); if (!e || e.faces.length !== 1) continue;
    const f = m.faces.get(e.faces[0]); let a = e.a, b = e.b; if (m.dirIndex(f, a, b) < 0) [a, b] = [b, a];   // face has a->b; strip needs b->a
    res.faces.push(m.addFace([b, a, dup(a), dup(b)], null, { smooth: f.smooth, mat: f.mat })); res.edges.push(ekey(dup(a), dup(b))); }
  m.dirty(); return res;
}

/* ============================== inset ============================== */
export function insetFaces(m, ids, { thickness = 0.1, depth = 0, individual = false } = {}) {
  const res = { faces: [], sides: [], verts: [] };
  const groups = individual ? ids.map(i => [i]) : faceComponents(m, ids);
  for (const comp of groups) {
    const N = regionNormal(m, comp), he = boundaryHalfEdges(m, comp), inA = new Map(), outB = new Map();
    for (const h of he) { outB.set(h.a, h); inA.set(h.b, h); }
    const map = new Map();
    for (const h of he) {
      const v = h.a; if (map.has(v)) continue;
      const pin = inA.get(v), nout = outB.get(v), P = m.P(v);
      const e0 = norm(sub(m.P(pin.a), P)), e1 = norm(sub(m.P(nout.b), P));
      const s = Math.max(len(cross(e0, e1)), 0.2);
      let d = mul(add(e0, e1), thickness / s);
      let c = [0, 0, 0]; const near = m.facesOfVert(v).filter(f => comp.includes(f)); for (const f of near) c = add(c, m.faceCenter(f));
      c = sub(mul(c, 1 / near.length), P); if (dot(d, c) < 0) d = mul(d, -1);
      const nv = m.addVert(add(add(P, d), mul(N, depth))); map.set(v, nv); res.verts.push(nv);
    }
    for (const h of he) { const f = m.faces.get(h.face); res.sides.push(m.addFace([h.a, h.b, map.get(h.b), map.get(h.a)], h.uvA ? [h.uvA, h.uvB, h.uvB, h.uvA] : null, { smooth: f.smooth, mat: f.mat })); }
    for (const id of comp) { const f = m.faces.get(id); f.v = f.v.map(v => map.get(v) ?? v); res.faces.push(id); }
  }
  m.dirty(); return res;
}

/* ============================== bevel (edges) ============================== */
export function bevelEdges(m, keys, { width = 0.1, segments = 1, clamp = true } = {}) {
  const E = m.edges(), flat = k => { const [a, b] = E.get(k).faces; return dot(m.faceNormal(a), m.faceNormal(b)) > 1 - 1e-6; };   // coplanar neighbours: nothing to bevel
  const sel = new Set(keys.filter(k => E.get(k)?.faces.length === 2 && E.get(k).faces[0] !== E.get(k).faces[1] && !flat(k)));
  const res = { faces: [], verts: [] }; if (!sel.size) return res;
  const n = Math.max(1, Math.floor(segments));
  const selAt = new Map(); for (const k of sel) for (const v of ekeyVerts(k)) selAt.set(v, (selAt.get(v) || 0) + 1);
  const P0 = new Map(); for (const [id, v] of m.verts) P0.set(id, v.p.slice());
  // fan order of faces around a vertex
  const fan = v => {
    const faces = [...new Set(m.facesOfVert(v))]; const nextOf = f => { const F = m.faces.get(f), i = F.v.indexOf(v); return F.v[(i + 1) % F.v.length]; }, prevOf = f => { const F = m.faces.get(f), i = F.v.indexOf(v); return F.v[(i + F.v.length - 1) % F.v.length]; };
    const next = new Map(); let closed = true;
    for (const f of faces) { const o = E.get(ekey(v, nextOf(f))).faces.filter(x => x !== f); if (o.length === 1 && m.faces.get(o[0]).v.includes(v)) next.set(f, o[0]); else closed = false; }
    let start = faces[0]; if (!closed) { const hasPrev = new Set(next.values()); start = faces.find(f => !hasPrev.has(f)) ?? faces[0]; }
    const order = [], seen = new Set(); let c = start; while (c !== undefined && !seen.has(c)) { seen.add(c); order.push(c); c = next.get(c); }
    return { order, closed: closed && order.length === faces.length, nextOf, prevOf };
  };
  const cls = new Map(), arcs = new Map(), fanInfo = new Map(), corner = new Map();   // cls: `${v}|${f}` -> new vert id
  // 1. class vertices per vertex
  for (const [v, cnt] of selAt) {
    if (cnt < 2) continue;                                              // terminator: corner stays at v
    const info = fan(v); fanInfo.set(v, info);
    const parent = new Map(info.order.map(f => [f, f])); const find = x => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
    for (const f of info.order) { const k = ekey(v, info.nextOf(f)); if (sel.has(k)) continue; const g = E.get(k).faces.find(x => x !== f); if (g !== undefined && parent.has(g)) parent.set(find(f), find(g)); }
    const groups = new Map(); for (const f of info.order) { const r = find(f); (groups.get(r) ?? groups.set(r, []).get(r)).push(f); }
    const P = P0.get(v);
    for (const members of groups.values()) {
      let acc = [0, 0, 0], c = 0;
      for (const f of members) {
        const sp = sel.has(ekey(v, info.prevOf(f))), sn = sel.has(ekey(v, info.nextOf(f))); if (!sp && !sn) continue;
        const d0 = sub(P0.get(info.prevOf(f)), P), d1 = sub(P0.get(info.nextOf(f)), P), e0 = norm(d0), e1 = norm(d1), s = Math.max(len(cross(e0, e1)), 0.2), k = width / s;
        // clamp overlap: never slide further than half of the neighbouring edge, so thin slices cannot self-intersect
        const k0 = clamp ? Math.min(k, 0.5 * len(d0)) : k, k1 = clamp ? Math.min(k, 0.5 * len(d1)) : k;
        acc = add(acc, sp && sn ? add(P, add(mul(e0, k0), mul(e1, k1))) : sp ? add(P, mul(e1, k1)) : add(P, mul(e0, k0))); c++;
      }
      const nv = m.addVert(c ? mul(acc, 1 / c) : P); res.verts.push(nv);
      for (const f of members) cls.set(v + '|' + f, nv);
    }
  }
  const C = (v, f) => cls.get(v + '|' + f) ?? v;
  // 2. strips: arc points per (edge, endpoint) from F1 side to F2 side
  const strips = [];
  for (const k of sel) {
    const e = E.get(k); let [f1, f2] = e.faces.map(i => m.faces.get(i)); if (m.dirIndex(f1, e.a, e.b) < 0) [f1, f2] = [f2, f1];     // f1 has a->b
    const arc = v => { const A = C(v, f1.id), B = C(v, f2.id), pts = [A];
      for (let i = 1; i < n; i++) { if (A === B) { pts.push(A); continue; } const t = i / n, p0 = m.P(A), p2 = m.P(B), c = P0.get(v);
        pts.push(m.addVert(add(add(mul(p0, (1 - t) * (1 - t)), mul(c, 2 * (1 - t) * t)), mul(p2, t * t)))); }
      pts.push(B); arcs.set(k + '@' + v, pts); return pts; };
    const pa = arc(e.a), pb = arc(e.b); strips.push({ k, e, f1, f2, pa, pb });
  }
  // 3. corner polygons (closed fans with >=2 selected edges)
  const cornerPolys = [];
  for (const [v, info] of fanInfo) {
    if (!info.closed) continue; const seq = [];
    for (let i = 0; i < info.order.length; i++) {
      const f = info.order[i], g = info.order[(i + 1) % info.order.length], k = ekey(v, info.nextOf(f));
      seq.push(C(v, f));
      if (sel.has(k)) { const arc = arcs.get(k + '@' + v); const F1 = strips.find(s => s.k === k).f1.id; const pts = F1 === f ? arc : arc.slice().reverse(); for (let j = 1; j < pts.length - 1; j++) seq.push(pts[j]); }
    }
    const ring = seq.filter((x, i) => x !== seq[(i + 1) % seq.length]).reverse();
    if (ring.length >= 3) cornerPolys.push(ring);
  }
  // 4. rewrite faces
  for (const f of m.faces.values()) f.v = f.v.map(v => C(v, f.id));
  for (const s of strips) for (let i = 0; i < n; i++) {
    const quad = [s.pb[i], s.pa[i], s.pa[i + 1], s.pb[i + 1]];
    res.faces.push(m.addFace(quad, null, { smooth: s.f1.smooth, mat: s.f1.mat }));
  }
  for (const ring of cornerPolys) res.faces.push(m.addFace(ring));
  m.dirty(); for (const f of [...m.faces.keys()]) m.cleanFace(f);
  res.faces = res.faces.filter(f => m.faces.has(f)); m.removeLooseVerts(); return res;
}

/* ============================== loop cut ============================== */
export function edgeRing(m, startKey) {
  const E = m.edges(), ring = [], faces = [], seen = new Set();
  const walk = (key, face) => {
    let k = key, f = face;
    while (f !== undefined) {
      const F = m.faces.get(f); if (F.v.length !== 4 || seen.has(k + '#' + f)) return;
      seen.add(k + '#' + f); const [a, b] = ekeyVerts(k); let i = -1;
      for (let j = 0; j < 4; j++) if ((F.v[j] === a && F.v[(j + 1) % 4] === b) || (F.v[j] === b && F.v[(j + 1) % 4] === a)) i = j;
      const opp = ekey(F.v[(i + 2) % 4], F.v[(i + 3) % 4]); faces.push(f);
      if (ring.includes(opp)) return; ring.push(opp);
      f = E.get(opp).faces.find(x => x !== f); k = opp;
    }
  };
  ring.push(startKey); const e0 = E.get(startKey); if (!e0) return { edges: [], faces: [] };
  walk(startKey, e0.faces[0]); if (e0.faces[1] !== undefined && !faces.includes(e0.faces[1])) walk(startKey, e0.faces[1]);
  return { edges: [...new Set(ring)], faces: [...new Set(faces)] };
}
export function loopCut(m, startKey, { cuts = 1, factor = 0.5 } = {}) {
  const { edges: ringEdges, faces: ringFaces } = edgeRing(m, startKey), res = { verts: [], edges: [], faces: [] };
  if (!ringFaces.length) return res;
  const ts = []; for (let j = 1; j <= cuts; j++) ts.push(cuts === 1 ? factor : j / (cuts + 1));
  const memo = new Map();
  const cutVert = (a, b, t) => { let fl = false; if (a > b) { [a, b] = [b, a]; t = 1 - t; fl = true; } const key = a + '_' + b + '@' + t.toFixed(6);
    if (!memo.has(key)) { memo.set(key, m.addVert(lerp(m.P(a), m.P(b), t))); res.verts.push(memo.get(key)); } return memo.get(key); };
  const ringSet = new Set(ringFaces), ringEdgeSet = new Set(ringEdges);
  // first pass: rebuild ring quads. the "start" edge of each quad is the ring edge from which we entered
  const newFaces = [], remove = [];
  const E = m.edges();
  for (const fid of ringFaces) {
    const F = m.faces.get(fid), idx = []; for (let j = 0; j < 4; j++) if (ringEdgeSet.has(ekey(F.v[j], F.v[(j + 1) % 4]))) idx.push(j);
    const j = idx[0], p = [F.v[j], F.v[(j + 1) % 4], F.v[(j + 2) % 4], F.v[(j + 3) % 4]], u = F.uv && [F.uv[j], F.uv[(j + 1) % 4], F.uv[(j + 2) % 4], F.uv[(j + 3) % 4]];
    const L = [p[0], ...ts.map(t => cutVert(p[0], p[1], t)), p[1]], U = [p[3], ...ts.map(t => cutVert(p[3], p[2], t)), p[2]];
    for (let i = 0; i <= cuts; i++) {
      let uvq = null; if (u) { const tt = k => (k === 0 ? 0 : k === cuts + 1 ? 1 : ts[k - 1]); uvq = [lerp2(u[0], u[1], tt(i)), lerp2(u[0], u[1], tt(i + 1)), lerp2(u[3], u[2], tt(i + 1)), lerp2(u[3], u[2], tt(i))]; }
      newFaces.push({ v: [L[i], L[i + 1], U[i + 1], U[i]], uv: uvq, smooth: F.smooth, mat: F.mat });
    }
    remove.push(fid);
  }
  // other faces touching ring edges (ring ended on a non-quad): add the cut verts along the shared edge to avoid T-junctions
  for (const k of ringEdges) for (const fid of E.get(k).faces) {
    if (ringSet.has(fid)) continue; const F = m.faces.get(fid), [a, b] = ekeyVerts(k); const i = F.v.findIndex((x, j) => ekey(x, F.v[(j + 1) % F.v.length]) === k);
    const x = F.v[i], y = F.v[(i + 1) % F.v.length]; const ord = ts.map(t => cutVert(x, y, t));
    F.v.splice(i + 1, 0, ...ord); if (F.uv) F.uv.splice(i + 1, 0, ...ord.map((_, q) => lerp2(F.uv[i], F.uv[(i + 1) % F.uv.length], ts[q])));
  }
  for (const id of remove) m.faces.delete(id);
  for (const f of newFaces) res.faces.push(m.addFace(f.v, f.uv, { smooth: f.smooth, mat: f.mat }));
  m.dirty();
  for (const fid of res.faces) { const F = m.faces.get(fid); for (let i = 0; i < 4; i++) if (res.verts.includes(F.v[i]) && res.verts.includes(F.v[(i + 1) % 4])) res.edges.push(ekey(F.v[i], F.v[(i + 1) % 4])); }
  res.edges = [...new Set(res.edges)]; return res;
}

/* ============================== knife / bisect (plane cut) ============================== */
export function knifeCut(m, plane, { faces = null, eps = 1e-7 } = {}) {
  const res = { verts: [], edges: [], faces: [] }, N = norm(plane.normal), O = plane.point, memo = new Map();
  const sd = v => dot(N, sub(m.P(v), O));
  const cutAt = (a, b) => { const k = ekey(a, b); if (!memo.has(k)) { const sa = sd(a), sb = sd(b), t = sa / (sa - sb), lo = a < b ? a : b, hi = a < b ? b : a, tt = a < b ? t : 1 - t; const nv = m.addVert(lerp(m.P(lo), m.P(hi), tt)); memo.set(k, nv); res.verts.push(nv); } return memo.get(k); };
  const target = faces ? new Set(faces) : null, list = [...m.faces.values()].filter(f => !target || target.has(f.id));
  // phase 1: compute splits using original data; apply after
  const plans = [];
  for (const f of list) {
    const n = f.v.length, s = f.v.map(v => { const d = sd(v); return Math.abs(d) < eps ? 0 : d; });
    if (s.every(x => x === 0)) continue;
    if (!(s.some(x => x > 0) && s.some(x => x < 0)) && s.filter(x => x === 0).length < 2) continue;
    const nv = [], nuv = [], cut = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; nv.push(f.v[i]); nuv.push(f.uv && f.uv[i]); if (s[i] === 0) cut.push(nv.length - 1);
      if (s[i] * s[j] < 0) { const c = cutAt(f.v[i], f.v[j]); const t = s[i] / (s[i] - s[j]); nv.push(c); nuv.push(f.uv ? lerp2(f.uv[i], f.uv[j], t) : null); cut.push(nv.length - 1); }
    }
    plans.push({ f, nv, nuv, cut });
  }
  for (const { f, nv, nuv, cut } of plans) {
    m.faces.delete(f.id); const hasUV = f.uv != null;
    if (cut.length === 2 && ((cut[1] - cut[0]) % nv.length) > 1 && ((cut[0] + nv.length - cut[1]) % nv.length) > 1) {
      const [i, j] = cut, A = nv.slice(i, j + 1), B = nv.slice(j).concat(nv.slice(0, i + 1));
      const uA = hasUV ? nuv.slice(i, j + 1) : null, uB = hasUV ? nuv.slice(j).concat(nuv.slice(0, i + 1)) : null;
      res.faces.push(m.addFace(A, uA, f), m.addFace(B, uB, f)); res.edges.push(ekey(nv[i], nv[j]));
    } else res.faces.push(m.addFace(nv, hasUV ? nuv : null, f));
  }
  m.dirty(); return res;
}

/* ============================== bridge ============================== */
export function bridgeEdgeLoops(m, keys, { twist = 0 } = {}) {
  const adj = new Map(); for (const k of keys) { const [a, b] = ekeyVerts(k); (adj.get(a) ?? adj.set(a, []).get(a)).push(b); (adj.get(b) ?? adj.set(b, []).get(b)).push(a); }
  const seen = new Set(), loops = [];
  for (const s of adj.keys()) {
    if (seen.has(s)) continue; const comp = []; const st = [s]; seen.add(s);
    while (st.length) { const c = st.pop(); comp.push(c); for (const o of adj.get(c)) if (!seen.has(o)) { seen.add(o); st.push(o); } }
    if (comp.some(v => adj.get(v).length > 2)) return { error: 'Edge selection branches; select simple loops/chains.' };
    const ends = comp.filter(v => adj.get(v).length === 1), closed = ends.length === 0;
    let cur = closed ? comp[0] : ends[0], prev = -1; const order = [];
    while (cur !== undefined && order.length < comp.length) { order.push(cur); const nx = adj.get(cur).find(o => o !== prev && !order.includes(o)); prev = cur; cur = nx; }
    loops.push({ order, closed });
  }
  if (loops.length !== 2) return { error: 'Bridge needs exactly two edge loops.' };
  const [A, B] = loops; if (A.closed !== B.closed || A.order.length !== B.order.length) return { error: 'Loops must have the same vertex count and type.' };
  const n = A.order.length; let best = null;
  const tryB = ord => { const rots = A.closed ? n : 1; for (let r = 0; r < rots; r++) { const o = rot(ord, r); let c = 0; for (let i = 0; i < n; i++) c += dist(m.P(A.order[i]), m.P(o[i])); if (!best || c < best.c) best = { c, o }; } };
  tryB(B.order); tryB(B.order.slice().reverse());
  let Bo = best.o; if (twist && A.closed) Bo = rot(Bo, ((twist % n) + n) % n);
  const res = { faces: [] }, segs = A.closed ? n : n - 1, E = m.edges();
  const quads = []; for (let i = 0; i < segs; i++) { const j = (i + 1) % n; quads.push([A.order[i], A.order[j], Bo[j], Bo[i]]); }
  // winding: the new face must traverse A.order[i]->A.order[j] opposite to the face already using that edge
  const e0 = E.get(ekey(A.order[0], A.order[1])); let flip = false;
  if (e0 && e0.faces.length) flip = m.dirIndex(m.faces.get(e0.faces[0]), A.order[0], A.order[1]) >= 0;
  else { const eb = E.get(ekey(Bo[0], Bo[1])); if (eb && eb.faces.length) flip = m.dirIndex(m.faces.get(eb.faces[0]), Bo[1], Bo[0]) >= 0; }
  for (const q of quads) res.faces.push(m.addFace(flip ? q.slice().reverse() : q));
  m.dirty(); return res;
}

/* ============================== merge / split / duplicate ============================== */
export function mergeVerts(m, ids, mode = 'center', cursor = [0, 0, 0]) {
  const list = ids.filter(v => m.verts.has(v)); if (list.length < 2 && mode !== 'cursor') return list[0];
  let target = list[0], pos;
  if (mode === 'last') { target = list[list.length - 1]; pos = m.P(target).slice(); }
  else if (mode === 'first') pos = m.P(target).slice();
  else if (mode === 'cursor') pos = cursor.slice();
  else { pos = [0, 0, 0]; for (const v of list) pos = add(pos, m.P(v)); pos = mul(pos, 1 / list.length); }
  m.verts.get(target).p = pos;
  for (const v of list) if (v !== target) { m.replaceVert(v, target); m.verts.delete(v); }
  for (const f of [...m.faces.keys()]) m.cleanFace(f); m.removeLooseVerts(); return target;
}
export function mergeEdges(m, keys) {                  // collapse each connected chain of edges to its centre
  const parent = new Map(); const find = x => { if (!parent.has(x)) parent.set(x, x); return parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)); };
  for (const k of keys) { const [a, b] = ekeyVerts(k); parent.set(find(a), find(b)); }
  const groups = new Map(); for (const v of parent.keys()) { const r = find(v); (groups.get(r) ?? groups.set(r, []).get(r)).push(v); }
  const out = []; for (const g of groups.values()) out.push(mergeVerts(m, g, 'center')); return out;
}
export function removeDoubles(m, ids = null, threshold = 1e-4) {
  const list = (ids ?? [...m.verts.keys()]).filter(v => m.verts.has(v)), grid = new Map(), inv = 1 / threshold; let merged = 0;
  const key = p => Math.floor(p[0] * inv) + ',' + Math.floor(p[1] * inv) + ',' + Math.floor(p[2] * inv);
  const keep = []; 
  for (const v of list) { const p = m.P(v); const cx = Math.floor(p[0] * inv), cy = Math.floor(p[1] * inv), cz = Math.floor(p[2] * inv); let hit = null;
    for (let x = -1; x <= 1 && !hit; x++) for (let y = -1; y <= 1 && !hit; y++) for (let z = -1; z <= 1 && !hit; z++) for (const o of grid.get((cx + x) + ',' + (cy + y) + ',' + (cz + z)) || []) if (dist(m.P(o), p) <= threshold) { hit = o; break; }
    if (hit) { m.replaceVert(v, hit); m.verts.delete(v); merged++; } else { (grid.get(key(p)) ?? grid.set(key(p), []).get(key(p))).push(v); keep.push(v); } }
  for (const f of [...m.faces.keys()]) m.cleanFace(f); m.removeLooseVerts(); return merged;
}
export function splitFaces(m, ids) {                 // separate the selected faces from the rest (duplicates the shared boundary verts)
  const set = new Set(ids), map = new Map(), res = { verts: [] };
  for (const id of set) { const f = m.faces.get(id);
    for (const v of f.v) { if (map.has(v)) continue; if (m.facesOfVert(v).some(o => !set.has(o))) { const nv = m.addVert(m.P(v), m.verts.get(v).n); map.set(v, nv); res.verts.push(nv); } } }
  for (const id of set) { const f = m.faces.get(id); f.v = f.v.map(v => map.get(v) ?? v); }
  m.dirty(); return res;
}
export function duplicateFaces(m, ids, offset = [0, 0, 0]) {
  const map = new Map(), res = { faces: [], verts: [] };
  for (const id of ids) { const f = m.faces.get(id); for (const v of f.v) if (!map.has(v)) { const nv = m.addVert(add(m.P(v), offset), m.verts.get(v).n); map.set(v, nv); res.verts.push(nv); } }
  for (const id of ids) { const f = m.faces.get(id); res.faces.push(m.addFace(f.v.map(v => map.get(v)), f.uv, f)); }
  return res;
}

/* ============================== normals ============================== */
export function flipFaces(m, ids) { for (const id of ids) { const f = m.faces.get(id); f.v.reverse(); if (f.uv) f.uv.reverse(); } m.dirty(); }
export function signedVolume(m, ids) { let v = 0; for (const id of ids) { const f = m.faces.get(id); const o = m.P(f.v[0]); for (let i = 1; i < f.v.length - 1; i++) v += dot(o, cross(m.P(f.v[i]), m.P(f.v[i + 1]))) / 6; } return v; }
/* make winding consistent per connected component, then point it outward (positive volume) or inward */
export function recalcNormals(m, { outside = true } = {}) {
  const E = m.edges(), seen = new Set(); let flipped = 0;
  for (const start of [...m.faces.keys()]) {
    if (seen.has(start)) continue; const comp = [], st = [start]; seen.add(start); const flip = new Set();
    while (st.length) { const c = st.pop(); comp.push(c); const f = m.faces.get(c), n = f.v.length, cf = flip.has(c);
      for (let i = 0; i < n; i++) { const a = f.v[i], b = f.v[(i + 1) % n], e = E.get(ekey(a, b)); const da = cf ? b : a, db = cf ? a : b;   // effective direction da->db
        for (const o of e.faces) { if (o === c || seen.has(o)) continue; const g = m.faces.get(o); const same = m.dirIndex(g, da, db) >= 0; if (same) flip.add(o); seen.add(o); st.push(o); } } }
    for (const id of flip) { flipFaces(m, [id]); flipped++; }
    const vol = signedVolume(m, comp); if ((outside && vol < 0) || (!outside && vol > 0)) { flipFaces(m, comp); flipped += comp.length; }
  }
  return flipped;
}
export function markSharp(m, keys, on = true) { for (const k of keys) on ? m.sharp.add(k) : m.sharp.delete(k); }
export function setSmooth(m, ids, on = true) { for (const id of ids) m.faces.get(id).smooth = on; }
export function setCustomNormal(m, vids, n) { for (const v of vids) m.verts.get(v).n = n ? norm(n) : null; }
export function averageCustomNormals(m, vids) { let a = [0, 0, 0]; for (const v of vids) a = add(a, m.verts.get(v).n ?? vertexNormal(m, v)); a = norm(a); for (const v of vids) m.verts.get(v).n = a; }
export function vertexNormal(m, v) { let a = [0, 0, 0]; for (const f of m.facesOfVert(v)) a = add(a, mul(m.faceNormal(f), m.faceArea(f) + 1e-12)); return norm(a); }

/* ============================== transform / pivot / proportional editing ============================== */
export function pivotOf(m, vids, mode = 'median', { active = null, cursor = [0, 0, 0] } = {}) {
  if (mode === 'cursor') return cursor.slice(); if (mode === 'active' && active != null && m.verts.has(active)) return m.P(active).slice();
  if (!vids.length) return [0, 0, 0];
  if (mode === 'bbox') { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const v of vids) { const p = m.P(v); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } } return mul(add(lo, hi), 0.5); }
  let c = [0, 0, 0]; for (const v of vids) c = add(c, m.P(v)); return mul(c, 1 / vids.length);
}
const wOf = (weights, v) => (weights ? (weights.get(v) ?? 0) : 1);
export function translateVerts(m, vids, d, weights = null) { for (const v of (weights ? weights.keys() : vids)) { const w = wOf(weights, v); const vert = m.verts.get(v); vert.p = add(vert.p, mul(d, w)); } m.dirty(); }
export function rotateVerts(m, vids, axis, ang, pivot, weights = null) { for (const v of (weights ? weights.keys() : vids)) { const w = wOf(weights, v), vert = m.verts.get(v); vert.p = add(pivot, rotateAxis(sub(vert.p, pivot), axis, ang * w)); } m.dirty(); }
export function scaleVerts(m, vids, s, pivot, weights = null) { for (const v of (weights ? weights.keys() : vids)) { const w = wOf(weights, v), vert = m.verts.get(v), d = sub(vert.p, pivot); vert.p = [pivot[0] + d[0] * (1 + (s[0] - 1) * w), pivot[1] + d[1] * (1 + (s[1] - 1) * w), pivot[2] + d[2] * (1 + (s[2] - 1) * w)]; } m.dirty(); }
export const FALLOFFS = { smooth: x => 3 * x * x - 2 * x * x * x, sphere: x => Math.sqrt(Math.max(0, 2 * x - x * x)), root: x => Math.sqrt(x), sharp: x => x * x, linear: x => x, constant: () => 1, random: x => x * Math.random() };
export function proportionalWeights(m, seeds, { radius = 1, falloff = 'smooth', connected = false } = {}) {
  const w = new Map(), f = FALLOFFS[falloff] ?? FALLOFFS.smooth, seedSet = new Set(seeds);
  const D = new Map();
  if (connected) {                                               // Dijkstra over edge lengths
    const E = m.edges(), adj = new Map(); for (const e of E.values()) { const L = dist(m.P(e.a), m.P(e.b)); (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)).push([e.b, L]); (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)).push([e.a, L]); }
    const open = []; for (const s of seeds) { D.set(s, 0); open.push(s); }
    while (open.length) { open.sort((x, y) => D.get(y) - D.get(x)); const c = open.pop(); for (const [o, L] of adj.get(c) || []) { const d = D.get(c) + L; if (d <= radius && d < (D.get(o) ?? Infinity)) { D.set(o, d); open.push(o); } } }
  } else {
    const sp = seeds.map(s => m.P(s));
    for (const [id, v] of m.verts) { let best = Infinity; for (const p of sp) { const d = dist(p, v.p); if (d < best) best = d; } if (best <= radius) D.set(id, best); }
  }
  for (const [id, d] of D) w.set(id, seedSet.has(id) ? 1 : (radius > 0 ? f(Math.max(0, 1 - d / radius)) : 0));
  for (const [id, x] of w) if (x <= 1e-6 && !seedSet.has(id)) w.delete(id);
  return w;
}
