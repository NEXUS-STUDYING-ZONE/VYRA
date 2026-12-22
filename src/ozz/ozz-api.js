// High-level JS API over the ozz_combat Wasm module (built from /ozz-combat into public/ozz).
const te = new TextDecoder();

/** Throws a readable error if a glTF/GLB can not be converted in the browser. */
export function precheckGltf(arrayBuffer, ext) {
  const u8 = new Uint8Array(arrayBuffer);
  if (ext === 'glb') {
    if (u8.length < 20 || te.decode(u8.subarray(0, 4)) !== 'glTF') throw new Error('الملف ليس GLB صالحاً (الترويسة غير صحيحة).');
    return;
  }
  let json;
  try { json = JSON.parse(te.decode(u8)); } catch (_) { throw new Error('ملف .gltf غير صالح (JSON تالف).'); }
  const ext_uris = [...(json.buffers || []), ...(json.images || [])]
    .map(x => x.uri).filter(u => u && !u.startsWith('data:'));
  if (ext_uris.length) {
    throw new Error('ملف .gltf يعتمد على ملفات خارجية (' + ext_uris.slice(0, 3).join(', ') +
      '). المحرر يدعم GLB أو .gltf المكتفي بذاته فقط — صدّره كـ GLB.');
  }
}

export async function createOzz({ print = () => {}, printErr = () => {} } = {}) {
  const logs = [];
  // Artifacts are built by ozz-combat/ into public/ozz/. Dev server: /ozz/..; production: dist/ozz next to dist/assets;
  // plain node (tests): the public/ folder. @vite-ignore keeps the bundler from trying to resolve them.
  const env = typeof import.meta.env !== 'undefined' ? import.meta.env : null;
  const url = env ? (env.DEV ? '/ozz/ozz_combat.js' : new URL('../ozz/ozz_combat.js', import.meta.url).href)
                  : new URL('../../public/ozz/ozz_combat.js', import.meta.url).href;
  const { default: OzzCombat } = await import(/* @vite-ignore */ url);   // dynamic: friendly error if not built
  const M = await OzzCombat({
    print: s => { logs.push(s); print(s); },
    printErr: s => { logs.push(s); printErr(s); },
  });
  const FS = M.FS;
  try { FS.mkdir('/work'); } catch (_) {}

  function withBytes(bytes, fn) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const ptr = M._malloc(u8.length);
    M.HEAPU8.set(u8, ptr);
    try { return fn(ptr, u8.length); } finally { M._free(ptr); }
  }
  function cleanWork() {
    for (const f of FS.readdir('/work')) if (f !== '.' && f !== '..') FS.unlink('/work/' + f);
  }
  const signatureOf = (skeletonBytes) => withBytes(skeletonBytes, (p, n) => M.skeletonSignature(p, n));
  function pack(skeleton, animations) {
    const signature = signatureOf(skeleton);
    if (!signature) throw new Error('هيكل ozz غير صالح بعد التحويل.');
    return { skeleton, animations, signature };
  }

  /** .glb / self-contained .gltf -> { skeleton, animations:{name:Uint8Array}, signature } */
  function gltfToOzz(arrayBuffer, ext = 'glb') {
    precheckGltf(arrayBuffer, ext);
    cleanWork();
    logs.length = 0;
    const input = `/work/input.${ext}`;
    FS.writeFile(input, new Uint8Array(arrayBuffer));
    let rc;
    try { rc = M.runGltf2Ozz(input); } finally { FS.unlink(input); }
    const animations = {};
    let skeleton = null;
    for (const f of FS.readdir('/work')) {
      if (!f.endsWith('.ozz')) continue;
      const copy = new Uint8Array(FS.readFile('/work/' + f));   // detach from MEMFS
      if (f === 'skeleton.ozz') skeleton = copy; else animations[f.replace(/\.ozz$/, '')] = copy;
    }
    cleanWork();
    if (rc !== 0 || !skeleton) {
      throw new Error(`فشل gltf2ozz (code ${rc}). تأكد أن الملف يحتوي شخصية مربوطة بهيكل عظمي (skin).\n` + logs.slice(-4).join('\n'));
    }
    return pack(skeleton, animations);
  }

  /** .fbx -> same shape as gltfToOzz (converted with ufbx). */
  function fbxToOzz(arrayBuffer, { sampleRate = 30, optimize = true } = {}) {
    const r = withBytes(arrayBuffer, (p, n) => M.convertFbx(p, n, sampleRate, optimize));
    if (!r.ok) throw new Error('فشل تحويل FBX: ' + r.error);
    const animations = {};
    for (let i = 0; i < r.animations.length; i++) {
      const a = r.animations[i];
      animations[a.name || `clip_${i}`] = a.data;
    }
    return pack(r.skeleton, animations);
  }

  /** Rig from converted assets. addClips() only accepts clips whose skeleton signature matches. */
  function createRig(assets) {
    const rig = new M.CombatRig();
    if (!withBytes(assets.skeleton, (p, n) => rig.loadSkeleton(p, n))) {
      const e = rig.lastError(); rig.delete(); throw new Error('Invalid skeleton: ' + e);
    }
    const clips = [];
    const out = {
      rig, clips, signature: rig.signature(),
      addClips(a) {
        const res = { added: 0, rejected: [] };
        if (a.signature !== out.signature) {
          for (const name of Object.keys(a.animations)) res.rejected.push({ name, reason: 'هيكل عظمي مختلف (أسماء/ترتيب/تسلسل المفاصل لا يطابق)' });
          return res;
        }
        for (const [name, bytes] of Object.entries(a.animations)) {
          const id = withBytes(bytes, (p, n) => rig.addAnimation(p, n));
          if (id >= 0) { clips.push({ id, name, duration: rig.animationDuration(id) }); res.added++; }
          else res.rejected.push({ name, reason: rig.lastError() });
        }
        return res;
      },
      jointNames: () => Array.from(rig.jointNames()),
      jointParents: () => Array.from(rig.jointParents()),
      /** Float32Array(numJoints*16) over Wasm memory (no copy). Re-call every frame. */
      matrices: () => rig.modelMatrices(),
      dispose() { if (out.rig) { out.rig.delete(); out.rig = null; clips.length = 0; } },
    };
    out.addClips(assets);
    return out;
  }

  return { M, logs, gltfToOzz, fbxToOzz, createRig, signatureOf };
}
