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


/* ---- player stats + HUD binding (stamina / dodge are real; health & XP are driven through VYRA.stats for the combat system) ---- */
const stats={hp:100,maxHp:100,st:100,maxSt:100,level:1,xp:0,xpNext:100,stDelay:0,exhausted:false,
  dodgeT:0,dodgeCd:0,dodgeDir:{x:0,z:0},DODGE_COST:25,DODGE_TIME:.32,DODGE_CD:.9,JUMP_COST:10};
const hudEl={hpFill:$('hpFill'),hpGhost:$('hpGhost'),hpTxt:$('hpTxt'),hpBar:$('hpBar'),stFill:$('stFill'),stBar:$('stBar'),xpFill:$('xpFill'),xpBar:$('xpBar'),
  lvNum:$('lvNum'),lvLabel:$('lvLabel'),dodge:$('dodge'),dodgeCd:$('dodgeCd'),cmp:$('cmpTrack')};
const hudCache={};
function setVar(el,key,v){const k=key+Math.round(v*1000);if(hudCache[key]===k)return;hudCache[key]=k;el.style.setProperty('--v',v)}
function damage(n){stats.hp=clamp(stats.hp-n,0,stats.maxHp)}
function heal(n){stats.hp=clamp(stats.hp+n,0,stats.maxHp)}
function gainXp(n){stats.xp+=n;while(stats.xp>=stats.xpNext){stats.xp-=stats.xpNext;stats.level++;stats.xpNext=Math.round(stats.xpNext*1.35)}}
function tryDodge(){
  if(stats.dodgeT>0||stats.dodgeCd>0||motion.air||stats.st<stats.DODGE_COST)return false;
  let ix=0,iy=0;if(keys.KeyD||keys.ArrowRight)ix+=1;if(keys.KeyA||keys.ArrowLeft)ix-=1;if(keys.KeyW||keys.ArrowUp)iy+=1;if(keys.KeyS||keys.ArrowDown)iy-=1;
  ix+=joy.x;iy+=joy.y;
  const fx=-Math.sin(cam.yaw),fz=-Math.cos(cam.yaw),rx=Math.cos(cam.yaw),rz=-Math.sin(cam.yaw);
  let dx=0,dz=0;const l=Math.hypot(ix,iy);
  if(l>.2){dx=(fx*iy+rx*ix)/l;dz=(fz*iy+rz*ix)/l}else{dx=Math.sin(player.yaw);dz=Math.cos(player.yaw)}   /* no input: dodge forward */
  stats.dodgeDir.x=dx;stats.dodgeDir.z=dz;stats.dodgeT=stats.DODGE_TIME;stats.dodgeCd=stats.DODGE_CD;
  stats.st-=stats.DODGE_COST;stats.stDelay=.9;
  for(let i=0;i<8;i++)spawnPuff();
  return true}
$('dodge').addEventListener('pointerdown',e=>{tryDodge();e.preventDefault()});
window.addEventListener('keydown',e=>{if(e.code==='KeyX'&&!e.repeat&&!e.ctrlKey&&!e.metaKey)tryDodge()});
/* per-frame: regen, exhaustion, bar fills, compass */
(function buildCompass(){const px=2.6,L={0:'ش',90:'ق',180:'ج',270:'غ'};let h='';
  for(let d=-360;d<=360;d+=15){const a=((d%360)+360)%360,big=a%45===0;
    h+=`<i class="t${big?' big':''}" style="left:${d*px}px"></i>`;
    if(a%90===0)h+=`<span class="l${a===0?' n':''}" style="left:${d*px}px">${L[a]}</span>`}
  hudEl.cmp.innerHTML=h;hudEl.cmp.dataset.px=px})();
function updateHud(dt,running,moving){
  if(stats.dodgeT>0)stats.dodgeT=Math.max(0,stats.dodgeT-dt);
  if(stats.dodgeCd>0)stats.dodgeCd=Math.max(0,stats.dodgeCd-dt);
  if(running&&moving){stats.st-=14*dt;stats.stDelay=.7}
  if(stats.stDelay>0)stats.stDelay-=dt;else stats.st+=(moving&&running?0:28)*dt;
  stats.st=clamp(stats.st,0,stats.maxSt);
  if(stats.st<=0)stats.exhausted=true;else if(stats.st>=25)stats.exhausted=false;
  setVar(hudEl.hpFill,'hp',stats.hp/stats.maxHp);setVar(hudEl.hpGhost,'hpg',stats.hp/stats.maxHp);
  setVar(hudEl.stFill,'st',stats.st/stats.maxSt);setVar(hudEl.xpFill,'xp',stats.xp/stats.xpNext);
  const hpT=Math.ceil(stats.hp);if(hudEl.hpTxt.textContent!==String(hpT)){hudEl.hpTxt.textContent=hpT;hudEl.hpBar.setAttribute('aria-valuenow',hpT)}
  hudEl.stBar.classList.toggle('low',stats.exhausted||stats.st<25);
  const lv=String(stats.level);if(hudEl.lvNum.textContent!==lv){hudEl.lvNum.textContent=lv;hudEl.lvLabel.textContent=lv}
  const cd=stats.dodgeCd>0?stats.dodgeCd/stats.DODGE_CD*100:0;const cdK='c'+Math.round(cd);
  if(hudCache.cd!==cdK){hudCache.cd=cdK;hudEl.dodgeCd.style.setProperty('--cd',cd+'%')}
  hudEl.dodge.classList.toggle('off',stats.st<stats.DODGE_COST);
  let th=-cam.yaw*57.2958;th=((th+180)%360+360)%360-180;
  hudEl.cmp.style.transform=`translateX(${-th*hudEl.cmp.dataset.px}px)`}
