/* Builds public/assets/armor.glb: armour/clothing pieces fitted to the measurements of public/assets/hero.glb.
   Modelled with the Studio mesh core (src/studio/mesh). Every mesh is expressed in the local space of the bone it rides on
   and named  "<bone>|<piece>|<sets,comma,separated>|<material>"; the game attaches each one to the bone with that name.
   Run: node tools/make-armor.mjs */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { EditMesh, toGeometry } from '../src/studio/mesh/editmesh.js';

globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend&&this.onloadend()})}};
const buf=readFileSync('public/assets/hero.glb');
const gltf=await new Promise((res,rej)=>new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),'',res,rej));
let body;gltf.scene.traverse(o=>{if(o.isSkinnedMesh&&o.name==='SuperHero_Male')body=o});
const bind={};body.skeleton.bones.forEach((b,i)=>bind[b.name]=body.skeleton.boneInverses[i].clone().invert());
const bp=n=>new THREE.Vector3().setFromMatrixPosition(bind[n]);
const pos=body.geometry.attributes.position,V=[];for(let i=0;i<pos.count;i++)V.push(new THREE.Vector3().fromBufferAttribute(pos,i));

/* ---- measuring the body ---- */
function ring(y,{maxX=9,minY=0}={}){let x0=9,x1=-9,z0=9,z1=-9;for(const v of V)if(Math.abs(v.y-y)<.012&&Math.abs(v.x)<maxX){x0=Math.min(x0,v.x);x1=Math.max(x1,v.x);z0=Math.min(z0,v.z);z1=Math.max(z1,v.z)}
  return {cx:(x0+x1)/2,cz:(z0+z1)/2,rx:(x1-x0)/2,rz:(z1-z0)/2}}
function limbR(A,B,p=.6){const ax=B.clone().sub(A),L=ax.length(),d=ax.clone().normalize(),r=[];
  for(const v of V){const t=v.clone().sub(A).dot(d)/L;if(t<.3||t>.7)continue;const q=v.clone().sub(A).addScaledVector(d,-t*L);if(q.length()<.14)r.push(q.length())}
  r.sort((a,b)=>a-b);return r[Math.floor(r.length*p)]||.05}

/* ---- tube loft along an axis (open ends) ---- */
const N=22;
function tube(A,B,secs,{u,v}){const axis=B.clone().sub(A),L=axis.length(),d=axis.normalize();
  const m=new EditMesh(),rows=secs.map(([t,ru,rv,ou=0,ov=0])=>{const c=A.clone().addScaledVector(d,t*L).addScaledVector(u,ou).addScaledVector(v,ov);
    return Array.from({length:N},(_,i)=>{const a=i/N*Math.PI*2;return m.addVert(c.clone().addScaledVector(u,Math.cos(a)*ru).addScaledVector(v,Math.sin(a)*rv).toArray())})});
  for(let r=0;r<rows.length-1;r++)for(let i=0;i<N;i++){const j=(i+1)%N;m.addFace([rows[r][i],rows[r][j],rows[r+1][j],rows[r+1][i]],null,{smooth:true})}
  return toGeometry(THREE,m)}
const UP=new THREE.Vector3(0,1,0),RX=new THREE.Vector3(1,0,0),RZ=new THREE.Vector3(0,0,1);
/* horizontal body band (torso/hips): ellipse around the measured centre, grown by `g`, flared by `fl` at the bottom */
function band(y0,y1,g0,g1,{maxX=9,rows=5,extra=0}={}){const secs=[];for(let i=0;i<=rows;i++){const t=i/rows,y=y0+(y1-y0)*t,r=ring(y,{maxX}),g=g0+(g1-g0)*t;
    secs.push([t,r.rx+g,r.rz+g+extra,r.cx,r.cz])}
  /* tube() offsets are relative to a straight axis, so give it explicit centres instead */
  const m=new EditMesh(),rs=secs.map(([t,ru,rv,cx,cz],i)=>{const y=y0+(y1-y0)*t;return Array.from({length:N},(_,k)=>{const a=k/N*Math.PI*2;return m.addVert([cx+Math.cos(a)*ru,y,cz-Math.sin(a)*rv])})});
  for(let r=0;r<rs.length-1;r++)for(let i=0;i<N;i++){const j=(i+1)%N;m.addFace([rs[r][i],rs[r][j],rs[r+1][j],rs[r+1][i]].reverse(),null,{smooth:true})}
  return toGeometry(THREE,m)}
const dome=(c,s,rot)=>{const g=new THREE.SphereGeometry(1,22,12,0,Math.PI*2,0,Math.PI/2);g.applyMatrix4(new THREE.Matrix4().compose(c,new THREE.Quaternion().setFromEuler(rot||new THREE.Euler()),s));return g};
const ball=(c,r)=>{const g=new THREE.SphereGeometry(r,14,10);g.translate(c.x,c.y,c.z);return g};
const box=(c,s)=>{const g=new THREE.BoxGeometry(s[0],s[1],s[2]);g.translate(c.x,c.y,c.z);return g};

const parts=[];   /* {bone,name,sets,mat,geo} geo in mesh/bind space */
const add=(bone,name,sets,mat,geo)=>parts.push({bone,name,sets,mat,geo});
const PL='plate,knight',LE='leather',BO='leather,plate,knight';

for(const [S,sx] of [['l',1],['r',-1]]){
  const ua=bp('upperarm_'+S),la=bp('lowerarm_'+S),ha=bp('hand_'+S),th=bp('thigh_'+S),ca=bp('calf_'+S),ft=bp('foot_'+S);
  const rLa=limbR(la,ha),rUa=limbR(ua,la),rCa=limbR(ca,ft),rTh=limbR(th,ca);
  const armBasis={u:new THREE.Vector3(0,0,1),v:new THREE.Vector3(0,1,0)}, legBasis={u:RX,v:RZ};
  armBasis.v=new THREE.Vector3(0,1,0);armBasis.u=new THREE.Vector3(0,0,1);   /* needs u x v = axis (+x for left, -x for right) */
  const ab=sx>0?{u:new THREE.Vector3(0,1,0),v:new THREE.Vector3(0,0,1)}:{u:new THREE.Vector3(0,0,1),v:new THREE.Vector3(0,1,0)};
  const lb={u:RZ,v:RX};   /* z x x = +y ... legs run down (-y): swap to keep outward normals */
  const lbd={u:RX,v:RZ};
  /* forearm */
  add('lowerarm_'+S,'vambrace',PL,'steel',tube(la,ha,[[.28,rLa+.026,rLa+.026],[.5,rLa+.03,rLa+.03],[.98,rLa+.02,rLa+.02]],ab));
  add('lowerarm_'+S,'couter',PL,'steel',ball(la.clone().addScaledVector(new THREE.Vector3(sx,0,0),-.012).add(new THREE.Vector3(0,0,-.018)),rUa*.9));
  add('lowerarm_'+S,'bracer',LE,'leather',tube(la,ha,[[.3,rLa+.02,rLa+.02],[.95,rLa+.016,rLa+.016]],ab));
  /* shoulder */
  add('upperarm_'+S,'pauldron',PL,'steel',dome(ua.clone().add(new THREE.Vector3(sx*.025,.012,0)),new THREE.Vector3(rUa*2.15,rUa*1.7,rUa*2.15),new THREE.Euler(0,0,-sx*.35)));
  add('upperarm_'+S,'rerebrace',PL,'steel',tube(ua,la,[[.2,rUa+.03,rUa+.03],[.75,rUa+.026,rUa+.026]],ab));
  add('upperarm_'+S,'shoulderpad',LE,'leather',dome(ua.clone().add(new THREE.Vector3(sx*.02,.01,0)),new THREE.Vector3(rUa*1.6,rUa*1.15,rUa*1.6),new THREE.Euler(0,0,-sx*.3)));
  /* legs (tubes run down -y) */
  add('thigh_'+S,'cuisse',PL,'steel',tube(th,ca,[[.12,rTh+.034,rTh+.034],[.5,rTh+.03,rTh+.03],[.97,rTh+.026,rTh+.026]],{u:RZ,v:RX}));
  add('calf_'+S,'greave',PL,'steel',tube(ca,ft,[[.05,rCa+.034,rCa+.034],[.5,rCa+.03,rCa+.03],[.95,rCa+.022,rCa+.022]],{u:RZ,v:RX}));
  add('calf_'+S,'poleyn',PL,'steel',ball(ca.clone().add(new THREE.Vector3(0,0,0)),rCa*1.75));
  add('calf_'+S,'boot',BO,'leather',tube(ca,ft,[[.22,rCa+.02,rCa+.02],[.97,rCa+.026,rCa+.026]],{u:RZ,v:RX}));
}
/* torso & hips */
add('spine_03','cuirass',PL,'steel',band(1.0,1.47,.034,.04,{maxX:.22,rows:8}));
add('spine_03','gorget',PL,'steel',band(1.44,1.54,.03,.012,{maxX:.14,rows:3}));
add('pelvis','fauld1',PL,'steel',band(.93,1.0,.045,.04,{maxX:.3}));
add('pelvis','fauld2',PL,'steel',band(.86,.94,.062,.05,{maxX:.3}));
add('pelvis','fauld3',PL,'steel',band(.79,.87,.08,.065,{maxX:.3}));
add('pelvis','belt',BO,'leather',band(.94,.99,.03,.03,{maxX:.3}));
add('pelvis','buckle',BO,'brass',box(new THREE.Vector3(ring(.965,{maxX:.3}).cx,.965,ring(.965,{maxX:.3}).cz+ring(.965,{maxX:.3}).rz+.014),[.05,.04,.012]));
add('spine_02','tunic',LE,'cloth',band(.76,1.34,.035,.035,{maxX:.3,rows:8}));
add('spine_02','tabard',  'knight','tabard',band(.7,1.3,.055,.075,{maxX:.3,rows:8}));
/* helmet: lathe profile scaled to the measured head */
{const hs=V.filter(v=>v.y>1.62&&v.y<1.84&&Math.abs(v.x)<.2),bb=new THREE.Box3().setFromPoints(hs),c=bb.getCenter(new THREE.Vector3()),sz=bb.getSize(new THREE.Vector3());
  const rx=sz.x/2+.02,rz=sz.z/2+.02,y0=1.6;
  const prof=[[.0,y0],[.86,y0],[1.0,y0+.07],[1.04,y0+.15],[1.0,y0+.21],[.82,y0+.25],[.5,y0+.275],[0,y0+.285]].map(([r,y])=>new THREE.Vector2(r,y));
  const g=new THREE.LatheGeometry(prof,28);g.applyMatrix4(new THREE.Matrix4().makeScale(rx,1,rz).setPosition(c.x,0,c.z));
  console.log('head',c.toArray().map(x=>+x.toFixed(3)),sz.toArray().map(x=>+x.toFixed(3)));
  add('Head','helm',PL,'steel',g);
  add('Head','visor',PL,'black',box(new THREE.Vector3(c.x,1.69,bb.max.z+.021),[rx*1.3,.022,.012]));
  add('Head','crest',  'knight','cloth',box(new THREE.Vector3(c.x,1.9,c.z),[.016,.07,rz*1.4]))}

/* ---- export: geometry into bone-local space ---- */
const MAT={steel:new THREE.MeshStandardMaterial({color:0xaab0b8,metalness:.9,roughness:.33,side:THREE.DoubleSide}),
  leather:new THREE.MeshStandardMaterial({color:0x4a3022,metalness:0,roughness:.78,side:THREE.DoubleSide}),
  cloth:new THREE.MeshStandardMaterial({color:0x5b4a36,metalness:0,roughness:.9,side:THREE.DoubleSide}),
  tabard:new THREE.MeshStandardMaterial({color:0x7a1c1c,metalness:0,roughness:.9,side:THREE.DoubleSide}),
  brass:new THREE.MeshStandardMaterial({color:0xa4823a,metalness:.8,roughness:.38}),
  black:new THREE.MeshStandardMaterial({color:0x050505,metalness:0,roughness:.6})};
const root=new THREE.Group();root.name='VYRA_Armor';
for(const p of parts){const inv=bind[p.bone].clone().invert(),g=p.geo.clone();g.applyMatrix4(inv);
  const o=new THREE.Mesh(g,MAT[p.mat]);o.name=`${p.bone}|${p.name}|${p.sets}|${p.mat}`;root.add(o)}
const glb=await new GLTFExporter().parseAsync(root,{binary:true});
writeFileSync('public/assets/armor.glb',Buffer.from(glb));console.log('parts',parts.length,'bytes',glb.byteLength);
if(process.env.DBG){for(const y of [.8,.9,1,1.1,1.2,1.3,1.4,1.5])console.log('ring',y,JSON.stringify(ring(y,{maxX:.2})));
 for(const S of ['l']){console.log('rLa',limbR(bp('lowerarm_l'),bp('hand_l')),'rUa',limbR(bp('upperarm_l'),bp('lowerarm_l')),'rTh',limbR(bp('thigh_l'),bp('calf_l')),'rCa',limbR(bp('calf_l'),bp('foot_l')))}}
if(process.env.DBG){for(const p of parts.filter(p=>/cuirass|gorget|fauld1/.test(p.name))){p.geo.computeBoundingBox();console.log(p.name,p.geo.index.count/3,p.geo.boundingBox.min.toArray().map(x=>+x.toFixed(2)),p.geo.boundingBox.max.toArray().map(x=>+x.toFixed(2)))}}
if(process.env.DBG){for(const p of parts){const n=p.geo.attributes.normal.array;let bad=0;for(const x of n)if(!isFinite(x))bad++;let nz=0;for(let i=0;i<n.length;i+=3)if(Math.hypot(n[i],n[i+1],n[i+2])<.5)nz++;if(bad||nz)console.log('BAD',p.name,bad,nz)}}
