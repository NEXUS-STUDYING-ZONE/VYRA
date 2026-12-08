'use strict';
/* ============ 5. LIGHTS ============ */
scene.add(new THREE.HemisphereLight(0x6f86a8,0x2a1d12,.46));
const sun = new THREE.DirectionalLight(0xffd9a0,2.4);
const SUN_OFF = new THREE.Vector3(-20,20,13);
sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-26,right:26,top:26,bottom:-26,near:1,far:90});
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


