'use strict';
/* ===== GLB characters: loader, rigged-humanoid bone animator, swap ===== */
/* Full-body locomotion for the VYRA rig (pelvis, spine_01-03, neck, Head, clavicle, upperarm, lowerarm, hand, thigh, calf, foot).
   Everything is expressed in character space, so bone roll does not matter. Layers: idle weight shift + breathing + fidgets,
   gait synced to ground speed (no foot sliding), upper-body counter rotation, head stabilisation, and crouch / jump / landing. */
/* ===== action clips: keyframed upper-body poses (assets/anim/hero-combat.json), layered over the locomotion ===== */
function easeK(u,k){return k==='in'?u*u:k==='out'?1-(1-u)*(1-u):k==='snap'?1-Math.pow(1-u,4):k==='lin'?u:u*u*(3-2*u)}
function sampleClip(c,t){
  const K=c.keys,out={};let i=0;while(i<K.length-1&&K[i+1].t<=t)i++;
  const a=K[i],b=K[Math.min(i+1,K.length-1)],e=b.t>a.t?easeK(Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t))),b.ease):0;
  const val=(j,ch)=>{for(let q=j;q>=0;q--)if(K[q].v[ch]!==undefined)return K[q].v[ch];for(let q=j;q<K.length;q++)if(K[q].v[ch]!==undefined)return K[q].v[ch]};
  for(const ch of c.channels){const va=val(i,ch),vb=val(Math.min(i+1,K.length-1),ch);out[ch]=va+(vb-va)*e}
  return out}
function blendW(c,t){const bi=c.blendIn||.08,bo=c.blendOut||.15,x=Math.max(0,Math.min(1,t/bi)),y=Math.max(0,Math.min(1,(c.dur-t)/bo));return x*x*(3-2*x)*y*y*(3-2*y)}
function ueRig(model,wrap,k,opt){opt=opt||{};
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
  /* sword (right hand) and shield (left forearm): built from primitives, oriented from the pose the rig is in on the first frame
     (arms hanging): the blade points forward and up in character space, the shield face points away from the body. */
  const cq=new THREE.Quaternion(),cw2=new THREE.Quaternion();
  function charQ(b){b.updateWorldMatrix(true,false);b.getWorldQuaternion(cq);wrap.getWorldQuaternion(cw2);return cq.premultiply(cw2.invert()).clone()}
  function attachProps(){
    const sword=new THREE.Group();   /* the weapon is chosen in applyGear() */
    const shield=new THREE.Group();loadAsset('assets/shield.glb').then(o=>{if(o)shield.add(o.clone(true))});   /* tools/make-shield.mjs */
    const inv=1/k;
    /* sword */
    {const hq=charQ(hdR),bladeL=new THREE.Vector3(0,.35,1).normalize().applyQuaternion(hq.clone().invert());
     const g=new THREE.Group();g.scale.setScalar(inv);g.quaternion.setFromUnitVectors(Y,bladeL);g.add(sword);hdR.add(g);if(opt.holder)opt.holder.sword=sword}
    /* shield: face normal (+Z of the shield) outward, centred slightly forward of the forearm */
    {const fq=charQ(laL),n=new THREE.Vector3(sL,0,.25).normalize().applyQuaternion(fq.clone().invert());
     const g=new THREE.Group();g.scale.setScalar(inv);g.quaternion.setFromUnitVectors(Z,n);g.add(shield);
     const len=new THREE.Vector3();hdL.getWorldPosition(len);laL.worldToLocal(len);g.position.copy(len.multiplyScalar(.45));laL.add(g);if(opt.holder)opt.holder.shield=g}
    if(opt.holder&&opt.holder.ready)opt.holder.ready();
  }
  let phase=0,gW=0,propsReady=false;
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
    /* ---- action layer (clips from assets/anim/hero-combat.json): drives the upper body on top of the locomotion ---- */
    const stt=(typeof stats!=='undefined')?stats:null,CL=(typeof ANIM!=='undefined')?ANIM.clips:{};
    gW+=(((stt&&stt.guard&&!stt.dead)?1:0)-gW)*Math.min(1,dt*10);
    let act=null,aw2=0;
    if(stt&&stt.atkT>0&&stt.atkDur&&CL[stt.clip]){const c=CL[stt.clip],u=c01(1-stt.atkT/stt.atkDur)*c.dur;act=sampleClip(c,u);aw2=blendW(c,u)}
    else if(stt&&stt.flaskT>0&&CL.flask){const c=CL.flask,u=c01(1-stt.flaskT/.9)*c.dur;act=sampleClip(c,u);aw2=blendW(c,u)}
    else if(gW>.01&&CL.guard){act=sampleClip(CL.guard,0);aw2=gW}
    const dg=(stt&&stt.dodgeT>0)?c01(1-stt.dodgeT/stt.DODGE_TIME):-1;
    const mixc=(n,base)=>act&&act[n]!==undefined?lerp(base,act[n],aw2):base;
    /* torso */
    const tilt=lerp(.015+br*.006,.03+.17*g,w),ty=.1+.1*g;
    const pYaw=-s*ty*w,pRoll=lerp(shf*.03,c*.045,w);
    const TW=mixc('tw',0),LN=mixc('ln',0),SD=mixc('sd',0),CR=mixc('cr',0)*lerp(1,.45,w)+(dg>=0?.9:0),LG=mixc('lg',0)*iw,HD=mixc('hd',0);
    pose(pelvis,[[Y,pYaw+TW*.3],[Z,pRoll+SD*.2],[X,mx(tilt*.2,.18,.02)+LN*.25]]);
    shift(pelvis,up.set(mx(lerp(shf*.024,s*.022,w),0,0),mx(lerp(br*.003-.004,-(.014+.05*g)*s*s,w),-.17,.02)-CR*.1,LG));
    pose(s1,[[Y,s*ty*.4*w+TW*.2],[Z,-pRoll*.5+SD*.25],[X,mx(tilt*.25,.12,-.02)+LN*.25]]);
    pose(s2,[[Y,s*ty*.55*w+TW*.25],[Z,SD*.25],[X,mx(tilt*.3,.14,-.05)+LN*.25]]);
    pose(s3,[[Y,s*ty*.5*w+look*.18+TW*.25],[Z,SD*.25],[X,mx(tilt*.3+br*.014*iw,.1,-.07)+LN*.25]]);
    pose(neck,[[Y,look*.3-TW*.1],[X,mx(-tilt*.25,-.08,.0)]]);
    pose(head,[[Y,-.45*ty*s*w+look*.55+Math.sin(t*.5)*.07*iw-TW*.15],[X,mx(-tilt*.55+Math.sin(t*.7)*.02*iw,-.12,-.08)+HD]]);
    /* legs: gait, plus the crouch channel of the action layer */
    const unL=Math.max(0,shf)*iw,unR=Math.max(0,-shf)*iw,Bk=lerp(.5,1.4,g);
    const tL=mx(lerp(-.03-unL*.05,-s*Ah-.06*g,w),-.8,-1.0+.55*fall)-CR*.55,tR=mx(lerp(-.03-unR*.05,s*Ah-.06*g,w),-.8,-.4+.15*fall)-CR*(dg>=0?.55:.3);
    const cL=mx(lerp(.05+unL*.14,.08+Bk*Math.max(0,c),w),1.45,1.4-.5*fall)+CR*.95,cR=mx(lerp(.05+unR*.14,.08+Bk*Math.max(0,-c),w),1.45,.8-.3*fall)+CR*(dg>=0?.95:.6);
    pose(thL,[[X,tL]]);pose(thR,[[X,tR]]);pose(caL,[[X,cL]]);pose(caR,[[X,cR]]);
    pose(ftL,[[X,-(tL+cL)*.8+(1-aT)*.1*g*Math.max(0,-c)]]);pose(ftR,[[X,-(tR+cR)*.8+(1-aT)*.1*g*Math.max(0,c)]]);
    /* arms */
    const aZ=mx(ARM,ARM-.1,.8+.3*fall),aXL=mx(lerp(shf*.015,s*Aa,w),.7,-.5+.3*fall),aXR=mx(lerp(-shf*.015,-s*Aa,w),.7,-.5+.3*fall);
    const eL=mx(lerp(.18+br*.01,.22+.45*g+.35*g*Math.max(0,-s),w),.3,.7),eR=mx(lerp(.18-br*.01,.22+.45*g+.35*g*Math.max(0,s),w),.3,.7);
    pose(cvL,[[Y,sL*s*.05*g*w],[Z,sL*(br*.012*iw+(fe?Math.sin(fu*Math.PI*6)*fe*.07:0))]]);
    pose(cvR,[[Y,-sR*s*.05*g*w],[Z,sR*(br*.012*iw+(fe?Math.sin(fu*Math.PI*6)*fe*.07:0))]]);
    pose(uaL,[[Z,-sL*(mixc('zL',aZ)+.02*br*iw)],[X,mixc('xL',aXL)]]);pose(uaR,[[Z,-sR*(mixc('zR',aZ)+.02*br*iw)],[X,mixc('xR',aXR)]]);
    pose(laL,[[X,-mixc('eL',eL)]]);pose(laR,[[X,-mixc('eR',eR)]]);
    pose(hdL,[[X,-.14-.18*g]]);pose(hdR,[[X,-.14-.18*g+mixc('hR',0)]]);
    if(dg>=0){   /* dodge roll: curl up, the whole body pitches in adoptGLTF's roll group */
      const cu=Math.sin(Math.PI*dg);
      pose(s1,[[X,.5*cu]]);pose(s2,[[X,.4*cu]]);pose(s3,[[X,.3*cu]]);pose(head,[[X,.4*cu]]);
      pose(uaL,[[Z,-sL*.5],[X,-1.2*cu]]);pose(uaR,[[Z,-sR*.5],[X,-1.2*cu]]);pose(laL,[[X,-1.9*cu]]);pose(laR,[[X,-1.9*cu]]);
    }
    if(opt.roll)opt.roll.rotation.x=dg>=0?sst(dg)*Math.PI*2:0;
    if(opt.props&&!propsReady){propsReady=true;attachProps()}
  };
}
function adoptGLTF(gltf,opts){opts=opts||{};
  {const ic=gltf.scene.getObjectByName('Icosphere');if(ic)ic.parent.remove(ic)}   /* helper mesh exported with the model */
  const m=gltf.scene,box=new THREE.Box3().setFromObject(m),k=CHAR_H/(box.max.y-box.min.y);
  const wrap=new THREE.Group(),rollG=new THREE.Group();wrap.add(rollG);rollG.add(m);m.scale.multiplyScalar(k);rollG.position.y=.9;m.position.y=-box.min.y*k-.9;   /* rollG pitches the body for the dodge roll */
  m.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;
    if(o.material)o.material=enhanceCharacterMaterial(o.material);   /* see visual.js */
    if(/Hair|Eyes|Eyebrows/.test(o.name)&&o.material){o.material.polygonOffset=true;o.material.polygonOffsetFactor=-2;o.material.polygonOffsetUnits=-2}}});
  let tick=null;
  const holder={},loco=ueRig(m,wrap,k,{roll:rollG,props:!!opts.props,holder});
  if(gltf.animations&&gltf.animations.length){
    const mx=new THREE.AnimationMixer(m),acts={};
    gltf.animations.forEach(a=>{const n=a.name.toLowerCase();if(/idle|stand|breath/.test(n))acts.idle=mx.clipAction(a);else if(/walk|run/.test(n)&&!acts.walk)acts.walk=mx.clipAction(a)});
    let cur=acts.idle||acts.walk||mx.clipAction(gltf.animations[0]);cur.play();
    if(loco&&acts.idle&&!acts.walk){tick=(dt,speed,t)=>{mx.update(dt);loco(dt,speed,t)}}   /* idle clip + procedural walk */
    else tick=(dt,speed)=>{const want=speed>.5?(acts.walk||acts.idle||cur):(acts.idle||acts.walk||cur);
      if(want!==cur){want.reset().play();cur.crossFadeTo(want,.25,false);cur=want}mx.update(dt)};
  }else{tick=loco||function(){}}
  const ch={root:wrap,update:tick||function(){},model:m,gear:opts.props?holder:null};if(ch.gear)holder.ready=()=>applyGear(ch);
  return ch;
}

/* ===== gear: outfits (armor.glb, tools/make-armor.mjs), weapon choice, shield ===== */
const OUTFITS={none:'بدون',leather:'جلد',plate:'حديد',knight:'فارس'},WEAPONS={sword:'سيف الاستوديو',longsword:'السيف الطويل'};
const GEAR={outfit:'knight',weapon:'sword',shield:true};
try{const g=JSON.parse(localStorage.getItem('vyra.gear')||'{}');if(OUTFITS[g.outfit])GEAR.outfit=g.outfit;if(WEAPONS[g.weapon])GEAR.weapon=g.weapon;if(typeof g.shield==='boolean')GEAR.shield=g.shield}catch(_){}
const assetCache={};
function loadAsset(url,fix){return assetCache[url]||(assetCache[url]=fetch(url).then(r=>{if(!r.ok)throw new Error(url);return r.arrayBuffer()}).then(parseGLB).then(g=>{g.scene.traverse(o=>{if(o.isMesh){o.castShadow=true;if(fix)fix(o)}});return g.scene}).catch(e=>{console.warn('[gear]',e);return null}))}
let curChar=null;
function useChar(c){setCharacter(c);curChar=c;applyGear(c)}
function weaponObject(id){
  if(id==='longsword')return loadAsset('assets/longsword.glb').then(sc=>{if(!sc)return null;
    /* the file has the blade at -Y and the grip near y=1.0: flip it so the blade points +Y and put the grip in the fist */
    const inner=sc.clone(true);inner.position.y=-1.0;const w=new THREE.Group();w.rotation.z=Math.PI;w.add(inner);return w});
  return loadAsset('assets/sword.glb',o=>{o.material=enhanceCharacterMaterial(o.material)}).then(sc=>sc&&sc.clone(true));
}
let weaponTok=0;
function applyGear(ch){
  ch=ch||curChar;if(!ch||!ch.gear)return;const h=ch.gear;
  if(h.shield)h.shield.visible=GEAR.shield;
  if(h.sword){const tok=++weaponTok;weaponObject(GEAR.weapon).then(o=>{if(tok!==weaponTok||!o)return;h.sword.clear();h.sword.add(o)})}
  const showSet=()=>{for(const a of ch.armor)a.mesh.visible=a.sets.includes(GEAR.outfit)};
  if(ch.armor){showSet();return}
  if(GEAR.outfit==='none')return;
  ch.armor=[];loadAsset('assets/armor.glb').then(sc=>{if(!sc)return;
    const srcs=[];sc.traverse(o=>{if(o.isMesh&&o.name.includes('|'))srcs.push(o)});
    for(const src of srcs){const [bone,,sets]=src.name.split('|'),b=ch.model.getObjectByName(bone);if(!b)continue;
      const mesh=src.clone();mesh.frustumCulled=false;b.add(mesh);ch.armor.push({mesh,sets:sets.split(',')})}
    showSet()});
}
function setGear(patch){Object.assign(GEAR,patch);try{localStorage.setItem('vyra.gear',JSON.stringify(GEAR))}catch(_){}applyGear(curChar);refreshGearUi()}
let refreshGearUi=()=>{};
(function buildGearUi(){
  const menu=$('menu'),anchor=$('glb');if(!menu||!anchor)return;
  const box=document.createElement('div');box.className='gear';box.setAttribute('role','group');box.setAttribute('aria-label','التجهيزات');
  const row=(title,map,key)=>{const t=document.createElement('div');t.className='gear-t';t.textContent=title;box.appendChild(t);
    return Object.entries(map).map(([id,label])=>{const b=document.createElement('button');b.type='button';b.className='mitem';b.textContent=label;b.onclick=()=>setGear({[key]:id});b.dataset.k=key;b.dataset.v=id;box.appendChild(b);return b})};
  row('اللبس',OUTFITS,'outfit');row('السلاح',WEAPONS,'weapon');
  const sh=document.createElement('button');sh.type='button';sh.className='mitem';sh.textContent='الدرع';sh.onclick=()=>setGear({shield:!GEAR.shield});sh.dataset.k='shield';box.appendChild(sh);
  refreshGearUi=()=>{box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k==='shield'?GEAR.shield:GEAR[b.dataset.k]===b.dataset.v)))};
  refreshGearUi();menu.insertBefore(box,anchor);
})();
const glbBtn=$('glb');
async function fetchWithProgress(url,ms,onProgress){
  const ctl=new AbortController();let timer;const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),ms)};arm();   /* idle timeout */
  try{
    const r=await fetch(url,{signal:ctl.signal});if(!r.ok)throw new Error('HTTP '+r.status+' '+url);
    const total=+r.headers.get('content-length')||0,rd=r.body.getReader(),parts=[];let got=0;
    for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);got+=value.length;arm();onProgress(total?Math.min(.95,got/total):Math.min(.9,got/12e6))}
    const all=new Uint8Array(got);let o=0;for(const p of parts){all.set(p,o);o+=p.length}
    return all;
  }finally{clearTimeout(timer)}
}
const CHARS={
  hero:{label:'البطل',url:'assets/hero.glb',packed:false},
  classic:{label:'الكلاسيكي',url:'assets/character.json',packed:true}
};
const charCache={};let charId='hero';
try{const v=localStorage.getItem('vyra.char');if(CHARS[v])charId=v}catch(_){}
function parseGLB(buf){return new Promise((res,rej)=>new GLTFLoader().parse(buf,'',res,rej))}
async function loadCharacter(id,onProgress){
  if(charCache[id])return charCache[id];
  const d=CHARS[id],bytes=await fetchWithProgress(d.url,30000,f=>onProgress&&onProgress(f*.8));
  let buf=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  if(d.packed){
    const bin=atob(JSON.parse(new TextDecoder().decode(bytes)).data),u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);buf=u8.buffer}
  onProgress&&onProgress(.9);
  return charCache[id]=adoptGLTF(await parseGLB(buf),{props:id==='hero'});
}
async function loadDefaultCharacter(){
  loading.stage('character');loading.item('الشخصية: '+CHARS[charId].url);
  try{useChar(await loadCharacter(charId,f=>loading.progress('character',f)))}
  catch(e){
    console.warn('default character failed',e);
    if(charId!=='classic'){try{charId='classic';useChar(await loadCharacter('classic'))}catch(e2){console.warn(e2)}}
    loading.warn('تعذّر تحميل الشخصية الأصلية، تم استخدام شخصية بديلة.');
  }finally{loading.complete('character');refreshCharBtn()}
}
const charBtn=$('charSwitch');let switching=false;
function refreshCharBtn(){if(charBtn)charBtn.querySelector('.lbl').textContent='الشخصية: '+CHARS[charId].label}
async function switchCharacter(){
  if(switching)return;switching=true;
  const next=charId==='hero'?'classic':'hero';
  if(charBtn)charBtn.querySelector('.lbl').textContent='جارٍ التحميل…';
  try{useChar(await loadCharacter(next));charId=next;try{localStorage.setItem('vyra.char',next)}catch(_){}}
  catch(e){console.warn('character switch failed',e)}
  switching=false;refreshCharBtn();
}
if(charBtn)charBtn.onclick=switchCharacter;
addEventListener('keydown',e=>{if(e.code==='KeyV'&&!e.repeat&&!e.ctrlKey&&!e.metaKey)switchCharacter()});
glbBtn.onclick=()=>$('glbIn').click();
$('glbIn').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;glbBtn.textContent='جارٍ التحميل…';
  try{const buf=await f.arrayBuffer();
    new GLTFLoader().parse(buf,'',g=>{useChar(adoptGLTF(g,{props:true}));glbBtn.textContent='استبدال بـ GLB'},()=>{glbBtn.textContent='ملف غير صالح'})}
  catch(_){glbBtn.textContent='تعذر التحميل'}
  e.target.value='';
};
loadDefaultCharacter();

