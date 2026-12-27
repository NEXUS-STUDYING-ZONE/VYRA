import { sub, add, mul, dot, cross, norm, len, ekey, lerp, lerp2 } from './vec.js';

/* EditMesh: an n-gon polygon mesh for modelling. Vertices and faces have stable integer ids (selections survive
   operators). Edges are derived from faces. Each face may carry per-corner UVs. */
export class EditMesh {
  constructor() {
    this.verts = new Map();      // id -> { id, p:[x,y,z], n:null|[x,y,z] (custom normal) }
    this.faces = new Map();      // id -> { id, v:[vid..], uv:null|[[u,v]..], smooth:boolean, mat:int }
    this.sharp = new Set();      // edge keys marked sharp
    this._vid = 1; this._fid = 1; this._cache = null;
  }
  dirty() { this._cache = null; }
  addVert(p, n = null) { const id = this._vid++; this.verts.set(id, { id, p: [p[0], p[1], p[2]], n }); this.dirty(); return id; }
  addFace(v, uv = null, props = {}) {
    const id = this._fid++;
    this.faces.set(id, { id, v: v.slice(), uv: uv ? uv.map(u => u.slice()) : null, smooth: props.smooth ?? false, mat: props.mat ?? 0 });
    this.dirty(); return id;
  }
  P(id) { return this.verts.get(id).p; }
  removeFace(id) { this.faces.delete(id); this.dirty(); }
  clone() {
    const m = new EditMesh();
    for (const [id, v] of this.verts) m.verts.set(id, { id, p: v.p.slice(), n: v.n && v.n.slice() });
    for (const [id, f] of this.faces) m.faces.set(id, { id, v: f.v.slice(), uv: f.uv && f.uv.map(u => u.slice()), smooth: f.smooth, mat: f.mat });
    m.sharp = new Set(this.sharp); m._vid = this._vid; m._fid = this._fid; return m;
  }

  /* ---- topology queries (cached until the mesh changes) ---- */
  topo() {
    if (this._cache) return this._cache;
    const edges = new Map(), vfaces = new Map(), vedges = new Map();
    for (const f of this.faces.values()) {
      const n = f.v.length;
      for (let i = 0; i < n; i++) {
        const a = f.v[i], b = f.v[(i + 1) % n], k = ekey(a, b);
        let e = edges.get(k); if (!e) { e = { key: k, a: Math.min(a, b), b: Math.max(a, b), faces: [] }; edges.set(k, e); }
        e.faces.push(f.id);
        (vfaces.get(a) ?? vfaces.set(a, []).get(a)).push(f.id);
        (vedges.get(a) ?? vedges.set(a, new Set()).get(a)).add(k);
        (vedges.get(b) ?? vedges.set(b, new Set()).get(b)).add(k);
      }
    }
    return (this._cache = { edges, vfaces, vedges });
  }
  edges() { return this.topo().edges; }
  facesOfVert(v) { return this.topo().vfaces.get(v) ?? []; }
  edgesOfVert(v) { return [...(this.topo().vedges.get(v) ?? [])]; }
  /* position of the edge a->b inside face f (directed), or -1 */
  dirIndex(f, a, b) { const n = f.v.length; for (let i = 0; i < n; i++) if (f.v[i] === a && f.v[(i + 1) % n] === b) return i; return -1; }

  faceNormal(f) {        // Newell
    f = typeof f === 'number' ? this.faces.get(f) : f; let x = 0, y = 0, z = 0; const n = f.v.length;
    for (let i = 0; i < n; i++) { const p = this.P(f.v[i]), q = this.P(f.v[(i + 1) % n]); x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); }
    return norm([x, y, z]);
  }
  faceCenter(f) { f = typeof f === 'number' ? this.faces.get(f) : f; let c = [0, 0, 0]; for (const v of f.v) c = add(c, this.P(v)); return mul(c, 1 / f.v.length); }
  faceArea(f) { f = typeof f === 'number' ? this.faces.get(f) : f; let x = 0, y = 0, z = 0; const n = f.v.length; const o = this.P(f.v[0]);
    for (let i = 1; i < n - 1; i++) { const c = cross(sub(this.P(f.v[i]), o), sub(this.P(f.v[i + 1]), o)); x += c[0]; y += c[1]; z += c[2]; } return len([x, y, z]) / 2; }

  /* ---- cleanup ---- */
  /* drop consecutive duplicates and spikes (…a b a…); delete the face if < 3 corners remain */
  cleanFace(id) {
    const f = this.faces.get(id); if (!f) return false;
    let v = f.v, uv = f.uv, changed = true;
    while (changed && v.length >= 3) {
      changed = false;
      for (let i = 0; i < v.length; i++) {
        const n = v.length, nx = (i + 1) % n, pv = (i + n - 1) % n;
        if (v[i] === v[nx]) { v = v.filter((_, j) => j !== nx); uv = uv && uv.filter((_, j) => j !== nx); changed = true; break; }
        if (v[pv] === v[nx] && n > 2) { const drop = new Set([i, nx]); v = v.filter((_, j) => !drop.has(j)); uv = uv && uv.filter((_, j) => !drop.has(j)); changed = true; break; }
      }
    }
    if (v.length < 3) { this.faces.delete(id); this.dirty(); return false; }
    f.v = v; f.uv = uv; this.dirty(); return true;
  }
  removeLooseVerts() { const used = new Set(); for (const f of this.faces.values()) for (const v of f.v) used.add(v); let n = 0; for (const id of [...this.verts.keys()]) if (!used.has(id)) { this.verts.delete(id); n++; } this.dirty(); return n; }
  replaceVert(from, to) { for (const f of this.faces.values()) for (let i = 0; i < f.v.length; i++) if (f.v[i] === from) f.v[i] = to; this.dirty(); }
}

/* ---------------- validation ---------------- */
export function validate(mesh) {
  const edges = mesh.edges(); let boundary = 0, nonManifold = 0, badWinding = 0;
  for (const e of edges.values()) {
    if (e.faces.length === 1) boundary++;
    else if (e.faces.length > 2) nonManifold++;
    else { const [f1, f2] = e.faces.map(i => mesh.faces.get(i)); const d1 = mesh.dirIndex(f1, e.a, e.b) >= 0, d2 = mesh.dirIndex(f2, e.a, e.b) >= 0; if (d1 === d2) badWinding++; }
  }
  const used = new Set(); for (const f of mesh.faces.values()) for (const v of f.v) used.add(v);
  return { verts: used.size, looseVerts: mesh.verts.size - used.size, edges: edges.size, faces: mesh.faces.size, boundary, nonManifold, badWinding,
    closed: boundary === 0 && nonManifold === 0 && badWinding === 0, euler: used.size - edges.size + mesh.faces.size };
}

/* ---------------- BufferGeometry <-> EditMesh ---------------- */
export function fromGeometry(geo, { weld = 1e-5, mergeCoplanar = true } = {}) {
  const pos = geo.getAttribute('position'), uvA = geo.getAttribute('uv'), idx = geo.index;
  const m = new EditMesh(), map = new Map(), vid = new Array(pos.count);
  const inv = 1 / weld;
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)], key = Math.round(p[0] * inv) + ',' + Math.round(p[1] * inv) + ',' + Math.round(p[2] * inv);
    let id = map.get(key); if (id === undefined) { id = m.addVert(p); map.set(key, id); } vid[i] = id;
  }
  const triCount = (idx ? idx.count : pos.count) / 3;
  const tris = [];
  for (let t = 0; t < triCount; t++) {
    const c = [0, 1, 2].map(k => idx ? idx.getX(t * 3 + k) : t * 3 + k), v = c.map(i => vid[i]);
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    tris.push({ v, uv: uvA ? c.map(i => [uvA.getX(i), uvA.getY(i)]) : null });
  }
  for (const t of tris) m.addFace(t.v, t.uv);
  if (mergeCoplanar) mergeTrianglePairs(m);
  m.removeLooseVerts();
  return m;
}
function mergeTrianglePairs(m, cosTol = 0.99999) {
  for (const e of [...m.edges().values()]) {
    if (e.faces.length !== 2) continue;
    const f1 = m.faces.get(e.faces[0]), f2 = m.faces.get(e.faces[1]);
    if (!f1 || !f2 || f1.v.length !== 3 || f2.v.length !== 3) continue;
    if (dot(m.faceNormal(f1), m.faceNormal(f2)) < cosTol) continue;
    let u = e.a, w = e.b; if (m.dirIndex(f1, u, w) < 0) [u, w] = [w, u];           // f1 has u->w, f2 has w->u
    const x = f1.v.find(v => v !== u && v !== w), y = f2.v.find(v => v !== u && v !== w);
    const uvOf = (f, v) => f.uv && f.uv[f.v.indexOf(v)];
    const quad = [u, y, w, x];
    const pts = quad.map(v => m.P(v)); const n = m.faceNormal(f1);
    let convex = true; for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4], c = pts[(i + 2) % 4]; if (dot(cross(sub(b, a), sub(c, b)), n) <= 1e-12) convex = false; }
    if (!convex) continue;
    const uv = f1.uv && f2.uv ? [uvOf(f1, u), uvOf(f2, y), uvOf(f1, w), uvOf(f1, x)] : null;
    m.removeFace(f1.id); m.removeFace(f2.id); m.addFace(quad, uv);
  }
}

function triangulatePoly(m, vids) {
  const n = vids.length; if (n === 3) return [[0, 1, 2]];
  const pts = vids.map(v => m.P(v));
  const N = (() => { let x = 0, y = 0, z = 0; for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); } return [x, y, z]; })();
  const ax = Math.abs(N[0]) > Math.abs(N[1]) ? (Math.abs(N[0]) > Math.abs(N[2]) ? 0 : 2) : (Math.abs(N[1]) > Math.abs(N[2]) ? 1 : 2);
  const [i0, i1] = ax === 0 ? [1, 2] : ax === 1 ? [2, 0] : [0, 1], sg = N[ax] >= 0 ? 1 : -1;
  const q = pts.map(p => [p[i0], p[i1] * sg]);
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const idx = [...Array(n).keys()], out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let ear = -1;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (cr(q[a], q[b], q[c]) <= 1e-14) continue;
      let ok = true;
      for (const o of idx) { if (o === a || o === b || o === c) continue; if (cr(q[a], q[b], q[o]) >= 0 && cr(q[b], q[c], q[o]) >= 0 && cr(q[c], q[a], q[o]) >= 0) { ok = false; break; } }
      if (ok) { ear = k; break; }
    }
    if (ear < 0) ear = 0;                      // degenerate polygon: clip anyway so we always terminate
    const a = idx[(ear + idx.length - 1) % idx.length], b = idx[ear], c = idx[(ear + 1) % idx.length];
    out.push([a, b, c]); idx.splice(ear, 1);
  }
  out.push([idx[0], idx[1], idx[2]]); return out;
}

/* Returns plain typed arrays (position/normal/uv/index) plus material groups; use geometryFromArrays() for THREE. */
export function toArrays(m, { smoothAngle = Math.PI / 6 } = {}) {
  const pos = [], nor = [], uvs = [], index = [], groups = [];
  const cosLim = Math.cos(smoothAngle), topo = m.topo();
  const fn = new Map(); for (const f of m.faces.values()) fn.set(f.id, m.faceNormal(f));
  const smoothNormal = (f, vid) => {                       // BFS across non-sharp edges within the angle limit
    const seen = new Set([f.id]), stack = [f.id]; let acc = [0, 0, 0];
    while (stack.length) {
      const cur = m.faces.get(stack.pop()), i = cur.v.indexOf(vid), n = cur.v.length;
      const prev = cur.v[(i + n - 1) % n], next = cur.v[(i + 1) % n];
      let ang = 1; { const a = norm(sub(m.P(prev), m.P(vid))), b = norm(sub(m.P(next), m.P(vid))); ang = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))); }
      acc = add(acc, mul(fn.get(cur.id), ang));
      for (const nb of [prev, next]) {
        const k = ekey(vid, nb); if (m.sharp.has(k)) continue;
        for (const fid of topo.edges.get(k).faces) {
          if (seen.has(fid)) continue; const g = m.faces.get(fid); if (!g.smooth) continue;
          if (dot(fn.get(fid), fn.get(f.id)) < cosLim) continue;
          seen.add(fid); stack.push(fid);
        }
      }
    }
    return norm(acc, fn.get(f.id));
  };
  const byMat = new Map();
  for (const f of m.faces.values()) (byMat.get(f.mat) ?? byMat.set(f.mat, []).get(f.mat)).push(f);
  for (const [mat, list] of [...byMat].sort((a, b) => a[0] - b[0])) {
    const start = index.length;
    for (const f of list) {
      const base = pos.length / 3, n = f.v.length;
      for (let i = 0; i < n; i++) {
        const v = m.verts.get(f.v[i]); pos.push(...v.p);
        const nn = v.n ? v.n : f.smooth ? smoothNormal(f, f.v[i]) : fn.get(f.id); nor.push(...nn);
        uvs.push(...(f.uv ? f.uv[i] : [0, 0]));
      }
      for (const t of triangulatePoly(m, f.v)) index.push(base + t[0], base + t[1], base + t[2]);
    }
    groups.push({ start, count: index.length - start, materialIndex: mat });
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), uv: new Float32Array(uvs), index: new Uint32Array(index), groups };
}
export function toGeometry(THREE, m, opts) {
  const a = toArrays(m, opts), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2)); g.setIndex(new THREE.BufferAttribute(a.index, 1));
  if (a.groups.length > 1) for (const gr of a.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

/* ---------------- (de)serialisation: stored in object.userData.vyraMesh so a mesh stays editable after save/load ---------------- */
export function serializeMesh(m) {
  const r = x => Math.round(x * 1e6) / 1e6;
  return { v: 1, nid: m._vid, nf: m._fid,
    verts: [...m.verts.values()].map(v => (v.n ? [v.id, r(v.p[0]), r(v.p[1]), r(v.p[2]), r(v.n[0]), r(v.n[1]), r(v.n[2])] : [v.id, r(v.p[0]), r(v.p[1]), r(v.p[2])])),
    faces: [...m.faces.values()].map(f => [f.id, f.mat, f.smooth ? 1 : 0, f.v, f.uv ? f.uv.map(u => [r(u[0]), r(u[1])]) : 0]),
    sharp: [...m.sharp] };
}
export function deserializeMesh(d) {
  if (!d || d.v !== 1) throw new Error('Unsupported mesh data');
  const m = new EditMesh();
  for (const a of d.verts) m.verts.set(a[0], { id: a[0], p: [a[1], a[2], a[3]], n: a.length > 4 ? [a[4], a[5], a[6]] : null });
  for (const a of d.faces) m.faces.set(a[0], { id: a[0], mat: a[1], smooth: !!a[2], v: a[3].slice(), uv: a[4] || null });
  m.sharp = new Set(d.sharp || []); m._vid = d.nid; m._fid = d.nf; return m;
}
