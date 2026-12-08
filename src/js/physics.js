'use strict';
/* ============ 9. PHYSICS ============ */
let physics={name:'مدمجة',move(dx,dz){return this.resolve(player.x+dx,player.z+dz)},
  resolve(px,pz){
    for(let it=0;it<3;it++){
      for(const c of colliders){
        if(c.k==='cyl'){const dx=px-c.x,dz=pz-c.z,d=Math.hypot(dx,dz),m=c.r+CHAR_R;if(d<m){const n=d>1e-6?1/d:0;px=c.x+(n?dx*n:1)*m;pz=c.z+(n?dz*n:0)*m}}
        else{const co=Math.cos(c.rot),si=Math.sin(c.rot),dx=px-c.x,dz=pz-c.z,lx=dx*co-dz*si,lz=dx*si+dz*co,
          cx=clamp(lx,-c.hx,c.hx),cz=clamp(lz,-c.hz,c.hz),ox=lx-cx,oz=lz-cz,d=Math.hypot(ox,oz);
          if(d<CHAR_R){let nx,nz,push;if(d>1e-6){nx=ox/d;nz=oz/d;push=CHAR_R-d}
            else{const ex=c.hx-Math.abs(lx),ez=c.hz-Math.abs(lz);if(ex<ez){nx=Math.sign(lx)||1;nz=0;push=ex+CHAR_R}else{nx=0;nz=Math.sign(lz)||1;push=ez+CHAR_R}}
            px+=(nx*co+nz*si)*push;pz+=(-nx*si+nz*co)*push}}
      }
    }
    return [clamp(px,-W/2+CHAR_R,W/2-CHAR_R),clamp(pz,-D/2+CHAR_R,D/2-CHAR_R)];
  },step(){}};

function withTimeout(p,ms){return Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),ms))])}
async function initRapier(){
  const mod=await withTimeout(import('https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/rapier.es.js'),10000);
  const R=mod.default||mod;await withTimeout(R.init(),10000);
  const world=new R.World({x:0,y:-9.81,z:0});
  colliders.forEach(c=>{
    let d;
    if(c.k==='box'){const q={x:0,y:Math.sin(c.rot/2),z:0,w:Math.cos(c.rot/2)};
      d=R.ColliderDesc.cuboid(c.hx,c.hy,c.hz).setTranslation(c.x,c.y0+c.hy,c.z).setRotation(q)}
    else d=R.ColliderDesc.cylinder(c.h/2,c.r).setTranslation(c.x,c.h/2,c.z);
    world.createCollider(d);
  });
  const body=world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(player.x,CHAR_H/2,player.z));
  const col=world.createCollider(R.ColliderDesc.capsule(CHAR_H/2-CHAR_R,CHAR_R),body);
  const ctl=world.createCharacterController(.02);
  world.step();world.step();
  return {name:'Rapier',move(dx,dz){
      ctl.computeColliderMovement(col,{x:dx,y:0,z:dz});const m=ctl.computedMovement();
      const nx=clamp(player.x+m.x,-W/2+CHAR_R,W/2-CHAR_R),nz=clamp(player.z+m.z,-D/2+CHAR_R,D/2-CHAR_R);
      body.setNextKinematicTranslation({x:nx,y:CHAR_H/2,z:nz});return [nx,nz]},
    step(){world.step()}};
}
const physChip=$('physChip');
physChip.textContent='الفيزياء: مدمجة (تحميل Rapier…)';
initRapier().then(p=>{physics=p;physChip.textContent='الفيزياء: Rapier'})
  .catch(()=>{physChip.textContent='الفيزياء: مدمجة (احتياطي)'});

