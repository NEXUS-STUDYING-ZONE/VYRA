import * as THREE from 'three/webgpu';

/* Non-mesh scene objects. Light units follow three r155+ (physically based): directional in lux-like units, point/spot in candela. */
export const LIGHT_TYPES = [
  { id: 'directional', label: 'Directional Light' },
  { id: 'point',       label: 'Point Light' },
  { id: 'spot',        label: 'Spot Light' },
  { id: 'hemisphere',  label: 'Hemisphere Light' },
];

export function createLight(type) {
  let l;
  switch (type) {
    case 'directional': l = new THREE.DirectionalLight(0xffffff, 3); l.position.set(4, 6, 3); l.name = 'Directional Light'; break;
    case 'point':       l = new THREE.PointLight(0xffffff, 60, 0, 2); l.position.set(0, 3, 0); l.name = 'Point Light'; break;
    case 'spot':        l = new THREE.SpotLight(0xffffff, 120, 0, Math.PI / 6, 0.3, 2); l.position.set(0, 4, 2); l.name = 'Spot Light'; break;
    case 'hemisphere':  l = new THREE.HemisphereLight(0xbfd8f0, 0x6b4e2c, 1); l.position.set(0, 4, 0); l.name = 'Hemisphere Light'; break;
    default: throw new Error(`Unknown light type: ${type}`);
  }
  l.userData.lightType = type;
  if (type === 'directional' || type === 'spot') {
    l.castShadow = true;
    // Direction = light -> target. The target is a hidden child 1 m along local -Z, so ROTATING the light aims it,
    // and the aim survives save / load / duplicate / export.
    l.add(l.target);
    l.target.position.set(0, 0, -1);
    l.target.name = 'Target';
    l.target.userData.internal = true;
    const m = new THREE.Matrix4().lookAt(l.position, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    l.quaternion.setFromRotationMatrix(m);
  }
  l.updateMatrix();
  return l;
}

export function createCamera() {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
  c.name = 'Camera';
  c.position.set(6, 4, 8);
  c.lookAt(0, 1, 0);
  c.updateMatrix();
  return c;
}

export function createEmpty() {
  const o = new THREE.Object3D();
  o.name = 'Empty';
  o.userData.empty = true;
  return o;
}
export function createGroup() {
  const g = new THREE.Group();
  g.name = 'Group';
  g.userData.group = true;
  return g;
}
export function createCollection() {
  const g = new THREE.Group();
  g.name = 'Collection';
  g.userData.collection = true;
  return g;
}

export const kindOf = o =>
  o.userData.collection ? 'collection' : o.isLight ? 'light' : o.isCamera ? 'camera' : o.isSkinnedMesh ? 'skinned' : o.isMesh ? 'mesh'
    : o.userData.empty ? 'empty' : o.isBone ? 'bone' : o.children?.length ? 'group' : 'object';

/** scene templates for File > New */
export const TEMPLATES = {
  empty: { label: 'Empty Scene', build: () => [] },
  modeling: {
    label: 'Basic Modeling Scene',
    build(create) {
      const ground = create('plane'); ground.name = 'Ground'; ground.scale.set(12, 1, 12); ground.material.color.set(0x4a4f59); ground.material.roughness = 0.9;
      const cube = create('cube'); cube.position.set(0, 0.5, 0);
      return [ground, cube, createLight('directional')];
    },
  },
  lighting: {
    label: 'Lighting Preview Scene',
    build(create) {
      const ground = create('plane'); ground.name = 'Ground'; ground.scale.set(14, 1, 14); ground.material.color.set(0x5a5f69); ground.material.roughness = 0.85;
      const sphere = create('uvsphere'); sphere.position.set(-1.6, 0.5, 0); sphere.material.color.set(0xc9a24b); sphere.material.metalness = 1; sphere.material.roughness = 0.25;
      const cube = create('cube'); cube.position.set(0, 0.5, 0); cube.material.color.set(0xa8322a); cube.material.roughness = 0.6;
      const torus = create('torus'); torus.position.set(1.8, 0.65, 0); torus.material.color.set(0x3b8ed0); torus.material.roughness = 0.35;
      const sun = createLight('directional'); sun.intensity = 2.6;
      const fill = createLight('point'); fill.position.set(-3, 2.5, 3); fill.intensity = 40; fill.name = 'Fill Light';
      return [ground, sphere, cube, torus, sun, fill];
    },
  },
};
