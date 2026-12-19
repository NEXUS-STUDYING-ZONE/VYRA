'use strict';
/* ===== GLB characters: loader, rigged-humanoid bone animator, swap ===== */
const GLTF_URL='https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js';
let loaderP=null;
function ensureLoader(){
  if(THREE.GLTFLoader)return Promise.resolve();
  return loaderP||(loaderP=new Promise((res,rej)=>{const s=document.createElement('script');s.src=GLTF_URL;s.onload=res;s.onerror=()=>{loaderP=null;rej(new Error('loader'))};document.head.appendChild(s)}));
}
/* Full-body locomotion for the VYRA rig (pelvis, spine_01-03, neck, Head, clavicle, upperarm, lowerarm, hand, thigh, calf, foot).
   Everything is expressed in character space, so bone roll does not matter. Layers: idle weight shift + breathing + fidgets,
   gait synced to ground speed (no foot sliding), upper-body counter rotation, head stabilisation, and crouch / jump / landing. */
function ueRig(model,wrap,k){
  const ALIAS={pelvis:'spine',spine_01:'spine001',spine_02:'spine002',spine_03:'spine003',neck_01:'spine004',Head:'spine006'};
  for(const [a,b] of [['clavicle','shoulder'],['upperarm','upper_arm'],['lowerarm','forearm'],['hand','hand'],['thigh','thigh'],['calf','shin'],['foot','foot'],['ball','toe']])
    {ALIAS[a+'_l']=b.replace('.','')+'L';ALIAS[a+'_r']=b.replace('.','')+'R'}
  /* the model may use UE-style names or the Rigify-style names of the ozz skeleton (spine, thigh.L, shin.L ...) */
  const B=n=>model.getObjectByName(n)||model.getObjectByName(ALIAS[n]||'#'),pair=n=>[B(n+'_l'),B(n+'_r')];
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
  const c01=v=>Math.max(0,Math.min(1,v)),sst=x=>x*x*(3-2*x),LEG=.9;
  /* arm adduction depends on the rest pose: T-pose rigs need ~73deg, rigs that already hang need none (otherwise the arms cross the body) */
  let ARM=1.28;{const u=new THREE.Vector3(),v=new THREE.Vector3();uaL.getWorldPosition(u);laL.getWorldPosition(v);v.sub(u);
    const th=Math.acos(clamp(-v.y/v.length(),-1,1));ARM=clamp((th-.3)*1.28/(Math.PI/2-.3),0,1.28)}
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
function adoptGLTF(gltf){
  {const ic=gltf.scene.getObjectByName('Icosphere');if(ic)ic.parent.remove(ic)}   /* helper mesh exported with the model */
  const m=gltf.scene,box=new THREE.Box3().setFromObject(m),k=CHAR_H/(box.max.y-box.min.y);
  const wrap=new THREE.Group();wrap.add(m);m.scale.multiplyScalar(k);m.position.y=-box.min.y*k;
  m.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;
    if(o.material){o.material.roughness=Math.max(o.material.roughness||0,.8);o.material.metalness=Math.min(o.material.metalness||0,.1);if(o.material.color)o.material.color.multiplyScalar(.75)}
    if(/Hair|Eyes|Eyebrows/.test(o.name)&&o.material){o.material.polygonOffset=true;o.material.polygonOffsetFactor=-2;o.material.polygonOffsetUnits=-2}}});
  let tick=null;
  const loco=ueRig(m,wrap,k);
  if(gltf.animations&&gltf.animations.length){
    const mx=new THREE.AnimationMixer(m),acts={};
    gltf.animations.forEach(a=>{const n=a.name.toLowerCase();if(/idle|stand|breath/.test(n))acts.idle=mx.clipAction(a);else if(/walk|run/.test(n)&&!acts.walk)acts.walk=mx.clipAction(a)});
    let cur=acts.idle||acts.walk||mx.clipAction(gltf.animations[0]);cur.play();
    if(loco&&acts.idle&&!acts.walk){tick=(dt,speed,t)=>{mx.update(dt);loco(dt,speed,t)}}   /* idle clip + procedural walk */
    else tick=(dt,speed)=>{const want=speed>.5?(acts.walk||acts.idle||cur):(acts.idle||acts.walk||cur);
      if(want!==cur){want.reset().play();cur.crossFadeTo(want,.25,false);cur=want}mx.update(dt)};
  }else{tick=loco||function(){}}
  let walk=null;ozzReady().then(o=>{if(o)walk=ozzWalker(o,m)});
  const base=tick||function(){};
  return {root:wrap,update:(dt,speed,t)=>{base(dt,speed,t);if(walk)walk(dt,speed)}};
}
/* ---- ozz-animation (original C++ library compiled to WebAssembly): sampled walk cycle drives the bones ---- */
let ozzP=null;
function ozzReady(){
  return ozzP||(ozzP=(async()=>{
    await new Promise((res,rej)=>{if(window.Ozz)return res();const sc=document.createElement('script');sc.src='src/vendor/ozz.js';sc.onload=res;sc.onerror=rej;document.head.appendChild(sc)});
    const o=await Ozz.load('src/vendor/ozz.wasm'),f=async u=>new Uint8Array(await (await fetch(u)).arrayBuffer());
    o.loadSkeleton(await f('assets/ozz/skeleton.ozz'));o.walk=o.loadAnimation(await f('assets/ozz/walk.ozz'));return o})().catch(()=>null));
}
function ozzWalker(o,m){
  const bones=o.names.map(n=>m.getObjectByName(n.replace(/[\[\].:\/]/g,'')));
  if(bones.filter(Boolean).length<o.jointCount*.8)return null;
  const dur=o.duration(o.walk),q=new THREE.Quaternion(),p=new THREE.Vector3();let ph=0;
  return (dt,speed)=>{
    const air=Math.min(1,motion.cw+motion.aw+motion.lw),w=(x=>x*x*(3-2*x))(clamp((speed-.4)/.8,0,1))*(1-air);
    if(w<.01)return;
    ph+=dt*clamp(speed/2,.5,2.6)/dur;
    const e=o.evaluate([{id:o.walk,ratio:ph,weight:1}],false);if(!e)return;const L=e.locals;
    for(let j=0;j<bones.length;j++){const b=bones[j];if(!b)continue;
      q.set(L[j*10+3],L[j*10+4],L[j*10+5],L[j*10+6]);b.quaternion.slerp(q,w);
      if(j===0){p.set(L[0],L[1],L[2]);b.position.lerp(p,w)}}
  };
}
const glbBtn=$('glb');
async function loadDefaultCharacter(){
  try{await ensureLoader()}catch(_){return}
  for(const url of ['assets/character.json']){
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

