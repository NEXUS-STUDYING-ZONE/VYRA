// Run: node ozz-combat/tests/joint-map.test.mjs
import assert from 'node:assert/strict';
import { mapSkeleton } from '../../src/rig/joint-map.js';

// build [name, parentName] list -> arrays
function sk(list) {
  const names = list.map(x => x[0]);
  const parents = list.map(x => x[1] === null ? -1 : names.indexOf(x[1]));
  return { names, parents };
}
function check(label, list, expect, pos) {
  const { names, parents } = sk(list);
  const r = mapSkeleton(names, parents, pos);
  assert.ok(r.ok, `${label}: ${r.error}`);
  const n = i => names[i];
  assert.equal(n(r.hips), expect.hips, `${label} hips`);
  assert.equal(n(r.upperRoot), expect.upperRoot, `${label} upperRoot`);
  assert.equal(n(r.head), expect.head, `${label} head`);
  assert.deepEqual(r.aimChain.map(n), expect.chain, `${label} chain`);
  for (const s of ['L', 'R']) {
    assert.deepEqual([r.legs[s].hip, r.legs[s].knee, r.legs[s].ankle].map(n), expect.legs[s], `${label} leg ${s}`);
  }
  console.log('ok  ', label);
}

// 1) VYRA default character as stored in assets/character.json (Rigify naming)
check('VYRA/Rigify', [
  ['spine', null], ['spine.001', 'spine'], ['spine.002', 'spine.001'], ['spine.003', 'spine.002'],
  ['spine.004', 'spine.003'], ['spine.006', 'spine.004'],
  ['shoulder.L', 'spine.003'], ['upper_arm.L', 'shoulder.L'], ['forearm.L', 'upper_arm.L'], ['hand.L', 'forearm.L'],
  ['shoulder.R', 'spine.003'], ['upper_arm.R', 'shoulder.R'], ['forearm.R', 'upper_arm.R'], ['hand.R', 'forearm.R'],
  ['thigh.L', 'spine'], ['shin.L', 'thigh.L'], ['foot.L', 'shin.L'], ['toe.L', 'foot.L'],
  ['thigh.R', 'spine'], ['shin.R', 'thigh.R'], ['foot.R', 'shin.R'], ['toe.R', 'foot.R'],
], { hips: 'spine', upperRoot: 'spine.001', head: 'spine.006',
     chain: ['spine.001', 'spine.002', 'spine.003', 'spine.004', 'spine.006'],
     legs: { L: ['thigh.L', 'shin.L', 'foot.L'], R: ['thigh.R', 'shin.R', 'foot.R'] } });

// 2) UE-style names (the names the task description lists)
check('UE', [
  ['root', null], ['pelvis', 'root'], ['spine_01', 'pelvis'], ['spine_02', 'spine_01'], ['spine_03', 'spine_02'],
  ['neck_01', 'spine_03'], ['Head', 'neck_01'], ['clavicle_l', 'spine_03'], ['upperarm_l', 'clavicle_l'],
  ['clavicle_r', 'spine_03'], ['upperarm_r', 'clavicle_r'],
  ['thigh_l', 'pelvis'], ['calf_l', 'thigh_l'], ['foot_l', 'calf_l'], ['ball_l', 'foot_l'],
  ['thigh_r', 'pelvis'], ['calf_r', 'thigh_r'], ['foot_r', 'calf_r'], ['ball_r', 'foot_r'],
], { hips: 'pelvis', upperRoot: 'spine_01', head: 'Head',
     chain: ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'],
     legs: { L: ['thigh_l', 'calf_l', 'foot_l'], R: ['thigh_r', 'calf_r', 'foot_r'] } });

// 3) Mixamo
check('Mixamo', [
  ['mixamorig:Hips', null], ['mixamorig:Spine', 'mixamorig:Hips'], ['mixamorig:Spine1', 'mixamorig:Spine'],
  ['mixamorig:Spine2', 'mixamorig:Spine1'], ['mixamorig:Neck', 'mixamorig:Spine2'], ['mixamorig:Head', 'mixamorig:Neck'],
  ['mixamorig:HeadTop_End', 'mixamorig:Head'],
  ['mixamorig:LeftShoulder', 'mixamorig:Spine2'], ['mixamorig:LeftArm', 'mixamorig:LeftShoulder'],
  ['mixamorig:RightShoulder', 'mixamorig:Spine2'], ['mixamorig:RightArm', 'mixamorig:RightShoulder'],
  ['mixamorig:LeftUpLeg', 'mixamorig:Hips'], ['mixamorig:LeftLeg', 'mixamorig:LeftUpLeg'],
  ['mixamorig:LeftFoot', 'mixamorig:LeftLeg'], ['mixamorig:LeftToeBase', 'mixamorig:LeftFoot'],
  ['mixamorig:RightUpLeg', 'mixamorig:Hips'], ['mixamorig:RightLeg', 'mixamorig:RightUpLeg'],
  ['mixamorig:RightFoot', 'mixamorig:RightLeg'], ['mixamorig:RightToeBase', 'mixamorig:RightFoot'],
], { hips: 'mixamorig:Hips', upperRoot: 'mixamorig:Spine', head: 'mixamorig:Head',
     chain: ['mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2', 'mixamorig:Neck', 'mixamorig:Head'],
     legs: { L: ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
             R: ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot'] } });

// 4) 3ds Max Biped
check('Biped', [
  ['Bip01', null], ['Bip01 Pelvis', 'Bip01'], ['Bip01 Spine', 'Bip01 Pelvis'], ['Bip01 Spine1', 'Bip01 Spine'],
  ['Bip01 Neck', 'Bip01 Spine1'], ['Bip01 Head', 'Bip01 Neck'],
  ['Bip01 L Clavicle', 'Bip01 Spine1'], ['Bip01 R Clavicle', 'Bip01 Spine1'],
  ['Bip01 L Thigh', 'Bip01 Pelvis'], ['Bip01 L Calf', 'Bip01 L Thigh'], ['Bip01 L Foot', 'Bip01 L Calf'],
  ['Bip01 R Thigh', 'Bip01 Pelvis'], ['Bip01 R Calf', 'Bip01 R Thigh'], ['Bip01 R Foot', 'Bip01 R Calf'],
], { hips: 'Bip01 Pelvis', upperRoot: 'Bip01 Spine', head: 'Bip01 Head',
     chain: ['Bip01 Spine', 'Bip01 Spine1', 'Bip01 Neck', 'Bip01 Head'],
     legs: { L: ['Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot'], R: ['Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot'] } });

// 5) Names with no side marker: sides come from rest positions (+X = left)
{
  const { names, parents } = sk([['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['head', 'chest'],
    ['thigh1', 'hips'], ['shin1', 'thigh1'], ['foot1', 'shin1'], ['thigh2', 'hips'], ['shin2', 'thigh2'], ['foot2', 'shin2']]);
  const pos = i => [names[i].endsWith('1') ? 0.1 : -0.1, 0, 0];
  const r = mapSkeleton(names, parents, pos);
  assert.ok(r.ok, r.error);
  assert.equal(names[r.legs.L.hip], 'thigh1'); assert.equal(names[r.legs.R.hip], 'thigh2');
  console.log('ok   position-based sides');
}

// 5b) Bone arrays from three.js are NOT parent-first: shuffle a Mixamo-like list and map again
{
  const list = [['Hips', null], ['Spine', 'Hips'], ['Spine1', 'Spine'], ['Neck', 'Spine1'], ['Head', 'Neck'],
    ['LeftArm', 'Spine1'], ['LeftForeArm', 'LeftArm'], ['LeftUpLeg', 'Hips'], ['LeftLeg', 'LeftUpLeg'], ['LeftFoot', 'LeftLeg'],
    ['RightUpLeg', 'Hips'], ['RightLeg', 'RightUpLeg'], ['RightFoot', 'RightLeg']];
  const shuffled = [...list].reverse();
  const { names, parents } = sk(shuffled);
  const r = mapSkeleton(names, parents);
  assert.ok(r.ok, r.error);
  assert.equal(names[r.hips], 'Hips'); assert.equal(names[r.head], 'Head');
  assert.deepEqual(r.aimChain.map(i => names[i]), ['Spine', 'Spine1', 'Neck', 'Head']);
  console.log('ok   shuffled bone order');
}

// 6) Not a humanoid -> clear failure, not an exception
{
  const { names, parents } = sk([['a', null], ['b', 'a'], ['c', 'b']]);
  const r = mapSkeleton(names, parents);
  assert.equal(r.ok, false); console.log('ok   non-humanoid rejected:', r.error);
}
console.log('ALL joint-map tests passed');
