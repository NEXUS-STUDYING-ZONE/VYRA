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
  updateSlashes(dt);updateContactShadow()}
/* blob shadow: stays under the feet, shrinks and fades while airborne; grounds the character on the sand */
const contact=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:haloTex,color:0x000000,transparent:true,opacity:.4,depthWrite:false,fog:false}));
contact.rotation.x=-Math.PI/2;contact.renderOrder=1;scene.add(contact);
function updateContactShadow(){const h=Math.min(motion.y||0,2.5),s=1.5*(1-h*.18);contact.position.set(player.x,.03+h*0,player.z);
  contact.scale.set(s,s,1);contact.material.opacity=.42*(1-h/3)}

/* melee slash arc (placeholder feedback until the combat animations exist) */
const slashTex=(function(){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  const gr=g.createLinearGradient(10,100,118,28);gr.addColorStop(0,'rgba(255,240,210,0)');gr.addColorStop(.6,'rgba(255,240,210,.9)');gr.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=gr;g.beginPath();g.moveTo(8,104);g.quadraticCurveTo(64,18,122,34);g.quadraticCurveTo(66,52,8,104);g.fill();return new THREE.CanvasTexture(c)})();
const slashes=[0,1].map(()=>{const m=new THREE.Sprite(new THREE.SpriteMaterial({map:slashTex,transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending,fog:false}));m.visible=false;scene.add(m);return {m,t:0,dur:.22}});
let slashI=0;
function slashFx(heavy){const s=slashes[slashI++%2],fx=Math.sin(player.yaw),fz=Math.cos(player.yaw);
  s.m.position.set(player.x+fx*1.1,1.15,player.z+fz*1.1);s.m.scale.setScalar(heavy?2.6:2);s.m.material.rotation=heavy?-1.2:(slashI%2?-.5:.5);s.t=s.dur=heavy?.3:.2;s.m.visible=true}
function updateSlashes(dt){for(const s of slashes){if(s.t<=0)continue;s.t-=dt;if(s.t<=0){s.m.visible=false;continue}s.m.material.opacity=Math.min(1,s.t/s.dur*1.6)}}
