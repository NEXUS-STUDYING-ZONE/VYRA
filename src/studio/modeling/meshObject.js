import * as THREE from 'three/webgpu';
import { fromGeometry, toGeometry, serializeMesh, deserializeMesh } from '../mesh/editmesh.js';
import { evaluateStack } from '../mesh/modifiers.js';
import { dot, sub, cross, norm } from '../mesh/vec.js';

/* Binds an EditMesh (the editable "cage") to a THREE.Mesh. The mesh's geometry is always the EVALUATED result
   (cage + modifier stack), so GLB export and rendering need no special handling. The cage and modifiers are kept in
   userData (vyraMesh / vyraModifiers) so the object stays editable after save / load. */
const cache = new WeakMap();
export const isEditable = o => !!(o && o.isMesh && !o.isSkinnedMesh && o.geometry?.isBufferGeometry && o.geometry.getAttribute('position'));

function looksSmooth(geo) {
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'); if (!nor) return false;
  const n = (geo.index ? geo.index.count : pos.count) / 3; let smooth = 0, tot = 0;
  for (let t = 0; t < Math.min(n, 200); t++) {
    const i = [0, 1, 2].map(k => (geo.index ? geo.index.getX(t * 3 + k) : t * 3 + k)), P = i.map(x => [pos.getX(x), pos.getY(x), pos.getZ(x)]);
    const fn = norm(cross(sub(P[1], P[0]), sub(P[2], P[0]))), vn = [nor.getX(i[0]), nor.getY(i[0]), nor.getZ(i[0])]; tot++; if (dot(fn, vn) < 0.995) smooth++;
  }
  return tot > 0 && smooth / tot > 0.3;
}
export function getBase(obj) {
  let m = cache.get(obj);
  if (m) return m;
  if (obj.userData.vyraMesh) { try { m = deserializeMesh(obj.userData.vyraMesh); } catch (e) { console.warn('vyraMesh unreadable, rebuilding from geometry', e); } }
  if (!m) { m = fromGeometry(obj.geometry); if (looksSmooth(obj.geometry)) for (const f of m.faces.values()) f.smooth = true; }
  cache.set(obj, m); return m;
}
export function setBase(obj, mesh) { cache.set(obj, mesh); }
export const getModifiers = obj => (obj.userData.vyraModifiers ??= []);
export function evaluated(obj) { return evaluateStack(getBase(obj), obj.userData.vyraModifiers); }

/* regenerate geometry (+ persisted cage) from the cage and modifiers */
export function rebuild(obj, { persist = true } = {}) {
  const base = getBase(obj), ev = evaluateStack(base, obj.userData.vyraModifiers);
  const g = toGeometry(THREE, ev, { smoothAngle: obj.userData.vyraSmoothAngle ?? Math.PI / 4 });
  g.userData.vyraOwned = true;
  const old = obj.geometry; obj.geometry = g; if (old?.userData?.vyraOwned) old.dispose();
  if (persist) obj.userData.vyraMesh = serializeMesh(base);
  const mats = Array.isArray(obj.material) ? obj.material.length : 1;
  if (g.groups.length && g.groups.some(gr => gr.materialIndex >= mats)) for (const gr of g.groups) gr.materialIndex = Math.min(gr.materialIndex, mats - 1);
  return g;
}
export function stripForExport(root) {          // GLB should carry the evaluated geometry only, not the editable cage
  const saved = [];
  root.traverse(o => { if (o.userData?.vyraMesh) { saved.push([o, o.userData.vyraMesh]); delete o.userData.vyraMesh; } });
  return () => { for (const [o, d] of saved) o.userData.vyraMesh = d; };
}
