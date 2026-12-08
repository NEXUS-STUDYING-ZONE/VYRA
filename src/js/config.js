'use strict';
/* ============ 1. CONFIG ============ */
const W = 96, D = 64, WALL_H = 16, WALL_T = 2;     // arena in metres; closed room with a 16 m ceiling
const SX = W/60, SZ = D/40;                          // the original 60x40 layout is scaled up by these
const motion = {cw:0,aw:0,lw:0,vy:0,y:0,crouchT:0,landT:0,air:false,jumpReq:false};
const CHAR_H = 1.8, CHAR_R = 0.38;
const EL = {fire:'#d9532b', water:'#3b8ed0', earth:'#7a9a3c', air:'#e8eef0'};
const ELKEYS = ['fire','water','earth','air'];
/* ART BIBLE  Style: sun-bleached elemental arena, warm sandstone and weathered timber; the four element colours are reserved for banners, gems and crystals.
   Mood: late-afternoon sun from the north-west, cool sky bounce in the shadows, ember glow in the corners. Every colour below comes from PAL. */
const PAL={sand:'#d8b062',sandLight:'#e2c27c',sandDark:'#b99a63',stone:'#8a8272',stoneDark:'#4b463c',stoneCap:'#9b9382',wood:'#9a6a37',straw:'#b8964f',
  ink:'#17130f',gold:'#c9a24b',cloth:'#a8322a',clothDark:'#4a1c1a',leather:'#5a3a24',
  skyTop:'#6f9cc6',skyMid:'#b9cfdc',skyLow:'#ecdcb4',fog:'#e2d1a9',sun:'#fff2dc',skyAmb:'#bfd8f0',groundAmb:'#6b4e2c'};

function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const rnd = mulberry32(11);
const sstep01=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), lerp=(a,b,t)=>a+(b-a)*t;

