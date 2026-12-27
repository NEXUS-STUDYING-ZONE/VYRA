/* Round shield modelled with the Studio mesh core -> public/assets/shield.glb. Face normal +Z, centred, radius 0.3. */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { fromGeometry, toGeometry } from '../src/studio/mesh/editmesh.js';
import * as O from '../src/studio/mesh/ops.js';
globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend&&this.onloadend()})}};
const rotX=g=>{g.rotateX(Math.PI/2);return g};
/* planks face: disc, inset + slight dish */
const face=fromGeometry(rotX(new THREE.CylinderGeometry(.285,.285,.03,32,1)));
const rim=fromGeometry(new THREE.TorusGeometry(.295,.02,10,36));
const boss=fromGeometry((()=>{const g=new THREE.SphereGeometry(.085,18,10,0,Math.PI*2,0,Math.PI/2);g.rotateX(Math.PI/2);g.translate(0,0,.012);return g})());
const strapH=fromGeometry(new THREE.BoxGeometry(.56,.05,.012).translate(0,0,.02)),strapV=fromGeometry(new THREE.BoxGeometry(.05,.56,.012).translate(0,0,.021));
const bevel=(m,w)=>{O.bevelEdges(m,[...m.edges().keys()],{width:w,segments:1});};
bevel(face,.006);
const M={wood:new THREE.MeshStandardMaterial({color:0x4a3322,roughness:.8}),steel:new THREE.MeshStandardMaterial({color:0xaab0b8,metalness:.9,roughness:.33}),leather:new THREE.MeshStandardMaterial({color:0x2b1f1a,roughness:.75})};
const root=new THREE.Group();root.name='VYRA_Shield';
for(const [n,m,mat] of [['Face',face,'wood'],['Rim',rim,'steel'],['Boss',boss,'steel'],['StrapH',strapH,'leather'],['StrapV',strapV,'leather']]){const o=new THREE.Mesh(toGeometry(THREE,m),M[mat]);o.name=n;root.add(o)}
const glb=await new GLTFExporter().parseAsync(root,{binary:true});writeFileSync('public/assets/shield.glb',Buffer.from(glb));console.log('wrote shield.glb',glb.byteLength);
