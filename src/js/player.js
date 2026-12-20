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

