'use strict';
/* footstep / landing dust (game feel) + soft contact shadow under the character */
const PUFF_N=48,PUFF_LIFE=.7,puffs=[];
for(let i=0;i<PUFF_N;i++){
  const m=new THREE.Sprite(new THREE.SpriteMaterial({map:haloTex,color:PAL.sandLight,transparent:true,opacity:0,depthWrite:false}));
  m.visible=false;scene.add(m);puffs.push({m,v:new THREE.Vector3(),life:0,size:.5,max:PUFF_LIFE})}
function emitPuff(x,z,vx,vy,vz,size,life){const p=puffs.find(q=>q.life<=0);if(!p)return;
  p.m.position.set(x,.1,z);p.v.set(vx,vy,vz);p.life=p.max=life;p.size=size;p.m.visible=true}
function spawnPuff(){const fx=Math.sin(player.yaw),fz=Math.cos(player.yaw);
  emitPuff(player.x-fx*.15+(rnd()-.5)*.3,player.z-fz*.15+(rnd()-.5)*.3,
    (rnd()-.5)*.5-fx*player.speed*.12,.45+rnd()*.35,(rnd()-.5)*.5-fz*player.speed*.12,.55+rnd()*.25,PUFF_LIFE)}
/* landing: a ring of dust thrown outward from the feet */
function spawnLanding(){const n=14;for(let i=0;i<n;i++){const a=i/n*Math.PI*2+rnd()*.3,s=1.4+rnd()*.9;
  emitPuff(player.x+Math.cos(a)*.35,player.z+Math.sin(a)*.35,Math.cos(a)*s,.25+rnd()*.3,Math.sin(a)*s,.8+rnd()*.35,.8)}}
function updatePuffs(dt){for(const p of puffs){if(p.life<=0)continue;p.life-=dt;if(p.life<=0){p.m.visible=false;continue}
  const a=p.life/p.max,k=Math.exp(-2.2*dt);p.v.x*=k;p.v.z*=k;p.m.position.addScaledVector(p.v,dt);
  p.m.scale.setScalar(p.size*(1+(1-a)*1.9));p.m.material.opacity=.34*a*a}
  updateContactShadow()}
/* blob shadow: stays under the feet, shrinks and fades while airborne; grounds the character on the sand */
const contact=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:haloTex,color:0x000000,transparent:true,opacity:.4,depthWrite:false,fog:false}));
contact.rotation.x=-Math.PI/2;contact.renderOrder=1;scene.add(contact);
function updateContactShadow(){const h=Math.min(motion.y||0,2.5),s=1.5*(1-h*.18);contact.position.set(player.x,.03+h*0,player.z);
  contact.scale.set(s,s,1);contact.material.opacity=.42*(1-h/3)}
