'use strict';
frame();

try{const gc=document.createElement('canvas');gc.width=gc.height=160;const gg=gc.getContext('2d'),id=gg.createImageData(160,160);for(let i=0;i<id.data.length;i+=4){const v=Math.random()*255;id.data[i]=id.data[i+1]=id.data[i+2]=v;id.data[i+3]=255}gg.putImageData(id,0,0);$('grain').style.backgroundImage='url('+gc.toDataURL()+')'}catch(_){}
window.VYRA={THREE,scene,arena,colliders,player,motion,setCharacter,gfx,sun,camera,stats,damage,heal,gainSouls,boss,tryDodge,attack,lockTargets,get renderer(){return renderer}};
