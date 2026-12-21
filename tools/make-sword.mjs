/* Models the VYRA sword with the Studio's mesh core (src/studio/mesh) and writes public/assets/sword.glb.
   Run: node tools/make-sword.mjs   Axes: grip centred on the origin, blade along +Y, edge along X, flat faces along Z. */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { EditMesh, fromGeometry, toGeometry, validate } from '../src/studio/mesh/editmesh.js';
import * as O from '../src/studio/mesh/ops.js';

globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend&&this.onloadend()})}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result='data:application/octet-stream;base64,'+Buffer.from(r).toString('base64');this.onloadend&&this.onloadend()})}};

/* blade: lens cross-section lofted along Y, fuller-less, with a tapered point */
function blade(){
  const m=new EditMesh(),W=.034,T=.009;
  const ring=(y,s)=>[[W*s,y,0],[0,y,T*s],[-W*s,y,0],[0,y,-T*s]].map(p=>m.addVert(p));
  const R=[ring(.02,.85),ring(.1,1),ring(.62,1),ring(.8,.92)],tip=m.addVert([0,.98,0]);
  for(let r=0;r<3;r++)for(let i=0;i<4;i++)m.addFace([R[r][i],R[r][(i+1)%4],R[r+1][(i+1)%4],R[r+1][i]].reverse());
  for(let i=0;i<4;i++)m.addFace([R[3][i],R[3][(i+1)%4],tip].reverse());
  m.addFace(R[0].slice());
  O.recalcNormals(m);return m;
}
function guard(){const m=fromGeometry(new THREE.BoxGeometry(.3,.032,.06));
  O.bevelEdges(m,[...m.edges().keys()],{width:.006,segments:1});O.recalcNormals(m);return m}
const grip=()=>{const g=new THREE.CylinderGeometry(.02,.022,.2,10);g.translate(0,-.1,0);return fromGeometry(g)};
const pommel=()=>{const g=new THREE.SphereGeometry(.034,10,6);g.translate(0,-.23,0);return fromGeometry(g)};

const mats=[
  ['Steel',new THREE.MeshStandardMaterial({color:0xc4c9ce,metalness:.9,roughness:.28})],
  ['Brass',new THREE.MeshStandardMaterial({color:0xa4823a,metalness:.8,roughness:.38})],
  ['Leather',new THREE.MeshStandardMaterial({color:0x2b1f1a,metalness:.1,roughness:.75})]];
const root=new THREE.Group();root.name='VYRA_Sword';
for(const [name,mesh,mat,dy] of [['Blade',blade(),0,.13],['Guard',guard(),1,.115],['Grip',grip(),2,.115],['Pommel',pommel(),1,.115]]){
  const v=validate(mesh);console.log(name,'verts',v.verts,'faces',v.faces,'closed',v.closed);
  const o=new THREE.Mesh(toGeometry(THREE,mesh),mats[mat][1]);o.name=name;o.position.y=dy;root.add(o)}
const glb=await new GLTFExporter().parseAsync(root,{binary:true});
writeFileSync('public/assets/sword.glb',Buffer.from(glb));console.log('wrote public/assets/sword.glb',glb.byteLength,'bytes');
