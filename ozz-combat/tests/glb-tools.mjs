// Minimal GLB editing helpers used to build test fixtures from the real VYRA character.
export function parseGlb(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004e4942) bin = data;
    off += 8 + len;
  }
  return { json, bin: Buffer.from(bin) };
}
export function writeGlb({ json, bin }) {
  const j = Buffer.from(JSON.stringify(json)); const jp = (4 - (j.length % 4)) % 4;
  const jb = Buffer.concat([j, Buffer.alloc(jp, 0x20)]);
  const bp = (4 - (bin.length % 4)) % 4; const bb = Buffer.concat([bin, Buffer.alloc(bp)]);
  const total = 12 + 8 + jb.length + 8 + bb.length;
  const h = Buffer.alloc(12 + 8); h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(total, 8);
  h.writeUInt32LE(jb.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bb.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return new Uint8Array(Buffer.concat([h, jb, bh, bb]));
}
const nodeIndex = (g, name) => g.json.nodes.findIndex(n => n.name === name);
export function nodeRest(g, name) {
  const n = g.json.nodes[nodeIndex(g, name)];
  return { t: n.translation || [0, 0, 0], q: n.rotation || [0, 0, 0, 1] };
}
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qaxis = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };

// channels: [{node:'name', path:'translation'|'rotation', times:[..], values:[[..],..]}]
export function addAnimation(g, name, channels) {
  g.json.animations = g.json.animations || [];
  const anim = { name, samplers: [], channels: [] };
  const chunks = [];
  let off = g.bin.length + ((4 - (g.bin.length % 4)) % 4);
  const pad = Buffer.alloc(off - g.bin.length);
  chunks.push(pad);
  const addAccessor = (arr, type, count, extra = {}) => {
    const b = Buffer.from(new Float32Array(arr).buffer);
    g.json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length });
    g.json.accessors.push({ bufferView: g.json.bufferViews.length - 1, componentType: 5126, count, type, ...extra });
    chunks.push(b); off += b.length;
    return g.json.accessors.length - 1;
  };
  for (const c of channels) {
    const input = addAccessor(c.times, 'SCALAR', c.times.length, { min: [Math.min(...c.times)], max: [Math.max(...c.times)] });
    const w = c.path === 'rotation' ? 4 : 3;
    const output = addAccessor(c.values.flat(), w === 4 ? 'VEC4' : 'VEC3', c.values.length);
    anim.samplers.push({ input, output, interpolation: 'LINEAR' });
    anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: nodeIndex(g, c.node), path: c.path } });
  }
  g.json.animations.push(anim);
  g.bin = Buffer.concat([g.bin, ...chunks]);
  g.json.buffers[0].byteLength = g.bin.length;
}
export function renameNodes(g, map) {
  for (const n of g.json.nodes) if (map[n.name]) n.name = map[n.name];
}
