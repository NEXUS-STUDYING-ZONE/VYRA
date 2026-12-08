'use strict';
/* ============ 7. CHARACTER (procedural, swappable) ============ */
/* A character is { root: THREE.Object3D (feet at y=0, faces +z), update(dt, speed, t) } */
function buildCharacter(){
  const M=(c,r=.7,m=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});
  const skin=M(0x9a6444,.62),cloth=M(0x262b40,.9),red=M(0xa8322a,.85),leather=M(0x5a3a24,.8),boot=M(0x34261d,.85),
        gold=M(0xc9a24b,.35,.7),hairM=M(0x15110e,.55),stone=M(0x75705f,.9),white=M(0xe9e2d0,.85),eyeM=M(0x120c08,.3),paper=M(0xd8c79a,.9);
  const root=new THREE.Group(), hips=new THREE.Group(); hips.position.y=.95; root.add(hips);
  const sph=(r,sx=1,sy=1,sz=1)=>{const g=new THREE.SphereGeometry(r,20,14);g.scale(sx,sy,sz);return g};
  const add=(p,geo,mat,x=0,y=0,z=0)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);p.add(m);return m};
  const limb=(p,len,r0,r1,mat,x=0,y=0,z=0)=>{const g=new THREE.CylinderGeometry(r0,r1,len,12);g.translate(0,-len/2,0);return add(p,g,mat,x,y,z)};
  const part={};

  /* pelvis, belt, gems, flaps */
  add(hips,sph(.17,1.08,.72,.82),cloth,0,0,0);
  add(hips,new THREE.CylinderGeometry(.185,.19,.09,20),red,0,.08,0);
  ELKEYS.forEach((k,i)=>{const a=(i-1.5)*.34,gm=new THREE.MeshStandardMaterial({color:EL[k],emissive:EL[k],emissiveIntensity:.5,roughness:.3});
    add(hips,new THREE.SphereGeometry(.024,10,8),gm,Math.sin(a)*.196,.08,Math.cos(a)*.196)});
  part.flapF=new THREE.Group();part.flapF.position.set(0,.06,.18);hips.add(part.flapF);
  add(part.flapF,new THREE.BoxGeometry(.2,.42,.02),red,0,-.21,0);add(part.flapF,new THREE.BoxGeometry(.2,.03,.024),gold,0,-.4,0);
  part.flapB=new THREE.Group();part.flapB.position.set(0,.06,-.17);hips.add(part.flapB);
  add(part.flapB,new THREE.BoxGeometry(.22,.46,.02),M(0x4a1c1a,.9),0,-.23,0);add(part.flapB,new THREE.BoxGeometry(.22,.03,.024),gold,0,-.44,0);

  /* legs */
  part.legs=[];
  [-1,1].forEach(s=>{
    const hip=new THREE.Group();hip.position.set(s*.1,-.02,0);hips.add(hip);
    limb(hip,.45,.088,.066,cloth);
    add(hip,sph(.07,1,1,1),cloth,0,0,0);
    const knee=new THREE.Group();knee.position.y=-.45;hip.add(knee);
    limb(knee,.43,.064,.05,cloth);
    add(knee,sph(.05,1.1,1,1.15),leather,0,0,.035);
    add(knee,new THREE.CylinderGeometry(.062,.056,.22,12),leather,0,-.26,0);
    add(knee,new THREE.CylinderGeometry(.06,.056,.14,12),boot,0,-.38,0);
    const foot=new THREE.Group();foot.position.y=-.43;knee.add(foot);
    add(foot,sph(.058,1.05,.85,2.3),boot,0,-.03,.075);
    add(foot,new THREE.BoxGeometry(.11,.025,.26),M(0x1f1713,.9),0,-.075,.075);
    part.legs.push({s,hip,knee,foot});
  });

  /* spine / torso */
  const spine=new THREE.Group();spine.position.y=.05;hips.add(spine);part.spine=spine;
  add(spine,new THREE.CylinderGeometry(.15,.13,.24,16),skin,0,.1,0);
  const chest=add(spine,sph(.2,1.18,1.32,.72),skin,0,.33,0);part.chest=chest;
  [-1,1].forEach(s=>{add(spine,sph(.085,1,.9,.7),skin,s*.088,.35,.095);add(spine,sph(.1,.7,1.2,.7),skin,s*.16,.28,-.015)});
  [-1,1].forEach(s=>{const st=add(spine,new THREE.BoxGeometry(.05,.55,.02),leather,0,.33,.142);st.rotation.z=s*.55});
  add(spine,new THREE.TorusGeometry(.032,.009,8,16),gold,0,.33,.15);
  const scroll=new THREE.Group();scroll.position.set(0,.33,-.15);scroll.rotation.z=.6;spine.add(scroll);
  add(scroll,new THREE.CylinderGeometry(.034,.034,.5,12),paper);
  [-.25,.25].forEach(y=>add(scroll,new THREE.CylinderGeometry(.04,.04,.035,12),gold,0,y,0));
  /* neck, scarf, head */
  add(spine,new THREE.CylinderGeometry(.055,.062,.1,12),skin,0,.57,0);
  const sc=add(spine,new THREE.TorusGeometry(.088,.03,10,20),white,0,.56,0);sc.rotation.x=Math.PI/2;
  part.scarf=new THREE.Group();part.scarf.position.set(0,.55,-.09);spine.add(part.scarf);
  add(part.scarf,new THREE.BoxGeometry(.075,.32,.014),white,0,-.16,0);
  const head=new THREE.Group();head.position.y=.63;spine.add(head);part.head=head;
  add(head,sph(.105,1,1.18,1.08),skin,0,.115,0);add(head,sph(.07,1,.8,.9),skin,0,.05,.045);
  add(head,sph(.018,1,1.2,1.4),skin,0,.112,.115);
  [-1,1].forEach(s=>{add(head,sph(.012,1.1,1,.6),eyeM,s*.04,.13,.1);
    const br=add(head,new THREE.BoxGeometry(.045,.009,.012),hairM,s*.042,.157,.104);br.rotation.z=s*-.12;
    add(head,sph(.02,.6,1,1),skin,s*.105,.115,0)});
  add(head,new THREE.BoxGeometry(.04,.005,.006),M(0x5a2f22,.8),0,.07,.1);
  const cap=add(head,new THREE.SphereGeometry(.113,18,12,0,Math.PI*2,0,Math.PI*.52),hairM,0,.125,-.005);cap.scale.set(1,1.18,1.1);cap.rotation.x=-.32;
  add(head,sph(.052),hairM,0,.245,-.07);
  part.pony=new THREE.Group();part.pony.position.set(0,.245,-.085);head.add(part.pony);
  const ponyGeo=new THREE.ConeGeometry(.042,.3,8);ponyGeo.translate(0,.15,0);const pony=add(part.pony,ponyGeo,hairM);pony.rotation.x=Math.PI;
  const hb=add(head,new THREE.TorusGeometry(.108,.012,8,24),red,0,.158,0);hb.rotation.x=Math.PI/2;hb.scale.set(1,1.1,1);
  add(head,new THREE.BoxGeometry(.045,.03,.012),gold,0,.158,.118);
  part.band=new THREE.Group();part.band.position.set(0,.158,-.115);head.add(part.band);
  [-1,1].forEach(s=>{const t=add(part.band,new THREE.BoxGeometry(.03,.2,.006),red,s*.025,-.1,0);t.rotation.z=s*.08});

  /* arms */
  part.arms=[];
  [-1,1].forEach(s=>{
    const sh=new THREE.Group();sh.position.set(s*.25,.47,0);sh.rotation.z=s*.1;spine.add(sh);
    add(sh,sph(.072),skin);
    if(s<0){const pa=add(sh,new THREE.SphereGeometry(.115,16,10,0,Math.PI*2,0,Math.PI*.55),stone,0,.01,0);pa.scale.set(1.1,.9,1.05);pa.rotation.z=-.25;
      const rim=add(sh,new THREE.TorusGeometry(.105,.012,8,20),gold,-.02,-.03,0);rim.rotation.x=Math.PI/2;rim.rotation.y=.2}
    else{const w=add(sh,new THREE.CylinderGeometry(.068,.068,.07,14),leather,0,-.06,0)}
    limb(sh,.30,.062,.05,skin);add(sh,sph(.058,1,1.4,1),skin,0,-.1,.01);
    const el=new THREE.Group();el.position.y=-.3;sh.add(el);
    limb(el,.27,.048,.038,skin);
    add(el,new THREE.CylinderGeometry(.052,.05,.16,12),leather,0,-.17,0);
    const wr=add(el,new THREE.TorusGeometry(.044,.008,8,16),gold,0,-.255,0);wr.rotation.x=Math.PI/2;
    add(el,sph(.046,1,1.2,.85),skin,0,-.31,0);add(el,sph(.016),skin,s*-.03,-.3,.025);
    part.arms.push({s,sh,el});
  });

  /* normalise to CHAR_H (hair knot included), feet on ground */
  root.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(root),hgt=box.max.y-box.min.y,k=CHAR_H/hgt;
  const wrap=new THREE.Group();wrap.add(root);root.scale.setScalar(k);root.position.y=-box.min.y*k;
  wrap.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=false}});

  let phase=0;
  return {root:wrap, update(dt,speed,t){
    const w=Math.min(1,speed/1.2), sf=Math.min(1,speed/6);
    phase+=dt*(2.2+speed*1.35)*w; const p=phase;
    const br=Math.sin(t*1.8), sw=Math.sin(t*.9), A=.35+.5*sf, B=.4+.8*sf;
    hips.position.y=lerp(.95+br*.004-.006,.95-.03*sf+Math.abs(Math.cos(p))*(.025+.03*sf)*-1+.02,w);
    hips.rotation.y=lerp(0,-Math.sin(p)*.1,w);hips.rotation.z=lerp(sw*.02,Math.cos(p)*.03,w);
    const L=part.legs[0],R=part.legs[1];
    L.hip.rotation.x=lerp(-.04+sw*.012,-Math.sin(p)*A,w);R.hip.rotation.x=lerp(-.04-sw*.012,Math.sin(p)*A,w);
    L.knee.rotation.x=lerp(.07,B*Math.max(0,Math.cos(p)),w);R.knee.rotation.x=lerp(.07,B*Math.max(0,-Math.cos(p)),w);
    [L,R].forEach(l=>l.foot.rotation.x=-(l.hip.rotation.x+l.knee.rotation.x)*.75);
    const aL=part.arms[0],aR=part.arms[1];
    aL.sh.rotation.x=lerp(sw*.03,Math.sin(p)*A*.9,w);aR.sh.rotation.x=lerp(-sw*.03,-Math.sin(p)*A*.9,w);
    const elb=-(.16+w*(.2+.5*sf));aL.el.rotation.x=elb+br*.01;aR.el.rotation.x=elb-br*.01;
    aL.sh.rotation.z=-.1-.02*br;aR.sh.rotation.z=.1+.02*br;
    part.spine.rotation.x=lerp(.02+br*.01,.08+.14*sf,w);part.spine.rotation.y=lerp(sw*.04,Math.sin(p)*.12,w);
    part.chest.scale.set(1+br*.01,1+br*.016,1+br*.022);
    part.head.rotation.y=lerp(Math.sin(t*.5)*.1,0,w);part.head.rotation.x=lerp(Math.sin(t*.7)*.025,-.04-.06*sf,w);
    part.pony.rotation.x=.45+sf*.55+Math.sin(t*2.1)*.05+w*Math.sin(p*2)*.08;part.pony.rotation.z=Math.sin(t*1.3)*.08;
    part.band.rotation.x=.3+sf*.7+Math.sin(t*2.6)*.07;
    part.flapF.rotation.x=sf*.6+Math.sin(p)*.15*w+br*.02;part.flapB.rotation.x=sf*.7+Math.cos(p)*.12*w+br*.02;
    part.scarf.rotation.x=.2+sf*.9+Math.sin(t*3)*.06;
  }};
}

/* footstep dust (game feel) */
const puffs=[],puffGeo=new THREE.SphereGeometry(.1,8,6);
for(let i=0;i<36;i++){const m=new THREE.Mesh(puffGeo,new THREE.MeshBasicMaterial({color:PAL.sandLight,transparent:true,opacity:0,depthWrite:false}));m.visible=false;scene.add(m);puffs.push({m,v:new THREE.Vector3(),life:0})}
function spawnPuff(){const p=puffs.find(q=>q.life<=0);if(!p)return;const fx=Math.sin(player.yaw),fz=Math.cos(player.yaw);
  p.m.position.set(player.x-fx*.15+(rnd()-.5)*.3,.08,player.z-fz*.15+(rnd()-.5)*.3);
  p.v.set((rnd()-.5)*.5-fx*player.speed*.12,.5+rnd()*.4,(rnd()-.5)*.5-fz*player.speed*.12);p.life=.55;p.m.visible=true}
function updatePuffs(dt){for(const p of puffs){if(p.life<=0)continue;p.life-=dt;if(p.life<=0){p.m.visible=false;continue}
  p.m.position.addScaledVector(p.v,dt);const a=p.life/.55;p.m.scale.setScalar(1+(1-a)*1.8);p.m.material.opacity=.4*a}}

