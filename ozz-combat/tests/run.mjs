// Headless runtime validation of public/ozz/ozz_combat.{js,wasm} (build with `bash ozz-combat/build.sh --test`).
//   node ozz-combat/tests/run.mjs
// Uses the REAL default character (public/assets/character.json) plus clips synthesised from it.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createOzz, precheckGltf } from '../../src/ozz/ozz-api.js';
import { mapSkeleton } from '../../src/rig/joint-map.js';
import { asciiFbx } from './fbx-fixture.mjs';
import { parseGlb, writeGlb, addAnimation, renameNodes, nodeRest, qmul, qaxis } from './glb-tools.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const charJson = JSON.parse(fs.readFileSync(path.join(here, '../../public/assets/character.json'), 'utf8'));
const baseGlb = new Uint8Array(Buffer.from(charJson.data, 'base64'));

const results = [];
async function test(name, fn) {
  try { const note = await fn(); results.push({ name, ok: true, note }); console.log('PASS', name, note ? `— ${note}` : ''); }
  catch (e) { results.push({ name, ok: false, note: e.message }); console.log('FAIL', name, '\n     ', e.message.split('\n')[0]); }
}
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const step = (rig, n, dt = 1 / 60) => { for (let i = 0; i < n; i++) assert.ok(rig.update(dt), 'update failed: ' + rig.lastError()); };

// ---------------------------------------------------------------- fixtures
function variantGlb({ clips = true, rename = null } = {}) {
  const g = parseGlb(baseGlb);
  if (clips) {
    const R = nodeRest(g, 'spine');
    const yaw = (a) => qmul(qaxis([0, 1, 0], a), R.q);
    addAnimation(g, 'move', [
      { node: 'spine', path: 'translation', times: [0, 0.5, 1],
        values: [[R.t[0], R.t[1], R.t[2]], [R.t[0], R.t[1] + 0.05, R.t[2] + 0.5], [R.t[0], R.t[1], R.t[2] + 1]] },
      { node: 'spine', path: 'rotation', times: [0, 1], values: [yaw(0), yaw(Math.PI / 2)] },
    ]);
    const ua = (n) => nodeRest(g, n).q;
    addAnimation(g, 'punch', ['upper_arm.R', 'upper_arm.L'].map(n => ({
      node: n, path: 'rotation', times: [0, 0.5, 1],
      values: [ua(n), qmul(ua(n), qaxis([1, 0, 0], -1.4)), ua(n)] })));
  }
  if (rename) renameNodes(g, rename);
  return writeGlb(g);
}
const MIXAMO = {
  spine: 'mixamorig:Hips', 'spine.001': 'mixamorig:Spine', 'spine.002': 'mixamorig:Spine1', 'spine.003': 'mixamorig:Spine2',
  'spine.004': 'mixamorig:Neck', 'spine.006': 'mixamorig:Head',
  'thigh.L': 'mixamorig:LeftUpLeg', 'shin.L': 'mixamorig:LeftLeg', 'foot.L': 'mixamorig:LeftFoot', 'toe.L': 'mixamorig:LeftToeBase',
  'thigh.R': 'mixamorig:RightUpLeg', 'shin.R': 'mixamorig:RightLeg', 'foot.R': 'mixamorig:RightFoot', 'toe.R': 'mixamorig:RightToeBase',
  'shoulder.L': 'mixamorig:LeftShoulder', 'shoulder.R': 'mixamorig:RightShoulder',
};

const t0 = performance.now();
const ozz = await createOzz();
const moduleMs = performance.now() - t0;

// ---------------------------------------------------------------- 1-3 init, default character, hierarchy
let assets, built, names, parents, map;
await test('1 wasm module initialises', () => {
  assert.ok(ozz.M.CombatRig && ozz.M.runGltf2Ozz && ozz.M.convertFbx);
  return `${moduleMs.toFixed(0)} ms`;
});
await test('2 default VYRA character converts (GLB -> .ozz in MEMFS)', () => {
  assets = ozz.gltfToOzz(variantGlb().buffer, 'glb');
  built = ozz.createRig(assets);
  assert.ok(assets.signature && built.rig.numJoints() === 52, 'joints=' + built.rig.numJoints());
  assert.deepEqual(Object.keys(assets.animations).sort(), ['move', 'punch', 'walk_loop_quaternius']);
  assert.equal(built.clips.length, 3);
  return `52 joints, clips: ${built.clips.map(c => c.name + ' ' + c.duration.toFixed(2) + 's').join(', ')}`;
});
await test('3 joint names + hierarchy are valid and map to roles', () => {
  names = built.jointNames(); parents = built.jointParents();
  assert.equal(names.length, 52);
  parents.forEach((p, i) => assert.ok(p < i, `parent order broken at ${i}`));   // ozz: parents precede children
  assert.equal(names[0], 'spine'); assert.equal(parents[0], -1);
  const pos = (i) => Array.from(built.rig.jointPosition(i));
  map = mapSkeleton(names, parents, pos);
  assert.ok(map.ok, map.error);
  assert.equal(names[map.hips], 'spine'); assert.equal(names[map.head], 'spine.006');
  assert.equal(names[map.legs.L.knee], 'shin.L'); assert.equal(names[map.legs.R.ankle], 'foot.R');
  return 'hips=spine head=spine.006 chain=' + map.aimChain.map(i => names[i]).join('>');
});
const rig = built.rig, J = (n) => names.indexOf(n), P = (n) => Array.from(rig.jointPosition(typeof n === 'number' ? n : J(n)));
const clip = (n) => built.clips.find(c => c.name === n).id;

// ---------------------------------------------------------------- layered blend
await test('4 layered blending: upper clip only affects upper body, weight interpolates', () => {
  rig.setRootJoint(names[map.root]); rig.setUpperBodyRoot(names[map.upperRoot]);
  rig.setLowerClip(clip('walk_loop_quaternius'), 1); rig.setUpperClip(clip('punch'), 1);
  const sample = (w) => {
    rig.setLowerClip(clip('walk_loop_quaternius'), 1); rig.setUpperClip(clip('punch'), 1); // restart both clips
    rig.setUpperWeight(w); step(rig, 30);                                                     // t = 0.5 s (punch apex)
    return { hand: P('hand.R'), foot: P('foot.L'), knee: P('shin.R') };
  };
  const a = sample(0), b = sample(1), h = sample(0.5);
  assert.ok(dist(a.foot, b.foot) < 1e-5 && dist(a.knee, b.knee) < 1e-5, 'lower body changed with upper weight');
  assert.ok(dist(a.hand, b.hand) > 0.15, 'hand did not move: ' + dist(a.hand, b.hand));
  const dh = dist(a.hand, h.hand), db = dist(b.hand, h.hand);
  assert.ok(dh > 0.03 && db > 0.03, 'w=0.5 not between');
  return `hand moved ${dist(a.hand, b.hand).toFixed(2)} m; lower-body delta ${dist(a.foot, b.foot).toExponential(1)}`;
});

// ---------------------------------------------------------------- aim IK
await test('5 Aim IK reaches targets, error decreases with weight, no NaN', () => {
  rig.setLowerClip(-1, 1); rig.setUpperClip(-1, 1);          // rest pose
  const chain = map.aimChain.map(i => names[i]).join(',');
  assert.ok(rig.setAimChain(chain, 0, 0, 0, 0, 0, 0), rig.lastError());   // auto axes
  step(rig, 1, 0);
  const head = P(map.head);
  const dirs = [[0, 0, 1], [0.5, 0, 1], [-0.5, 0, 1], [0, 0.4, 1], [0, -0.3, 1], [0.8, 0.2, 1], [-0.8, 0.2, 1]];
  const errs = [];
  for (const d of dirs) {
    const l = Math.hypot(...d), t = head.map((v, i) => v + 3 * d[i] / l);
    rig.setAimTarget(...t, 1); step(rig, 90);
    errs.push(rig.aimErrorDegrees()); assert.ok(finite(rig.modelMatrices()));
  }
  assert.ok(Math.max(...errs) < 1.0, 'aim error ' + errs.map(e => e.toFixed(2)));
  // weight sweep on a large offset target
  const t = head.map((v, i) => v + 3 * [0.8, 0.2, 1][i] / Math.hypot(.8, .2, 1));
  const e = {};
  for (const w of [0, 0.5, 1]) { rig.setAimTarget(...t, w); step(rig, 120); e[w] = rig.aimErrorDegrees(); }
  assert.ok(e[0] > 20 && e[0] > e[0.5] && e[0.5] > e[1] && e[1] < 1, JSON.stringify(e));
  return `max err ${Math.max(...errs).toFixed(3)}°; w0/.5/1 = ${e[0].toFixed(1)}/${e[0.5].toFixed(1)}/${e[1].toFixed(2)}°`;
});
await test('6 Aim IK: smooth weight transition + continuous sweep (no flips)', () => {
  const head = P(map.head), tip = map.head;
  rig.setAimTarget(head[0], head[1], head[2] + 3, 0); step(rig, 120);
  const m0 = Float32Array.from(rig.modelMatrices().subarray(tip * 16, tip * 16 + 16));
  rig.setAimTarget(head[0] + 1.5, head[1], head[2] + 2.6, 1);
  const rot = (A, B) => { let tr = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) tr += A[c * 4 + r] * B[c * 4 + r]; return Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2))) * 57.2958; };
  let prev = m0, maxStep = 0;
  for (let i = 0; i < 90; i++) { step(rig, 1); const cur = Float32Array.from(rig.modelMatrices().subarray(tip * 16, tip * 16 + 16)); maxStep = Math.max(maxStep, rot(prev, cur)); prev = cur; }
  assert.ok(maxStep < 8, 'weight ramp jumps ' + maxStep.toFixed(2) + '°/frame');
  // sweep target through +-70° yaw
  let maxSweep = 0;
  const aimAt = (a) => { const r = a * Math.PI / 180; rig.setAimTarget(head[0] + 3 * Math.sin(r), head[1], head[2] + 3 * Math.cos(r), 1); };
  aimAt(-70); step(rig, 120);                                  // converge at the start of the sweep first
  let last = Float32Array.from(rig.modelMatrices().subarray(tip * 16, tip * 16 + 16));
  for (let a = -70; a <= 70; a += 1) {
    aimAt(a); step(rig, 1);
    const cur = Float32Array.from(rig.modelMatrices().subarray(tip * 16, tip * 16 + 16)); maxSweep = Math.max(maxSweep, rot(last, cur)); last = cur;
  }
  assert.ok(maxSweep < 6, 'sweep jump ' + maxSweep.toFixed(2));
  return `ramp max ${maxStep.toFixed(2)}°/frame, sweep max ${maxSweep.toFixed(2)}°/frame`;
});

// ---------------------------------------------------------------- two-bone IK
const limb = (side) => map.legs[side];
const kneeForward = (L) => {   // component of knee offset (from hip-ankle line) along model +Z
  const h = P(L.hip), k = P(L.knee), a = P(L.ankle), d = a.map((v, i) => v - h[i]), dl = Math.hypot(...d);
  const u = d.map(v => v / dl), kv = k.map((v, i) => v - h[i]), dot = kv.reduce((s, v, i) => s + v * u[i], 0);
  return kv[2] - dot * u[2];
};
await test('7 Two-bone IK (explicit target): reaches, knee stays forward, no flip on straight rest leg', () => {
  rig.setAimTarget(0, 0, 0, 0); step(rig, 120); rig.setLowerClip(-1, 1); rig.setUpperClip(-1, 1);
  const L = limb('L');
  assert.ok(rig.setLimbChain(0, names[L.hip], names[L.knee], names[L.ankle]), rig.lastError());
  step(rig, 1, 0);
  const a0 = P(L.ankle), maxReach = dist(P(L.hip), P(L.knee)) + dist(P(L.knee), a0);
  const errs = [], sides = [];
  for (let dy = -0.1; dy <= 0.5001; dy += 0.02) {
    rig.setLimbTarget(0, a0[0], a0[1] + dy, a0[2], 1); step(rig, 90);
    const t = [a0[0], a0[1] + dy, a0[2]];
    const reachable = dist(P(L.hip), t) < maxReach * 0.97;
    if (reachable) errs.push(rig.limbErrorDistance(0));
    sides.push(kneeForward(L)); assert.ok(finite(rig.modelMatrices()));
  }
  assert.ok(Math.max(...errs) < 6e-3, 'limb error ' + Math.max(...errs));
  const bent = sides.filter((s, i) => Math.abs(s) > 0.01);
  assert.ok(bent.length > 5 && bent.every(s => s > 0), 'knee flipped: ' + sides.map(s => s.toFixed(3)).join(' '));
  return `max error ${(Math.max(...errs) * 1000).toFixed(2)} mm over ${errs.length} targets; knee side stable (${bent.length} bent poses)`;
});
await test('8 Ground positioning: ankles never below ground, other leg untouched, walk stays smooth', () => {
  const L = limb('L'), R = limb('R');
  rig.setLimbChain(0, names[L.hip], names[L.knee], names[L.ankle]); rig.setLimbChain(1, names[R.hip], names[R.knee], names[R.ankle]);
  rig.setLowerClip(clip('walk_loop_quaternius'), 1); rig.setUpperClip(-1, 1);
  const restY = { L: null, R: null };
  rig.setLowerClip(-1, 1); step(rig, 1, 0); restY.L = P(L.ankle)[1]; restY.R = P(R.ankle)[1];
  const run = (weight, offset) => {
    rig.setLowerClip(clip('walk_loop_quaternius'), 1);
    rig.setLimbGround(0, offset, weight); rig.setLimbGround(1, offset, weight);
    step(rig, 90);                                           // settle weight ramp
    let maxKneeStep = 0, minAnkle = 9, prevK = P(L.knee), prevKr = P(R.knee), maxKrStep = 0;
    for (let i = 0; i < 180; i++) {
      step(rig, 1);
      minAnkle = Math.min(minAnkle, P(L.ankle)[1] - restY.L, P(R.ankle)[1] - restY.R);
      const k = P(L.knee); maxKneeStep = Math.max(maxKneeStep, dist(k, prevK)); prevK = k;
      const kr = P(R.knee); maxKrStep = Math.max(maxKrStep, dist(kr, prevKr)); prevKr = kr;
      assert.ok(finite(rig.modelMatrices()));
    }
    return { minAnkle, maxKneeStep };
  };
  const base = run(0, 0);
  const on = run(1, 0.04);
  assert.ok(on.minAnkle >= 0.04 - 2e-3, 'ankle below ground by ' + (0.04 - on.minAnkle));
  assert.ok(on.maxKneeStep <= base.maxKneeStep + 0.04, `knee snap ${on.maxKneeStep.toFixed(3)} vs ${base.maxKneeStep.toFixed(3)}`);
  return `min ankle clearance ${(on.minAnkle * 1000).toFixed(1)} mm (ground +40 mm); knee step ${on.maxKneeStep.toFixed(3)} m vs ${base.maxKneeStep.toFixed(3)} m without IK`;
});

// ---------------------------------------------------------------- root motion
await test('9 Root motion: translation + yaw extracted, loops handled, pose stripped', () => {
  rig.setLimbGround(0, 0, 0); rig.setLimbGround(1, 0, 0);
  rig.setAimTarget(0, 0, 0, 0); step(rig, 60);
  rig.setLowerClip(clip('move'), 1); rig.setUpperClip(-1, 1); rig.setStripRootMotion(true);
  rig.setRootJoint(names[map.root]);
  step(rig, 1, 0);
  const restP = P(map.root);
  let sx = 0, sy = 0, sz = 0, syaw = 0, maxDz = 0, maxPoseXZ = 0;
  const N = 210;                                     // 3.5 loops
  for (let i = 0; i < N; i++) {
    step(rig, 1); const m = rig.getRootMotion();
    sx += m.x; sy += m.y; sz += m.z; syaw += m.yaw; maxDz = Math.max(maxDz, Math.abs(m.z));
    const p = P(map.root); maxPoseXZ = Math.max(maxPoseXZ, Math.abs(p[0] - restP[0]), Math.abs(p[2] - restP[2]));
  }
  assert.ok(Math.abs(sz - 3.5) < 0.03, 'sum dz=' + sz);
  assert.ok(Math.abs(syaw - 3.5 * Math.PI / 2) < 0.05, 'sum yaw=' + syaw);
  assert.ok(Math.abs(sx) < 1e-3, 'sum dx=' + sx);
  assert.ok(maxDz < 1 / 60 * 1.1, 'jump at loop boundary: max dz ' + maxDz);
  assert.ok(maxPoseXZ < 1e-4, 'root XZ not stripped: ' + maxPoseXZ);
  // a huge step crossing multiple loops gives exactly speed * dt
  rig.setLowerClip(clip('move'), 1); step(rig, 1, 0.5); let big = 0, bigYaw = 0;
  assert.ok(rig.update(2.3)); const m = rig.getRootMotion(); big = m.z; bigYaw = m.yaw;
  assert.ok(Math.abs(big - 2.3) < 0.03 && Math.abs(bigYaw - 2.3 * Math.PI / 2) < 0.06, `multi-loop dz=${big} yaw=${bigYaw}`);
  return `3.5 loops: Σdz=${sz.toFixed(3)} (exp 3.5) Σyaw=${(syaw * 57.2958).toFixed(1)}° (exp 315°), max/frame dz=${maxDz.toFixed(4)}; 2.3 s step dz=${big.toFixed(3)}; vertical bob kept (Σdy=${sy.toExponential(1)})`;
});
await test('9b Root motion: strip=false keeps root animated in the pose', () => {
  rig.setStripRootMotion(false); rig.setLowerClip(clip('move'), 1); step(rig, 1, 0);
  const z0 = P(map.root)[2]; step(rig, 30); const z1 = P(map.root)[2];
  rig.setStripRootMotion(true);
  assert.ok(Math.abs((z1 - z0) - 0.5) < 0.03, 'dz=' + (z1 - z0));
  return `root moved ${(z1 - z0).toFixed(3)} m in 0.5 s`;
});

// ---------------------------------------------------------------- compatibility + other skeletons
await test('10 additional animation file with the same skeleton is accepted (signature match)', () => {
  const extra = ozz.gltfToOzz(variantGlb({ clips: true }).buffer, 'glb');
  assert.equal(extra.signature, built.signature);
  const r = built.addClips(extra);
  assert.equal(r.rejected.length, 0); assert.equal(r.added, 3);
  return `added ${r.added} clips`;
});
await test('11 incompatible skeleton with the SAME joint count is rejected', () => {
  const bad = ozz.gltfToOzz(variantGlb({ rename: { 'foot.L': 'foot.X' } }).buffer, 'glb');
  const probe = ozz.createRig(bad);
  assert.equal(probe.rig.numJoints(), built.rig.numJoints(), 'fixture must keep the track count');
  probe.dispose();
  assert.notEqual(bad.signature, built.signature);
  const r = built.addClips(bad);
  assert.equal(r.added, 0); assert.ok(r.rejected.length >= 2);
  return `rejected ${r.rejected.length} clips: "${r.rejected[0].reason}"`;
});
await test('12 a differently-named compatible humanoid (Mixamo names) loads, maps and runs IK', () => {
  const a2 = ozz.gltfToOzz(variantGlb({ rename: MIXAMO }).buffer, 'glb');
  const b2 = ozz.createRig(a2);
  const n2 = b2.jointNames(), p2 = b2.jointParents();
  const m2 = mapSkeleton(n2, p2, (i) => Array.from(b2.rig.jointPosition(i)));
  assert.ok(m2.ok, m2.error);
  assert.equal(n2[m2.hips], 'mixamorig:Hips'); assert.equal(n2[m2.legs.R.knee], 'mixamorig:RightLeg');
  assert.ok(b2.rig.setUpperBodyRoot(n2[m2.upperRoot]));
  assert.ok(b2.rig.setAimChain(m2.aimChain.map(i => n2[i]).join(','), 0, 0, 0, 0, 0, 0), b2.rig.lastError());
  assert.ok(b2.rig.setLimbChain(0, n2[m2.legs.L.hip], n2[m2.legs.L.knee], n2[m2.legs.L.ankle]));
  const lc = b2.clips.find(c => c.name === 'walk_loop_quaternius').id;
  b2.rig.setLowerClip(lc, 1); b2.rig.setLimbGround(0, 0.03, 1);
  const hp = Array.from(b2.rig.jointPosition(m2.head)); b2.rig.setAimTarget(hp[0] + 1, hp[1], hp[2] + 3, 1);
  step(b2.rig, 120);
  assert.ok(b2.rig.aimErrorDegrees() < 1.5, 'aim err ' + b2.rig.aimErrorDegrees());
  const sig = b2.signature; b2.dispose();
  assert.notEqual(sig, built.signature);   // different names => different skeleton identity
  return `mapped ${n2[m2.hips]}/${n2[m2.head]}`;
});

// ---------------------------------------------------------------- FBX (ufbx)
await test('15 FBX -> .ozz (ufbx): joints, hierarchy and animation are numerically correct', () => {
  const a = ozz.fbxToOzz(new TextEncoder().encode(asciiFbx()).buffer, { sampleRate: 30, optimize: true });
  const b = ozz.createRig(a);
  assert.deepEqual(b.jointNames(), ['root', 'child', 'tip']); assert.deepEqual(b.jointParents(), [-1, 0, 1]);
  assert.equal(b.clips.length, 1); assert.ok(Math.abs(b.clips[0].duration - 1) < 1e-3);
  b.rig.setLowerClip(b.clips[0].id, 1); b.rig.setStripRootMotion(false); step(b.rig, 1, 0); step(b.rig, 1, 0.5);
  const tip = Array.from(b.rig.jointPosition(2));
  assert.ok(dist(tip, [-Math.SQRT1_2, 1 + Math.SQRT1_2, 0]) < 2e-3, 'tip=' + tip);
  b.dispose();
  assert.throws(() => ozz.fbxToOzz(new TextEncoder().encode('not an fbx').buffer), /FBX/);
  return `tip at 45° = (${tip.map(v => v.toFixed(4)).join(', ')}) vs analytic (-0.7071, 1.7071, 0)`;
});

// ---------------------------------------------------------------- pre-checks / errors
await test('13 helpful errors: bad GLB, gltf with external buffers, truncated file', () => {
  assert.throws(() => ozz.gltfToOzz(new Uint8Array(64).buffer, 'glb'), /GLB/);
  const ext = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'model.bin', byteLength: 4 }] }));
  assert.throws(() => precheckGltf(ext.buffer, 'gltf'), /model\.bin/);
  assert.throws(() => ozz.gltfToOzz(baseGlb.slice(0, 4000).buffer, 'glb'), /gltf2ozz|GLB|هيكل/i);   // truncated file
  return 'all three produce readable messages';
});

// ---------------------------------------------------------------- memory
await test('14 memory: 300 create/convert/dispose cycles do not grow the wasm heap or RSS', () => {
  const g = variantGlb().buffer;
  const heap = () => ozz.M.HEAPU8.length;
  const cycle = (convert) => {
    const a = convert ? ozz.gltfToOzz(g, 'glb') : assets;
    const b = ozz.createRig(a);
    b.rig.setLowerClip(b.clips[0].id, 1); b.rig.setAimChain(map.aimChain.map(i => names[i]).join(','), 0, 0, 0, 0, 0, 0);
    for (let i = 0; i < 5; i++) b.rig.update(1 / 60);
    b.dispose();
  };
  for (let i = 0; i < 20; i++) cycle(i % 5 === 0);                 // warm-up
  const h0 = heap(), r0 = process.memoryUsage().rss;
  for (let i = 0; i < 300; i++) cycle(i % 5 === 0);
  const h1 = heap(), r1 = process.memoryUsage().rss;
  assert.equal(ozz.M.FS.readdir('/work').length, 2, 'MEMFS /work not empty');
  assert.ok(h1 <= h0 + 16 * 1024 * 1024, `wasm heap grew ${(h1 - h0) / 1048576} MB`);
  assert.ok(r1 - r0 < 80 * 1024 * 1024, `rss grew ${((r1 - r0) / 1048576).toFixed(1)} MB`);
  assert.throws(() => { const b = ozz.createRig(assets); b.dispose(); b.rig.update(0); }, Error);   // freed objects are unusable
  return `heap ${(h0 / 1048576).toFixed(0)} -> ${(h1 / 1048576).toFixed(0)} MB, rss Δ ${((r1 - r0) / 1048576).toFixed(1)} MB`;
});

// ---------------------------------------------------------------- summary
const pass = results.filter(r => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
process.exit(pass === results.length ? 0 : 1);
