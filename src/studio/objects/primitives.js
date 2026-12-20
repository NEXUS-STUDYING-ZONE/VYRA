import * as THREE from 'three/webgpu';

/* Primitive catalogue (Y-up, metres). Flat shapes lie on the ground plane. */
export const PRIMITIVES = [
  { id: 'cube',      label: 'Cube',       geo: () => new THREE.BoxGeometry(1, 1, 1) },
  { id: 'uvsphere',  label: 'UV Sphere',  geo: () => new THREE.SphereGeometry(0.5, 32, 16) },
  { id: 'icosphere', label: 'Icosphere',  geo: () => new THREE.IcosahedronGeometry(0.5, 2) },
  { id: 'cylinder',  label: 'Cylinder',   geo: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 32) },
  { id: 'cone',      label: 'Cone',       geo: () => new THREE.ConeGeometry(0.5, 1, 32) },
  { id: 'plane',     label: 'Plane',      geo: () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), double: true },
  { id: 'circle',    label: 'Circle',     geo: () => new THREE.CircleGeometry(0.5, 32).rotateX(-Math.PI / 2), double: true },
  { id: 'torus',     label: 'Torus',      geo: () => new THREE.TorusGeometry(0.5, 0.15, 16, 48).rotateX(Math.PI / 2) },
  { id: 'capsule',   label: 'Capsule',    geo: () => new THREE.CapsuleGeometry(0.3, 0.6, 8, 16) },
];

export function defaultMaterial() {
  return new THREE.MeshStandardMaterial({ name: 'Material', color: 0x9aa0aa, roughness: 0.55, metalness: 0 });
}

/** a new mesh object sitting on the ground (bottom of its bounding box at y = 0) */
export function createPrimitive(id) {
  const def = PRIMITIVES.find(p => p.id === id);
  if (!def) throw new Error(`Unknown primitive: ${id}`);
  const geometry = def.geo();
  const material = defaultMaterial();
  if (def.double) material.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = def.label;
  mesh.userData.primitive = id;
  geometry.computeBoundingBox();
  mesh.position.y = Math.max(-geometry.boundingBox.min.y, 0.001);
  mesh.updateMatrix();
  return mesh;
}
