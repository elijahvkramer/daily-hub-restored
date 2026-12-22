/* Rotating 3D body for the Health tab. Built from health/body3d.src.js with esbuild (three.js r170, MIT).
   Anatomy: BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0, via open-anatomy-3d (modified). */
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const COL={heart:'#c8323f',coronary_arteries:'#c8323f',aorta:'#c8323f',carotid_l:'#c8323f',carotid_r:'#c8323f',arteries_thorax:'#c8323f',liver:'#a5483c',gallbladder:'#7f9a5a',stomach:'#dd9a8c',esophagus:'#dd9a8c',colon:'#d98f86',small_intestine:'#e8a99c',appendix:'#d98f86',kidney_l:'#b03a46',kidney_r:'#b03a46',ureter_l:'#dba05f',ureter_r:'#dba05f',bladder:'#e3b77c',vena_cava_inferior:'#5a78b8',brain:'#e3b1ab',cerebellum:'#d79d97',brainstem:'#e3b1ab',pancreas:'#e5b566',adrenal_l:'#e2b04a',adrenal_r:'#e2b04a',larynx:'#e0a06a',trachea:'#dfe4ea',lung_l:'#e7bdbd',lung_r:'#e7bdbd',spleen:'#e0304a'};
const MUS=/^(quadriceps|chest_muscles|deltoid|upper_arm_muscles|abdominal_muscles|trapezius)/,BONE=/^(ribs|sternum|clavicle|scapula|spine|pelvis|skull|mandible|humerus)/;
export const FOCUS={kidneys:['kidney_l','kidney_r','aorta','vena_cava_inferior'],heart:['heart','coronary_arteries','aorta','carotid_l','carotid_r','arteries_thorax'],immunity:['spleen'],gut:['stomach','esophagus','small_intestine','colon','appendix'],brain:['brain','cerebellum','brainstem'],liver:['liver','gallbladder'],thyroid:['larynx','trachea'],pancreas:['pancreas'],hormones:['adrenal_l','adrenal_r'],lungs:['lung_l','lung_r','trachea'],muscles:['chest_muscles','deltoid','upper_arm_muscles','abdominal_muscles','trapezius'],bones:['ribs','sternum','clavicle','scapula','spine','pelvis','humerus','skull']};
const ANCH={kidneys:['kidney_r'],heart:['heart'],immunity:['spleen'],gut:['small_intestine'],brain:['brain'],liver:['liver'],thyroid:['larynx'],pancreas:['pancreas'],hormones:['adrenal_l'],lungs:['lung_r'],muscles:['chest_muscles_r'],bones:['clavicle_l']};
let cache=null;
export async function mount(el,{src,focus='kidneys',dark=false,onMove}){
  const r=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
  r.setPixelRatio(Math.min(2,devicePixelRatio||1));r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.05;r.localClippingEnabled=true;
  const s=new T.Scene();const pm=new T.PMREMGenerator(r);s.environment=pm.fromScene(new RoomEnvironment(),.04).texture;s.environmentIntensity=.55;
  const k=new T.DirectionalLight(0xffffff,2.6);k.position.set(-2,3,4);const b=new T.DirectionalLight(0xbcd4ff,1.6);b.position.set(3,1,-2);
  const cam=new T.OrthographicCamera(-1,1,1,-1,.01,100);cam.add(k,b);s.add(cam);
  cache=cache||new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(src);cache.catch(()=>{cache=null});
  const g=(await cache).scene.clone(true);const spin=new T.Group();s.add(spin);spin.add(g);g.updateMatrixWorld(true);
  const box=new T.Box3().setFromObject(g),z=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3());g.position.set(-c.x,-box.min.y,-c.z);spin.updateMatrixWorld(true);
  const y0=.512*z.y,y1=1.02*z.y,clip=[new T.Plane(new T.Vector3(0,1,0),-y0)];
  const M=[];g.traverse(o=>{if(o.isMesh){let n=o.name;if(!COL[n]&&!BONE.test(n)&&!MUS.test(n)&&!/^skin/.test(n)&&o.parent)n=/^(skin|[a-z])/.test(o.parent.name)?o.parent.name:n;M.push([o,n.replace(/_\d+$/,'')])}});
  const glass=(col,edge,a0,a1,pw)=>new T.ShaderMaterial({transparent:true,depthWrite:false,clipping:true,clippingPlanes:clip,uniforms:{k:{value:1},yb:{value:new T.Vector2(y0,y0+.05*z.y)},c:{value:new T.Color(col)},e:{value:new T.Color(edge)}},
    vertexShader:'varying vec3 n;varying float wy;\n#include <clipping_planes_pars_vertex>\nvoid main(){vec4 mvPosition=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);wy=(modelMatrix*vec4(position,1.)).y;\n#include <clipping_planes_vertex>\ngl_Position=projectionMatrix*mvPosition;}',
    fragmentShader:`varying vec3 n;varying float wy;uniform vec2 yb;uniform vec3 c,e;uniform float k;\n#include <clipping_planes_pars_fragment>\nvoid main(){\n#include <clipping_planes_fragment>\nfloat d=abs(normalize(n).z);float f=pow(1.-d,${pw.toFixed(2)});float l=.5+.5*dot(normalize(n),normalize(vec3(-.4,.5,.7)));gl_FragColor=vec4(mix(c*(.75+.35*l),e,f),(${a0.toFixed(2)}+f*${a1.toFixed(2)})*k*smoothstep(yb.x,yb.y,wy));}`});
  const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
  let F=focus,DK=dark,rot=0,tr=0,vel=0,drag=null,raf=0,last=0,dead=false;
  const has=(list,n)=>list.some(x=>n===x||n.startsWith(x+'_')&&!COL[x]);
  /* every part keeps its glass look; parts that can be highlighted also get a solid twin that fades in and out */
  const parts=M.map(([o,n])=>{const bone=BONE.test(n),mus=MUS.test(n),skin=n==='skin';
    const g=skin?glass('#fff','#fff',.16,.7,1.5):bone?glass('#fff','#fff',.05,.22,1.4):glass('#fff','#fff',.12,.42,1.3);
    o.material=g;o.renderOrder=skin?9:bone?1:2;const hid=n==='spleen'||mus;o.visible=!hid;let s=null;
    if(!skin&&Object.values(FOCUS).some(l=>has(l,n))){s=new T.Mesh(o.geometry,new T.MeshPhysicalMaterial({color:COL[n]||(mus?'#b8524c':'#f1e6cf'),roughness:.34,clearcoat:.7,clearcoatRoughness:.35,clippingPlanes:clip,emissive:COL[n]||'#000',emissiveIntensity:n==='spleen'?.35:.07,transparent:true,opacity:0}));s.renderOrder=n==='spleen'?20:3;s.visible=false;o.parent.add(s);s.position.copy(o.position);s.quaternion.copy(o.quaternion);s.scale.copy(o.scale)}
    return{n,skin,bone,g,s,a:0,max:n==='spleen'?.66:1}});
  function tint(){for(const p of parts){const[c,e]=p.skin?(DK?['#6f8fc4','#a9c8ff']:['#d5e2f2','#7d9cc6']):p.bone?(DK?['#8ea6cc','#b9cdf0']:['#eef3f9','#9db3cf']):(DK?['#7f9bc9','#a5c1ef']:['#d9e2ee','#93a9c6']);p.g.uniforms.c.value.set(c);p.g.uniforms.e.value.set(e)}draw()}
  function fade(k){let busy=false;const on=FOCUS[F]||[];for(const p of parts){if(!p.s)continue;const t=has(on,p.n)?1:0;if(p.a===t)continue;p.a+=(t-p.a)*k;if(Math.abs(t-p.a)<.008)p.a=t;else busy=true;p.s.visible=p.a>0;p.s.material.opacity=p.a*p.max;p.s.material.depthWrite=p.a>.5&&p.n!=='spleen';p.g.uniforms.k.value=1-p.a}return busy}
  const v=new T.Vector3(),bb=new T.Box3(),P={};for(const f in ANCH){bb.makeEmpty();for(const[o,n]of M)if(ANCH[f].includes(o.name)||ANCH[f].includes(n)||ANCH[f].includes(o.parent?.name))bb.expandByObject(o);if(!bb.isEmpty())P[f]=bb.getCenter(new T.Vector3())}
  let pw=0,ph=0;
  function size(){const w=el.clientWidth,h=el.clientHeight;if(!w||!h||(w===pw&&h===ph))return;pw=w;ph=h;r.setSize(w,h,false);const H=y1-y0,W=H*w/h;cam.left=-W/2;cam.right=W/2;cam.top=H/2;cam.bottom=-H/2;cam.position.set(0,(y0+y1)/2,z.y*3);cam.lookAt(0,(y0+y1)/2,0);cam.far=z.y*8;cam.updateProjectionMatrix();draw()}
  function draw(){if(dead)return;spin.rotation.y=rot;r.render(s,cam);if(onMove){const o={};for(const f in P){v.copy(P[f]).applyAxisAngle(new T.Vector3(0,1,0),rot).project(cam);o[f]=[(v.x+1)*50,(1-v.y)*50]}onMove(o)}}
  /* one clock for turning and fading, so nothing jumps whatever the screen's refresh rate */
  function step(t){raf=0;const dt=Math.min(.05,(t-(last||t-16))/1000);last=t;if(!drag&&Math.abs(vel)>.02){tr+=vel*dt;vel*=Math.exp(-dt*3.2)}else if(!drag)vel=0;
    const d=tr-rot;rot=Math.abs(d)<.0008?tr:rot+d*(1-Math.exp(-dt*(drag?28:12)));const busy=fade(calm?1:1-Math.exp(-dt*6.5));draw();
    if(busy||rot!==tr||vel||drag)raf=requestAnimationFrame(step);else last=0}
  const go=()=>{if(!raf&&!dead)raf=requestAnimationFrame(step)};
  const cv=r.domElement;cv.tabIndex=0;cv.setAttribute('role','img');cv.setAttribute('aria-label','Body. Drag, or use the left and right arrow keys, to turn it.');cv.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;cursor:grab;border-radius:inherit';el.prepend(cv);
  cv.addEventListener('pointerdown',e=>{if(e.button)return;e.preventDefault();vel=0;tr=rot;drag={x:e.clientX,t:e.timeStamp};cv.setPointerCapture(e.pointerId);cv.style.cursor='grabbing';go()});
  cv.addEventListener('pointermove',e=>{if(!drag)return;const dx=(e.clientX-drag.x)*.0105,dt=Math.max(1,e.timeStamp-drag.t)/1000;tr+=dx;vel=vel*.6+(dx/dt)*.4;drag={x:e.clientX,t:e.timeStamp};go()});
  const up=e=>{if(!drag)return;if(calm||e.timeStamp-drag.t>90)vel=0;vel=Math.max(-2.2,Math.min(2.2,vel));drag=null;cv.style.cursor='grab';go()};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);cv.addEventListener('lostpointercapture',up);
  cv.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();tr+=e.key==='ArrowLeft'?-.4:.4;go()}});
  const ro=new ResizeObserver(size);ro.observe(el);fade(1);tint();size();
  return{focus(f){if(f===F)return;F=f;go()},theme(d){if(d!==DK){DK=d;tint()}},turn(a){tr+=a;go()},angle:()=>rot,snap(a=0){rot=tr=a;fade(1);draw();return cv.toDataURL('image/png')},
    destroy(){dead=true;ro.disconnect();cancelAnimationFrame(raf);parts.forEach(p=>{p.g.dispose();p.s?.material.dispose()});pm.dispose();r.dispose();r.forceContextLoss?.();cv.remove()}}
}
