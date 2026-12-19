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
const JOLT_URL='https://cdn.jsdelivr.net/npm/jolt-physics@1.1.2/dist/jolt-physics.wasm-compat.js';
async function initJolt(){
  const mod=await withTimeout(import(JOLT_URL),20000);
  const J=await withTimeout(mod.default(),20000);
  /* two layers: 0 = static world, 1 = moving (the player) */
  const st=new J.JoltSettings();
  const pair=new J.ObjectLayerPairFilterTable(2);pair.EnableCollision(0,1);pair.EnableCollision(1,1);
  const bpi=new J.BroadPhaseLayerInterfaceTable(2,2);
  bpi.MapObjectToBroadPhaseLayer(0,new J.BroadPhaseLayer(0));bpi.MapObjectToBroadPhaseLayer(1,new J.BroadPhaseLayer(1));
  st.mObjectLayerPairFilter=pair;st.mBroadPhaseLayerInterface=bpi;
  st.mObjectVsBroadPhaseLayerFilter=new J.ObjectVsBroadPhaseLayerFilterTable(bpi,2,pair,2);
  const jolt=new J.JoltInterface(st),ps=jolt.GetPhysicsSystem(),bi=ps.GetBodyInterface();
  const addStatic=(shape,x,y,z,rot)=>{
    const b=bi.CreateBody(new J.BodyCreationSettings(shape,new J.RVec3(x,y,z),new J.Quat(0,Math.sin(rot/2),0,Math.cos(rot/2)),J.EMotionType_Static,0));
    bi.AddBody(b.GetID(),J.EActivation_DontActivate)};
  addStatic(new J.BoxShape(new J.Vec3(W,.5,D),.02),0,-.5,0,0);                          /* floor */
  colliders.forEach(c=>{
    if(c.k==='box')addStatic(new J.BoxShape(new J.Vec3(c.hx,c.hy,c.hz),.02),c.x,c.y0+c.hy,c.z,c.rot);
    else addStatic(new J.CylinderShape(c.h/2,c.r,.02),c.x,c.h/2,c.z,0);
  });
  const cs=new J.CharacterVirtualSettings();
  cs.mMass=70;cs.mMaxSlopeAngle=.9;cs.mUp=new J.Vec3(0,1,0);
  cs.mShape=new J.CapsuleShape(CHAR_H/2-CHAR_R,CHAR_R);cs.mSupportingVolume=new J.Plane(new J.Vec3(0,1,0),-CHAR_R);
  const ch=new J.CharacterVirtual(cs,new J.RVec3(player.x,CHAR_H/2+.03,player.z),J.Quat.prototype.sIdentity(),ps);
  const bpf=new J.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(),1),
        lf=new J.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(),1),bf=new J.BodyFilter(),sf=new J.ShapeFilter(),
        grav=new J.Vec3(0,-9.81,0),vel=new J.Vec3(0,0,0);
  let last=performance.now();
  return {name:'Jolt',move(dx,dz){
      const now=performance.now(),dt=clamp((now-last)/1000,.004,.05);last=now;
      const q=ch.GetPosition();
      if(Math.hypot(q.GetX()-player.x,q.GetZ()-player.z)>.3)ch.SetPosition(new J.RVec3(player.x,CHAR_H/2+.03,player.z));   /* teleport / camera reset */
      vel.Set(dx/dt,0,dz/dt);ch.SetLinearVelocity(vel);
      ch.Update(dt,grav,bpf,lf,bf,sf,jolt.GetTempAllocator());
      const p=ch.GetPosition();
      return [clamp(p.GetX(),-W/2+CHAR_R,W/2-CHAR_R),clamp(p.GetZ(),-D/2+CHAR_R,D/2-CHAR_R)]},
    step(){jolt.Step(1/60,1)}};
}
const physChip=$('physChip');
physChip.textContent='الفيزياء: مدمجة (تحميل Jolt…)';
initJolt().then(p=>{physics=p;physChip.textContent='الفيزياء: Jolt'})
  .catch(()=>{physChip.textContent='الفيزياء: مدمجة (احتياطي)'});
