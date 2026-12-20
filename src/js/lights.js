'use strict';
/* ============ 5. LIGHTS ============ */
/* Light units: three r155+ uses physically based units. The original scene was authored with the legacy mode, which multiplied
   every light by PI, so sun / sky keep their look with *PI. Point lights use inverse-square candela now: PL_K converts the old values. */
const PL_K=20;
/* Light colours were authored as raw RGB radiance, so they are read as LINEAR values (setHex with LinearSRGBColorSpace). Surface colours and
   textures go through the normal sRGB->linear conversion. */
const lightColor=(hex,l)=>(l.color.setHex(hex,THREE.LinearSRGBColorSpace),l);
const hemi=lightColor(0x7f9cc4,new THREE.HemisphereLight(0,0,.5*Math.PI));hemi.groundColor.setHex(0x2a1d12,THREE.LinearSRGBColorSpace);scene.add(hemi);
const sun = lightColor(0xfff0d6,new THREE.DirectionalLight(0,2.4*Math.PI));
const SUN_OFF = new THREE.Vector3(-20,20,13);
sun.castShadow=true; sun.shadow.mapSize.set(gfx.profile.shadowMap,gfx.profile.shadowMap);
{const e=gfx.profile.shadowExtent;Object.assign(sun.shadow.camera,{left:-e,right:e,top:e,bottom:-e,near:1,far:90})}
sun.shadow.bias=-.0005; sun.shadow.normalBias=.04;
scene.add(sun,sun.target);
/* light sources the pool of real point lights hops between (the nearest four to the player) */
const lightSrc=[],torches=[],poolLights=[];
function addTorch(x,y,z,rot){
  const g=new THREE.Group();g.position.set(x,y,z);g.rotation.y=rot;
  const stem=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,.34),darkMetal);stem.position.set(0,-.1,-.15);g.add(stem);
  const cup=new THREE.Mesh(new THREE.CylinderGeometry(.2,.1,.3,10),darkMetal);cup.position.set(0,0,0);g.add(cup);
  const f1=new THREE.Mesh(new THREE.ConeGeometry(.17,.62,8),new THREE.MeshBasicMaterial({color:0xff8a2a}));f1.position.y=.4;g.add(f1);
  const f2=new THREE.Mesh(new THREE.ConeGeometry(.09,.4,6),new THREE.MeshBasicMaterial({color:0xffe090}));f2.position.y=.32;g.add(f2);
  const h=addHalo(g,0,.45,0,3.2,0xff8a3a,.6);arena.add(g);
  const p=new THREE.Vector3(x,y+.5,z);
  const t={f1,f2,h,ph:rnd()*9};torches.push(t);lightSrc.push({p,k:2.4,t});
}


