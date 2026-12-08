'use strict';
/* ===== GLB characters: loader, rigged-humanoid bone animator, swap ===== */
const GLTF_URL='https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js';
let loaderP=null;
function ensureLoader(){
  if(THREE.GLTFLoader)return Promise.resolve();
  return loaderP||(loaderP=new Promise((res,rej)=>{const s=document.createElement('script');s.src=GLTF_URL;s.onload=res;s.onerror=()=>{loaderP=null;rej(new Error('loader'))};document.head.appendChild(s)}));
}
/* Humanoid rig: Hips, Spine, LeftUpperArm... bone names, T-pose rest, facing +z. Animated procedurally. */
function boneCharacter(model,k){
  const B=n=>model.getObjectByName(n);
  const b={hips:B('Hips'),spine:B('Spine'),chest:B('Chest'),upc:B('UpperChest'),neck:B('Neck'),head:B('Head'),
    lua:B('LeftUpperArm'),lla:B('LeftLowerArm'),lh:B('LeftHand'),rua:B('RightUpperArm'),rla:B('RightLowerArm'),rh:B('RightHand'),
    lul:B('LeftUpperLeg'),lll:B('LeftLowerLeg'),lf:B('LeftFoot'),lt:B('LeftToes'),rul:B('RightUpperLeg'),rll:B('RightLowerLeg'),rf:B('RightFoot'),rt:B('RightToes')};
  if(!(b.hips&&b.lul&&b.rul&&b.lua&&b.rua&&b.lll&&b.rll))return null;
  const hy=b.hips.position.y;let phase=0;
  const ARM=1.32;                       /* lowers the arms out of the T-pose */
  return function(dt,speed,t){
    const w=Math.min(1,speed/1.2),sf=Math.min(1,speed/6);phase+=dt*(2.2+speed*1.35)*w;const p=phase;
    const br=Math.sin(t*1.8),sw=Math.sin(t*.9),A=.35+.5*sf,Bk=.4+.8*sf;
    b.hips.position.y=hy+lerp(br*.004-.004,-.03*sf+Math.abs(Math.cos(p))*(.025+.03*sf)*-1+.02,w)/k;
    b.hips.rotation.y=lerp(0,-Math.sin(p)*.1,w);b.hips.rotation.z=lerp(sw*.02,Math.cos(p)*.03,w);
    b.lul.rotation.x=lerp(-.04+sw*.012,-Math.sin(p)*A,w);b.rul.rotation.x=lerp(-.04-sw*.012,Math.sin(p)*A,w);
    b.lll.rotation.x=lerp(.07,Bk*Math.max(0,Math.cos(p)),w);b.rll.rotation.x=lerp(.07,Bk*Math.max(0,-Math.cos(p)),w);
    if(b.lf)b.lf.rotation.x=-(b.lul.rotation.x+b.lll.rotation.x)*.75;
    if(b.rf)b.rf.rotation.x=-(b.rul.rotation.x+b.rll.rotation.x)*.75;
    b.lua.rotation.z=-ARM-.02*br;b.rua.rotation.z=ARM+.02*br;
    b.lua.rotation.x=lerp(sw*.03,Math.sin(p)*A*.9,w);b.rua.rotation.x=lerp(-sw*.03,-Math.sin(p)*A*.9,w);
    const el=.2+w*(.25+.5*sf);if(b.lla)b.lla.rotation.y=-el;if(b.rla)b.rla.rotation.y=el;
    b.spine.rotation.x=lerp(.02+br*.01,.06+.1*sf,w);b.spine.rotation.y=lerp(sw*.03,Math.sin(p)*.1,w);
    if(b.chest){b.chest.rotation.x=lerp(br*.012,.04*sf,w);b.chest.scale.set(1+br*.008,1+br*.012,1+br*.016)}
    if(b.head){b.head.rotation.y=lerp(Math.sin(t*.5)*.1,0,w);b.head.rotation.x=lerp(Math.sin(t*.7)*.025,-.04-.05*sf,w)}
  };
}
/* Full-body locomotion for the VYRA rig (pelvis, spine_01-03, neck, Head, clavicle, upperarm, lowerarm, hand, thigh, calf, foot).
   Everything is expressed in character space, so bone roll does not matter. Layers: idle weight shift + breathing + fidgets,
   gait synced to ground speed (no foot sliding), upper-body counter rotation, head stabilisation, and crouch / jump / landing. */
function ueRig(model,wrap,k){
  const B=n=>model.getObjectByName(n),pair=n=>[B(n+'_l'),B(n+'_r')];
  const pelvis=B('pelvis'),s1=B('spine_01'),s2=B('spine_02'),s3=B('spine_03'),neck=B('neck_01'),head=B('Head');
  const [thL,thR]=pair('thigh'),[caL,caR]=pair('calf'),[ftL,ftR]=pair('foot'),[cvL,cvR]=pair('clavicle'),
        [uaL,uaR]=pair('upperarm'),[laL,laR]=pair('lowerarm'),[hdL,hdR]=pair('hand');
  if(!(pelvis&&s1&&s2&&s3&&thL&&thR&&caL&&caR&&uaL&&uaR&&laL&&laR))return null;
  const all=[pelvis,s1,s2,s3,neck,head,thL,thR,caL,caR,ftL,ftR,cvL,cvR,uaL,uaR,laL,laR,hdL,hdR].filter(Boolean);
  const rest=new Map();all.forEach(b=>rest.set(b,{q:b.quaternion.clone(),p:b.position.clone()}));
  model.updateMatrixWorld(true);
  const sideOf=(a,c)=>{const v=new THREE.Vector3(),u=new THREE.Vector3();a.getWorldPosition(v);c.getWorldPosition(u);return Math.sign(u.x-v.x)||1};
  const sL=sideOf(uaL,laL),sR=sideOf(uaR,laR);
  const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
  const wq=new THREE.Quaternion(),pq=new THREE.Quaternion(),tq=new THREE.Quaternion(),ax=new THREE.Vector3(),up=new THREE.Vector3();
  function frameOf(b){b.parent.updateWorldMatrix(true,false);b.parent.getWorldQuaternion(pq);wrap.getWorldQuaternion(wq);pq.premultiply(wq.invert());pq.invert()}
  function pose(b,ops){if(!b)return;const r=rest.get(b);frameOf(b);b.quaternion.copy(r.q);
    for(const o of ops){if(!o[1])continue;ax.copy(o[0]).applyQuaternion(pq);tq.setFromAxisAngle(ax,o[1]);b.quaternion.premultiply(tq)}}
  function shift(b,v){const r=rest.get(b);frameOf(b);ax.copy(v).applyQuaternion(pq).divideScalar(k);b.position.copy(r.p).add(ax)}
  const c01=v=>Math.max(0,Math.min(1,v)),sst=x=>x*x*(3-2*x),LEG=.9,ARM=1.28;
  let phase=0;
  return function(dt,speed,t){
    const g=c01(speed/6),w=sst(c01(speed/1.1)),iw=1-w;
    /* gait: phase advances with ground speed over the stride length */
    const Ah=lerp(.42,.86,g)*c01(speed/2.2+.15),Aa=lerp(.3,.95,g)*c01(speed/2.2+.15);
    phase+=dt*(speed>.05?Math.PI*2*speed*.92/(4*LEG*Math.sin(Math.max(Ah,.25))):0);
    const s=Math.sin(phase),c=Math.cos(phase);
    /* idle: breathing, slow weight shift, a fidget every 11 s */
    const br=Math.sin(t*1.8),shf=Math.sin(t*.45),fu=((t%11)-8.2)/2.6,fe=(fu>0&&fu<1)?Math.sin(Math.PI*fu):0,look=Math.sin(fu*Math.PI*2)*fe;
    /* jump layers */
    const cw=motion.cw,lw=motion.lw,aw=motion.aw,fall=c01(-motion.vy/6);
    let tw=cw+.9*lw+aw;const cT=(cw+.9*lw)/Math.max(1,tw),aT=aw/Math.max(1,tw),lk=1-cT-aT;
    const mx=(l,cr,ar)=>l*lk+cr*cT+ar*aT;
    /* torso */
    const tilt=lerp(.015+br*.006,.03+.17*g,w),ty=.1+.1*g;
    const pYaw=-s*ty*w,pRoll=lerp(shf*.03,c*.045,w);
    pose(pelvis,[[Y,pYaw],[Z,pRoll],[X,mx(tilt*.2,.18,.02)]]);
    shift(pelvis,up.set(mx(lerp(shf*.024,s*.022,w),0,0),mx(lerp(br*.003-.004,-(.014+.05*g)*s*s,w),-.17,.02),0));
    pose(s1,[[Y,s*ty*.4*w],[Z,-pRoll*.5],[X,mx(tilt*.25,.12,-.02)]]);
    pose(s2,[[Y,s*ty*.55*w],[X,mx(tilt*.3,.14,-.05)]]);
    pose(s3,[[Y,s*ty*.5*w+look*.18],[X,mx(tilt*.3+br*.014*iw,.1,-.07)]]);
    pose(neck,[[Y,look*.3],[X,mx(-tilt*.25,-.08,.0)]]);
    pose(head,[[Y,-.45*ty*s*w+look*.55+Math.sin(t*.5)*.07*iw],[X,mx(-tilt*.55+Math.sin(t*.7)*.02*iw,-.12,-.08)]]);
    /* legs */
    const unL=Math.max(0,shf)*iw,unR=Math.max(0,-shf)*iw,Bk=lerp(.5,1.4,g);
    const tL=mx(lerp(-.03-unL*.05,-s*Ah-.06*g,w),-.8,-1.0+.55*fall),tR=mx(lerp(-.03-unR*.05,s*Ah-.06*g,w),-.8,-.4+.15*fall);
    const cL=mx(lerp(.05+unL*.14,.08+Bk*Math.max(0,c),w),1.45,1.4-.5*fall),cR=mx(lerp(.05+unR*.14,.08+Bk*Math.max(0,-c),w),1.45,.8-.3*fall);
    pose(thL,[[X,tL]]);pose(thR,[[X,tR]]);pose(caL,[[X,cL]]);pose(caR,[[X,cR]]);
    pose(ftL,[[X,-(tL+cL)*.8+(1-aT)*.1*g*Math.max(0,-c)]]);pose(ftR,[[X,-(tR+cR)*.8+(1-aT)*.1*g*Math.max(0,c)]]);
    /* arms */
    const aZ=mx(ARM,ARM-.1,.8+.3*fall),aXL=mx(lerp(shf*.015,s*Aa,w),.7,-.5+.3*fall),aXR=mx(lerp(-shf*.015,-s*Aa,w),.7,-.5+.3*fall);
    const eL=mx(lerp(.18+br*.01,.22+.45*g+.35*g*Math.max(0,-s),w),.3,.7),eR=mx(lerp(.18-br*.01,.22+.45*g+.35*g*Math.max(0,s),w),.3,.7);
    pose(cvL,[[Y,sL*s*.05*g*w],[Z,sL*(br*.012*iw+(fe?Math.sin(fu*Math.PI*6)*fe*.07:0))]]);
    pose(cvR,[[Y,-sR*s*.05*g*w],[Z,sR*(br*.012*iw+(fe?Math.sin(fu*Math.PI*6)*fe*.07:0))]]);
    pose(uaL,[[Z,-sL*(aZ+.02*br*iw)],[X,aXL]]);pose(uaR,[[Z,-sR*(aZ+.02*br*iw)],[X,aXR]]);
    pose(laL,[[X,-eL]]);pose(laR,[[X,-eR]]);
    pose(hdL,[[X,-.14-.18*g]]);pose(hdR,[[X,-.14-.18*g]]);
  };
}
/* VYRA_Character details: element-gem belt, tabard flaps, bracers, headband, scarf. Mounted on bones, sized from the mesh. */
function dressVyra(m){
  if(!m.getObjectByName('SuperHero_Male')||m.getObjectByName('EW_Hair'))return null;
  const B=n=>m.getObjectByName(n);
  const pelvis=B('pelvis'),head=B('Head'),neck=B('neck_01'),laL=B('lowerarm_l'),laR=B('lowerarm_r');
  if(!(pelvis&&head&&neck&&laL&&laR))return null;
  m.updateMatrixWorld(true);
  const mq=new THREE.Quaternion();m.getWorldQuaternion(mq);
  const inv=new THREE.Matrix4(),bq=new THREE.Quaternion(),v=new THREE.Vector3();
  function mount(bone,x,y,z){const g=new THREE.Group();bone.add(g);inv.copy(bone.matrixWorld).invert();
    g.position.copy(v.set(x,y,z).applyMatrix4(m.matrixWorld).applyMatrix4(inv));bone.getWorldQuaternion(bq);g.quaternion.copy(bq.invert().multiply(mq));return g}
  const M=(c,r=.85,me=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:me,side:THREE.DoubleSide});
  const red=M(PAL.cloth),dark=M(PAL.clothDark),gold=M(PAL.gold,.35,.7),leather=M(PAL.leather,.8),white=M(0xe9e2d0);
  const add=(p,geo,mat,x=0,y=0,z=0)=>{const o=new THREE.Mesh(geo,mat);o.position.set(x,y,z);o.castShadow=true;p.add(o);return o};
  const sways=[];
  const sway=(parent,x,y,z,base,k1,k2,ph)=>{const piv=new THREE.Group();piv.position.set(x,y,z);parent.add(piv);sways.push({piv,base,k1,k2,ph});return piv};
  /* trousers: the supplied mesh is only three rings, so it is hidden and rebuilt as smooth cloth following the leg bones */
  m.traverse(o=>{if(o.isMesh&&o.geometry&&o.geometry.attributes.position.count===420)o.visible=false});
  {
    const cloth=new THREE.MeshStandardMaterial({color:0x151a2e,roughness:.92}),patch=M(PAL.leather,.8),wrap=new THREE.MeshStandardMaterial({color:0x6b5a3c,roughness:.9});
    const seg=(bone,len,r0,r1,r2)=>{            /* tube from the bone origin (r0) to its child (r1), flared hem r2 over the last 12% */
      const geo=new THREE.CylinderGeometry(r1,r0,len,16,3,true);geo.translate(0,len/2,0);
      const p=geo.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i)/len;if(y>.88&&r2){const f=(y-.88)/.12,sc=1+(r2/r1-1)*f;p.setX(i,p.getX(i)*sc);p.setZ(i,p.getZ(i)*sc)}}
      geo.computeVertexNormals();
      const tube=new THREE.Mesh(geo,cloth);tube.castShadow=true;bone.add(tube);return tube};
    [['thigh_l','calf_l','foot_l'],['thigh_r','calf_r','foot_r']].forEach(([a,b,c])=>{
      const th=B(a),ca=B(b),ft=B(c);if(!(th&&ca&&ft))return;
      const lt=ca.position.length(),lc=ft.position.length();
      seg(th,lt,.112,.088);
      const cv=seg(ca,lc,.087,.066,.088);
      /* knee patch */
      const kp=new THREE.Mesh(new THREE.SphereGeometry(.07,12,8),patch);kp.scale.set(1.05,.55,1.05);kp.position.set(0,0,.0);ca.add(kp);
      /* leg wraps */
      [.36,.5,.64].forEach(f=>{const r=new THREE.Mesh(new THREE.TorusGeometry(.082-f*.02,.007,6,20),wrap);r.rotation.x=Math.PI/2;r.position.y=lc*f+0;ca.add(r)});
      /* torn hem tatters */
      for(let i=0;i<5;i++){const a=i/5*Math.PI*2+.3,tt=new THREE.Mesh(new THREE.ConeGeometry(.018,.06+rnd()*.05,4),cloth);tt.rotation.x=Math.PI;tt.position.set(Math.cos(a)*.088,lc-.015,Math.sin(a)*.088);ca.add(tt)}
    });
    /* hip block, so the thigh tubes join into one pair of trousers */
    const hip=new THREE.Mesh(new THREE.SphereGeometry(1,18,12),cloth);hip.scale.set(.205,.15,.17);hip.castShadow=true;
    const hg=mount(pelvis,0,1.01,-.03);hg.add(hip);
  }
  /* belt, gems, buckle */
  const rx=.18,rz=.132,cz=.008,by=1.115,P=mount(pelvis,0,by,cz);
  add(P,new THREE.CylinderGeometry(1,1,.075,28,1,true),red).scale.set(rx,1,rz);
  ELKEYS.forEach((k,i)=>{const a=(i-1.5)*.36,gm=new THREE.MeshStandardMaterial({color:EL[k],emissive:EL[k],emissiveIntensity:.6,roughness:.3});
    add(P,new THREE.SphereGeometry(.02,10,8),gm,Math.sin(a)*(rx+.004),0,Math.cos(a)*(rz+.004))});
  add(P,new THREE.BoxGeometry(.05,.05,.012),gold,0,0,rz+.006);
  /* tabard flaps and one long side sash */
  const ff=sway(P,0,-.035,rz+.004,0,.65,.05,0);add(ff,new THREE.BoxGeometry(.15,.36,.012),red,0,-.18,0);add(ff,new THREE.BoxGeometry(.15,.025,.016),gold,0,-.35,0);
  const bf=sway(P,0,-.035,-rz+cz*0-.004,0,.75,.05,1.3);add(bf,new THREE.BoxGeometry(.17,.42,.012),dark,0,-.21,0);add(bf,new THREE.BoxGeometry(.17,.025,.016),gold,0,-.41,0);
  const sd=sway(P,rx+.004,-.02,.02,0,.9,.1,2.1);add(sd,new THREE.BoxGeometry(.05,.5,.01),red,0,-.25,0);
  /* bracers + wrist rings, both forearms */
  [[laL,1],[laR,-1]].forEach(([bone,_])=>{
    v.set(0,0,0);bone.getWorldPosition(v);const s=Math.sign(v.x)||1;
    const g=mount(bone,s*.585,1.443,-.083);
    const br=add(g,new THREE.CylinderGeometry(1,.9,.12,18,1,true),leather);br.rotation.z=Math.PI/2*-s;br.scale.set(.064,1,.056);
    const ring=add(g,new THREE.TorusGeometry(.046,.008,8,18),gold,s*.075,.004,.012);ring.rotation.y=Math.PI/2;
    const ring2=add(g,new THREE.TorusGeometry(.057,.008,8,18),gold,-s*.06,-.002,0);ring2.rotation.y=Math.PI/2;
  });
  /* headband + tails */
  const H=mount(head,0,1.752,.002);
  const hb=add(H,new THREE.TorusGeometry(.104,.012,8,32),red);hb.rotation.x=Math.PI/2;hb.scale.set(1,1.04,1);
  add(H,new THREE.BoxGeometry(.045,.03,.012),gold,0,0,.112);
  const ht=sway(H,0,0,-.104,.35,.7,.08,.6);[-1,1].forEach(sx=>{const t=add(ht,new THREE.BoxGeometry(.028,.2,.006),red,sx*.022,-.1,0);t.rotation.z=sx*.08});
  /* scarf + tail */
  const N=mount(neck,0,1.588,-.008);
  const sc=add(N,new THREE.TorusGeometry(.082,.024,10,24),white);sc.rotation.x=Math.PI/2;
  const st=sway(N,0,0,-.085,.15,.9,.07,1.9);add(st,new THREE.BoxGeometry(.07,.34,.012),white,0,-.17,0);
  return {update(speed,t){const sf=Math.min(1,speed/6+motion.aw*.7);
    for(const w of sways)w.piv.rotation.x=w.base*.2+sf*w.k1+Math.sin(t*3+w.ph)*w.k2*(.4+sf)}};
}
function adoptGLTF(gltf){
  const m=gltf.scene,box=new THREE.Box3().setFromObject(m),k=CHAR_H/(box.max.y-box.min.y);
  const wrap=new THREE.Group();wrap.add(m);m.scale.multiplyScalar(k);m.position.y=-box.min.y*k;
  m.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;
    if(/Trousers|Hair|Eyes|Eyebrows/.test(o.name)&&o.material){o.material.polygonOffset=true;o.material.polygonOffsetFactor=-2;o.material.polygonOffsetUnits=-2}}});
  let tick=null;
  const loco=ueRig(m,wrap,k);
  if(gltf.animations&&gltf.animations.length){
    const mx=new THREE.AnimationMixer(m),acts={};
    gltf.animations.forEach(a=>{const n=a.name.toLowerCase();if(/idle|stand|breath/.test(n))acts.idle=mx.clipAction(a);else if(/walk|run/.test(n)&&!acts.walk)acts.walk=mx.clipAction(a)});
    let cur=acts.idle||acts.walk||mx.clipAction(gltf.animations[0]);cur.play();
    if(loco&&acts.idle&&!acts.walk){tick=(dt,speed,t)=>{mx.update(dt);loco(dt,speed,t)}}   /* idle clip + procedural walk */
    else tick=(dt,speed)=>{const want=speed>.5?(acts.walk||acts.idle||cur):(acts.idle||acts.walk||cur);
      if(want!==cur){want.reset().play();cur.crossFadeTo(want,.25,false);cur=want}mx.update(dt)};
  }else{tick=loco||boneCharacter(m,k)}
  const dress=dressVyra(m);
  if(dress&&tick){const base=tick;tick=(dt,speed,t)=>{base(dt,speed,t);dress.update(speed,t)}}
  return {root:wrap,update:tick||function(){}};
}
const glbBtn=$('glb');
async function loadDefaultCharacter(){
  try{await ensureLoader()}catch(_){return}
  for(const url of ['assets/vyra_character.json','assets/fighter.json']){
    try{
      const r=await fetch(url);if(!r.ok)continue;
      const bin=atob((await r.json()).data),u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
      await new Promise((res,rej)=>new THREE.GLTFLoader().parse(u8.buffer,'',g=>{setCharacter(adoptGLTF(g));res()},rej));
      return;
    }catch(_){/* try the next one, finally keep the procedural character */}
  }
}
glbBtn.onclick=()=>$('glbIn').click();
$('glbIn').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;glbBtn.textContent='جارٍ التحميل…';
  try{await ensureLoader();const buf=await f.arrayBuffer();
    new THREE.GLTFLoader().parse(buf,'',g=>{setCharacter(adoptGLTF(g));glbBtn.textContent='استبدال بـ GLB'},()=>{glbBtn.textContent='ملف غير صالح'})}
  catch(_){glbBtn.textContent='تعذر التحميل'}
  e.target.value='';
};
loadDefaultCharacter();

