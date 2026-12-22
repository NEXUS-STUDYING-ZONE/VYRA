/* Path access for FX documents, used by the scripting API. Pure, no DOM (tested in Node).
   Paths are dotted. Inside arrays a segment is an index (2), an element name (Flames) or an element id.
   "emitters.Flames.rate"  "layers.0.env.a"  "tracks.VFX.clips.0.t"  "gradient.1.c" */
const isObj = v => v && typeof v === 'object';
function child(cur, seg) {
  if (Array.isArray(cur)) {
    if (/^-?\d+$/.test(seg)) { const i = +seg < 0 ? cur.length + +seg : +seg; if (i < 0 || i >= cur.length) throw new Error(`index ${seg} out of range (0..${cur.length - 1})`); return i; }
    const i = cur.findIndex(x => isObj(x) && (x.name === seg || x.id === seg));
    if (i < 0) throw new Error(`no item named "${seg}" (have: ${cur.map(x => x?.name ?? x?.id).filter(Boolean).join(', ') || 'none'})`);
    return i;
  }
  if (!isObj(cur)) throw new Error(`cannot go into "${seg}": parent is not an object`);
  return seg;
}
export function getPath(doc, path) {
  let cur = doc; for (const seg of String(path).split('.').filter(Boolean)) cur = cur[child(cur, seg)]; return cur;
}
/** sets the value at `path` (the last key may be new on an object). Returns the document. */
export function setPath(doc, path, value) {
  const segs = String(path).split('.').filter(Boolean); if (!segs.length) throw new Error('empty path');
  let cur = doc;
  for (const seg of segs.slice(0, -1)) cur = cur[child(cur, seg)];
  const last = segs.at(-1);
  if (Array.isArray(cur)) cur[child(cur, last)] = value; else if (isObj(cur)) cur[last] = value; else throw new Error('parent is not an object');
  return doc;
}
/** deep merge: objects merge, arrays / scalars replace, but a plain object given for an ARRAY edits the named / indexed items */
export function mergePatch(doc, patch) {
  for (const [k, v] of Object.entries(patch)) {
    const cur = doc[k];
    if (Array.isArray(cur) && isObj(v) && !Array.isArray(v)) { for (const [seg, sub] of Object.entries(v)) { const i = child(cur, seg); isObj(sub) && !Array.isArray(sub) && isObj(cur[i]) ? mergePatch(cur[i], sub) : (cur[i] = sub); } }
    else if (isObj(cur) && isObj(v) && !Array.isArray(cur) && !Array.isArray(v)) mergePatch(cur, v);
    else doc[k] = v;
  }
  return doc;
}
