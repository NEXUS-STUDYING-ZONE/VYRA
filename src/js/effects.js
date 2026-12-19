'use strict';
/* footstep dust (game feel) */
const puffs=[],puffGeo=new THREE.SphereGeometry(.1,8,6);
for(let i=0;i<36;i++){const m=new THREE.Mesh(puffGeo,new THREE.MeshBasicMaterial({color:PAL.sandLight,transparent:true,opacity:0,depthWrite:false}));m.visible=false;scene.add(m);puffs.push({m,v:new THREE.Vector3(),life:0})}
function spawnPuff(){const p=puffs.find(q=>q.life<=0);if(!p)return;const fx=Math.sin(player.yaw),fz=Math.cos(player.yaw);
  p.m.position.set(player.x-fx*.15+(rnd()-.5)*.3,.08,player.z-fz*.15+(rnd()-.5)*.3);
  p.v.set((rnd()-.5)*.5-fx*player.speed*.12,.5+rnd()*.4,(rnd()-.5)*.5-fz*player.speed*.12);p.life=.55;p.m.visible=true}
function updatePuffs(dt){for(const p of puffs){if(p.life<=0)continue;p.life-=dt;if(p.life<=0){p.m.visible=false;continue}
  p.m.position.addScaledVector(p.v,dt);const a=p.life/.55;p.m.scale.setScalar(1+(1-a)*1.8);p.m.material.opacity=.4*a}}

