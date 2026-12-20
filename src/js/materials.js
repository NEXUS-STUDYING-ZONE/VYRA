'use strict';
/* ============ 4. MATERIALS (procedural, palette-tinted, colour + baked relief) ============ */
/* canvas painting needs the sRGB values; with colour management on, Color.r/g/b are linear, so read them back as sRGB */
const hexRGB=h=>{const o=new THREE.Color(h).getRGB({r:0,g:0,b:0},THREE.SRGBColorSpace);return [o.r*255,o.g*255,o.b*255]};
const shade=(hex,k)=>{const c=hexRGB(hex);return `rgb(${clamp(c[0]*k,0,255)|0},${clamp(c[1]*k,0,255)|0},${clamp(c[2]*k,0,255)|0})`};
/* colour map + height map drawn together; gb is pre-scaled so both use the same coordinates */
function texPair(w,h,draw,o={}){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const bw=o.bw||w,bh=o.bh||h,b=document.createElement('canvas');b.width=bw;b.height=bh;
  const g=c.getContext('2d'),gb=b.getContext('2d');gb.scale(bw/w,bh/h);gb.fillStyle='#808080';gb.fillRect(0,0,w,h);
  draw(g,gb,w,h);
  const map=new THREE.CanvasTexture(c),bump=new THREE.CanvasTexture(b);
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=bump.anisotropy=maxAniso;
  if(o.repeat)[map,bump].forEach(t=>t.wrapS=t.wrapT=THREE.RepeatWrapping);
  return {map,bump};
}
function softNoise(g,w,h,cells,alpha,c0,c1){
  const ch=Math.max(2,Math.round(cells*h/w)),s=document.createElement('canvas');s.width=cells;s.height=ch;const sg=s.getContext('2d');
  for(let y=0;y<ch;y++)for(let x=0;x<cells;x++){sg.fillStyle=rnd()<.5?c0:c1;sg.globalAlpha=.25+rnd()*.75;sg.fillRect(x,y,1,1)}
  g.save();g.globalAlpha=alpha;g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.drawImage(s,0,0,w,h);g.restore();
}
function bevelRect(g,x,y,bw,bh,e,col,hi,lo){
  g.fillStyle=col;g.fillRect(x,y,bw,bh);
  g.fillStyle=hi;g.fillRect(x,y,bw,e);g.fillRect(x,y,e,bh);
  g.fillStyle=lo;g.fillRect(x,y+bh-e,bw,e);g.fillRect(x+bw-e,y,e,bh);
}
function crackLine(g,gb,x,y,len,ang,lw){
  g.strokeStyle='rgba(28,20,10,.65)';gb.strokeStyle='#303030';g.lineWidth=gb.lineWidth=lw;
  g.beginPath();gb.beginPath();g.moveTo(x,y);gb.moveTo(x,y);
  for(let i=0;i<7;i++){ang+=(rnd()-.5)*.9;x+=Math.cos(ang)*len/7;y+=Math.sin(ang)*len/7;g.lineTo(x,y);gb.lineTo(x,y)}
  g.stroke();gb.stroke();
}

/* ---- floor: packed sand, wind ripples, flagstone border and causeways, inlaid medallion ---- */
const floorT=texPair(2560,1707,(g,gb,w,h)=>{
  const ppu=w/W,cx=w/2,cy=h/2,TAU=Math.PI*2;
  g.fillStyle=PAL.sand;g.fillRect(0,0,w,h);
  softNoise(g,w,h,26,.55,'#f0d48e','#b98a45');softNoise(g,w,h,90,.35,'#e9cc86','#c29a55');softNoise(g,w,h,320,.22,'#f4dca0','#a8793c');
  let gr=g.createRadialGradient(cx,cy,9*ppu,cx,cy,32*ppu);gr.addColorStop(0,'rgba(110,72,36,.30)');gr.addColorStop(1,'rgba(110,72,36,0)');g.fillStyle=gr;g.fillRect(0,0,w,h);
  for(let i=0;i<340;i++){                                   /* wind ripples */
    const x0=rnd()*w,y0=rnd()*h,len=90+rnd()*220,amp=2+rnd()*5,ph=rnd()*6;
    [['rgba(255,240,190,.16)','#9c9c9c',0],['rgba(110,70,30,.12)','#707070',3.5]].forEach(c=>{
      g.strokeStyle=c[0];gb.strokeStyle=c[1];g.lineWidth=gb.lineWidth=2;g.beginPath();gb.beginPath();
      for(let t=0;t<=len;t+=16){const y=y0+c[2]+Math.sin(t*.03+ph)*amp;if(t){g.lineTo(x0+t,y);gb.lineTo(x0+t,y)}else{g.moveTo(x0,y);gb.moveTo(x0,y)}}
      g.stroke();gb.stroke()});
  }
  grain(g,w,h,36000,'rgba(255,236,172,.32)','rgba(120,80,35,.28)');
  function slab(x,y,w2,h2){
    const gap=3,e=3,l=.84+rnd()*.3;
    g.fillStyle='rgba(46,32,18,.6)';g.fillRect(x,y,w2,h2);gb.fillStyle='#2e2e2e';gb.fillRect(x,y,w2,h2);
    const ix=x+gap,iy=y+gap,iw=w2-2*gap,ih=h2-2*gap;if(iw<5||ih<5)return;
    bevelRect(g,ix,iy,iw,ih,e,shade(PAL.stone,l),'rgba(255,242,214,.24)','rgba(20,14,8,.32)');
    bevelRect(gb,ix,iy,iw,ih,e,'#a4a4a4','#d2d2d2','#8a8a8a');
    for(let i=0;i<6;i++){g.fillStyle=rnd()<.5?'rgba(255,255,255,.05)':'rgba(0,0,0,.07)';g.fillRect(ix+rnd()*iw,iy+rnd()*ih,6+rnd()*26,3+rnd()*14)}
    if(rnd()<.14)crackLine(g,gb,ix+rnd()*iw,iy+rnd()*ih,30+rnd()*50,rnd()*6,1.5);
  }
  function pave(x0,y0,x1,y1,horiz,rowH,minL,maxL){
    const a0=horiz?x0:y0,a1=horiz?x1:y1,c0=horiz?y0:x0,c1=horiz?y1:x1;
    for(let c=c0;c<c1-2;c+=rowH){const ch=Math.min(rowH,c1-c);let a=a0-rnd()*minL*.6;
      while(a<a1){const L=minL+rnd()*(maxL-minL),s0=Math.max(a,a0),s1=Math.min(a+L,a1);
        if(s1-s0>8)horiz?slab(s0,c,s1-s0,ch):slab(c,s0,ch,s1-s0);a+=L}}
  }
  const b0=.7*ppu,bw=2.8*ppu,rowB=1.4*ppu,cw=3.6*ppu,rowC=1.8*ppu,rc=9.4*ppu,lo=1.5*ppu,hi=2.7*ppu;
  pave(b0,b0,w-b0,b0+bw,true,rowB,1.6*ppu,2.6*ppu);pave(b0,h-b0-bw,w-b0,h-b0,true,rowB,1.6*ppu,2.6*ppu);
  pave(b0,b0+bw,b0+bw,h-b0-bw,false,rowB,1.6*ppu,2.6*ppu);pave(w-b0-bw,b0+bw,w-b0,h-b0-bw,false,rowB,1.6*ppu,2.6*ppu);
  pave(cx+rc,cy-cw/2,w-b0-bw,cy+cw/2,true,rowC,1.8*ppu,2.8*ppu);pave(b0+bw,cy-cw/2,cx-rc,cy+cw/2,true,rowC,1.8*ppu,2.8*ppu);
  pave(cx-cw/2,cy+rc,cx+cw/2,h-b0-bw,false,rowC,1.8*ppu,2.8*ppu);pave(cx-cw/2,b0+bw,cx+cw/2,cy-rc,false,rowC,1.8*ppu,2.8*ppu);
  for(let i=0;i<200;i++){const x=rnd()*w,y=rnd()*h,r=14+rnd()*50,d=g.createRadialGradient(x,y,0,x,y,r);   /* sand drifting over the stone */
    d.addColorStop(0,'rgba(226,194,124,.5)');d.addColorStop(1,'rgba(226,194,124,0)');g.fillStyle=d;g.fillRect(x-r,y-r,2*r,2*r)}
  grain(g,w,h,9000,'rgba(255,236,172,.25)','rgba(110,72,30,.2)');
  /* medallion: polished plaza with four element wedges, gold inlay rings, glyphs */
  const R1=9.6*ppu;
  g.save();gb.save();g.beginPath();g.arc(cx,cy,R1,0,TAU);g.clip();gb.beginPath();gb.arc(cx,cy,R1,0,TAU);gb.clip();
  g.fillStyle='#c4b283';g.fillRect(cx-R1,cy-R1,2*R1,2*R1);gb.fillStyle='#a0a0a0';gb.fillRect(cx-R1,cy-R1,2*R1,2*R1);
  ELKEYS.forEach((k,i)=>{const a0=i*Math.PI/2-Math.PI/4;g.beginPath();g.moveTo(cx,cy);g.arc(cx,cy,R1,a0,a0+Math.PI/2);g.closePath();g.fillStyle=EL[k];g.globalAlpha=.42;g.fill();g.globalAlpha=1});
  g.strokeStyle='rgba(60,44,24,.55)';gb.strokeStyle='#4a4a4a';g.lineWidth=gb.lineWidth=3;
  [2.6,4.8,7.0].forEach(r=>{[g,gb].forEach(c=>{c.beginPath();c.arc(cx,cy,r*ppu,0,TAU);c.stroke()})});
  for(let i=0;i<24;i++){const a=i*TAU/24;[g,gb].forEach(c=>{c.beginPath();c.moveTo(cx+Math.cos(a)*2.6*ppu,cy+Math.sin(a)*2.6*ppu);c.lineTo(cx+Math.cos(a)*R1,cy+Math.sin(a)*R1);c.stroke()})}
  for(let i=0;i<20;i++){const a=rnd()*TAU,r=rnd()*R1;crackLine(g,gb,cx+Math.cos(a)*r,cy+Math.sin(a)*r,18+rnd()*30,rnd()*6,1.2)}
  ELKEYS.forEach((k,i)=>{const a=i*Math.PI/2,x=cx+Math.cos(a)*5.7*ppu,y=cy+Math.sin(a)*5.7*ppu;
    drawSymbol(g,k,x,y,1.15*ppu,'rgba(52,32,12,.72)');drawSymbol(gb,k,x,y,1.15*ppu,'#383838')});
  g.fillStyle='rgba(201,162,75,.95)';g.beginPath();g.arc(cx,cy,1.5*ppu,0,TAU);g.fill();gb.fillStyle='#bcbcbc';gb.beginPath();gb.arc(cx,cy,1.5*ppu,0,TAU);gb.fill();
  g.restore();gb.restore();
  [8.0,R1/ppu].forEach(r=>{g.strokeStyle='rgba(40,28,10,.8)';g.lineWidth=9;g.beginPath();g.arc(cx,cy,r*ppu,0,TAU);g.stroke();
    g.strokeStyle=PAL.gold;g.lineWidth=4;g.beginPath();g.arc(cx,cy,r*ppu,0,TAU);g.stroke();gb.strokeStyle='#c4c4c4';gb.lineWidth=6;gb.beginPath();gb.arc(cx,cy,r*ppu,0,TAU);gb.stroke()});
  g.strokeStyle=shade(PAL.stone,.78);gb.strokeStyle='#969696';g.lineWidth=gb.lineWidth=1.7*ppu;[g,gb].forEach(c=>{c.beginPath();c.arc(cx,cy,10.5*ppu,0,TAU);c.stroke()});
  g.strokeStyle='rgba(30,22,12,.6)';gb.strokeStyle='#404040';g.lineWidth=gb.lineWidth=2.5;
  for(let i=0;i<48;i++){const a=i*TAU/48;[g,gb].forEach(c=>{c.beginPath();c.moveTo(cx+Math.cos(a)*9.65*ppu,cy+Math.sin(a)*9.65*ppu);c.lineTo(cx+Math.cos(a)*11.35*ppu,cy+Math.sin(a)*11.35*ppu);c.stroke()})}
  for(let i=0;i<8;i++){const x=cx+(rnd()-.5)*26*ppu,y=cy+(rnd()-.5)*18*ppu;g.save();g.translate(x,y);g.rotate(rnd()*3);g.scale(1,.55);   /* battle scorch */
    const d=g.createRadialGradient(0,0,0,0,0,40+rnd()*40);d.addColorStop(0,'rgba(34,22,12,.42)');d.addColorStop(1,'rgba(34,22,12,0)');g.fillStyle=d;g.fillRect(-90,-90,180,180);g.restore()}
  const ao=2.4*ppu;[[0,0,w,ao,0,0,0,ao],[0,h-ao,w,ao,0,h,0,h-ao],[0,0,ao,h,0,0,ao,0],[w-ao,0,ao,h,w,0,w-ao,0]].forEach(a=>{
    const lg=g.createLinearGradient(a[4],a[5],a[6],a[7]);lg.addColorStop(0,'rgba(30,20,10,.55)');lg.addColorStop(1,'rgba(30,20,10,0)');g.fillStyle=lg;g.fillRect(a[0],a[1],a[2],a[3])});
},{bw:1280,bh:853});
const detailTex=(function(){const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d'),d=g.createImageData(256,256);
  for(let i=0;i<d.data.length;i+=4){const v=118+Math.floor(rnd()*72);d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}
  g.putImageData(d,0,0);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t})();
/* TSL node materials replace the old GLSL onBeforeCompile patches (those only worked on the classic WebGL renderer).
   `materialColor` is material.color * map, so the nodes below modulate the normal albedo. */
const {texture:tslTexture,uv:tslUV,vec2:tslVec2,vec3:tslVec3,vec4:tslVec4,float:tslFloat,mix:tslMix,smoothstep:tslSmooth,positionWorld:tslPosW,materialColor:tslAlbedo}=TSL;
const sandMat=new THREE.MeshStandardNodeMaterial({map:floorT.map,bumpMap:floorT.bump,bumpScale:.45,roughness:.97});
/* fine grain at 48x32 tiling so the sand does not look smooth up close */
sandMat.colorNode=(()=>{const dd=tslTexture(detailTex,tslUV().mul(tslVec2(48,32))).r,rgb=tslAlbedo.rgb.mul(dd.mul(.07).add(.965)),l=TSL.dot(rgb,tslVec3(.2126,.7152,.0722));
  return tslVec4(tslMix(tslVec3(l,l,l),rgb,tslFloat(.72)),tslAlbedo.a)})();   /* 28% desaturated: the sand was the main source of the orange cast */

/* ---- ashlar walls: coursed blocks of varied length, chiselled edges, pitting, water stains ---- */
const wallT=texPair(1024,1024,(g,gb,w,h)=>{
  const rows=8,rh=h/rows;
  g.fillStyle='rgba(26,20,12,1)';g.fillRect(0,0,w,h);gb.fillStyle='#262626';gb.fillRect(0,0,w,h);
  for(let r=0;r<rows;r++){let x=0;while(x<w-1){let L=150+rnd()*180;if(w-(x+L)<150)L=w-x;
    const gap=3,ix=x+gap,iy=r*rh+gap,iw=L-2*gap,ih=rh-2*gap,l=.8+rnd()*.34;
    bevelRect(g,ix,iy,iw,ih,4,shade(PAL.stone,l),'rgba(255,242,214,.22)','rgba(20,14,8,.34)');
    bevelRect(gb,ix,iy,iw,ih,4,'#9a9a9a','#c8c8c8','#7c7c7c');
    const lg=g.createLinearGradient(0,iy,0,iy+ih);lg.addColorStop(0,'rgba(255,240,210,.10)');lg.addColorStop(1,'rgba(0,0,0,.14)');g.fillStyle=lg;g.fillRect(ix,iy,iw,ih);
    for(let i=0;i<26;i++){const px=ix+rnd()*iw,py=iy+rnd()*ih,s=1+rnd()*3;g.fillStyle=rnd()<.5?'rgba(255,255,255,.07)':'rgba(0,0,0,.14)';g.fillRect(px,py,s,s);gb.fillStyle=rnd()<.5?'#a8a8a8':'#6c6c6c';gb.fillRect(px,py,s,s)}
    if(rnd()<.3){const sx=ix+rnd()*iw,sg=g.createLinearGradient(0,iy,0,iy+ih);sg.addColorStop(0,'rgba(40,34,22,0)');sg.addColorStop(1,'rgba(40,34,22,.3)');g.fillStyle=sg;g.fillRect(sx,iy,4+rnd()*10,ih)}
    if(rnd()<.12)crackLine(g,gb,ix+rnd()*iw,iy,ih,Math.PI/2+(rnd()-.5),1.4);
    x+=L}}
},{repeat:true,bw:1024,bh:1024});
const stoneMat=new THREE.MeshStandardNodeMaterial({map:wallT.map,bumpMap:wallT.bump,bumpScale:1.4,roughness:.93});
const colMap=wallT.map.clone(),colBump=wallT.bump.clone();colMap.repeat.set(1.6,4);colBump.repeat.set(1.6,4);colMap.needsUpdate=colBump.needsUpdate=true;
const colMat=new THREE.MeshStandardNodeMaterial({map:colMap,bumpMap:colBump,bumpScale:1.4,roughness:.93});

/* ---- carved slabs for cover blocks: bevelled frame, chiselled panel, optional glyph or cracks ---- */
function drawSlab(g,gb,w,h,o){
  const gap=5,l=.9+rnd()*.15;
  g.fillStyle='rgba(30,22,12,.9)';g.fillRect(0,0,w,h);gb.fillStyle='#222';gb.fillRect(0,0,w,h);
  bevelRect(g,gap,gap,w-2*gap,h-2*gap,12,shade(PAL.stone,l),'rgba(255,242,214,.28)','rgba(20,14,8,.36)');
  bevelRect(gb,gap,gap,w-2*gap,h-2*gap,12,'#a6a6a6','#d6d6d6','#808080');
  g.globalAlpha=.11;g.fillStyle=EL[o.k];g.fillRect(gap+12,gap+12,w-2*gap-24,h-2*gap-24);g.globalAlpha=1;
  const m=58;
  bevelRect(g,m,m,w-2*m,h-2*m,7,shade(PAL.stone,l*.93),'rgba(20,14,8,.30)','rgba(255,242,214,.20)');
  bevelRect(gb,m,m,w-2*m,h-2*m,7,'#8e8e8e','#6a6a6a','#bdbdbd');
  for(let i=0;i<300;i++){const px=rnd()*w,py=rnd()*h,s=1+rnd()*3;g.fillStyle=rnd()<.5?'rgba(255,255,255,.05)':'rgba(0,0,0,.10)';g.fillRect(px,py,s,s)}
  for(let i=0;i<46;i++){const px=m+rnd()*(w-2*m),py=m+rnd()*(h-2*m),r=1+rnd()*2.4;g.fillStyle='rgba(20,14,8,.4)';g.beginPath();g.arc(px,py,r,0,7);g.fill();gb.fillStyle='#3a3a3a';gb.beginPath();gb.arc(px,py,r,0,7);gb.fill()}
  if(o.kind==='glyph'){drawSymbol(g,o.k,w/2,h/2,w*.2,'rgba(40,28,14,.78)');drawSymbol(gb,o.k,w/2,h/2,w*.2,'#343434');g.globalAlpha=.6;drawSymbol(g,o.k,w/2,h/2,w*.165,EL[o.k]);g.globalAlpha=1}
  if(o.kind==='cracked'){crackLine(g,gb,gap+10,h*.3,w*.8,.3,3);crackLine(g,gb,w*.6,gap+10,h*.5,1.8,2.2);
    g.fillStyle='rgba(30,22,12,.9)';g.beginPath();g.moveTo(w-gap,h-gap);g.lineTo(w-gap-70,h-gap);g.lineTo(w-gap,h-gap-54);g.fill();gb.fillStyle='#222';gb.beginPath();gb.moveTo(w-gap,h-gap);gb.lineTo(w-gap-70,h-gap);gb.lineTo(w-gap,h-gap-54);gb.fill()}
  [[0,0,w,26,0,0,0,26],[0,h-26,w,26,0,h,0,h-26],[0,0,26,h,0,0,26,0],[w-26,0,26,h,w,0,w-26,0]].forEach(a=>{
    const lg=g.createLinearGradient(a[4],a[5],a[6],a[7]);lg.addColorStop(0,'rgba(0,0,0,.34)');lg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=lg;g.fillRect(a[0],a[1],a[2],a[3])});
}
const slabMats=[{k:'earth',kind:'plain'},{k:'water',kind:'cracked'},{k:'fire',kind:'glyph'},{k:'air',kind:'plain'},{k:'earth',kind:'glyph'},{k:'water',kind:'plain'}].map(o=>{
  const t=texPair(512,512,(g,gb,w,h)=>drawSlab(g,gb,w,h,o),{repeat:true,bw:256,bh:256});
  return new THREE.MeshStandardMaterial({map:t.map,bumpMap:t.bump,bumpScale:1.6,roughness:.92})});
const grainBump=(function(){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');g.fillStyle='#808080';g.fillRect(0,0,128,128);
  for(let i=0;i<2600;i++){g.fillStyle=rnd()<.5?'#a0a0a0':'#606060';g.fillRect(rnd()*128,rnd()*128,1+rnd()*2,1+rnd()*2)}
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(10,10);return t})();
const stoneCapMat=new THREE.MeshStandardMaterial({color:0x6f695b,bumpMap:grainBump,bumpScale:.2,roughness:.9});

/* ---- crates: planked faces, framed edges, diagonal brace, iron corners; some stencilled with element paint ---- */
function drawCrate(g,gb,w,h,o){
  const pl=5,ph=h/pl,fr=46;
  for(let p=0;p<pl;p++){const y=p*ph,l=(o.dark?.6:.88)+rnd()*.22;
    g.fillStyle=shade(PAL.wood,l);g.fillRect(0,y,w,ph);gb.fillStyle='#8c8c8c';gb.fillRect(0,y,w,ph);
    for(let i=0;i<16;i++){const gy=y+rnd()*ph;g.strokeStyle=`rgba(40,24,10,${.12+rnd()*.16})`;g.lineWidth=1+rnd()*1.5;g.beginPath();g.moveTo(0,gy);
      for(let x=0;x<=w;x+=64)g.lineTo(x,gy+Math.sin(x*.02+i)*2.5);g.stroke();gb.strokeStyle=rnd()<.5?'#9a9a9a':'#707070';gb.lineWidth=1;gb.beginPath();gb.moveTo(0,gy);gb.lineTo(w,gy);gb.stroke()}
    if(rnd()<.45){const kx=60+rnd()*(w-120),ky=y+ph*.5;g.fillStyle='rgba(40,22,8,.45)';g.beginPath();g.ellipse(kx,ky,10,6,0,0,7);g.fill();gb.fillStyle='#585858';gb.beginPath();gb.ellipse(kx,ky,10,6,0,0,7);gb.fill()}
    g.fillStyle='rgba(18,10,4,.85)';g.fillRect(0,y,w,4);gb.fillStyle='#1e1e1e';gb.fillRect(0,y,w,4)}
  const boards=[[0,0,w,fr],[0,h-fr,w,fr],[0,0,fr,h],[w-fr,0,fr,h]],fl=o.dark?.52:.74;
  boards.forEach(b=>{bevelRect(g,b[0],b[1],b[2],b[3],4,shade(PAL.wood,fl+rnd()*.1),'rgba(255,226,170,.20)','rgba(20,10,4,.38)');bevelRect(gb,b[0],b[1],b[2],b[3],4,'#b4b4b4','#d0d0d0','#8e8e8e')});
  g.save();g.translate(w/2,h/2);g.rotate(Math.atan2(h-2*fr,w-2*fr));const bl=Math.hypot(w-2*fr,h-2*fr);
  g.fillStyle=shade(PAL.wood,fl*.95);g.fillRect(-bl/2,-22,bl,44);g.fillStyle='rgba(20,10,4,.4)';g.fillRect(-bl/2,19,bl,4);g.fillStyle='rgba(255,226,170,.18)';g.fillRect(-bl/2,-22,bl,3);
  gb.save();gb.translate(w/2,h/2);gb.rotate(Math.atan2(h-2*fr,w-2*fr));gb.fillStyle='#b8b8b8';gb.fillRect(-bl/2,-22,bl,44);gb.restore();g.restore();
  for(let i=0;i<10;i++){const t=(i+.5)/10;[[fr/2,t*h],[w-fr/2,t*h],[t*w,fr/2],[t*w,h-fr/2]].forEach(n=>{
    g.fillStyle='rgba(30,28,26,.9)';g.beginPath();g.arc(n[0],n[1],4.5,0,7);g.fill();g.fillStyle='rgba(255,255,255,.22)';g.beginPath();g.arc(n[0]-1,n[1]-1,1.6,0,7);g.fill();gb.fillStyle='#d0d0d0';gb.beginPath();gb.arc(n[0],n[1],4.5,0,7);gb.fill()})}
  [[0,0,1,1],[w,0,-1,1],[0,h,1,-1],[w,h,-1,-1]].forEach(c=>{
    const x=c[0],y=c[1],sx=c[2],sy=c[3],L=104,T=24;
    [[x,y,sx*L,sy*T],[x,y,sx*T,sy*L]].forEach(r=>{const rx=Math.min(r[0],r[0]+r[2]),ry=Math.min(r[1],r[1]+r[3]),rw=Math.abs(r[2]),rh=Math.abs(r[3]);
      bevelRect(g,rx,ry,rw,rh,3,'rgb(52,50,47)','rgba(255,255,255,.18)','rgba(0,0,0,.4)');bevelRect(gb,rx,ry,rw,rh,3,'#c8c8c8','#e0e0e0','#a0a0a0')});
    for(let i=0;i<3;i++){const rx=x+sx*(18+i*30),ry=y+sy*12;g.fillStyle='rgb(92,88,82)';g.beginPath();g.arc(rx,ry,4.5,0,7);g.fill()}});
  if(o.k){g.globalAlpha=.78;g.fillStyle=EL[o.k];g.fillRect(fr,0,w-2*fr,fr*.55);g.fillRect(fr,h-fr*.55,w-2*fr,fr*.55);g.globalAlpha=1;
    g.globalAlpha=.8;drawSymbol(g,o.k,w*.5,h*.5,58,EL[o.k]);g.globalAlpha=1;
    for(let i=0;i<160;i++){g.fillStyle=shade(PAL.wood,.7+rnd()*.3);g.fillRect(rnd()*w,rnd()*h,2+rnd()*5,1+rnd()*3)}}
  [[0,0,w,34,0,0,0,34],[0,h-34,w,34,0,h,0,h-34],[0,0,34,h,0,0,34,0],[w-34,0,34,h,w,0,w-34,0]].forEach(a=>{
    const lg=g.createLinearGradient(a[4],a[5],a[6],a[7]);lg.addColorStop(0,'rgba(0,0,0,.4)');lg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=lg;g.fillRect(a[0],a[1],a[2],a[3])});
}
const crateMats=[{},{dark:1},{k:'fire'},{k:'water'},{k:'air'}].map(o=>{const t=texPair(512,512,(g,gb,w,h)=>drawCrate(g,gb,w,h,o),{bw:256,bh:256});
  return new THREE.MeshStandardMaterial({map:t.map,bumpMap:t.bump,bumpScale:1.8,roughness:.86})});

/* ---- barrels: staves, three riveted iron hoops, rust runs, stencilled mark; planked lid ---- */
const barrelT=texPair(512,512,(g,gb,w,h)=>{
  const n=16,sw=w/n;
  for(let i=0;i<n;i++){g.fillStyle=shade(PAL.wood,.62+rnd()*.3);g.fillRect(i*sw,0,sw,h);gb.fillStyle='#909090';gb.fillRect(i*sw,0,sw,h);
    for(let j=0;j<8;j++){const gx=i*sw+rnd()*sw;g.strokeStyle=`rgba(30,16,6,${.12+rnd()*.14})`;g.lineWidth=1;g.beginPath();g.moveTo(gx,0);g.lineTo(gx+(rnd()-.5)*4,h);g.stroke()}
    g.fillStyle='rgba(14,8,3,.85)';g.fillRect(i*sw,0,2.5,h);gb.fillStyle='#222';gb.fillRect(i*sw,0,2.5,h)}
  [.2,.5,.8].forEach(f=>{const y=f*h-17;
    bevelRect(g,0,y,w,34,3,'rgb(58,56,53)','rgba(255,255,255,.2)','rgba(0,0,0,.4)');bevelRect(gb,0,y,w,34,3,'#c4c4c4','#e0e0e0','#9c9c9c');
    for(let i=0;i<n;i++){g.fillStyle='rgb(104,98,90)';g.beginPath();g.arc(i*sw+sw/2,y+17,4,0,7);g.fill();gb.fillStyle='#e8e8e8';gb.beginPath();gb.arc(i*sw+sw/2,y+17,4,0,7);gb.fill()}
    for(let i=0;i<9;i++){const rx=rnd()*w,rg=g.createLinearGradient(0,y+34,0,y+34+50+rnd()*60);rg.addColorStop(0,'rgba(120,62,24,.4)');rg.addColorStop(1,'rgba(120,62,24,0)');g.fillStyle=rg;g.fillRect(rx,y+34,3+rnd()*7,110)}});
  g.globalAlpha=.7;drawSymbol(g,'earth',w*.3,h*.35,32,EL.earth);g.globalAlpha=1;
  [[0,0,w,42,0,0,0,42],[0,h-42,w,42,0,h,0,h-42]].forEach(a=>{const lg=g.createLinearGradient(a[4],a[5],a[6],a[7]);lg.addColorStop(0,'rgba(0,0,0,.4)');lg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=lg;g.fillRect(a[0],a[1],a[2],a[3])});
},{repeat:true,bw:256,bh:256});
const barrelMat=new THREE.MeshStandardMaterial({map:barrelT.map,bumpMap:barrelT.bump,bumpScale:1.6,roughness:.82,side:THREE.DoubleSide});
const lidT=texPair(256,256,(g,gb,w,h)=>{
  for(let i=0;i<6;i++){g.fillStyle=shade(PAL.wood,.62+rnd()*.28);g.fillRect(i*w/6,0,w/6,h);gb.fillStyle='#909090';gb.fillRect(i*w/6,0,w/6,h);g.fillStyle='rgba(14,8,3,.85)';g.fillRect(i*w/6,0,3,h);gb.fillStyle='#222';gb.fillRect(i*w/6,0,3,h)}
  g.strokeStyle='rgb(56,54,51)';g.lineWidth=22;g.beginPath();g.arc(w/2,h/2,w/2-8,0,7);g.stroke();gb.strokeStyle='#c8c8c8';gb.lineWidth=22;gb.beginPath();gb.arc(w/2,h/2,w/2-8,0,7);gb.stroke();
  g.fillStyle='rgb(36,26,16)';g.beginPath();g.arc(w/2,h/2,13,0,7);g.fill();gb.fillStyle='#b0b0b0';gb.beginPath();gb.arc(w/2,h/2,13,0,7);gb.fill();
});
const lidMat=new THREE.MeshStandardMaterial({map:lidT.map,bumpMap:lidT.bump,bumpScale:1.4,roughness:.85});

/* ---- rocks: strata, speckle, crags ---- */
const rockT=texPair(256,256,(g,gb,w,h)=>{
  g.fillStyle=shade(PAL.stone,.95);g.fillRect(0,0,w,h);
  for(let i=0;i<14;i++){const y=rnd()*h;g.strokeStyle=rnd()<.5?'rgba(255,240,210,.12)':'rgba(30,22,12,.2)';g.lineWidth=2+rnd()*5;g.beginPath();g.moveTo(0,y);
    for(let x=0;x<=w;x+=32)g.lineTo(x,y+Math.sin(x*.05+i)*5);g.stroke();gb.strokeStyle=rnd()<.5?'#a0a0a0':'#666';gb.lineWidth=2;gb.beginPath();gb.moveTo(0,y);gb.lineTo(w,y);gb.stroke()}
  for(let i=0;i<900;i++){g.fillStyle=rnd()<.5?'rgba(255,255,255,.09)':'rgba(0,0,0,.16)';g.fillRect(rnd()*w,rnd()*h,1+rnd()*3,1+rnd()*3);gb.fillStyle=rnd()<.5?'#aaa':'#666';gb.fillRect(rnd()*w,rnd()*h,1+rnd()*3,1+rnd()*3)}
  for(let i=0;i<4;i++)crackLine(g,gb,rnd()*w,rnd()*h,50+rnd()*60,rnd()*6,1.3);
},{repeat:true});
const darkMetal=new THREE.MeshStandardMaterial({color:0x2c2a28,roughness:.6,metalness:.4});
/* Souls-like grade: desaturated, cool stone; ash-dusted floor; aged wood */
stoneMat.color.setRGB(.56,.58,.66);colMat.color.setRGB(.56,.58,.66);sandMat.color.setRGB(.6,.57,.52);
slabMats.forEach(m=>m.color.setRGB(.6,.6,.68));crateMats.forEach(m=>m.color.setRGB(.7,.63,.56));stoneCapMat.color.set(0x4d4942);
/* mossy tint near the floor and darkening towards the ceiling, driven by world height */
function grime(m){const gh=tslPosW.y;
  m.colorNode=tslVec4(tslAlbedo.rgb.mul(tslMix(tslVec3(.6,.82,.52),tslVec3(1,1,1),tslSmooth(0,3.2,gh))).mul(tslMix(tslFloat(1),tslFloat(.42),tslSmooth(9,16,gh))),tslAlbedo.a)}
grime(stoneMat);grime(colMat);
/* glow sprites (cheap bloom) */
const haloTex=(function(){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),r=g.createRadialGradient(64,64,0,64,64,64);
  r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.25,'rgba(255,255,255,.45)');r.addColorStop(.6,'rgba(255,255,255,.1)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,128,128);
  return new THREE.CanvasTexture(c)})();
/* Particle clouds. WebGPU cannot draw sized points, so every particle is one instance of a camera-facing sprite quad (PointsNodeMaterial in
   sprite mode). `geo` keeps the CPU-side positions: write to geo.attributes.position and set needsUpdate, as before. */
function particleCloud(geo,count,hex,size,opacity,o={}){
  const inst=new THREE.InstancedBufferAttribute(geo.attributes.position.array,3);inst.setUsage(THREE.DynamicDrawUsage);geo.setAttribute('position',inst);
  const m=new THREE.PointsNodeMaterial({size,sizeAttenuation:true,transparent:true,opacity,depthWrite:false,...o});
  m.positionNode=TSL.instancedBufferAttribute(inst);
  m.colorNode=tslVec4(tslVec3(...new THREE.Color().setHex(hex,THREE.LinearSRGBColorSpace).toArray()),tslTexture(haloTex,tslUV()).a);
  const sp=new THREE.Sprite(m);sp.count=count;sp.frustumCulled=false;return sp}
function addHalo(parent,x,y,z,size,color,op){
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:haloTex,color,transparent:true,opacity:op,blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));
  sp.position.set(x,y,z);sp.scale.set(size,size,1);parent.add(sp);return sp;
}

/* sky */
scene.background = new THREE.Color('#141214'); void canvasTex(4,256,(g,w,h)=>{const gr=g.createLinearGradient(0,0,0,h);gr.addColorStop(0,PAL.skyTop);gr.addColorStop(.55,PAL.skyMid);gr.addColorStop(1,PAL.skyLow);g.fillStyle=gr;g.fillRect(0,0,w,h)});

