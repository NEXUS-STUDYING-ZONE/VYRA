// High-level JS API over the ozz_combat Wasm module (built from /ozz-combat).
export async function createOzz() {
  // dynamic import so the page can show a friendly message when the wasm is not built yet
  const { default: OzzCombat } = await import(/* @vite-ignore */ new URL('../editor/ozz_combat.js', import.meta.url).href);   // built by ozz-combat/, not bundled
  const M = await OzzCombat();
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

  /** .glb / .gltf(self-contained) -> { skeleton:Uint8Array, animations:{name:Uint8Array} } */
  function gltfToOzz(arrayBuffer, ext = 'glb') {
    cleanWork();
    const input = `/work/input.${ext}`;
    FS.writeFile(input, new Uint8Array(arrayBuffer));
    const rc = M.runGltf2Ozz(input);
    if (rc !== 0) { cleanWork(); throw new Error(`gltf2ozz failed (code ${rc}). Use a .glb with a skinned skeleton.`); }
    const out = { skeleton: null, animations: {} };
    for (const f of FS.readdir('/work')) {
      if (!f.endsWith('.ozz')) continue;
      const copy = new Uint8Array(FS.readFile('/work/' + f));
      if (f === 'skeleton.ozz') out.skeleton = copy;
      else out.animations[f.replace(/\.ozz$/, '')] = copy;
    }
    cleanWork();
    if (!out.skeleton) throw new Error('No skeleton found in file.');
    return out;
  }

  /** .fbx -> same shape as gltfToOzz. */
  function fbxToOzz(arrayBuffer, { sampleRate = 30, optimize = true } = {}) {
    const r = withBytes(arrayBuffer, (p, n) => M.convertFbx(p, n, sampleRate, optimize));
    if (!r.ok) throw new Error('FBX conversion failed: ' + r.error);
    const out = { skeleton: r.skeleton, animations: {} };
    for (let i = 0; i < r.animations.length; i++) {
      const a = r.animations[i];
      out.animations[a.name || `clip_${i}`] = a.data;
    }
    return out;
  }

  /** Create a combat rig from converted assets. `addClips` can load more clips later (same skeleton). */
  function createRig(assets) {
    const rig = new M.CombatRig();
    if (!withBytes(assets.skeleton, (p, n) => rig.loadSkeleton(p, n))) throw new Error('Invalid skeleton.ozz');
    const clips = [];
    const addClips = (a) => {
      let added = 0;
      for (const [name, bytes] of Object.entries(a.animations)) {
        const id = withBytes(bytes, (p, n) => rig.addAnimation(p, n));
        if (id >= 0) { clips.push({ id, name, duration: rig.animationDuration(id) }); added++; }
      }
      return added;   // clips built for a different skeleton are rejected
    };
    addClips(assets);
    return {
      rig, clips, addClips,
      jointNames: () => { const a = rig.jointNames(); const r = []; for (let i = 0; i < a.length; i++) r.push(a[i]); return r; },
      /** Float32Array(numJoints*16) over Wasm memory, no copy. Re-call every frame. */
      matrices: () => rig.modelMatrices(),
    };
  }

  return { M, gltfToOzz, fbxToOzz, createRig };
}
