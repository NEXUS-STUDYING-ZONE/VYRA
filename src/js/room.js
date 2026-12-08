'use strict';
/* ============ 6b. THE ROOM: pilasters, cornice, roof ============ */
(function(){
  const dark=new THREE.MeshStandardMaterial({color:PAL.stoneDark,roughness:.95});
  const timber=new THREE.MeshStandardMaterial({color:0x3e2a18,roughness:.9});
  const metal=darkMetal;
  /* pilasters along every wall, skipping banner and emblem positions */
  const wallDef={n:{horiz:true,z:-D/2,sg:1,len:W},s:{horiz:true,z:D/2,sg:-1,len:W},w:{horiz:false,x:-W/2,sg:1,len:D},e:{horiz:false,x:W/2,sg:-1,len:D}};
  Object.keys(wallDef).forEach(k=>{const d=wallDef[k];
    for(let p=-d.len/2+8;p<=d.len/2-7;p+=8){
      if(decor[k].some(q=>Math.abs(q-p)<3.4))continue;
      const sx=d.horiz?1.8:1.0,sz=d.horiz?1.0:1.8,cx=d.horiz?p:d.x+d.sg*.5,cz=d.horiz?d.z+d.sg*.5:p;
      const g=new THREE.Group();g.position.set(cx,0,cz);
      const sh=new THREE.Mesh(boxUV(new THREE.BoxGeometry(sx,WALL_H-1.4,sz),sx,WALL_H-1.4,sz,3),stoneMat);sh.position.y=(WALL_H-1.4)/2;g.add(sh);
      const bs=new THREE.Mesh(new THREE.BoxGeometry(sx+.3,.9,sz+.3),stoneCapMat);bs.position.y=.45;g.add(bs);
      const cp=new THREE.Mesh(new THREE.BoxGeometry(sx+.3,.7,sz+.3),stoneCapMat);cp.position.y=WALL_H-1.75;g.add(cp);
      g.traverse(o=>{if(o.isMesh)o.receiveShadow=true});arena.add(g);
      colliders.push({k:'box',x:cx,z:cz,hx:sx/2+.15,hz:sz/2+.15,hy:WALL_H/2,y0:0,rot:0});
      if(((p+200)/8|0)%2===0)addTorch(d.horiz?p:d.x+d.sg*1.2,3.6,d.horiz?d.z+d.sg*1.2:p,{n:0,s:Math.PI,w:Math.PI/2,e:-Math.PI/2}[k]);
    }
  });
  /* cornice band where wall meets roof */
  [[0,-D/2+.3,W,.6],[0,D/2-.3,W,.6],[-W/2+.3,0,.6,D],[W/2-.3,0,.6,D]].forEach(c=>{
    const m=new THREE.Mesh(new THREE.BoxGeometry(c[2],1.1,c[3]),dark);m.position.set(c[0],WALL_H-.55,c[1]);arena.add(m)});
  /* ceiling with timber planks */
  const ceilTex=canvasTex(512,512,(g,w,h)=>{
    g.fillStyle='#3b2a1a';g.fillRect(0,0,w,h);
    for(let i=0;i<8;i++){g.fillStyle=`hsl(26,${28+rnd()*8}%,${15+rnd()*6}%)`;g.fillRect(i*64+2,0,60,h)}
    grain(g,w,h,5000,'rgba(255,220,170,.10)','rgba(0,0,0,.22)');
    g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=3;for(let i=0;i<=8;i++){g.beginPath();g.moveTo(i*64,0);g.lineTo(i*64,h);g.stroke()}
  },true);
  ceilTex.repeat.set(1/6,1/6);
  const skyPos=[];for(let x=-W/2+8;x<W/2-4;x+=16)for(const dz of [-24,-8,8,24])skyPos.push([x,dz]);
  const E=W/2+40,Ez=D/2+40,shp=new THREE.Shape();shp.moveTo(-E,-Ez);shp.lineTo(E,-Ez);shp.lineTo(E,Ez);shp.lineTo(-E,Ez);shp.closePath();
  skyPos.forEach(p=>{const hp=new THREE.Path();hp.moveTo(p[0]-3,p[1]-2.5);hp.lineTo(p[0]-3,p[1]+2.5);hp.lineTo(p[0]+3,p[1]+2.5);hp.lineTo(p[0]+3,p[1]-2.5);hp.closePath();shp.holes.push(hp)});
  const ceil=new THREE.Mesh(new THREE.ShapeGeometry(shp),new THREE.MeshStandardMaterial({map:ceilTex,color:0x8a8a94,roughness:.9}));
  ceil.rotation.x=Math.PI/2;ceil.position.y=WALL_H;ceil.castShadow=true;ceil.receiveShadow=false;arena.add(ceil);
  /* roof beams: long girders across the depth, cross beams across the width */
  for(let x=-W/2+16;x<W/2-8;x+=16){const m=new THREE.Mesh(new THREE.BoxGeometry(1.3,1.4,D),timber);m.position.set(x,WALL_H-.7,0);m.castShadow=true;arena.add(m)}
  [-D/2+16,0,D/2-16].forEach(z=>{const m=new THREE.Mesh(new THREE.BoxGeometry(W,1.0,1.0),timber);m.position.set(0,WALL_H-1.55,z);m.castShadow=true;arena.add(m)});
  /* skylight panels set into the ceiling */
  const panels=new THREE.InstancedMesh(new THREE.PlaneGeometry(6,5),new THREE.MeshBasicMaterial({color:0xffe2a8,side:THREE.DoubleSide,fog:false}),skyPos.length),mt=new THREE.Matrix4(),qx=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),Math.PI/2);
  skyPos.forEach((p,i)=>{mt.compose(new THREE.Vector3(p[0],WALL_H+.3,p[1]),qx,new THREE.Vector3(1,1,1));panels.setMatrixAt(i,mt);addHalo(arena,p[0],WALL_H-1.2,p[1],11,0xffd890,.32)});arena.add(panels);
  /* light shafts that follow the sun direction */
  const dir=SUN_OFF.clone().negate().normalize(),len=WALL_H/-dir.y,qs=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir);
  const shaftMat=new THREE.MeshBasicMaterial({color:0xffdca0,transparent:true,opacity:.07,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
  skyPos.filter((p,i)=>i%2===0).forEach(p=>{
    const m=new THREE.Mesh(new THREE.CylinderGeometry(2.7,3.3,len,18,1,true),shaftMat);
    m.quaternion.copy(qs);m.position.set(p[0]+dir.x*len/2,WALL_H+dir.y*len/2,p[1]+dir.z*len/2);m.renderOrder=2;arena.add(m)});
  /* chandeliers */
  [[-24,-12,true],[24,12,true],[-24,14,false],[24,-14,false],[0,24,false],[0,-24,false]].forEach(c=>{
    const g=new THREE.Group();g.position.set(c[0],WALL_H-5.5,c[1]);
    const chain=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,5.5,6),metal);chain.position.y=2.75;g.add(chain);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(1.5,.08,8,28),metal);ring.rotation.x=Math.PI/2;g.add(ring);
    for(let i=0;i<10;i++){const a=i/10*Math.PI*2,x=Math.cos(a)*1.5,z=Math.sin(a)*1.5;
      const cd=new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,.3,8),new THREE.MeshStandardMaterial({color:0xe8dcc0,roughness:.8}));cd.position.set(x,.2,z);g.add(cd);
      const fl=new THREE.Mesh(new THREE.SphereGeometry(.07,8,6),new THREE.MeshBasicMaterial({color:0xffc66a}));fl.position.set(x,.42,z);fl.scale.y=1.5;g.add(fl)}
    addHalo(g,0,.5,0,6.5,0xffa850,.5);lightSrc.push({p:new THREE.Vector3(c[0],WALL_H-5.8,c[1]),k:2.0});
    arena.add(g);
  });
})();

/* golden beam over the central medallion */
const grace=(function(){
  const g=new THREE.Group();g.position.set(0,0,0);
  const bm=new THREE.MeshBasicMaterial({color:0xffcf70,transparent:true,opacity:.12,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,fog:false});
  const b1=new THREE.Mesh(new THREE.CylinderGeometry(.5,1.6,WALL_H-1,20,1,true),bm);b1.position.y=(WALL_H-1)/2;g.add(b1);
  const b2=new THREE.Mesh(new THREE.CylinderGeometry(.2,.7,WALL_H-1,14,1,true),bm);b2.position.y=(WALL_H-1)/2;g.add(b2);
  addHalo(g,0,.6,0,9,0xffc860,.55);
  const l=new THREE.PointLight(0xffc060,2.1,34,2);l.position.set(0,1.6,0);g.add(l);
  const N=140,pos=new Float32Array(N*3),seed=[];for(let i=0;i<N;i++){const a=rnd()*6.28,r=.3+rnd()*3.2;pos[i*3]=Math.cos(a)*r;pos[i*3+1]=rnd()*12;pos[i*3+2]=Math.sin(a)*r;seed.push(.4+rnd()*.9)}
  const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const pts=new THREE.Points(pg,new THREE.PointsMaterial({map:haloTex,color:0xffd27a,size:.5,transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));g.add(pts);
  scene.add(g);return {pts,seed,N,l,b1,b2};
})();
/* ruined column stumps and rubble */
[[-12,-8,2.4,1.1],[30,-2,3.2,1.2],[-34,24,1.8,1],[18,28,2.6,1.1],[-26,-26,3.4,1.3],[38,-26,2,1]].forEach(a=>{
  const [x,z,h,r]=a,geo=new THREE.CylinderGeometry(r*.92,r,h,12,3),p=geo.attributes.position;
  for(let i=0;i<p.count;i++){const y=p.getY(i);if(y>h*.4)p.setY(i,y-rnd()*h*.35*(y>h*.45?1:0)+0)}
  geo.computeVertexNormals();
  const m=new THREE.Mesh(geo,colMat);m.position.set(x,h/2,z);m.rotation.y=rnd()*6;m.castShadow=m.receiveShadow=true;arena.add(m);
  colliders.push({k:'cyl',x,z,r:r+.1,h});
  for(let i=0;i<4;i++){const q=rnd()*6;addRock(x+Math.cos(q)*(r+.9+rnd()),z+Math.sin(q)*(r+.9+rnd()),.35+rnd()*.5)}
});

/* drifting dust */
const dustN=240,dustPos=new Float32Array(dustN*3);
for(let i=0;i<dustN;i++){dustPos[i*3]=(rnd()-.5)*W;dustPos[i*3+1]=.3+rnd()*14;dustPos[i*3+2]=(rnd()-.5)*D}
const dustGeo=new THREE.BufferGeometry();dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
const dust=new THREE.Points(dustGeo,new THREE.PointsMaterial({map:haloTex,color:0xf2dca8,size:.3,transparent:true,opacity:.4,depthWrite:false}));scene.add(dust);

