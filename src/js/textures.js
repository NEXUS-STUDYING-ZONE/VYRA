'use strict';
/* ============ 3. TEXTURE HELPERS ============ */
function canvasTex(w,h,draw,repeat){
  const c=document.createElement('canvas'); c.width=w; c.height=h; draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=maxAniso;
  if(repeat){t.wrapS=t.wrapT=THREE.RepeatWrapping}
  return t;
}
function grain(g,w,h,n,light,dark){
  for(let i=0;i<n;i++){g.fillStyle=rnd()<.5?light:dark;g.fillRect(rnd()*w,rnd()*h,1+rnd()*2,1+rnd()*2)}
}
/* box UVs scaled to world size so textures never stretch */
function boxUV(geo,sx,sy,sz,tile){
  const uv=geo.attributes.uv, dims=[[sz,sy],[sz,sy],[sx,sz],[sx,sz],[sx,sy],[sx,sy]];
  for(let f=0;f<6;f++)for(let v=0;v<4;v++){const i=f*4+v;uv.setXY(i,uv.getX(i)*dims[f][0]/tile,uv.getY(i)*dims[f][1]/tile)}
  uv.needsUpdate=true; return geo;
}
function drawSymbol(g,type,cx,cy,s,col){
  g.save(); g.fillStyle=col; g.strokeStyle=col; g.lineCap='round'; g.lineJoin='round';
  if(type==='fire'){
    g.beginPath();g.moveTo(cx,cy-s);g.bezierCurveTo(cx+s*.95,cy-s*.1,cx+s*.8,cy+s*.95,cx,cy+s);
    g.bezierCurveTo(cx-s*.8,cy+s*.95,cx-s*.95,cy-s*.1,cx,cy-s);g.fill();
    g.fillStyle='rgba(20,10,5,.55)';g.beginPath();g.moveTo(cx,cy+s*.1);g.bezierCurveTo(cx+s*.4,cy+s*.35,cx+s*.3,cy+s*.8,cx,cy+s*.85);
    g.bezierCurveTo(cx-s*.3,cy+s*.8,cx-s*.4,cy+s*.35,cx,cy+s*.1);g.fill();
  }else if(type==='water'){
    g.beginPath();g.moveTo(cx,cy-s);g.bezierCurveTo(cx+s*.2,cy-s*.4,cx+s*.8,cy,cx+s*.8,cy+s*.35);
    g.bezierCurveTo(cx+s*.8,cy+s*.9,cx-s*.8,cy+s*.9,cx-s*.8,cy+s*.35);g.bezierCurveTo(cx-s*.8,cy,cx-s*.2,cy-s*.4,cx,cy-s);g.fill();
  }else if(type==='earth'){
    g.beginPath();g.moveTo(cx,cy-s);g.lineTo(cx+s,cy);g.lineTo(cx,cy+s);g.lineTo(cx-s,cy);g.closePath();g.fill();
    g.strokeStyle='rgba(20,15,5,.6)';g.lineWidth=s*.12;g.strokeRect(cx-s*.42,cy-s*.42,s*.84,s*.84);
  }else{
    g.lineWidth=s*.14;g.beginPath();for(let t=0;t<=12.5;t+=.1){const r=s*t/12.5,a=t;const x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r;t?g.lineTo(x,y):g.moveTo(x,y)}g.stroke();
    g.beginPath();g.moveTo(cx-s,cy+s*.8);g.quadraticCurveTo(cx,cy+s*.5,cx+s,cy+s*.85);g.stroke();
  }
  g.restore();
}

