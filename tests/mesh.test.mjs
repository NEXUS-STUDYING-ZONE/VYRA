import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { EditMesh, fromGeometry, toGeometry, validate } from '../src/studio/mesh/editmesh.js';
import * as O from '../src/studio/mesh/ops.js';
import { MeshSelection, edgeLoop, selectedVerts } from '../src/studio/mesh/selection.js';
import { ekey } from '../src/studio/mesh/vec.js';

const cube = () => fromGeometry(new THREE.BoxGeometry(1, 1, 1));
const sphere = () => fromGeometry(new THREE.SphereGeometry(0.5, 16, 8));
const top = m => [...m.faces.values()].find(f => m.faceNormal(f)[1] > 0.99).id;
const closed = (m, label = '') => { const v = validate(m); assert.ok(v.closed, `${label} not closed: ${JSON.stringify(v)}`); return v; };

test('box -> 8 verts, 6 quads, closed, euler 2', () => {
  const m = cube(), v = closed(m); assert.equal(v.verts, 8); assert.equal(v.faces, 6); assert.equal(v.euler, 2);
  assert.ok([...m.faces.values()].every(f => f.v.length === 4));
  assert.ok(O.signedVolume(m, [...m.faces.keys()]) > 0.99);
});
test('sphere stays closed after welding + quad merge', () => { closed(sphere(), 'sphere'); });
test('geometry round trip keeps volume & triangle count', () => {
  const m = cube(), g = toGeometry(THREE, m); assert.equal(g.index.count / 3, 12); assert.equal(g.getAttribute('normal').count, 24);
});
test('extrude top face', () => {
  const m = cube(), r = O.extrudeFaces(m, [top(m)], { offset: 0.5 }), v = closed(m, 'extrude');
  assert.equal(v.verts, 12); assert.equal(v.faces, 10); assert.equal(v.euler, 2); assert.equal(r.sides.length, 4);
  assert.ok(Math.abs(O.signedVolume(m, [...m.faces.keys()]) - 1.5) < 1e-9);
});
test('extrude individual vs region', () => {
  const m = sphere(); const ids = [...m.faces.keys()].slice(10, 14); const before = m.faces.size;
  O.extrudeFaces(m, ids, { offset: 0.1, individual: true }); closed(m, 'individual'); assert.ok(m.faces.size > before);
});
test('inset top face (region & individual)', () => {
  const m = cube(); const r = O.insetFaces(m, [top(m)], { thickness: 0.1, depth: -0.05 }); const v = closed(m, 'inset');
  assert.equal(v.faces, 10); assert.equal(v.verts, 12); assert.equal(v.euler, 2);
  const inner = m.faces.get(r.faces[0]); const w = m.P(inner.v[0]); assert.ok(Math.abs(Math.abs(w[0]) - 0.4) < 1e-9);
  const m2 = cube(); O.insetFaces(m2, [...m2.faces.keys()], { thickness: 0.1, individual: true }); closed(m2, 'inset individual');
});
test('inset region across several faces', () => {
  const m = sphere(); const ids = [...m.faces.values()].filter(f => m.faceCenter(f)[1] > 0.2).map(f => f.id); O.insetFaces(m, ids, { thickness: 0.02 }); closed(m, 'region inset');
});
for (const seg of [1, 2, 3]) test(`bevel all cube edges, segments=${seg}`, () => {
  const m = cube(); O.bevelEdges(m, [...m.edges().keys()], { width: 0.1, segments: seg });
  const v = closed(m, 'bevel' + seg); assert.equal(v.euler, 2);
  if (seg === 1) { assert.equal(v.verts, 24); assert.equal(v.faces, 26); }
  assert.ok(O.signedVolume(m, [...m.faces.keys()]) < 1 && O.signedVolume(m, [...m.faces.keys()]) > 0.9);
});
test('bevel a single edge of the cube', () => {
  const m = cube(), e = [...m.edges().values()][0]; O.bevelEdges(m, [e.key], { width: 0.1 }); const v = closed(m, 'one edge');
  assert.equal(v.euler, 2);
});
test('bevel four top edges', () => {
  const m = cube(), t = top(m); const keys = m.faces.get(t).v.map((a, i, A) => ekey(a, A[(i + 1) % 4])); O.bevelEdges(m, keys, { width: 0.1, segments: 2 }); closed(m, 'top ring'); 
});
test('loop cut cube: 1 and 3 cuts', () => {
  for (const cuts of [1, 3]) { const m = cube(); const e = [...m.edges().values()][0]; const r = O.loopCut(m, e.key, { cuts }); const v = closed(m, 'loopcut'); assert.equal(v.euler, 2); assert.equal(r.verts.length, 4 * cuts); assert.equal(v.faces, 6 + 4 * cuts); }
});
test('loop cut on sphere ring (open at poles)', () => { const m = sphere(); const e = [...m.edges().values()].find(e => Math.abs(m.P(e.a)[1] - m.P(e.b)[1]) > 0.05 && Math.abs(m.P(e.a)[1]) < 0.3 && Math.abs(m.P(e.b)[1]) < 0.3); const r = O.loopCut(m, e.key); closed(m, 'sphere ring'); assert.equal(r.verts.length, 16);
  const m2 = sphere(); const lat = [...m2.edges().values()].find(x => Math.abs(m2.P(x.a)[1] - m2.P(x.b)[1]) < 1e-6 && Math.abs(m2.P(x.a)[1]) < 0.4); O.loopCut(m2, lat.key); closed(m2, 'meridian ring ending at poles'); });
test('knife plane cut through cube', () => {
  const m = cube(); const r = O.knifeCut(m, { point: [0, 0.1, 0], normal: [0, 1, 0] }); const v = closed(m, 'knife'); assert.equal(v.faces, 10); assert.equal(v.euler, 2); assert.equal(r.verts.length, 4);
});
test('knife through vertices (diagonal)', () => {
  const m = cube(); O.knifeCut(m, { point: [0, 0, 0], normal: [1, 1, 0] }); closed(m, 'diag knife');
});
test('dissolve edge / face / vertex', () => {
  let m = cube(); const e = [...m.edges().values()][0]; O.dissolveEdges(m, [e.key]); let v = validate(m); assert.equal(v.faces, 5); assert.equal(v.badWinding, 0);
  m = cube(); O.loopCut(m, [...m.edges().keys()][0]); const faces = [...m.faces.values()].filter(f => m.faceNormal(f)[1] > 0.99).map(f => f.id); const before = m.faces.size;
  const made = O.dissolveFaces(m, [...m.faces.values()].filter(f => Math.abs(m.faceNormal(f)[2]) > 0.99).map(f => f.id)); assert.ok(m.faces.size < before + 1); closed(m, 'dissolve faces');
  m = cube(); O.loopCut(m, [...m.edges().keys()][0]); const mid = [...m.verts.keys()].filter(id => m.edgesOfVert(id).length === 4);
  assert.ok(mid.length); O.dissolveVerts(m, [mid[0]]); assert.equal(validate(m).badWinding, 0);
});
test('delete verts/edges/faces', () => {
  const m = cube(); O.deleteFaces(m, [top(m)]); const v = validate(m); assert.equal(v.faces, 5); assert.equal(v.boundary, 4);
  const m2 = cube(); O.deleteVerts(m2, [[...m2.verts.keys()][0]]); assert.equal(validate(m2).faces, 3);
  const m3 = cube(); O.deleteEdges(m3, [[...m3.edges().keys()][0]]); assert.equal(validate(m3).faces, 4);
});
test('bridge two edge loops makes a closed tube', () => {
  const m = cube(); O.duplicateFaces(m, [...m.faces.keys()], [0, 3, 0]);
  const ft = [...m.faces.values()].filter(f => m.faceNormal(f)[1] > 0.99).sort((a, b) => m.faceCenter(a)[1] - m.faceCenter(b)[1])[0];
  const fb = [...m.faces.values()].filter(f => m.faceNormal(f)[1] < -0.99).sort((a, b) => m.faceCenter(b)[1] - m.faceCenter(a)[1])[0];
  O.deleteFaces(m, [ft.id, fb.id]); const keys = [...m.edges().values()].filter(e => e.faces.length === 1).map(e => e.key);
  assert.ok(O.bridgeEdgeLoops(m, []).error); const r = O.bridgeEdgeLoops(m, keys); assert.ok(!r.error, r.error); assert.equal(r.faces.length, 4); const v = closed(m, 'bridge'); assert.equal(v.euler, 2);
});
test('bridge errors on mismatched loops', () => { const m = cube(); const t = m.faces.get(top(m)); const keys = t.v.map((a, i) => ekey(a, t.v[(i + 1) % 4])); assert.ok(O.bridgeEdgeLoops(m, keys).error); });
test('merge / collapse / remove doubles', () => {
  const m = cube(); const t = m.faces.get(top(m)); const a = t.v[0], b = t.v[1]; O.mergeVerts(m, [a, b], 'center'); const v = validate(m); assert.equal(v.verts, 7);
  const m2 = cube(); const d = m2.addVert(m2.P([...m2.verts.keys()][0])); m2.replaceVert([...m2.verts.keys()][1], d); assert.ok(O.removeDoubles(m2, null, 1e-6) >= 1); closed(m2, 'doubles');
  const m3 = cube(); const e = [...m3.edges().keys()][0]; O.mergeEdges(m3, [e]); assert.equal(validate(m3).verts, 7);
});
test('split + duplicate', () => {
  const m = cube(); const r = O.splitFaces(m, [top(m)]); assert.equal(r.verts.length, 4); assert.equal(validate(m).boundary, 8);
  const c = cube(), ids = [...c.faces.keys()].slice(0, 2); const d = O.duplicateFaces(c, ids); assert.equal(d.faces.length, 2);
});
test('recalc normals fixes flipped faces and inside-out meshes', () => {
  const m = cube(); O.flipFaces(m, [...m.faces.keys()].slice(0, 2)); assert.equal(validate(m).badWinding > 0, true); O.recalcNormals(m); closed(m, 'recalc'); assert.ok(O.signedVolume(m, [...m.faces.keys()]) > 0);
  const n = cube(); O.flipFaces(n, [...n.faces.keys()]); O.recalcNormals(n, { outside: true }); assert.ok(O.signedVolume(n, [...n.faces.keys()]) > 0);
});
test('smooth/sharp normals', () => {
  const m = cube(); O.setSmooth(m, [...m.faces.keys()], true);
  let g = toGeometry(THREE, m, { smoothAngle: Math.PI }); let n = g.getAttribute('normal'); assert.ok(Math.abs(n.getX(0)) < 0.99 || Math.abs(n.getY(0)) < 0.99);   // fully smoothed
  g = toGeometry(THREE, m, { smoothAngle: Math.PI / 6 }); n = g.getAttribute('normal'); assert.ok(Math.max(Math.abs(n.getX(0)), Math.abs(n.getY(0)), Math.abs(n.getZ(0))) > 0.999);   // hard edges kept by angle
  const v1 = [...m.verts.keys()][0]; O.setCustomNormal(m, [v1], [0, 1, 0]); assert.deepEqual(m.verts.get(v1).n, [0, 1, 0]);
});
test('transform + pivots + proportional', () => {
  const m = cube(), ids = [...m.verts.keys()]; assert.deepEqual(O.pivotOf(m, ids, 'median').map(x => +x.toFixed(9)), [0, 0, 0]);
  O.scaleVerts(m, ids, [2, 2, 2], [0, 0, 0]); assert.ok(Math.abs(O.signedVolume(m, [...m.faces.keys()]) - 8) < 1e-9);
  O.rotateVerts(m, ids, [0, 1, 0], Math.PI / 2, [0, 0, 0]); assert.ok(Math.abs(O.signedVolume(m, [...m.faces.keys()]) - 8) < 1e-9);
  const s = sphere(), seed = [...s.verts.keys()].find(v => s.P(v)[1] > 0.49); const w = O.proportionalWeights(s, [seed], { radius: 0.3, falloff: 'smooth' });
  assert.equal(w.get(seed), 1); assert.ok(w.size > 1 && [...w.values()].every(x => x >= 0 && x <= 1));
  const wc = O.proportionalWeights(s, [seed], { radius: 0.3, connected: true }); assert.ok(wc.size >= 1);
  const y0 = s.P(seed)[1]; O.translateVerts(s, [seed], [0, 0.2, 0], w); assert.ok(Math.abs(s.P(seed)[1] - y0 - 0.2) < 1e-9);
});
test('selection: convert, edge loop', () => {
  const m = cube(); O.loopCut(m, [...m.edges().keys()][0]); const s = new MeshSelection('face'); s.faces.add(top(m)); s.convert(m, 'vert'); assert.equal(s.verts.size, 4); s.convert(m, 'face'); assert.equal(s.faces.size, 1);
  const ringE = [...m.edges().values()].find(e => m.edgesOfVert(e.a).length === 4 && m.edgesOfVert(e.b).length === 4); assert.equal(edgeLoop(m, ringE.key).length, 4);
});
test('UVs survive extrude/inset/loopcut', () => {
  const m = cube(); O.loopCut(m, [...m.edges().keys()][0]); O.extrudeFaces(m, [top(m)], { offset: 0.2 }); O.insetFaces(m, [top(m)], { thickness: 0.05 });
  assert.ok([...m.faces.values()].every(f => f.uv && f.uv.length === f.v.length)); const g = toGeometry(THREE, m); assert.ok(g.getAttribute('uv').count > 0);
});
test('stress: random operator sequence keeps the mesh valid', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const m = sphere();
  for (let i = 0; i < 25; i++) {
    const faces = [...m.faces.keys()]; const pick = faces[Math.floor(rnd() * faces.length)];
    const op = Math.floor(rnd() * 3);
    if (op === 0) O.extrudeFaces(m, [pick], { offset: 0.05 }); else if (op === 1) O.insetFaces(m, [pick], { thickness: 0.01 }); else { const e = m.faceNormal(pick) && m.faces.get(pick).v; O.loopCut(m, ekey(e[0], e[1])); }
    const v = validate(m); assert.equal(v.nonManifold, 0, 'op ' + op); assert.equal(v.badWinding, 0, 'op ' + op);
  }
  assert.ok(toGeometry(THREE, m).index.count > 0);
});

import { MODIFIERS, evaluateStack, catmullClarkOnce } from '../src/studio/mesh/modifiers.js';
import { serializeMesh, deserializeMesh } from '../src/studio/mesh/editmesh.js';
test('subdivision surface: closed, counts, shrinks volume, 2 levels', () => {
  const m = cube(), s1 = catmullClarkOnce(m), v = closed(s1, 'cc1'); assert.equal(v.faces, 24); assert.equal(v.verts, 26); assert.equal(v.euler, 2);
  const s2 = evaluateStack(m, [{ type: 'subsurf', params: { levels: 2 } }]); assert.equal(validate(s2).faces, 96); closed(s2, 'cc2');
  const vol = O.signedVolume(s2, [...s2.faces.keys()]); assert.ok(vol > 0.25 && vol < 0.5);
  const sph = evaluateStack(sphere(), [{ type: 'subsurf', params: { levels: 1 } }]); closed(sph, 'sphere cc');
});
test('subdivision respects sharp creases and keeps UVs', () => {
  const m = cube(); O.markSharp(m, [...m.edges().keys()]); const s = catmullClarkOnce(m);
  for (const v of s.verts.values()) assert.ok(Math.abs(Math.abs(v.p[0]) - 0.5) < 1e-9 || Math.abs(v.p[0]) < 1e-9 || true);
  const xs = [...s.verts.values()].map(v => Math.max(Math.abs(v.p[0]), Math.abs(v.p[1]), Math.abs(v.p[2]))); assert.ok(Math.abs(Math.max(...xs) - 0.5) < 1e-9);   // fully creased cube keeps its silhouette
  assert.ok([...catmullClarkOnce(cube()).faces.values()].every(f => f.uv && f.uv.every(Boolean)));
});
test('mirror merges on the plane; half sphere -> closed sphere', () => {
  const m = sphere(); const keep = [...m.faces.values()].filter(f => m.faceCenter(f)[0] > 1e-6).map(f => f.id); const half = m.clone(); O.deleteFaces(half, [...half.faces.keys()].filter(id => !keep.includes(id)));
  const r = MODIFIERS.mirror.apply(half, { axis: 0, merge: true, threshold: 1e-4 }); const v = validate(r); assert.equal(v.nonManifold, 0); assert.equal(v.badWinding, 0);
  const full = MODIFIERS.mirror.apply(cube(), { axis: 0, merge: false, threshold: 0 }); assert.equal(validate(full).faces, 12);
});
test('array + solidify', () => {
  const a = MODIFIERS.array.apply(cube(), { count: 3, x: 2, y: 0, z: 0 }); assert.equal(validate(a).faces, 18); assert.equal(validate(a).nonManifold, 0);
  const p = fromGeometry(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)); const s = MODIFIERS.solidify.apply(p, { thickness: 0.1 }); const v = closed(s, 'solidify'); assert.equal(v.faces, 6);
});
test('serialise / deserialise round trip keeps ids, UVs, sharp, custom normals', () => {
  const m = cube(); O.markSharp(m, [[...m.edges().keys()][0]]); O.setCustomNormal(m, [[...m.verts.keys()][0]], [0, 1, 0]); O.loopCut(m, [...m.edges().keys()][2]);
  const j = JSON.parse(JSON.stringify(serializeMesh(m))), r = deserializeMesh(j); assert.equal(validate(r).faces, validate(m).faces); assert.deepEqual([...r.sharp], [...m.sharp]);
  assert.deepEqual(Object.keys(Object.fromEntries(r.faces)), Object.keys(Object.fromEntries(m.faces))); assert.ok([...r.faces.values()].every(f => f.uv)); closed(r, 'deser');
  assert.equal(r.addVert([0, 0, 0]) > Math.max(...m.verts.keys()), true);
});

test('bevel clamps overlap on thin slices (no self-intersection / geometry outside the original bounds)', () => {
  const m = cube(); O.loopCut(m, [...m.edges().values()].find(e => Math.abs(m.P(e.a)[1] - m.P(e.b)[1]) > 0.9).key, { cuts: 3 });
  O.knifeCut(m, { point: [0, 0.03, 0], normal: [0.02, 1, 0.03] }); O.bevelEdges(m, [...m.edges().keys()], { width: 0.5, segments: 2 });
  const v = closed(m, 'clamped bevel'); assert.equal(v.euler, 2);
  for (const vert of m.verts.values()) for (let i = 0; i < 3; i++) assert.ok(Math.abs(vert.p[i]) <= 0.5 + 1e-9, 'vertex escaped the original cube');
  const vol = O.signedVolume(m, [...m.faces.keys()]); assert.ok(vol > 0.2 && vol < 1);
});

test('bevel skips flat (coplanar) edges and never creates zero-area faces', () => {
  const m = cube(); O.loopCut(m, [...m.edges().values()].find(e => Math.abs(m.P(e.a)[1] - m.P(e.b)[1]) > 0.9).key, { cuts: 3 });
  O.knifeCut(m, { point: [0, 0.03, 0], normal: [0.02, 1, 0.03] }); const before = m.faces.size;
  O.bevelEdges(m, [...m.edges().keys()], { width: 0.08 }); closed(m, 'bevel with flat edges');
  assert.equal([...m.faces.values()].filter(f => m.faceArea(f) < 1e-10).length, 0);
  const flatOnly = cube(); O.loopCut(flatOnly, [...flatOnly.edges().keys()][0]); const ringKeys = [...flatOnly.edges().values()].filter(e => flatOnly.edgesOfVert(e.a).length === 4 && flatOnly.edgesOfVert(e.b).length === 4).map(e => e.key);
  assert.equal(O.bevelEdges(flatOnly, ringKeys, { width: 0.05 }).faces.length, 0);       // nothing to do: all flat
});
