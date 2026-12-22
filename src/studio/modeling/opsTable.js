import * as O from '../mesh/ops.js';
import { ekey, ekeyVerts } from '../mesh/vec.js';
import { selectedVerts, faceEdgeKeys, edgeLoop } from '../mesh/selection.js';
import { edgeRing } from '../mesh/ops.js';

/* Operator table. Every operator is a pure function (mesh, sel, params) -> { select?, mode?, tool?, msg? } | { error }.
   `params` describes the "redo panel" controls shown after running it (like Blender's Adjust Last Operation). */
const facesOf = (m, sel) => {
  if (sel.mode === 'face') return [...sel.faces];
  const v = new Set(selectedVerts(m, sel)); return [...m.faces.values()].filter(f => f.v.every(x => v.has(x))).map(f => f.id);
};
const edgesOf = (m, sel) => {
  if (sel.mode === 'edge') return [...sel.edges];
  if (sel.mode === 'face') return [...new Set([...sel.faces].flatMap(id => faceEdgeKeys(m, id)))];
  const v = new Set(sel.verts); return [...m.edges().keys()].filter(k => ekeyVerts(k).every(x => v.has(x)));
};
const none = (what) => ({ error: `Select ${what} first.` });

export const OPS = {
  extrude: { label: 'Extrude', key: 'E', params: [{ key: 'offset', label: 'Offset', min: -5, max: 5, step: 0.01, def: 0 }, { key: 'individual', label: 'Individual faces', type: 'bool', def: false }],
    run(m, sel, p) {
      if (sel.mode === 'face') { const f = [...sel.faces]; if (!f.length) return none('faces'); const r = O.extrudeFaces(m, f, p); return { select: { mode: 'face', faces: r.faces }, tool: 'move' }; }
      if (sel.mode === 'edge') { const e = [...sel.edges]; if (!e.length) return none('edges'); const r = O.extrudeEdges(m, e); if (!r.faces.length) return { error: 'Only boundary edges can be extruded (interior edges would make non-manifold geometry).' }; return { select: { mode: 'edge', edges: r.edges }, tool: 'move' }; }
      return { error: 'Extruding vertices needs loose-edge support (not built yet). Use edge or face mode.' };
    } },
  inset: { label: 'Inset Faces', key: 'I', params: [{ key: 'thickness', label: 'Thickness', min: 0, max: 2, step: 0.005, def: 0.1 }, { key: 'depth', label: 'Depth', min: -2, max: 2, step: 0.005, def: 0 }, { key: 'individual', label: 'Individual', type: 'bool', def: false }],
    run(m, sel, p) { const f = facesOf(m, sel); if (!f.length) return none('faces'); const r = O.insetFaces(m, f, p); return { select: { mode: 'face', faces: r.faces } }; } },
  bevel: { label: 'Bevel', key: 'Ctrl+B', params: [{ key: 'width', label: 'Width', min: 0, max: 1, step: 0.005, def: 0.08 }, { key: 'segments', label: 'Segments', min: 1, max: 8, step: 1, def: 1 }],
    run(m, sel, p) { const e = edgesOf(m, sel); if (!e.length) return none('edges'); const r = O.bevelEdges(m, e, p); if (!r.faces.length) return { error: 'Nothing to bevel (edges need two adjacent faces).' }; return { select: { mode: 'face', faces: r.faces } }; } },
  loopcut: { label: 'Loop Cut', key: 'Ctrl+R', params: [{ key: 'cuts', label: 'Cuts', min: 1, max: 16, step: 1, def: 1 }, { key: 'factor', label: 'Slide', min: 0.02, max: 0.98, step: 0.01, def: 0.5 }],
    run(m, sel, p) { if (!p.edge || !m.edges().has(p.edge)) return { error: 'Tap an edge with the Loop Cut tool.' }; const r = O.loopCut(m, p.edge, p); if (!r.faces.length) return { error: 'This edge is not part of a quad loop.' }; return { select: { mode: 'edge', edges: r.edges } }; } },
  knife: { label: 'Knife', key: 'K', params: [],
    run(m, sel, p) { if (!p.plane) return { error: 'Drag a line across the mesh with the Knife tool.' }; const target = sel.mode === 'face' && sel.faces.size ? [...sel.faces] : null; const r = O.knifeCut(m, p.plane, { faces: target }); if (!r.verts.length && !r.edges.length) return { error: 'The line did not cut any face.' }; return { select: { mode: 'edge', edges: r.edges } }; } },
  bridge: { label: 'Bridge Edge Loops', params: [{ key: 'twist', label: 'Twist', min: -16, max: 16, step: 1, def: 0 }],
    run(m, sel, p) { const e = edgesOf(m, sel); const r = O.bridgeEdgeLoops(m, e, p); if (r.error) return { error: r.error }; return { select: { mode: 'face', faces: r.faces } }; } },
  merge: { label: 'Merge', key: 'M', params: [{ key: 'type', label: 'Merge at', options: [['center', 'Center'], ['first', 'First'], ['last', 'Last'], ['collapse', 'Collapse edges']], def: 'center' }],
    run(m, sel, p) {
      if (p.type === 'collapse') { const e = edgesOf(m, sel); if (!e.length) return none('edges'); const r = O.mergeEdges(m, e); return { select: { mode: 'vert', verts: r.filter(v => m.verts.has(v)) } }; }
      const v = selectedVerts(m, sel); if (v.length < 2) return { error: 'Select at least two vertices.' }; const t = O.mergeVerts(m, v, p.type); return { select: { mode: 'vert', verts: m.verts.has(t) ? [t] : [] } };
    } },
  removeDoubles: { label: 'Merge by Distance', params: [{ key: 'threshold', label: 'Distance', min: 0, max: 0.5, step: 0.0005, def: 0.0001 }],
    run(m, sel, p) { const v = selectedVerts(m, sel); const n = O.removeDoubles(m, v.length ? v : null, p.threshold); return { msg: `Removed ${n} vertices`, select: { mode: sel.mode, keep: true } }; } },
  split: { label: 'Split', key: 'Y', params: [], run(m, sel) { const f = facesOf(m, sel); if (!f.length) return none('faces'); O.splitFaces(m, f); return { select: { mode: 'face', faces: f } }; } },
  duplicate: { label: 'Duplicate', key: 'Shift+D', params: [], run(m, sel) { const f = facesOf(m, sel); if (!f.length) return none('faces'); const r = O.duplicateFaces(m, f); return { select: { mode: 'face', faces: r.faces }, tool: 'move' }; } },
  delete: { label: 'Delete', key: 'X', params: [{ key: 'type', label: 'Delete', options: [['auto', 'Selection'], ['verts', 'Vertices'], ['edges', 'Edges'], ['faces', 'Faces']], def: 'auto' }],
    run(m, sel, p) { const t = p.type === 'auto' ? { vert: 'verts', edge: 'edges', face: 'faces' }[sel.mode] : p.type;
      if (t === 'verts') { const v = selectedVerts(m, sel); if (!v.length) return none('vertices'); O.deleteVerts(m, v); }
      else if (t === 'edges') { const e = edgesOf(m, sel); if (!e.length) return none('edges'); O.deleteEdges(m, e); }
      else { const f = facesOf(m, sel); if (!f.length) return none('faces'); O.deleteFaces(m, f); }
      return { select: { mode: sel.mode, clear: true } }; } },
  dissolve: { label: 'Dissolve', key: 'Ctrl+X', params: [],
    run(m, sel) { if (sel.mode === 'vert') { if (!sel.verts.size) return none('vertices'); O.dissolveVerts(m, [...sel.verts]); return { select: { mode: 'vert', clear: true } }; }
      if (sel.mode === 'edge') { if (!sel.edges.size) return none('edges'); const r = O.dissolveEdges(m, [...sel.edges]); return { select: { mode: 'face', faces: r } }; }
      if (!sel.faces.size) return none('faces'); const r = O.dissolveFaces(m, [...sel.faces]); return { select: { mode: 'face', faces: r } }; } },
  flip: { label: 'Flip Normals', params: [], run(m, sel) { const f = facesOf(m, sel); if (!f.length) return none('faces'); O.flipFaces(m, f); return { select: { keep: true } }; } },
  recalc: { label: 'Recalculate Normals', key: 'Shift+N', params: [{ key: 'outside', label: 'Outside', type: 'bool', def: true }], run(m, sel, p) { const n = O.recalcNormals(m, p); return { msg: n ? `Fixed ${n} faces` : 'Normals already consistent', select: { keep: true } }; } },
  smooth: { label: 'Shade Smooth', params: [], run(m, sel) { const f = facesOf(m, sel); O.setSmooth(m, f.length ? f : [...m.faces.keys()], true); return { select: { keep: true } }; } },
  flat: { label: 'Shade Flat', params: [], run(m, sel) { const f = facesOf(m, sel); O.setSmooth(m, f.length ? f : [...m.faces.keys()], false); return { select: { keep: true } }; } },
  markSharp: { label: 'Mark Sharp', params: [], run(m, sel) { const e = edgesOf(m, sel); if (!e.length) return none('edges'); O.markSharp(m, e, true); return { select: { keep: true } }; } },
  clearSharp: { label: 'Clear Sharp', params: [], run(m, sel) { const e = edgesOf(m, sel); if (!e.length) return none('edges'); O.markSharp(m, e, false); return { select: { keep: true } }; } },
  setNormal: { label: 'Set Vertex Normal', params: [{ key: 'nx', label: 'X', min: -1, max: 1, step: 0.01, def: 0 }, { key: 'ny', label: 'Y', min: -1, max: 1, step: 0.01, def: 1 }, { key: 'nz', label: 'Z', min: -1, max: 1, step: 0.01, def: 0 }],
    run(m, sel, p) { const v = selectedVerts(m, sel); if (!v.length) return none('vertices'); O.setCustomNormal(m, v, [p.nx, p.ny, p.nz]); return { select: { keep: true } }; } },
  clearNormals: { label: 'Clear Custom Normals', params: [], run(m, sel) { const v = selectedVerts(m, sel); O.setCustomNormal(m, v.length ? v : [...m.verts.keys()], null); return { select: { keep: true } }; } },
};
export const defaultParams = name => Object.fromEntries((OPS[name].params || []).map(p => [p.key, p.def]));
export { edgeLoop, edgeRing, ekey };
