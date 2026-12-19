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
function resetCamera(){cam.yaw=player.yaw+Math.PI;cam.pitch=.6;cam.dist=9.5}
function camTarget(out){return out.set(player.x,1.25,player.z)}
(function(){const t=camTarget(new THREE.Vector3());cam.look.copy(t);
  cam.pos.set(t.x+Math.sin(cam.yaw)*Math.cos(cam.pitch)*cam.dist,t.y+Math.sin(cam.pitch)*cam.dist,t.z+Math.cos(cam.yaw)*Math.cos(cam.pitch)*cam.dist)})();

const keys={};let runOn=false;
window.addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Space')motion.jumpReq=true;if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault()});
window.addEventListener('keyup',e=>{keys[e.code]=false});

const joy={x:0,y:0},joyEl=document.getElementById('joy'),knob=document.getElementById('knob');let joyId=null;
function joyMove(e){const r=joyEl.getBoundingClientRect(),R=r.width/2;let dx=e.clientX-(r.left+R),dy=e.clientY-(r.top+R);
  const len=Math.hypot(dx,dy),mx=R-6;if(len>mx){dx*=mx/len;dy*=mx/len}
  knob.style.transform=`translate(${dx}px,${dy}px)`;joy.x=dx/mx;joy.y=-dy/mx}
joyEl.addEventListener('pointerdown',e=>{joyId=e.pointerId;joyEl.setPointerCapture(e.pointerId);joyMove(e);e.preventDefault()});
joyEl.addEventListener('pointermove',e=>{if(e.pointerId===joyId)joyMove(e)});
const joyEnd=e=>{if(e.pointerId===joyId){joyId=null;joy.x=joy.y=0;knob.style.transform=''}};
joyEl.addEventListener('pointerup',joyEnd);joyEl.addEventListener('pointercancel',joyEnd);

let dragId=null,lx=0,ly=0;
/* listeners live on #app and filter on the canvas, because the canvas element is replaced after a GPU context loss */
const onCanvas=(t,f,o)=>document.getElementById('app').addEventListener(t,e=>{if(e.target.id==='c')f(e)},o);
onCanvas('pointerdown',e=>{dragId=e.pointerId;lx=e.clientX;ly=e.clientY;e.target.setPointerCapture(e.pointerId)});
onCanvas('pointermove',e=>{if(e.pointerId!==dragId)return;cam.yaw-=(e.clientX-lx)*.006;cam.pitch=clamp(cam.pitch+(e.clientY-ly)*.004,.25,1.2);lx=e.clientX;ly=e.clientY});
['pointerup','pointercancel'].forEach(n=>onCanvas(n,e=>{if(e.pointerId===dragId)dragId=null}));
onCanvas('wheel',e=>{cam.dist=clamp(cam.dist+e.deltaY*.01,6,18);e.preventDefault()},{passive:false});

const $=id=>document.getElementById(id);
$('zin').onclick=()=>cam.dist=clamp(cam.dist-2,6,18);
$('zout').onclick=()=>cam.dist=clamp(cam.dist+2,6,18);
$('reset').onclick=resetCamera;
$('jump').addEventListener('pointerdown',e=>{motion.jumpReq=true;e.preventDefault()});
$('run').onclick=function(){runOn=!runOn;this.setAttribute('aria-pressed',runOn);this.textContent='الركض: '+(runOn?'تشغيل':'إيقاف')};
$('fs').onclick=()=>{const el=document.documentElement;
  if(document.fullscreenElement){document.exitFullscreen&&document.exitFullscreen()}
  else{const f=el.requestFullscreen||el.webkitRequestFullscreen;try{const r=f&&f.call(el);r&&r.catch&&r.catch(()=>{$('fs').textContent='غير متاح هنا'})}catch(_){$('fs').textContent='غير متاح هنا'}}};

