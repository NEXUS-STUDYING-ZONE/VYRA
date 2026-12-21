'use strict';
/* ============ 5b. VISUAL QUALITY: character material response + image based lighting ============ */
const {dot:vDot,smoothstep:vSmooth,positionLocal:vPosL,normalize:vNorm,mix:vMix,max:vMax,float:vFloat}=TSL;

/* The character is ONE mesh with ONE material (base colour + normal map, no roughness/metal map, roughness 1.0 everywhere), so every
   surface looked like dry matte cloth. The atlas has clearly separable colour families, so a material response is derived from the
   albedo itself:  skin = salmon (g/r ~ .5-.7)  ->  smoother, slight warm lift in shadow (cheap subsurface look)
                   gold trim = yellow (g/r ~ .8-.95) -> metallic
                   dark blue-grey armour -> half metallic
                   dark brown leather / cloth -> rough.
   Original textures and the model are untouched. */
function enhanceCharacterMaterial(src){
  if(!src.map){                                             /* texture-less models (flat colour / vertex colour): keep their own colour */
    const f=new THREE.MeshStandardNodeMaterial();
    f.color.copy(src.color);f.vertexColors=!!src.vertexColors;f.roughness=Math.min(.9,src.roughness??.8);f.metalness=src.metalness??0;
    f.side=src.side;f.name=src.name;return f}
  const m=new THREE.MeshStandardNodeMaterial();
  m.map=src.map;m.normalMap=src.normalMap;m.normalScale=new THREE.Vector2(1.25,1.25);
  m.side=src.side;m.transparent=src.transparent;m.alphaTest=src.alphaTest;m.name=src.name;
  m.color.setScalar(.9);                                    /* was .75: the extra darkening only crushed the detail */
  const rgb=tslAlbedo.rgb,r=rgb.r,g=rgb.g,b=rgb.b;
  const lum=vDot(rgb,tslVec3(.2126,.7152,.0722));
  const hue=g.div(r.add(1e-3)),blueOverRed=b.div(r.add(1e-3));
  const skin=vSmooth(.36,.48,hue).mul(vSmooth(.74,.8,hue).oneMinus()).mul(vSmooth(.1,.22,lum));
  const gold=vSmooth(.74,.82,hue).mul(vSmooth(.08,.18,lum)).mul(vSmooth(.45,.75,blueOverRed).oneMinus());
  const armour=vSmooth(.03,.09,lum).oneMinus().mul(vSmooth(-.01,.015,b.sub(r))).mul(vSmooth(.002,.012,lum));
  m.metalnessNode=gold.mul(.9).add(armour.mul(.5)).clamp(0,1);
  m.roughnessNode=vMix(vMix(vMix(vFloat(.86),vFloat(.56),skin),vFloat(.34),gold),vFloat(.48),armour);
  m.emissiveNode=rgb.mul(tslVec3(.07,.025,.015)).mul(skin);           /* soft warm lift in shadowed skin */
  [m.map,m.normalMap].forEach(t=>{if(t)t.anisotropy=maxAniso});
  return m;
}

/* Image based lighting from a small procedural scene (stone ring, warm sky, sun disc in the real sun direction). It gives metal and
   skin something to reflect and fills shadows with a coloured bounce instead of a flat hemisphere term. */
async function initEnvironment(){
  if(gfx.tier==='low'||gfx.lost)return;
  try{
    const env=new THREE.Scene();
    const dome=new THREE.Mesh(new THREE.SphereGeometry(60,32,16),(()=>{
      const mt=new THREE.MeshBasicNodeMaterial({side:THREE.BackSide,depthWrite:false});
      const y=vNorm(vPosL).y;
      const sky=vMix(tslVec3(.50,.42,.34),tslVec3(.16,.26,.46),vSmooth(.25,.95,y));        /* warm horizon -> cool zenith */
      const stone=tslVec3(.20,.165,.12);                                                  /* arena walls */
      const ground=tslVec3(.16,.11,.065);                                                  /* sand */
      mt.colorNode=vMix(vMix(ground,stone,vSmooth(-.2,.0,y)),sky,vSmooth(.22,.34,y));
      return mt})());
    const sunDisc=new THREE.Mesh(new THREE.SphereGeometry(7,16,8),new THREE.MeshBasicNodeMaterial({color:0xffffff}));
    sunDisc.material.colorNode=tslVec3(7,5.2,3.2);                                         /* HDR: the PMREM target is half-float */
    sunDisc.position.copy(SUN_OFF).normalize().multiplyScalar(48);
    env.add(dome,sunDisc);
    const pmrem=new THREE.PMREMGenerator(renderer);
    const rt=pmrem.fromScene(env,0,.1,200);
    scene.environment=rt.texture;scene.environmentIntensity=ENV_INTENSITY;
    pmrem.dispose();
    env.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}});
  }catch(e){console.warn('[visual] environment lighting unavailable',e)}
}
const ENV_INTENSITY=.55;
initEnvironment();
{const prev=gfx.onRendererReplaced;gfx.onRendererReplaced=r=>{prev&&prev(r);scene.environment=null;initEnvironment()}}   /* GPU resources died with the old renderer */
