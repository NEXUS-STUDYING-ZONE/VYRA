'use strict';
/* ============ 8. PLAYER, CAMERA, INPUT ============ */
const player={x:-3,z:13,yaw:Math.atan2(3,-13),speed:0};
const playerGroup=new THREE.Group();scene.add(playerGroup);
const leanGroup=new THREE.Group();playerGroup.add(leanGroup);
let character=null,mixer=null;
function setCharacter(c){
  if(character)leanGroup.remove(character.root);
  character=c;leanGroup.add(c.root);
}
setCharacter({root:new THREE.Group(),update(){}});   /* empty until the GLB loads */

const cam={yaw:player.yaw+Math.PI,pitch:.6,dist:9.5,pos:new THREE.Vector3(),look:new THREE.Vector3()};
function resetCamera(){cam.yaw=player.yaw+Math.PI;cam.pitch=.6;cam.dist=9.5;if(cam.pan)cam.pan.set(0,0,0)}
function camTarget(out){return out.set(player.x,1.25,player.z)}
(function(){const t=camTarget(new THREE.Vector3());cam.look.copy(t);
  cam.pos.set(t.x+Math.sin(cam.yaw)*Math.cos(cam.pitch)*cam.dist,t.y+Math.sin(cam.pitch)*cam.dist,t.z+Math.cos(cam.yaw)*Math.cos(cam.pitch)*cam.dist)})();

const keys={};let runOn=false;
window.addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Space')motion.jumpReq=true;if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault()});
window.addEventListener('keyup',e=>{keys[e.code]=false});
/* a key released while the tab/window was unfocused never fires keyup: clear everything so the character does not keep walking */
const clearKeys=()=>{for(const k in keys)keys[k]=false};
window.addEventListener('blur',clearKeys);document.addEventListener('visibilitychange',()=>{if(document.hidden)clearKeys()});

const joy={x:0,y:0},joyEl=document.getElementById('joy'),knob=document.getElementById('knob');let joyId=null;
function joyMove(e){const r=joyEl.getBoundingClientRect(),R=r.width/2;let dx=e.clientX-(r.left+R),dy=e.clientY-(r.top+R);
  const len=Math.hypot(dx,dy),mx=R-6;if(len>mx){dx*=mx/len;dy*=mx/len}
  knob.style.transform=`translate(${dx}px,${dy}px)`;joy.x=dx/mx;joy.y=-dy/mx}
joyEl.addEventListener('pointerdown',e=>{joyId=e.pointerId;joyEl.setPointerCapture(e.pointerId);joyMove(e);e.preventDefault()});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joyId)joyMove(e)});
const joyEnd=e=>{if(e.pointerId===joyId){joyId=null;joy.x=joy.y=0;knob.style.transform=''}};
joyEl.addEventListener('pointerup',joyEnd);joyEl.addEventListener('pointercancel',joyEnd);

/* camera: 1 finger / left mouse = orbit, 2 fingers = pinch zoom + pan, right/middle mouse = pan, wheel = zoom */
cam.pan=new THREE.Vector3();
const ptrs=new Map();let pinchD=0,pinchX=0,pinchY=0;
/* listeners live on #app and filter on the canvas, because the canvas element is replaced after a GPU context loss */
const onCanvas=(t,f,o)=>document.getElementById('app').addEventListener(t,e=>{if(e.target.id==='c')f(e)},o);
const ZMIN=2.5,ZMAX=30,PAN_R=30;
function panBy(dx,dy){const k=cam.dist*.0016,sy=Math.sin(cam.yaw),cy=Math.cos(cam.yaw);
  /* drag right -> world moves right (target moves left); drag down -> target moves away from the camera */
  cam.pan.x+=(-dx*cy-dy*sy)*k;cam.pan.z+=(dx*sy-dy*cy)*k;
  const l=Math.hypot(cam.pan.x,cam.pan.z);if(l>PAN_R){cam.pan.x*=PAN_R/l;cam.pan.z*=PAN_R/l}}
function mid(){const v=[...ptrs.values()];return[(v[0].x+v[1].x)/2,(v[0].y+v[1].y)/2,Math.hypot(v[0].x-v[1].x,v[0].y-v[1].y)]}
onCanvas('pointerdown',e=>{e.target.setPointerCapture(e.pointerId);ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,b:e.button});
  if(ptrs.size===2){const m=mid();pinchX=m[0];pinchY=m[1];pinchD=m[2]}});
onCanvas('pointermove',e=>{const q=ptrs.get(e.pointerId);if(!q)return;const dx=e.clientX-q.x,dy=e.clientY-q.y;q.x=e.clientX;q.y=e.clientY;
  if(ptrs.size>=2){const m=mid();if(pinchD>0)cam.dist=clamp(cam.dist*pinchD/m[2],ZMIN,ZMAX);panBy(m[0]-pinchX,m[1]-pinchY);pinchX=m[0];pinchY=m[1];pinchD=m[2]}
  else if(q.b===1||q.b===2){panBy(dx,dy)}
  else{cam.yaw-=dx*.006;cam.pitch=clamp(cam.pitch+dy*.004,.02,1.5)}});
['pointerup','pointercancel'].forEach(n=>onCanvas(n,e=>{ptrs.delete(e.pointerId);if(ptrs.size===1){const q=[...ptrs.values()][0];q.b=0}}));
onCanvas('contextmenu',e=>e.preventDefault());
onCanvas('wheel',e=>{cam.dist=clamp(cam.dist*Math.exp(e.deltaY*.0012),ZMIN,ZMAX);e.preventDefault()},{passive:false});

const $=id=>document.getElementById(id);
$('reset').onclick=resetCamera;
$('jump').addEventListener('pointerdown',e=>{motion.jumpReq=true;e.preventDefault()});
$('run').onclick=function(){runOn=!runOn;this.setAttribute('aria-pressed',runOn)};
$('fs').onclick=()=>{const el=document.documentElement;
  if(document.fullscreenElement){document.exitFullscreen&&document.exitFullscreen()}
  else{const f=el.requestFullscreen||el.webkitRequestFullscreen;try{const r=f&&f.call(el);r&&r.catch&&r.catch(()=>{$('fs').textContent='غير متاح هنا'})}catch(_){$('fs').textContent='غير متاح هنا'}}};


/* ---- combat-facing player state + HUD binding ----
   Real now: stamina, dodge, guard (hold), healing flask, lock-on, death/respawn. Waiting for a combat system: damage dealt/received,
   souls and boss data. Those are driven through VYRA.damage / heal / gainSouls / boss(), and attacks fire a 'vyra:attack' event. */
const stats={hp:100,maxHp:100,st:100,maxSt:100,souls:0,flasks:3,maxFlasks:3,stDelay:0,exhausted:false,
  dodgeT:0,dodgeCd:0,dodgeDir:{x:0,z:0},atkT:0,clip:null,queued:null,hitOn:false,comboT:0,guard:false,flaskT:0,healLeft:0,dead:false,deadT:0,lock:null,hurt:0,
  DODGE_COST:25,DODGE_TIME:.32,DODGE_CD:.9,JUMP_COST:10,LIGHT_COST:15,HEAVY_COST:30};
const hudEl={hpFill:$('hpFill'),hpGhost:$('hpGhost'),hpBar:$('hpBar'),stFill:$('stFill'),stBar:$('stBar'),dodge:$('dodge'),dodgeCd:$('dodgeCd'),
  flask:$('flask'),flaskN:$('flaskN'),guard:$('guard'),lock:$('lock'),reticle:$('reticle'),hurt:$('hurt'),death:$('death'),
  souls:$('soulsNum'),soulsGain:$('soulsGain'),boss:$('boss'),bossName:$('bossName'),bossFill:$('bossFill'),bossGhost:$('bossGhost'),light:$('light'),heavy:$('heavy')};
const hudCache={};
function setVar(el,key,v){const k=Math.round(v*500);if(hudCache[key]===k)return;hudCache[key]=k;el.style.setProperty('--v',v)}
function spent(btn){btn.classList.add('spent');setTimeout(()=>btn.classList.remove('spent'),280)}
const ANIM={clips:{}};
fetch('assets/anim/hero-combat.json').then(r=>r.json()).then(j=>{for(const [n,c] of Object.entries(j.clips)){c.channels=[...new Set(c.keys.flatMap(k=>Object.keys(k.v)))];ANIM.clips[n]=c}}).catch(e=>console.warn('[anim] clips unavailable',e));
const moveMul=()=>(stats.guard?.55:1)*(stats.atkT>0?.35:1)*(stats.flaskT>0?.4:1);
function damage(n,o={}){if(stats.dead)return;
  if(stats.guard&&!o.unblockable&&stats.st>0){stats.st=Math.max(0,stats.st-n*.8);stats.stDelay=1;n*=.3}   /* a raised guard absorbs most of the hit and costs stamina */
  stats.hp=clamp(stats.hp-n,0,stats.maxHp);stats.hurt=1;if(stats.hp<=0)die()}
function heal(n){stats.hp=clamp(stats.hp+n,0,stats.maxHp)}
function gainSouls(n){stats.souls+=n;hudEl.soulsGain.textContent='+'+n;hudEl.soulsGain.classList.add('on');clearTimeout(gainSouls.t);gainSouls.t=setTimeout(()=>hudEl.soulsGain.classList.remove('on'),1400)}
function boss(name,hp,max){if(!name){hudEl.boss.hidden=true;return}
  if(hudEl.boss.hidden){hudEl.boss.hidden=false;hudEl.bossName.textContent=name}
  const v=clamp(hp/max,0,1);hudEl.bossFill.style.setProperty('--v',v);hudEl.bossGhost.style.setProperty('--v',v)}
function die(){stats.dead=true;stats.deadT=4.2;setGuard(false);stats.lock=null;hudEl.death.hidden=false}
function respawn(){stats.dead=false;stats.hp=stats.maxHp;stats.st=stats.maxSt;stats.flasks=stats.maxFlasks;stats.hurt=0;hudEl.death.hidden=true;
  player.x=-3;player.z=13;resetCamera()}
const busy=()=>stats.dead||stats.dodgeT>0||stats.atkT>0||stats.flaskT>0||motion.air;
function tryDodge(){
  const canCancel=stats.atkT>0&&stats.atkDur-stats.atkT>=((ANIM.clips[stats.clip]||{}).cancel||stats.atkDur*.7)*.8;
  if(canCancel){stats.atkT=0;stats.clip=null;stats.queued=null}
  if(busy()||stats.dodgeCd>0||stats.st<stats.DODGE_COST){spent(hudEl.dodge);return false}
  let ix=0,iy=0;if(keys.KeyD||keys.ArrowRight)ix+=1;if(keys.KeyA||keys.ArrowLeft)ix-=1;if(keys.KeyW||keys.ArrowUp)iy+=1;if(keys.KeyS||keys.ArrowDown)iy-=1;
  ix+=joy.x;iy+=joy.y;
  const fx=-Math.sin(cam.yaw),fz=-Math.cos(cam.yaw),rx=Math.cos(cam.yaw),rz=-Math.sin(cam.yaw);
  let dx=0,dz=0;const l=Math.hypot(ix,iy);
  if(l>.2){dx=(fx*iy+rx*ix)/l;dz=(fz*iy+rz*ix)/l}else{dx=Math.sin(player.yaw);dz=Math.cos(player.yaw)}   /* no input: dodge forward */
  stats.dodgeDir.x=dx;stats.dodgeDir.z=dz;stats.dodgeT=stats.DODGE_TIME;stats.dodgeCd=stats.DODGE_CD;
  stats.st-=stats.DODGE_COST;stats.stDelay=.9;for(let i=0;i<8;i++)spawnPuff();return true}
let lastLight=0;
function startAttack(name){
  const heavy=name==='heavy',cost=heavy?stats.HEAVY_COST:stats.LIGHT_COST;
  if(stats.st<cost){spent(heavy?hudEl.heavy:hudEl.light);return false}
  const c=ANIM.clips[name],dur=c?c.dur:(heavy?1.05:.6);
  stats.st-=cost;stats.stDelay=.8;stats.clip=name;stats.atkDur=dur;stats.atkT=dur;stats.atkHeavy=heavy;stats.queued=null;stats.hitOn=false;
  if(!heavy)lastLight=name==='light1'?1:2;else lastLight=0;
  slashFx(heavy);
  window.dispatchEvent(new CustomEvent('vyra:attack',{detail:{heavy,clip:name,x:player.x,z:player.z,yaw:player.yaw}}));return true}
function attack(heavy){
  if(stats.dead||stats.dodgeT>0||stats.flaskT>0||motion.air)return;
  if(stats.atkT>0){stats.queued=heavy?'heavy':'light';return}                       /* input buffer: acted on when the cancel window opens */
  startAttack(heavy?'heavy':(stats.comboT>0&&lastLight===1?'light2':'light1'))}
function setGuard(on){on=on&&!stats.dead;if(stats.guard===on)return;stats.guard=on;hudEl.guard.setAttribute('aria-pressed',on);hudEl.guard.classList.toggle('on',on)}
function useFlask(){if(busy()||stats.flasks<=0||stats.hp>=stats.maxHp){spent(hudEl.flask);return}
  stats.flasks--;stats.flaskT=.9;stats.healLeft=45}
function toggleLock(){
  if(stats.lock){stats.lock=null;return}
  let best=null,bd=18;for(const t of lockTargets){const d=Math.hypot(t.x-player.x,t.z-player.z);if(d<bd){bd=d;best=t}}
  if(best)stats.lock=best;else spent(hudEl.lock)}
function bind(btn,fn){btn.addEventListener('pointerdown',e=>{fn();e.preventDefault()});btn.addEventListener('click',e=>{if(e.detail===0)fn()})}
bind($('dodge'),tryDodge);bind(hudEl.light,()=>attack(false));bind(hudEl.heavy,()=>attack(true));bind(hudEl.flask,useFlask);bind(hudEl.lock,toggleLock);
hudEl.guard.addEventListener('pointerdown',e=>{setGuard(true);hudEl.guard.setPointerCapture(e.pointerId);e.preventDefault()});
['pointerup','pointercancel'].forEach(n=>hudEl.guard.addEventListener(n,()=>setGuard(false)));
window.addEventListener('keydown',e=>{if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='KeyX')tryDodge();else if(e.code==='KeyJ')attack(false);else if(e.code==='KeyK')attack(true);else if(e.code==='KeyR')useFlask();
  else if(e.code==='KeyT')toggleLock();else if(e.code==='KeyL')setGuard(true)});
window.addEventListener('keyup',e=>{if(e.code==='KeyL')setGuard(false)});
window.addEventListener('blur',()=>setGuard(false));
const _lp=new THREE.Vector3();let soulsShown=0;
function updateHud(dt,running,moving){
  if(stats.comboT>0)stats.comboT-=dt;
  if(stats.atkT>0){
    const el=stats.atkDur-stats.atkT,c=ANIM.clips[stats.clip];
    stats.hitOn=!!(c&&c.active&&el>=c.active[0]&&el<=c.active[1]);
    if(stats.queued&&el>=(c?c.cancel:stats.atkDur*.7)){const q=stats.queued;stats.queued=null;startAttack(q==='heavy'?'heavy':(lastLight===1?'light2':'light1'))}
  }else if(stats.clip){stats.clip=null;stats.hitOn=false;if(!stats.atkHeavy)stats.comboT=.45}
  for(const k of ['dodgeT','dodgeCd','atkT','flaskT'])if(stats[k]>0)stats[k]=Math.max(0,stats[k]-dt);
  if(stats.healLeft>0){const h=Math.min(stats.healLeft,50*dt);stats.healLeft-=h;heal(h)}
  if(stats.dead){stats.deadT-=dt;if(stats.deadT<=0)respawn()}
  if(running&&moving&&!stats.guard){stats.st-=14*dt;stats.stDelay=.7}
  if(stats.stDelay>0)stats.stDelay-=dt;else stats.st+=((running&&moving)?0:(stats.guard?10:28))*dt;
  stats.st=clamp(stats.st,0,stats.maxSt);
  if(stats.st<=0)stats.exhausted=true;else if(stats.st>=25)stats.exhausted=false;
  if(stats.hurt>0)stats.hurt=Math.max(0,stats.hurt-dt*1.6);
  setVar(hudEl.hpFill,'hp',stats.hp/stats.maxHp);setVar(hudEl.hpGhost,'hpg',stats.hp/stats.maxHp);setVar(hudEl.stFill,'st',stats.st/stats.maxSt);
  const hpN=String(Math.ceil(stats.hp));if(hudEl.hpBar.getAttribute('aria-valuenow')!==hpN)hudEl.hpBar.setAttribute('aria-valuenow',hpN);
  hudEl.stBar.classList.toggle('low',stats.exhausted||stats.st<25);
  const low=stats.hp/stats.maxHp<.3?(.3-stats.hp/stats.maxHp)/.3*.55:0,ho=Math.round(Math.min(1,Math.max(stats.hurt*.9,low))*50)/50;
  if(hudCache.ho!==ho){hudCache.ho=ho;hudEl.hurt.style.opacity=ho}
  const cd=stats.dodgeCd>0?stats.dodgeCd/stats.DODGE_CD*100:0,cdK=Math.round(cd);
  if(hudCache.cd!==cdK){hudCache.cd=cdK;hudEl.dodgeCd.style.setProperty('--cd',cd+'%')}
  hudEl.dodge.classList.toggle('spent',stats.st<stats.DODGE_COST&&stats.dodgeCd<=0);
  if(hudCache.fn!==stats.flasks){hudCache.fn=stats.flasks;hudEl.flaskN.textContent=stats.flasks;hudEl.flask.classList.toggle('empty',stats.flasks<=0)}
  soulsShown+=(stats.souls-soulsShown)*Math.min(1,dt*6);if(Math.abs(stats.souls-soulsShown)<.5)soulsShown=stats.souls;
  const sn=Math.round(soulsShown).toLocaleString('en-US');if(hudCache.sn!==sn){hudCache.sn=sn;hudEl.souls.textContent=sn}
  /* lock-on: face the target, show a reticle, release when it is out of range */
  const t=stats.lock;
  if(t&&Math.hypot(t.x-player.x,t.z-player.z)>22)stats.lock=null;
  if(stats.lock){const dx=t.x-player.x,dz=t.z-player.z;let d=Math.atan2(-dx,-dz)-cam.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));
    cam.yaw+=d*Math.min(1,dt*6);cam.pitch=lerp(cam.pitch,.42,Math.min(1,dt*3));
    _lp.set(t.x,t.y,t.z).project(camera);
    if(_lp.z<1){hudEl.reticle.hidden=false;hudEl.reticle.style.transform=`translate(${(_lp.x*.5+.5)*innerWidth}px,${(-_lp.y*.5+.5)*innerHeight}px)`}else hudEl.reticle.hidden=true}
  else if(!hudEl.reticle.hidden)hudEl.reticle.hidden=true;
  if(hudCache.lk!==!!stats.lock){hudCache.lk=!!stats.lock;hudEl.lock.setAttribute('aria-pressed',!!stats.lock)}}
