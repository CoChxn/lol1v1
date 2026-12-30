import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
const g=new T.DataTexture(new Uint8Array([120,120,255,255]),4,1,T.RedFormat);g.minFilter=g.magFilter=T.NearestFilter;g.needsUpdate=true;
export const mat=(c,flat=false)=>{const m=new T.MeshToonMaterial({color:c,gradientMap:g});m.flatShading=flat;return m};
export const glow=(c,o=1)=>new T.MeshBasicMaterial({color:c,transparent:o<1,opacity:o,depthWrite:o>=1});
export const add=(p,geo,m,x=0,y=0,z=0,r=[0,0,0],s=[1,1,1])=>{const o=new T.Mesh(geo,m);o.position.set(x,y,z);o.rotation.set(...r);o.scale.set(...s);o.castShadow=o.receiveShadow=!(m.isMeshBasicMaterial);p.add(o);return o};
export const box=(w,h,d,r=.08)=>new RoundedBoxGeometry(w,h,d,3,r);
const sph=(r)=>new T.SphereGeometry(r,28,20),cyl=(a,b,h,n=20)=>new T.CylinderGeometry(a,b,h,n);
export function ring(c,r=.95){const o=new T.Mesh(new T.RingGeometry(r-.08,r,48),glow(c));o.rotation.x=-Math.PI/2;o.position.y=.09;return o}
// 앞 = +z
export function hero({coat=0x2fb5aa,hair=0x3a2a2e,crystal=0x5fe3f0,trim=0xf0dfb8,pose='idle'}={}){
  const h=new T.Group(),C=mat(coat),S=mat(0xf0b992),B=mat(0x6b4530),H=mat(hair),W=mat(trim),K=glow(0x2a1c22);
  const run=pose==='run',cast=pose==='cast';
  for(const s of[-1,1]){const l=new T.Group();l.position.set(.2*s,.62,0);l.rotation.x=run?s*.75:cast?s*.3:0;h.add(l);
    add(l,cyl(.15,.16,.4),mat(0x4a4458),0,-.16,0);add(l,box(.3,.28,.44,.1),B,0,-.46,.06)}
  const b=new T.Group();b.position.y=.55;b.rotation.x=run?.22:cast?.1:0;h.add(b);
  add(b,cyl(.36,.56,.85),C,0,.45,0);add(b,cyl(.47,.485,.12),B,0,.4,0);add(b,box(.17,.15,.06,.03),mat(0xe0a94a),0,.4,.47);
  add(b,box(.2,.4,.08,.03),W,0,.68,.35,[-.2,0,0]);
  add(b,new T.TorusGeometry(.33,.12,12,28),W,0,.92,0,[Math.PI/2,0,0]);
  for(const s of[-1,1])add(b,new T.TorusGeometry(.1,.04,10,20),mat(0xc9763f),.12*s,.84,.44,[-.3,0,0]);
  const arm=(s,rx,rz)=>{const a=new T.Group();a.position.set(.38*s,.8,0);a.rotation.set(rx,0,rz);b.add(a);add(a,new T.CapsuleGeometry(.14,.32,6,14),C,0,-.22,0);add(a,sph(.16),S,0,-.54,0);return a};
  const R=arm(-1,cast?-1.5:run?.8:0,cast?0:-.35);arm(1,cast?.5:run?-.8:0,.35);
  add(R,cyl(.2,.17,.2),mat(0xe0a94a),0,-.34,0);
  add(R,new T.OctahedronGeometry(.2),glow(crystal),-.1,-.34,.12,[.3,.3,.2],[.8,1.2,.8]);add(R,new T.OctahedronGeometry(.13),glow(0xc8fbff),-.19,-.24,0,[0,0,.5]);
  const d=new T.Group();d.position.y=1.42;b.add(d);add(d,sph(.56),S,0,0,0,[0,0,0],[1,.94,.95]);
  for(const s of[-1,1]){add(d,sph(.085),K,.2*s,-.02,.5,[0,0,0],[1,1.35,.5]);add(d,box(.2,.065,.08,.03),H,.2*s,.17,.51,[-.2,0,s*.14]);add(d,sph(.1),S,.54*s,-.03,0)}
  add(d,sph(.055),mat(0xe0a07c),0,-.1,.54);
  add(d,sph(.58),H,0,.09,-.09,[0,0,0],[1.03,.95,.98]);
  const curls=[[0,.55,.2,.24],[-.28,.47,.25,.21],[.28,.47,.25,.21],[-.47,.27,.12,.2],[.47,.27,.12,.2],[0,.58,-.1,.27],[-.3,.5,-.15,.24],[.3,.5,-.15,.24],[-.45,.15,-.25,.22],[.45,.15,-.25,.22],[0,.3,-.5,.28],[-.28,.02,-.48,.24],[.28,.02,-.48,.24],[0,-.15,-.5,.24],[.13,.42,.4,.16]];
  for(const[x,y,z,r]of curls)add(d,sph(r),H,x,y,z);
  return h}
export function minion(team,kind){const m=new T.Group(),c=mat(team),r=mat(0xa9afba),k=kind==='big'?1.3:1;
  add(m,box(.62,.56,.5,.2),r,0,.5,0);add(m,box(.66,.16,.54,.07),c,0,.36,0);
  add(m,box(.42,.13,.08,.05),mat(0x2a2f3a),0,.62,.23);for(const s of[-1,1]){add(m,sph(.045),glow(0xfff3b0),.1*s,.62,.28);add(m,box(.22,.24,.3,.08),r,.17*s,.12,.03);add(m,box(.2,.36,.24,.09),r,.42*s,.42,.06)}
  if(kind==='melee'){add(m,cyl(.3,.3,.08),mat(0x8a5a36),.42,.42,.28,[Math.PI/2,0,0]);add(m,sph(.09),c,.42,.42,.33)}
  if(kind==='ranged'){add(m,cyl(.035,.035,.9),mat(0x8a5a36),-.44,.5,.2);add(m,new T.OctahedronGeometry(.15),glow(0xffd36b),-.44,1.05,.2)}
  if(kind==='big'){add(m,cyl(.2,.24,.8),mat(0x4b5160),0,.95,.12,[Math.PI/2,0,0]);add(m,cyl(.13,.13,.02),glow(0x15181f),0,.95,.53,[Math.PI/2,0,0])}
  m.scale.setScalar(k);return m}
export function tower(c){const t=new T.Group(),s=mat(0x8b93a3),d=mat(0x707888);
  add(t,cyl(1.25,1.4,.5,10),d,0,.25,0);add(t,cyl(.9,1.1,1.9,10),s,0,1.4,0);add(t,cyl(1.2,.95,.45,10),d,0,2.5,0);
  for(let i=0;i<8;i++){const a=i/8*Math.PI*2;add(t,box(.42,.42,.3,.08),s,Math.sin(a)*1.02,2.88,Math.cos(a)*1.02,[0,a,0])}
  add(t,new T.OctahedronGeometry(.55),mat(c,true),0,3.65,0,[0,.4,0],[1,1.5,1]);return t}
export function tree(){const t=new T.Group();add(t,cyl(.16,.2,.6),mat(0x5b4038),0,.3,0);[[.95,1.1,1],[.75,1,1.65],[.5,.9,2.25]].forEach(([r,h,y])=>add(t,new T.ConeGeometry(r,h,9),mat(0x3f6b58,true),0,y,0));return t}
export const rock=(s)=>{const r=new T.Group();add(r,new T.DodecahedronGeometry(s),mat(0x5d6677,true),0,s*.55,0,[.4,s*5,.2],[1.2,.8,1]);return r}
export function stage(w,h,span,bg){const R=new T.WebGLRenderer({antialias:true,alpha:bg==null,preserveDrawingBuffer:true});R.setPixelRatio(2);R.setSize(w,h);R.shadowMap.enabled=true;R.shadowMap.type=T.PCFShadowMap;document.body.append(R.domElement);
  const s=new T.Scene();if(bg!=null)s.background=new T.Color(bg);const a=w/h,c=new T.OrthographicCamera(-span*a,span*a,span,-span,.1,200);const e=50*Math.PI/180;c.position.set(0,Math.sin(e)*60,Math.cos(e)*60);c.lookAt(0,0,0);
  s.add(new T.HemisphereLight(0xdfe8ff,0x5a6078,1.5));const l=new T.DirectionalLight(0xfff2dc,2.4);l.position.set(-14,26,8);l.castShadow=true;l.shadow.mapSize.set(4096,4096);Object.assign(l.shadow.camera,{left:-26,right:26,top:26,bottom:-26,far:90});l.shadow.bias=-.0006;l.shadow.normalBias=.03;s.add(l);return{R,s,c}}
