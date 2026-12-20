'use strict';
/* ============ 10. LOOP ============ */
function resize(){const a=$('app'),w=a.clientWidth,h=a.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
window.addEventListener('resize',resize);resize();

const clock={t:performance.now(),getDelta(){const n=performance.now(),d=(n-this.t)/1000;this.t=n;return d}};let turn=0,prevSpeed=0,puffT=0,elapsed=0,frames=0,fpsT=0,quality=0,loaded=false;
const tmp=new THREE.Vector3(),tgt=new THREE.Vector3(),look=new THREE.Vector3(),fpsChip=$('fpsChip');
for(let i=0;i<gfx.profile.pointLights;i++){const l=lightColor(0xffa050,new THREE.PointLight(0,2.4*PL_K,26,2));scene.add(l);poolLights.push({l,src:i});l.position.copy(lightSrc[i].p)}
function frame(){
  requestAnimationFrame(frame);
  if(gfx.lost){clock.getDelta();return}              /* GPU context lost: wait for recovery */
  const dt=Math.min(clock.getDelta(),.05);elapsed+=dt;

  /* input -> world direction relative to the camera */
  let ix=joy.x,iy=joy.y;
  if(keys.KeyD||keys.ArrowRight)ix+=1;if(keys.KeyA||keys.ArrowLeft)ix-=1;
  if(keys.KeyW||keys.ArrowUp)iy+=1;if(keys.KeyS||keys.ArrowDown)iy-=1;
  if(keys.KeyQ)cam.yaw+=dt*1.6;if(keys.KeyE)cam.yaw-=dt*1.6;
  if(stats.dead){ix=0;iy=0}
  let mag=Math.min(1,Math.hypot(ix,iy));
  const fx=-Math.sin(cam.yaw),fz=-Math.cos(cam.yaw),rx=Math.cos(cam.yaw),rz=-Math.sin(cam.yaw);
  let dx=0,dz=0;
  if(mag>.08){const l=Math.hypot(ix,iy);ix/=l;iy/=l;dx=fx*iy+rx*ix;dz=fz*iy+rz*ix}else mag=0;
  const wantRun=(runOn||keys.ShiftLeft||keys.ShiftRight)&&!stats.exhausted&&!stats.guard&&stats.atkT<=0;
  let want=mag*(wantRun?6:3.2)*moveMul();
  if(stats.dodgeT>0){dx=stats.dodgeDir.x;dz=stats.dodgeDir.z;mag=1;want=4+9*(stats.dodgeT/stats.DODGE_TIME);player.speed=want}   /* dodge: a short, decelerating burst */
  else player.speed+=(want-player.speed)*Math.min(1,dt*10);
  let moved=0;
  if(mag>0){
    let ty=Math.atan2(dx,dz),d=ty-player.yaw;d=Math.atan2(Math.sin(d),Math.cos(d));player.yaw+=d*Math.min(1,dt*12);turn=d*Math.min(1,dt*12)/Math.max(dt,1e-3);
    const r=physics.move(dx*player.speed*dt,dz*player.speed*dt);
    moved=Math.hypot(r[0]-player.x,r[1]-player.z)/Math.max(dt,1e-4);
    player.x=r[0];player.z=r[1];
    if(moved<player.speed*.35)player.speed=lerp(player.speed,moved,.5);
  }else if(player.speed>.01){player.speed*=.8}
  /* what the animation sees is the speed actually travelled, so pushing against a wall (or a stuck key) never plays a walk cycle in place */
  player.vis=lerp(player.vis||0,moved,Math.min(1,dt*12));if(player.vis<.2)player.vis=0;
  updateHud(dt,wantRun&&player.vis>3.5,player.vis>.5);
  physics.step();

  /* jump: crouch -> launch -> air -> land */
  const onGround=!motion.air&&motion.y<=0;
  if(motion.jumpReq){motion.jumpReq=false;if(onGround&&motion.crouchT<=0&&motion.landT<=.12&&!stats.dead&&stats.dodgeT<=0&&stats.st>=stats.JUMP_COST){motion.crouchT=.16;stats.st-=stats.JUMP_COST;stats.stDelay=.7}}
  if(motion.crouchT>0){motion.crouchT-=dt;if(motion.crouchT<=0){motion.vy=6.6;motion.air=true;motion.y=.001}}
  if(motion.air){motion.vy-=18*dt;motion.y+=motion.vy*dt;
    if(motion.y<=0){motion.y=0;motion.air=false;motion.landT=.24;motion.vy=0;spawnLanding()}}
  if(motion.landT>0)motion.landT-=dt;
  motion.cw=motion.crouchT>0?sstep01(1-motion.crouchT/.16):0;
  motion.lw=motion.landT>0?sstep01(motion.landT/.24):0;
  motion.aw=motion.air?Math.min(1,motion.aw+dt*9):Math.max(0,motion.aw-dt*14);

  playerGroup.position.set(player.x,motion.y,player.z);playerGroup.rotation.y=player.yaw;
  turn*=.85;
  const accel=(player.speed-prevSpeed)/Math.max(dt,1e-3);prevSpeed=player.speed;
  const kk=Math.min(1,dt*8),lx=clamp(accel*.012,-.12,.12),lz=-clamp(turn*.03,-.12,.12);
  leanGroup.rotation.x+=(lx-leanGroup.rotation.x)*kk;leanGroup.rotation.z+=(lz-leanGroup.rotation.z)*kk;
  puffT-=dt;if(player.vis>2.4&&puffT<=0){puffT=player.vis>5?.09:.16;spawnPuff()}
  updatePuffs(dt);
  character&&character.update(dt,player.vis,elapsed);

  /* third-person camera */
  camTarget(tgt);tgt.add(cam.pan);
  const sN=Math.min(1,player.speed/6);                 /* aim above the character (lower-third framing) plus look-ahead */
  look.set(player.x+Math.sin(player.yaw)*1.4*sN+cam.pan.x,2.5,player.z+Math.cos(player.yaw)*1.4*sN+cam.pan.z);
  cam.look.lerp(look,1-Math.exp(-4*dt));
  const cp=Math.cos(cam.pitch);
  tmp.set(tgt.x+Math.sin(cam.yaw)*cp*cam.dist,tgt.y+Math.sin(cam.pitch)*cam.dist,tgt.z+Math.cos(cam.yaw)*cp*cam.dist);
  tmp.x=clamp(tmp.x,-W/2+1,W/2-1);tmp.z=clamp(tmp.z,-D/2+1,D/2-1);tmp.y=Math.min(tmp.y,WALL_H-1.8);
  cam.pos.lerp(tmp,1-Math.exp(-4.2*dt));
  camera.position.copy(cam.pos);camera.lookAt(cam.look);
  {const f=55+(stats.dodgeT>0?6:0);if(Math.abs(camera.fov-f)>.05){camera.fov+=(f-camera.fov)*Math.min(1,dt*14);camera.updateProjectionMatrix()}}

  /* light follows player so shadows stay sharp */
  {const texel=2*gfx.profile.shadowExtent/gfx.profile.shadowMap,sx=Math.round(player.x/texel)*texel,sz=Math.round(player.z/texel)*texel;   /* snap to the shadow-map grid: no crawling edges */
  sun.position.set(sx+SUN_OFF.x,SUN_OFF.y,sz+SUN_OFF.z);sun.target.position.set(sx,0,sz)}

  /* ambience */
  /* four real point lights glide between the sources nearest the player */
  {const near=lightSrc.map((q,i)=>[(q.p.x-player.x)**2+(q.p.z-player.z)**2,i]).sort((a,b)=>a[0]-b[0]).slice(0,poolLights.length).map(a=>a[1]);
    poolLights.forEach(pl=>{if(!near.includes(pl.src)){const free=near.find(i=>!poolLights.some(q=>q.src===i));if(free!==undefined)pl.src=free}});
    poolLights.forEach((pl,i)=>{const q=lightSrc[pl.src];pl.l.position.lerp(q.p,1-Math.exp(-8*dt));pl.l.intensity=q.k*PL_K*(1+Math.sin(elapsed*12+i*2)*.07+Math.sin(elapsed*5.1+i)*.06)})}
  torches.forEach(t=>{const f=1+Math.sin(elapsed*11+t.ph)*.1+Math.sin(elapsed*5.7+t.ph*2)*.08;t.f1.scale.set(1,f,1);t.f2.scale.set(1,2-f,1);t.h.material.opacity=.6*f});
  {const a=grace.pg.attributes.position;for(let i=0;i<grace.N;i++){let y=a.getY(i)+dt*grace.seed[i];if(y>WALL_H-2)y=0;a.setY(i,y)}a.needsUpdate=true;
    grace.l.intensity=(2.1+Math.sin(elapsed*2.2)*.25)*PL_K;grace.b1.material.opacity=.12+Math.sin(elapsed*1.7)*.02}
  flames.forEach(f=>{const s=1+Math.sin(elapsed*9+f[2]*2)*.12+Math.sin(elapsed*5.3+f[2])*.08;f[0].scale.set(1,s,1);f[1].scale.set(1,2-s,1)});
  crystals.forEach((c,i)=>{c.rotation.y+=dt*.8;c.position.y=1.7+Math.sin(elapsed*1.3+i)*.12});
  banners.forEach(b=>{b.g.children[0].rotation.x=Math.sin(elapsed*.8+b.ph)*.025});
  const dp=dustGeo.attributes.position;for(let i=0;i<dustN;i++){let x=dp.getX(i)+dt*.5,y=dp.getY(i)+Math.sin(elapsed+i)*dt*.1;if(x>W/2)x=-W/2;dp.setXY(i,x,y)}dp.needsUpdate=true;

  const _r0=performance.now();renderer.render(scene,camera);if(gfx.debug)gfx.debug.frame(performance.now()-_r0);
  if(!loaded){loaded=true;loading.complete('frame')}

  /* fps + adaptive quality for school tablets */
  frames++;fpsT+=dt;
  if(fpsT>=1.5){const fps=frames/fpsT;fpsChip.textContent=Math.round(fps)+' إطار/ث · '+gfx.backend+' · '+gfx.tier;
    if(fps<26&&gfx.degrade(sun))resize();
    frames=0;fpsT=0}
}
