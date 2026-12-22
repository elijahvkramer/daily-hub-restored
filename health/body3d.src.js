/* Rotating 3D body for the Health tab. Built from health/body3d.src.js with esbuild (three.js r170, MIT).
   Anatomy: BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0, via open-anatomy-3d (modified). */
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const COL={heart:'#c8323f',coronary_arteries:'#c8323f',aorta:'#c8323f',carotid_l:'#c8323f',carotid_r:'#c8323f',arteries_thorax:'#c8323f',liver:'#a5483c',gallbladder:'#7f9a5a',stomach:'#dd9a8c',esophagus:'#dd9a8c',colon:'#d98f86',small_intestine:'#e8a99c',appendix:'#d98f86',kidney_l:'#b03a46',kidney_r:'#b03a46',ureter_l:'#dba05f',ureter_r:'#dba05f',bladder:'#e3b77c',vena_cava_inferior:'#5a78b8',brain:'#e3b1ab',cerebellum:'#d79d97',brainstem:'#e3b1ab',pancreas:'#e5b566',adrenal_l:'#e2b04a',adrenal_r:'#e2b04a',larynx:'#e0a06a',trachea:'#dfe4ea',lung_l:'#e7bdbd',lung_r:'#e7bdbd',spleen:'#e0304a'};
const MUS=/^(quadriceps|chest_muscles|deltoid|upper_arm_muscles|abdominal_muscles|trapezius)/,BONE=/^(ribs|sternum|clavicle|scapula|spine|pelvis|skull|mandible|humerus)/;
export const FOCUS={kidneys:['kidney_l','kidney_r','ureter_l','ureter_r','bladder','aorta','vena_cava_inferior'],heart:['heart','coronary_arteries','aorta','carotid_l','carotid_r','arteries_thorax'],immunity:['spleen'],gut:['stomach','esophagus','small_intestine','colon','appendix'],brain:['brain','cerebellum','brainstem'],liver:['liver','gallbladder'],thyroid:['larynx','trachea'],pancreas:['pancreas'],hormones:['adrenal_l','adrenal_r'],lungs:['lung_l','lung_r','trachea'],muscles:['chest_muscles','deltoid','upper_arm_muscles','abdominal_muscles','trapezius'],bones:['ribs','sternum','clavicle','scapula','spine','pelvis','humerus','skull']};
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
  const y0=.475*z.y,y1=1.015*z.y,clip=[new T.Plane(new T.Vector3(0,1,0),-y0)];
  const M=[];g.traverse(o=>{if(o.isMesh){let n=o.name;if(!COL[n]&&!BONE.test(n)&&!MUS.test(n)&&!/^skin/.test(n)&&o.parent)n=/^(skin|[a-z])/.test(o.parent.name)?o.parent.name:n;M.push([o,n.replace(/_\d+$/,'')])}});
  const glass=(col,edge,a0,a1,pw)=>new T.ShaderMaterial({transparent:true,depthWrite:false,clipping:true,clippingPlanes:clip,uniforms:{c:{value:new T.Color(col)},e:{value:new T.Color(edge)}},
    vertexShader:'varying vec3 n;\n#include <clipping_planes_pars_vertex>\nvoid main(){vec4 mvPosition=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);\n#include <clipping_planes_vertex>\ngl_Position=projectionMatrix*mvPosition;}',
    fragmentShader:`varying vec3 n;uniform vec3 c,e;\n#include <clipping_planes_pars_fragment>\nvoid main(){\n#include <clipping_planes_fragment>\nfloat d=abs(normalize(n).z);float f=pow(1.-d,${pw.toFixed(2)});float l=.5+.5*dot(normalize(n),normalize(vec3(-.4,.5,.7)));gl_FragColor=vec4(mix(c*(.75+.35*l),e,f),${a0.toFixed(2)}+f*${a1.toFixed(2)});}`});
  let F=focus,DK=dark,rot=0,tr=0,drag=null,raf=0,dead=false;
  const has=(list,n)=>list.some(x=>n===x||n.startsWith(x+'_')&&!COL[x]);
  function paint(){
    const on=FOCUS[F]||[],sk=DK?['#6f8fc4','#a9c8ff']:['#d5e2f2','#7d9cc6'],og=DK?['#7f9bc9','#a5c1ef']:['#d9e2ee','#93a9c6'];
    for(const[o,n]of M){o.material?.dispose?.();o.visible=true;o.renderOrder=2;
      if(n==='skin'){o.material=glass(sk[0],sk[1],DK?.1:.16,.7,1.5);o.renderOrder=9}
      else if(has(on,n)){o.material=new T.MeshPhysicalMaterial({color:COL[n]||(MUS.test(n)?'#b8524c':'#f1e6cf'),roughness:.34,clearcoat:.7,clearcoatRoughness:.35,clippingPlanes:clip,emissive:COL[n]||'#000',emissiveIntensity:.07,...(n==='spleen'?{transparent:true,opacity:.66,emissiveIntensity:.35}:{})});o.renderOrder=n==='spleen'?20:3}
      else if(n==='spleen'||MUS.test(n))o.visible=false;
      else if(BONE.test(n)){o.material=glass(DK?'#8ea6cc':'#eef3f9',DK?'#b9cdf0':'#9db3cf',.05,.22,1.4);o.renderOrder=1}
      else o.material=glass(og[0],og[1],.12,.42,1.3)}
    draw()}
  const v=new T.Vector3(),bb=new T.Box3(),P={};for(const f in ANCH){bb.makeEmpty();for(const[o,n]of M)if(ANCH[f].includes(o.name)||ANCH[f].includes(n)||ANCH[f].includes(o.parent?.name))bb.expandByObject(o);if(!bb.isEmpty())P[f]=bb.getCenter(new T.Vector3())}
  function size(){const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;r.setSize(w,h,false);const H=y1-y0,W=H*w/h;cam.left=-W/2;cam.right=W/2;cam.top=H/2;cam.bottom=-H/2;cam.position.set(0,(y0+y1)/2,z.y*3);cam.lookAt(0,(y0+y1)/2,0);cam.far=z.y*8;cam.updateProjectionMatrix();draw()}
  function draw(){if(dead)return;spin.rotation.y=rot;r.render(s,cam);if(onMove){const o={};for(const f in P){v.copy(P[f]).applyAxisAngle(new T.Vector3(0,1,0),rot).project(cam);o[f]=[(v.x+1)*50,(1-v.y)*50]}onMove(o)}}
  function step(){raf=0;const d=tr-rot;if(Math.abs(d)<.002){rot=tr;draw();return}rot+=d*.16;draw();raf=requestAnimationFrame(step)}
  const go=()=>{if(!raf)raf=requestAnimationFrame(step)};
  const cv=r.domElement;cv.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;cursor:grab';el.prepend(cv);
  cv.addEventListener('pointerdown',e=>{drag=[e.clientX,tr];cv.setPointerCapture(e.pointerId);cv.style.cursor='grabbing'});
  cv.addEventListener('pointermove',e=>{if(drag){tr=drag[1]+(e.clientX-drag[0])*.011;go()}});
  const up=()=>{drag=null;cv.style.cursor='grab'};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  const ro=new ResizeObserver(size);ro.observe(el);size();paint();
  const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
  return{focus(f){if(f===F)return;F=f;paint();tr=Math.round(tr/(2*Math.PI))*2*Math.PI;if(!calm){rot=tr-.5;go()}else{rot=tr;draw()}},theme(d){if(d!==DK){DK=d;paint()}},turn(a){tr+=a;go()},
    destroy(){dead=true;ro.disconnect();cancelAnimationFrame(raf);M.forEach(([o])=>o.material?.dispose?.());pm.dispose();r.dispose();r.forceContextLoss?.();cv.remove()}}
}
