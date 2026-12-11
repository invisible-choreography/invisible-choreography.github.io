/* Invisible Choreography / Prototype 12: deterministic Manhattan block fabric.
 * The two imported NYC source frontages remain the interactive street edge.
 * This is a three-dimensional 360-degree urban context beyond the route.
 * Instanced building masses use custom facade textures, while the nearer streets
 * are reinforced with original imported low-poly NYC GLB architecture.
 */
(function(){'use strict';
const XR=[-480,-400,-320,-240,-160,-80,0,80,160,240,320,400,480];
const ZR=[-480,-400,-320,-240,-160,-105,-57,-30,50,130,210,290,370,450];
const facadeTypes=['brick','limestone','glass','darkbrick'];
function hash(a,b,c){let n=Math.sin(a*91.217+b*49.381+c*128.161)*43758.5453;return n-Math.floor(n);}
function build(aframeStage,variant,tier){
 const T=window.THREE;const root=aframeStage.object3D,vr=tier==='vr-comfort';
 const batches={road:[],sidewalk:[],curb:[],roof:[],shop:[],lamp:[],...Object.fromEntries(facadeTypes.map(s=>[s,[]]))};
 const occupied=[];
 function add(type,x,y,z,w,h,d,ry=0){batches[type].push({x,y,z,w,h,d,ry});}
 const largest=950;
 // Avenues and cross-streets meet the pavement without a sub-curb gap.
 // Measured pavement tops are .044/.046 m; road top -.135 m gives a
 // walkable .18 m curb instead of the previous .25 m discontinuity.
 for(const x of XR)add('road',x,-.185,-15,10.3,.10,largest);
 for(const z of ZR)add('road',0,-.185,z,largest,.10,10.3);
 for(const x of XR){
  if(x===0)continue; // The authored playable sidewalk already defines this street.
  for(let zi=0;zi<ZR.length-1;zi++){
   const zl=ZR[zi],zh=ZR[zi+1],length=zh-zl-10.3;
   if(length<7)continue;
   for(const off of [-7.5,7.5]){
    add('sidewalk',x+off,-.061,(zl+zh)/2,4.7,.21,length);
    add('curb',x+Math.sign(off)*5.15,-.05,(zl+zh)/2,.12,.19,length);
   }
  }
 }
 for(const z of ZR){
  for(let xi=0;xi<XR.length-1;xi++){
   const xl=XR[xi],xh=XR[xi+1],length=xh-xl-10.3;
   if(length<7)continue;
   const nearCore=([-30,-57,-105].includes(z) && (xl===-80||xl===0));
   if(nearCore)continue;
   for(const off of [-7.5,7.5]){
    add('sidewalk',(xl+xh)/2,-.059,z+off,length,.21,4.7);
    add('curb',(xl+xh)/2,-.05,z+Math.sign(off)*5.15,length,.19,.12);
   }
  }
 }
 const nearModelPlots=[[-52,18],[-52,79],[-52,-125],[-52,-177],[52,74],[54,102],[53,-124],[55,-182],[-110,10],[111,-12],[-113,-72],[114,-74],[-116,72],[115,77],[-143,-186],[142,-174],[-210,-16],[209,-25],[180,123],[-180,115]];
 nearModelPlots.push([-108,-145],[108,134],[-187,-97],[186,-92],[-90,191],[93,188]);
 const landmarks=variant===0?[
  [-185,-250,39,34],[163,-240,27,27],[-70,-172,15,19],[110,-420,27,27],[-65,-106,9,7],[65,-103,11,11]]:[
  [-187,240,39,34],[165,258,27,27],[-80,-162,15,19],[115,-420,27,27],[-65,-106,9,7],[65,-103,11,11],[-18.9,-79.3,10,9]];
 let foreground=0,midground=0,background=0;
 for(let xi=0;xi<XR.length-1;xi++)for(let zi=0;zi<ZR.length-1;zi++){
  const xl=XR[xi],xh=XR[xi+1],zl=ZR[zi],zh=ZR[zi+1];
  const wi=xh-xl-20,di=zh-zl-20;
  if(wi<15||di<13)continue;
  const nx=wi>=59?3:wi>30?2:1;
  const nz=di>=59?3:di>35?2:1;
  for(let ix=0;ix<nx;ix++)for(let iz=0;iz<nz;iz++){
   let x=xl+10+(ix+.5)*wi/nx, z=zl+10+(iz+.5)*di/nz;
   const seed=hash(x,z,variant);
   const w=Math.min(wi/nx*.91,22),d=Math.min(di/nz*.91,24);
   // The imported detailed NYC frontages own these actual lots. Leave them unobstructed.
   if(z>-115&&z<34 && (variant===0?Math.abs(x)<33:(x>0?x<49:Math.abs(x)<33)))continue;
   if(nearModelPlots.some(([mx,mz])=>Math.abs(x-mx)<15+w*.5 && Math.abs(z-mz)<15+d*.5))continue;
   // Landmarks and real mid-distance GLBs need unoccupied foundations.
   if(landmarks.some(([lx,lz,rx,rz])=>Math.abs(x-lx)<rx+w*.5+1&&Math.abs(z-lz)<rz+d*.5+1))continue;
   const radial=Math.hypot(x,z+40);
   const near=radial<130, middle=radial>=130&&radial<285;
   const levels=near?5+Math.floor(seed*4):middle?6+Math.floor(seed*10):8+Math.floor(seed*15);
   const h=levels*(3.0+hash(x,z,16)*.35),style=facadeTypes[Math.floor(hash(x,z,29)*facadeTypes.length)];
   const width=w*(.86+hash(x,z,15)*.12),depth=d*(.88+hash(x,z,19)*.10);
   add(style,x,h/2+.045,z,width,h,depth);
   if(near||middle){add('roof',x,h+.19,z,width*.97,.35,depth*.97);}
   if(near&&hash(x,z,31)>.42){
    // Commercial ground floor faces secondary streets too.
    add('shop',x,1.9,z+depth/2+.025,width*.9,3.4,.13);
   }
   if(near)foreground++;else if(middle)midground++;else background++;
   occupied.push([x,z,width,depth,h]);
  }
 }
 // A modest layer of street hardware in side streets (shared geometry, no GLB fetch per lamp).
 for(const x of XR)for(const z of ZR){if(Math.abs(x)<28&&z>-110&&z<30)continue;
  if(Math.hypot(x,z)>390)continue;
  if(hash(x,z,9)>.18)add('lamp',x+6.5,2.8,z+6.0,.11,5.6,.11);
 }
 const textures={};for(const key of facadeTypes){
  const map=new T.TextureLoader().load('assets/textures/urban_'+key+'.jpg');
  map.colorSpace=T.SRGBColorSpace||'srgb';map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=2;
  textures[key]=map;
 }
 const baseGeometry=new T.BoxGeometry(1,1,1),tmp=new T.Object3D();
 // The surrounding street grid remains complete in VR. Its distant opaque
 // facades use diffuse lighting instead of a per-pixel physical BRDF.
 const fabricMaterial=options=>vr?new T.MeshLambertMaterial(Object.fromEntries(Object.entries(options).filter(([key])=>!['roughness','metalness'].includes(key)))):new T.MeshStandardMaterial(options);
 const materials={
  road:fabricMaterial({color:'#505253',roughness:1}),
  sidewalk:fabricMaterial({color:'#b2b1a8',roughness:1}),
  curb:fabricMaterial({color:'#c8c1b0',roughness:1}),
  roof:fabricMaterial({color:'#50585a',roughness:.91}),
  shop:fabricMaterial({color:'#273d48',roughness:.71}),
  lamp:fabricMaterial({color:'#44575a',roughness:.8})};
 for(const kind of facadeTypes){
  materials[kind]=fabricMaterial({map:textures[kind],color:'#ffffff',roughness:.9,metalness:.02,emissive:'#0f0b08',emissiveIntensity:.0});
  materials[kind].userData.cityFacade=true;
 }
 const instances=[];
 for(const [kind,arr] of Object.entries(batches)){
  if(!arr.length)continue;
  if(facadeTypes.includes(kind)||kind==='roof'||kind==='shop'||kind==='lamp')arr.sort((a,b)=>Math.hypot(a.x,a.z+40)-Math.hypot(b.x,b.z+40));
  const mesh=new T.InstancedMesh(baseGeometry,materials[kind],arr.length);
  mesh.name='NYC urban fabric / '+kind;
  mesh.frustumCulled=true;
  mesh.receiveShadow=false;mesh.castShadow=false;
  for(let i=0;i<arr.length;i++){const o=arr[i];tmp.position.set(o.x,o.y,o.z);tmp.rotation.set(0,o.ry,0);tmp.scale.set(o.w,o.h,o.d);tmp.updateMatrix();mesh.setMatrixAt(i,tmp.matrix);}
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere?.();mesh.computeBoundingBox?.();mesh.userData.fabricKind=kind;mesh.userData.icWalkable=['road','sidewalk','curb'].includes(kind);mesh.userData.allInstances=arr.length;mesh.userData.balancedInstances=arr.filter(o=>Math.hypot(o.x,o.z+40)<350).length;root.add(mesh);instances.push(mesh);
 }
 // Actual downloaded GLB buildings in the intermediate 30–140 metre ring.
 // Only three distinct lightweight models are loaded once, then their meshes are cloned.
 const sourceFiles=['nyc_brick_midrise.glb','nyc_glass_tower.glb','detailed_old_nyc_building.glb'];
 const sourcePlaces={
  'nyc_brick_midrise.glb':[
    [-52,18,17,0],[-52,79,19,180],[-52,-125,16,90],[-52,-177,18,90],
    [52,74,17,180],[54,102,17,180],[53,-124,18,0],[55,-182,17,0],
    [-110,10,18,90],[111,-12,20,-90],[-113,-72,18,90],[114,-74,19,0]
  ],
  'detailed_old_nyc_building.glb': [[-108,-145,18,180],[108,134,19,0],[-187,-97,19,90],[186,-92,18,-90],[-90,191,19,90],[93,188,18,-90]],
  'nyc_glass_tower.glb':[
    [-116,72,49,0],[115,77,54,0],[-143,-186,62,0],[142,-174,56,0],
    [-210,-16,60,0],[209,-25,59,0],[180,123,74,0],[-180,115,66,0]
  ]
 };
 const sources=[];
 for(const filename of sourceFiles){
  const asset=document.createElement('a-entity');asset.setAttribute('visible','false');
  asset.setAttribute('ic-model','url(assets/models/'+(vr?filename.replace(/\.glb$/,'_vr.glb'):filename)+')');aframeStage.appendChild(asset);sources.push(asset);
  asset.addEventListener('model-loaded',()=>{
   if(!aframeStage.isConnected)return;
   const original=asset.getObject3D('mesh');if(!original)return;
   const bounds=new T.Box3().setFromObject(original),dims=bounds.getSize(new T.Vector3());
   for(const [px,pz,height,yaw] of sourcePlaces[filename]){
    const clone=original.clone(true);clone.scale.multiplyScalar(height/Math.max(.01,dims.y));
    clone.rotation.y+=yaw*Math.PI/180;clone.updateMatrixWorld(true);
    const b=new T.Box3().setFromObject(clone),center=b.getCenter(new T.Vector3());
    clone.position.x+=px-center.x;clone.position.y+=.08-b.min.y;clone.position.z+=pz-center.z;
    clone.traverse(o=>{if(o.isMesh){o.castShadow=false;o.receiveShadow=true;}});
    root.add(clone);instances.push(clone);
   }
  });
 }
 // A small number of actual GLB vehicles and animated pedestrians populate secondary roads.
 const secondaryCars=[],secondaryWalkers=[];
 const trafficSource=document.createElement('a-entity');
 trafficSource.setAttribute('visible','false');
 trafficSource.setAttribute('ic-model','url(assets/models/'+(vr?'blue_sedan_vr.glb':'blue_sedan.glb')+')');
 aframeStage.appendChild(trafficSource);sources.push(trafficSource);
 trafficSource.addEventListener('model-loaded',()=>{
  if(!aframeStage.isConnected)return;
  const master=trafficSource.getObject3D('mesh');if(!master)return;
  const baseBox=new T.Box3().setFromObject(master),baseSize=baseBox.getSize(new T.Vector3());
  const count=vr?2:8;
  for(let i=0;i<count;i++){
   const x=([-240,-160,-80,80,160,240][i%6])+(i%2?1.72:-1.72),
     z=-145+(i*39)%360,dir=i%2?1:-1;
   const mesh=master.clone(true);mesh.scale.multiplyScalar(1.55/Math.max(0.01,baseSize.y));
   mesh.rotation.y+=(dir>0?0:Math.PI);mesh.updateMatrixWorld(true);
   const box=new T.Box3().setFromObject(mesh),center=box.getCenter(new T.Vector3());
   mesh.position.x+=x-center.x;mesh.position.y+=-.135-box.min.y;mesh.position.z+=z-center.z;
   mesh.userData.optionalTraffic=i;root.add(mesh);instances.push(mesh);secondaryCars.push({mesh,dir,speed:2.2+i*.22,min:-340,max:375,frontAxis:1});
  }
  setQuality(aframeStage,root.userData.nycFabric?.tier||tier);
 });
 // All visible pedestrians now belong to app.js's single crowd solver.
 // Distant independent root-motion walkers have been retired.
 root.userData.nycFabric={instances,sources,batches,counts:{foreground,midground,background},roads:[XR,ZR],occupied,sourcePlots:nearModelPlots,secondaryCars,secondaryWalkers};
 setQuality(aframeStage,tier);
 return root.userData.nycFabric;
}
// Distinct navigable streets beyond the prescribed route. Buildings are solid;
// roads, crosswalks and pavement remain available without a route-only clamp.
function walkable(stage,x,z,radius=.40){
 const fabric=stage?.object3D?.userData?.nycFabric;
 if(!fabric||!Number.isFinite(x)||!Number.isFinite(z))return false;
 if(Math.abs(x)>315||z<-310||z>300)return false;
 const streetX=XR.some(v=>Math.abs(x-v)<10.65-radius);
 const streetZ=ZR.some(v=>Math.abs(z-v)<10.65-radius);
 if(!streetX&&!streetZ)return false;
 for(const [cx,cz,w,d] of fabric.occupied){
  if(Math.abs(x-cx)<w*.5+radius&&Math.abs(z-cz)<d*.5+radius)return false;
 }
 for(const [cx,cz] of fabric.sourcePlots){
  if(Math.abs(x-cx)<8+radius&&Math.abs(z-cz)<8+radius)return false;
 }
 return true;
}
function setTime(stage,night){const fabric=stage?.object3D?.userData?.nycFabric;if(!fabric)return;
 for(const o of fabric.instances){if(o.isInstancedMesh && o.material.userData?.cityFacade){o.material.emissive.set(night?'#79502f':'#000000');o.material.emissiveIntensity=night?.25:0;}}
}
function tick(stage,dt){
 const fabric=stage?.object3D?.userData?.nycFabric;if(!fabric)return;
 for(const car of fabric.secondaryCars){
  if(!car.mesh.visible)continue;
  car.mesh.position.z+=car.dir*car.speed*dt;
  if(car.mesh.position.z>car.max||car.mesh.position.z<car.min){
   const dest=car.dir>0?car.min:car.max;
   if(fabric.secondaryCars.every(other=>other===car||Math.abs(other.mesh.position.x-car.mesh.position.x)>1.0||Math.abs(other.mesh.position.z-dest)>8.5))car.mesh.position.z=dest;
   else car.mesh.position.z=car.dir>0?car.max-.4:car.min+.4;
  }
 }
 for(const agent of fabric.secondaryWalkers){
  if(agent.mixer)agent.mixer.update(dt);
  const p=agent.root.object3D.position;
  if(agent.dir>0)p.z+=dt*agent.speed;else p.z-=dt*agent.speed;
  if((agent.dir>0&&p.z>agent.z1)||(agent.dir<0&&p.z<agent.z1))p.z=agent.z0;
 }
}
function dispose(stage){
 const root=stage?.object3D,fabric=root?.userData?.nycFabric;if(!fabric)return;
 const geometries=new Set(),materials=new Set(),textures=new Set();
 for(const object of fabric.instances){
  if(object.parent)object.parent.remove(object);
  if(object.isInstancedMesh){object.dispose?.();geometries.add(object.geometry);materials.add(object.material);}
 }
 for(const mat of materials){if(mat.map)textures.add(mat.map);mat.dispose?.();}
 for(const geo of geometries)geo.dispose?.();
 for(const map of textures)map.dispose?.();
 for(const person of fabric.secondaryWalkers){person.mixer?.stopAllAction();person.root?.remove?.();}
 for(const source of fabric.sources)source.remove?.();
 delete root.userData.nycFabric;
}
function setQuality(stage,tier){const f=stage?.object3D?.userData?.nycFabric;if(!f)return;f.tier=tier;for(const o of f.instances){if(o.isInstancedMesh&&['brick','limestone','glass','darkbrick','roof','shop','lamp'].includes(o.userData.fabricKind))o.count=tier==='immersive'?o.userData.allInstances:o.userData.balancedInstances;}for(let i=0;i<f.secondaryCars.length;i++)f.secondaryCars[i].mesh.visible=i<(tier==='immersive'?8:tier==='vr-comfort'?2:4);}
function floorHeight(stage,x,z){const streetX=XR.some(v=>Math.abs(x-v)<5.15),streetZ=ZR.some(v=>Math.abs(z-v)<5.15);if(streetX||streetZ)return -.135;return .045;}
window.IC_CITY={build,walkable,setTime,tick,dispose,setQuality,floorHeight,roadCenters:{x:XR,z:ZR}};
})();
