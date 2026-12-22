import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { stripForExport } from '../modeling/meshObject.js';

/** Import a .glb / .gltf (File or ArrayBuffer). Never throws into the editor: returns {ok:false,error} for bad files.
    The imported hierarchy (skeleton, skin weights, bones, materials, animation clips) is kept exactly as the loader built it. */
export async function importGLTF(source, name = 'Asset', resources = new Map()) {
  const urls = [];
  try {
    const buf = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
    if (!buf.byteLength) throw new Error('The file is empty');
    /* a .gltf that references .bin / texture files: resolve them from the other files dropped with it */
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(u => { const f = resources.get(decodeURIComponent(u.split('/').pop().split('?')[0])); if (!f) return u; const b = URL.createObjectURL(f); urls.push(b); return b; });
    const gltf = await new Promise((res, rej) => new GLTFLoader(manager).parse(buf, '', res, e => rej(e instanceof Error ? e : new Error(e?.message || 'Invalid glTF data'))));
    const root = gltf.scene;
    root.name = (source.name || name).replace(/\.(glb|gltf)$/i, '') || 'Asset';
    root.userData.assetRoot = true;
    root.userData.asset = { format: 'gltf', source: source.name || name, clips: (gltf.animations || []).map(a => a.name) };
    root.animations = gltf.animations || [];
    let meshes = 0, skinned = 0, bones = 0, tris = 0, missingTex = 0;
    root.traverse(o => {
      if (o.isMesh) {
        meshes++; if (o.isSkinnedMesh) skinned++;
        const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) for (const k in m) { const t = m[k]; if (t?.isTexture && !t.image) missingTex++; }
      }
      if (o.isBone) bones++;
    });
    const summary = { meshes, skinned, bones, triangles: Math.round(tris), clips: root.animations.length, missingTextures: missingTex };
    return { ok: true, root, summary };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  } finally {
    setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 15000);
  }
}

/** what the exporter cannot guarantee, shown BEFORE exporting */
export function exportWarnings(root) {
  const w = [];
  root.traverse(o => {
    if (o.isLight && o !== root) w.push(`Light "${o.name}" is exported only if KHR_lights_punctual is supported by the target (three.js exporter writes it).`);
    if (o.isMesh && o.material && !Array.isArray(o.material) && !o.material.isMeshStandardMaterial && !o.material.isMeshBasicMaterial && !o.material.isMeshPhysicalMaterial)
      w.push(`Material "${o.material.name}" (${o.material.type}) will be converted to a basic glTF material.`);
  });
  return [...new Set(w)];
}

/** Export the scene root to a GLB ArrayBuffer (binary), including skeletons and animation clips. */
export async function exportGLB(root, { onlyVisible = true } = {}) {
  const animations = [];
  root.traverse(o => { if (o.animations?.length) animations.push(...o.animations); });
  const exporter = new GLTFExporter(), restore = stripForExport(root);     // the editable cage stays in the project, not in the GLB
  let result;
  try { result = await exporter.parseAsync(root.children.length ? root.children : [root], { binary: true, onlyVisible, animations, includeCustomExtensions: true }); }
  finally { restore(); }
  if (!(result instanceof ArrayBuffer) || result.byteLength < 20) throw new Error('Exporter produced no data');
  return result;
}

/** Re-import an exported GLB into a fresh container and compare it with the source: the only honest proof an export worked. */
export async function verifyExport(root, glb) {
  const back = await importGLTF(glb, 'verify');
  if (!back.ok) return { ok: false, problems: [`Re-import failed: ${back.error}`] };
  const count = r => { let m = 0, v = 0, t = 0, sk = 0, b = 0, uv = 0, mats = new Set(); r.traverse(o => { if (o.isMesh) { m++; if (o.isSkinnedMesh) sk++; const g = o.geometry; v += g.attributes.position.count; t += (g.index ? g.index.count : g.attributes.position.count) / 3; if (g.attributes.uv) uv++; mats.add(o.material.name || o.material.uuid); } if (o.isBone) b++; }); return { m, v, t: Math.round(t), sk, b, uv, mats: mats.size }; };
  const a = count(root), c = count(back.root);
  const problems = [];
  for (const k of ['m', 'v', 't', 'sk', 'uv']) if (a[k] !== c[k]) problems.push(`${{ m: 'meshes', v: 'vertices', t: 'triangles', sk: 'skinned meshes', uv: 'meshes with UVs' }[k]}: ${a[k]} -> ${c[k]}`);
  if (a.b !== c.b) problems.push(`bones: ${a.b} -> ${c.b}`);
  const clipsA = []; root.traverse(o => o.animations?.forEach(x => clipsA.push(x.name)));
  if (clipsA.length !== back.root.animations.length) problems.push(`animation clips: ${clipsA.length} -> ${back.root.animations.length}`);
  return { ok: !problems.length, problems, before: a, after: c };
}

export function download(data, filename, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
