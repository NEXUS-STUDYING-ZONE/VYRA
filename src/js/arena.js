'use strict';
/* ============ 6. ARENA ============ */
const arena = new THREE.Group(); scene.add(arena);
const lockTargets = [];   // things the camera can lock onto (training dummies)
const colliders = [];   // shared data for both physics back-ends

const floor = new THREE.Mesh(new THREE.PlaneGeometry(W,D),sandMat);
floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; arena.add(floor);
const outer = new THREE.Mesh(new THREE.PlaneGeometry(400,400),new THREE.MeshStandardMaterial({color:PAL.sandDark,roughness:1}));
outer.rotation.x=-Math.PI/2; outer.position.y=-.05; arena.add(outer);

/* walls */
function addWall(cx,cz,sx,sz){
  const geo=boxUV(new THREE.BoxGeometry(sx,WALL_H,sz),sx,WALL_H,sz,4);
  const m=new THREE.Mesh(geo,stoneMat); m.position.set(cx,WALL_H/2,cz); m.receiveShadow=true; arena.add(m);
  colliders.push({k:'box',x:cx,z:cz,hx:sx/2,hz:sz/2,hy:WALL_H/2,y0:0,rot:0});
}
addWall(0,-D/2-WALL_T/2,W+2*WALL_T,WALL_T); addWall(0,D/2+WALL_T/2,W+2*WALL_T,WALL_T);
addWall(-W/2-WALL_T/2,0,WALL_T,D); addWall(W/2+WALL_T/2,0,WALL_T,D);
/* element emblems + banners */
function emblemTex(k){return canvasTex(512,512,(g,w,h)=>{
  g.fillStyle='#3a342b';g.beginPath();g.arc(256,256,248,0,7);g.fill();
  g.strokeStyle='#c9a24b';g.lineWidth=14;g.beginPath();g.arc(256,256,232,0,7);g.stroke();
  g.lineWidth=4;g.beginPath();g.arc(256,256,200,0,7);g.stroke();
  drawSymbol(g,k,256,256,130,EL[k]);
})}
function bannerTex(k){return canvasTex(256,640,(g,w,h)=>{
  g.clearRect(0,0,w,h);
  g.beginPath();g.moveTo(8,0);g.lineTo(w-8,0);g.lineTo(w-8,h-70);g.lineTo(w/2,h);g.lineTo(8,h-70);g.closePath();
  const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#2a2622');gr.addColorStop(1,'#14110e');g.fillStyle=gr;g.fill();
  g.strokeStyle='#c9a24b';g.lineWidth=10;g.stroke();
  g.fillStyle=EL[k];g.globalAlpha=.9;g.fillRect(8,14,w-16,10);g.globalAlpha=1;
  drawSymbol(g,k,w/2,250,84,EL[k]);
})}
const emblemTexs={},bannerTexs={};ELKEYS.forEach(k=>{emblemTexs[k]=emblemTex(k);bannerTexs[k]=bannerTex(k)});
const banners=[];
const decor={n:[],s:[],e:[],w:[]};
function placeOnWall(wall,pos,k,kind){
  pos*=(wall==='n'||wall==='s')?SX:SZ;decor[wall].push(pos);
  const g=new THREE.Group(), faces={n:[pos,-D/2+.06,0],s:[pos,D/2-.06,Math.PI],e:[W/2-.06,pos,-Math.PI/2],w:[-W/2+.06,pos,Math.PI/2]}[wall];
    g.position.set(faces[0],0,faces[1]); g.rotation.y=faces[2];
  if(kind==='emblem'){
    const m=new THREE.Mesh(new THREE.CircleGeometry(4.2,40),new THREE.MeshStandardMaterial({map:emblemTexs[k],roughness:.7,transparent:true}));
    m.position.y=WALL_H*.55; g.add(m);
  }else{
    const m=new THREE.Mesh(new THREE.PlaneGeometry(3,7.5),new THREE.MeshStandardMaterial({map:bannerTexs[k],roughness:.9,alphaTest:.5,side:THREE.DoubleSide}));
    m.position.y=WALL_H-2.6-3.75; g.add(m);
    const bar=new THREE.Mesh(new THREE.BoxGeometry(3.5,.22,.22),new THREE.MeshStandardMaterial({color:0xc9a24b,metalness:.6,roughness:.4}));
    bar.position.set(0,WALL_H-2.55,.08); g.add(bar); banners.push({g,ph:rnd()*6});
  }
  arena.add(g);
}
placeOnWall('n',0,'fire','emblem');   [[-20,'water'],[-12,'earth'],[11,'air'],[19,'fire']].forEach(b=>placeOnWall('n',b[0],b[1],'b'));
placeOnWall('s',2,'water','emblem');  [[-24,'fire'],[-15,'air'],[12,'earth'],[21,'water']].forEach(b=>placeOnWall('s',b[0],b[1],'b'));
placeOnWall('e',0,'earth','emblem');  [[-12,'fire'],[10,'air'],[15,'water']].forEach(b=>placeOnWall('e',b[0],b[1],'b'));
placeOnWall('w',-1,'air','emblem');   [[-13,'earth'],[9,'water'],[14,'fire']].forEach(b=>placeOnWall('w',b[0],b[1],'b'));

/* braziers in corners */
const flames=[];
[[-W/2+2,-D/2+2],[W/2-2,-D/2+2],[-W/2+2,D/2-2],[W/2-2,D/2-2]].forEach((p,i)=>{
  const g=new THREE.Group();g.position.set(p[0],0,p[1]);
  const base=new THREE.Mesh(boxUV(new THREE.BoxGeometry(1.2,1.1,1.2),1.2,1.1,1.2,2.5),stoneMat);base.position.y=.55;g.add(base);
  const bowl=new THREE.Mesh(new THREE.CylinderGeometry(.75,.45,.5,14),darkMetal);bowl.position.y=1.35;g.add(bowl);
  const fl=new THREE.Mesh(new THREE.ConeGeometry(.5,1.4,10),new THREE.MeshBasicMaterial({color:0xff9a3a}));fl.position.y=2.2;g.add(fl);
  const fl2=new THREE.Mesh(new THREE.ConeGeometry(.28,.9,8),new THREE.MeshBasicMaterial({color:0xffe08a}));fl2.position.y=2.0;g.add(fl2);
  base.castShadow=bowl.castShadow=true; arena.add(g); flames.push([fl,fl2,i]);
  colliders.push({k:'box',x:p[0],z:p[1],hx:.6,hz:.6,hy:.55,y0:0,rot:0});
  const bh=addHalo(g,0,2.3,0,5,0xff8a3a,.7);torches.push({f1:fl,f2:fl2,h:bh,ph:rnd()*9});lightSrc.push({p:new THREE.Vector3(p[0],2.4,p[1]),k:2.8});
});

/* obstacles */
function addStone(x,z,sx,sy,sz,rot=0){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;
  const m=new THREE.Mesh(boxUV(new THREE.BoxGeometry(sx,sy,sz),sx,sy,sz,2),slabMats[(rnd()*slabMats.length)|0]);m.position.y=sy/2;g.add(m);
  const cap=new THREE.Mesh(new THREE.BoxGeometry(sx+.14,.14,sz+.14),stoneCapMat);cap.position.y=sy+.07;g.add(cap);
  g.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});arena.add(g);
  colliders.push({k:'box',x,z,hx:sx/2+.02,hz:sz/2+.02,hy:sy/2+.07,y0:0,rot});
}
function addCrate(x,z,s,rot=0,y=0){
  const m=new THREE.Mesh(new THREE.BoxGeometry(s,s,s),crateMats[(rnd()*crateMats.length)|0]);m.position.set(x,y+s/2,z);m.rotation.y=rot;m.castShadow=m.receiveShadow=true;arena.add(m);
  colliders.push({k:'box',x,z,hx:s/2,hz:s/2,hy:s/2,y0:y,rot});
}
const barrelGeo=(function(){const r=.55,h=1.1,pts=[[.8,0],[.93,.1],[1.02,.3],[1.06,.5],[1.02,.7],[.93,.9],[.8,1]].map(p=>new THREE.Vector2(p[0]*r,p[1]*h));return new THREE.LatheGeometry(pts,16)})();
function addBarrel(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);
  const m=new THREE.Mesh(barrelGeo,barrelMat);g.add(m);
  const lid=new THREE.Mesh(new THREE.CircleGeometry(.45,16),lidMat);lid.rotation.x=-Math.PI/2;lid.position.y=1.1;g.add(lid);
  g.rotation.y=rnd()*6;g.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});arena.add(g);
  colliders.push({k:'cyl',x,z,r:.55,h:1.1});
}
function addRock(x,z,r,tint=0){
  const geo=new THREE.IcosahedronGeometry(r,2),p=geo.attributes.position,ox=rnd()*10,oz=rnd()*10;
  const nz=(px,py,pz)=>Math.sin(px*3.1+Math.sin(py*2.3+ox))*Math.cos(pz*2.7+Math.sin(px*1.9+oz))*.5+Math.sin(px*7.3+py*5.1)*Math.cos(pz*6.1+ox)*.25;
  for(let i=0;i<p.count;i++){const px=p.getX(i)/r,py=p.getY(i)/r,pz=p.getZ(i)/r,k=1+nz(px*1.3,py*1.3,pz*1.3)*.3;p.setXYZ(i,px*r*k,py*r*k*.8,pz*r*k)}
  geo.computeVertexNormals();
  const mat=new THREE.MeshStandardMaterial({map:rockT.map,bumpMap:rockT.bump,bumpScale:2,color:new THREE.Color().setHSL(.09,.1,.62+rnd()*.3+tint),roughness:.95,flatShading:true});
  const m=new THREE.Mesh(geo,mat);
  m.position.set(x,r*.5,z);m.rotation.y=rnd()*6;m.castShadow=m.receiveShadow=true;arena.add(m);
  colliders.push({k:'cyl',x,z,r:r*.85,h:r});
}
function addPillar(x,z,h){
  const g=new THREE.Group();g.position.set(x,0,z);
  const sh=new THREE.Mesh(new THREE.CylinderGeometry(.8,.9,h,10),stoneMat);sh.position.y=h/2;g.add(sh);
  const b=new THREE.Mesh(new THREE.BoxGeometry(2.1,.4,2.1),stoneCapMat);b.position.y=.2;g.add(b);
  const t=new THREE.Mesh(new THREE.BoxGeometry(1.9,.4,1.9),stoneCapMat);t.position.y=h+.2;g.add(t);
  g.traverse(o=>{if(o.isMesh)o.castShadow=o.receiveShadow=true});arena.add(g);
  colliders.push({k:'cyl',x,z,r:1,h:h+.4});
}
const sc=fn=>(x,z,...r)=>fn(x*SX,z*SZ,...r);
const sStone=sc(addStone),sCrate=sc(addCrate),sBarrel=sc(addBarrel),sRock=sc(addRock),sPillar=sc(addPillar);
/* asymmetric layout; the central 10 m circle stays open */
[[-18,-10,4,3,2,.2],[-22,-3,2,1.5,5,0],[-12,8,3,2,3,-.4],[16,-12,5,2.5,2,.1],[22,-4,2,4,2,.5],
 [13,10,3.5,1.6,2,.7],[24,12,2,2.2,6,0],[-25,12,5,2,2,.3],[3,-15,6,1.4,1.6,-.1],[-6,-6.5,2,1.2,2,.9]].forEach(s=>sStone(...s));
[[-9,-13,1.4,0],[-8.9,-13.05,1.2,.4,1.4],[10,-6.5,1.4,.2],[11.6,-5.9,1.4,.6],[10.9,-6.2,1.2,1.1,1.4],[-27,-15,1.6,.3],
 [27,-16,1.4,0],[8,14,1.4,.5],[-15,16,1.4,.6],[-3,10.5,1.2,.15],[-20,-15,1.3,.8]].forEach(c=>sCrate(...c));
[[-20,16],[-19,17.2],[-18.4,15.8],[18,16],[26,0],[26.8,1.1],[-27,4],[6,-17],[-3,-18],[17.2,-1]].forEach(b=>sBarrel(...b));
[[-14,-16,1.6],[-16,-14,1,.05],[19,-17,2],[28,-9,1.4],[-28,-8,1.8],[-5,16,1.2],[14,-1,1.5,.04],[-20,7,1.3],[20,6.5,1],[9,-10,.8],[-11,-3,.9,.03]].forEach(r=>sRock(...r));
sPillar(-24,-17,4.2); sPillar(25,16,4.6); sPillar(8,-9.6,2.2);
/* extra cover for the larger floor, in final metres */
[[-16,15,3.5,2,2.4,.5],[17,-16,4,1.8,2.2,-.3],[-30,-4,1.8,3.4,2,.1],[31,7,1.8,3,2.6,0],[-9,-21,4,1.6,1.8,.15],[13,22,5,1.5,2,-.2],
 [-38,10,3,2,2.6,.6],[38,-12,3,2,2.2,-.5],[-21,3,2.4,1.2,1.6,.9],[24,0,2.4,1.2,1.6,.2],[-4,24,6,1.4,1.8,0],[6,-26,4.5,1.6,2.4,.3]].forEach(s=>addStone(...s));
[[-26,19,1.4,.2],[-26,20.5,1.2,.5],[-25.9,19.3,1.2,.9,1.4],[27,-22,1.5,.1],[28.6,-21.4,1.4,.7],[-14,-26,1.3,.4],[20,26,1.4,.3],[-36,-18,1.5,0],[36,22,1.4,.5],[2,18,1.2,.2]].forEach(c=>addCrate(...c));
[[-30,-24],[-31.1,-23],[33,-6],[33.9,-5.1],[-12,24],[14,-23],[22,10],[-20,-14],[-38,22],[40,16],[-40,-4],[0,-28]].forEach(b=>addBarrel(...b));
[[-8,17,1.5],[16,16,1.8],[-32,4,1.6],[22,-8,1.2],[-26,-12,2],[30,-20,1.5],[-18,26,1.4],[10,-14,1,.04],[40,0,1.8],[-40,16,1.5]].forEach(r=>addRock(...r));
/* six full-height columns carry the roof beams */
[[-34,-20],[-33,19],[35,-21],[34,20],[-4,-27],[10,27]].forEach(p=>{
  const g=new THREE.Group();g.position.set(p[0],0,p[1]);
  const sh=new THREE.Mesh(new THREE.CylinderGeometry(1.0,1.15,WALL_H,18),colMat);sh.position.y=WALL_H/2;g.add(sh);
  const bs=new THREE.Mesh(new THREE.BoxGeometry(2.8,.7,2.8),stoneCapMat);bs.position.y=.35;g.add(bs);
  const cp=new THREE.Mesh(new THREE.BoxGeometry(2.6,.8,2.6),stoneCapMat);cp.position.y=WALL_H-.4;g.add(cp);
  g.traverse(o=>{if(o.isMesh)o.receiveShadow=true});sh.castShadow=bs.castShadow=true;arena.add(g);
  colliders.push({k:'cyl',x:p[0],z:p[1],r:1.4,h:WALL_H});
});

/* ---- environment floor: plinth, dummies, racks, crystals, pebbles, drifts ---- */
const crystals=[];
(function(){
  const trim=new THREE.MeshStandardMaterial({color:PAL.stoneDark,roughness:.95});
  [[0,-D/2+.35,W,.7],[0,D/2-.35,W,.7],[-W/2+.35,0,.7,D],[W/2-.35,0,.7,D]].forEach(p=>{
    const m=new THREE.Mesh(boxUV(new THREE.BoxGeometry(p[2],.55,p[3]),p[2],.55,p[3],2.5),trim);
    m.position.set(p[0],.275,p[1]);m.castShadow=m.receiveShadow=true;arena.add(m);
    colliders.push({k:'box',x:p[0],z:p[1],hx:p[2]/2,hz:p[3]/2,hy:.275,y0:0,rot:0});
  });
  const wood=new THREE.MeshStandardMaterial({color:PAL.wood,roughness:.9}),straw=new THREE.MeshStandardMaterial({color:PAL.straw,roughness:1}),
        cloth=new THREE.MeshStandardMaterial({color:PAL.cloth,roughness:.9}),steel=new THREE.MeshStandardMaterial({color:0x9aa0a6,roughness:.4,metalness:.7});
  const mk=(g,geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;g.add(m);return m};
  function dummy(x,z,rot){
    const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;
    mk(g,new THREE.CylinderGeometry(.38,.42,.14,14),stoneMat,0,.07,0);
    mk(g,new THREE.CylinderGeometry(.07,.08,1.75,8),wood,0,.95,0);
    mk(g,new THREE.CylinderGeometry(.24,.28,.75,12),straw,0,1.25,0);
    mk(g,new THREE.BoxGeometry(1,.08,.08),wood,0,1.5,0);
    mk(g,new THREE.TorusGeometry(.26,.03,6,16),cloth,0,1.05,0).rotation.x=Math.PI/2;
    mk(g,new THREE.SphereGeometry(.17,12,10),straw,0,1.86,0);
    mk(g,new THREE.TorusGeometry(.17,.02,6,14),cloth,0,1.9,0).rotation.x=Math.PI/2;
    arena.add(g);colliders.push({k:'cyl',x,z,r:.42,h:2});lockTargets.push({x,z,y:1.3});
  }
  function rack(x,z,rot){
    const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rot;
    [-.6,.6].forEach(px=>{mk(g,new THREE.BoxGeometry(.08,1.4,.08),wood,px,.7,0);mk(g,new THREE.BoxGeometry(.08,.06,.5),wood,px,.03,0)});
    [.45,1.0].forEach(py=>mk(g,new THREE.BoxGeometry(1.3,.06,.08),wood,0,py,0));
    [-.4,-.15,.1,.35].forEach((px,i)=>{const s=mk(g,new THREE.CylinderGeometry(.028,.028,1.6,8),i%2?wood:new THREE.MeshStandardMaterial({color:PAL.leather,roughness:.8}),px,.8,.06);s.rotation.z=.06*(i-1.5)})
    mk(g,new THREE.BoxGeometry(.05,1,.015),steel,.55,.62,.08).rotation.z=-.1;
    arena.add(g);colliders.push({k:'box',x,z,hx:.7,hz:.28,hy:.7,y0:0,rot});
  }
  dummy(-17,-1.5,.2);dummy(-17.6,3.2,-.1);dummy(-17.3,7.8,.3);dummy(22,5.5,2.6);dummy(23,-3,2.9);
  rack(-6,-D/2+1.1,0);rack(W/2-1.1,-5,-Math.PI/2);rack(-W/2+1.1,12,Math.PI/2);
  ELKEYS.forEach((k,i)=>{
    const a=[.6,2.2,3.5,5.3][i],r=[9.6,10.4,9.2,10][i],x=Math.cos(a)*r*1.3,z=Math.sin(a)*r*1.3,g=new THREE.Group();g.position.set(x,0,z);
    mk(g,new THREE.CylinderGeometry(.55,.7,.7,8),stoneMat,0,.35,0);mk(g,new THREE.CylinderGeometry(.62,.62,.1,8),new THREE.MeshStandardMaterial({color:PAL.stoneCap,roughness:.9}),0,.75,0);
    const c=new THREE.Mesh(new THREE.OctahedronGeometry(.4),new THREE.MeshStandardMaterial({color:EL[k],emissive:EL[k],emissiveIntensity:.8,roughness:.25,metalness:.1,flatShading:true}));
    c.scale.set(.8,1.6,.8);c.position.y=1.7;c.castShadow=true;g.add(c);arena.add(g);crystals.push(c);
    colliders.push({k:'cyl',x,z,r:.65,h:1.2});
  });
  const peb=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({color:new THREE.Color(PAL.stone).lerp(new THREE.Color(PAL.sandLight),.45).multiplyScalar(.82),roughness:1,flatShading:true}),190),mt=new THREE.Matrix4(),q=new THREE.Quaternion(),e=new THREE.Euler();
  for(let i=0;i<190;i++){const r=.04+rnd()*.08;e.set(rnd()*6,rnd()*6,rnd()*6);q.setFromEuler(e);
    mt.compose(new THREE.Vector3((rnd()-.5)*(W-3),r*.3,(rnd()-.5)*(D-3)),q,new THREE.Vector3(r,r*.7,r));peb.setMatrixAt(i,mt)}
  peb.receiveShadow=true;arena.add(peb);
  const dm=new THREE.MeshStandardMaterial({color:PAL.sandLight,roughness:1});
  for(let i=0;i<24;i++){const side=i%4,t=(rnd()-.5)*.8,o=.9+rnd()*.7;let x,z;
    if(side===0){x=t*W;z=-D/2+o}else if(side===1){x=t*W;z=D/2-o}else if(side===2){x=-W/2+o;z=t*D}else{x=W/2-o;z=t*D}
    const m=new THREE.Mesh(new THREE.SphereGeometry(1,14,8),dm);m.scale.set(1.6+rnd()*1.4,.2+rnd()*.18,.7+rnd()*.5);m.position.set(x,0,z);m.rotation.y=side<2?0:Math.PI/2;m.receiveShadow=true;arena.add(m)}
})();


