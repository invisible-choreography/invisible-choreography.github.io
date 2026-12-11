/*
  INVISIBLE CHOREOGRAPHY / PROTOTYPE 14.4 / FIXED POPULATION, RESPONSIVE WEBXR
  Route-specific, interactive WebXR study. All GLBs supplied by the user.
  Uses original GLB mesh geometry and embedded textures (optimized for browser delivery).
  The NYC model structures are composed along the playable sidewalks, not behind the route.
*/
(() => {
'use strict';
if (!window.AFRAME || !window.THREE) return;
const $=id=>document.getElementById(id);
const THREE=window.THREE;
const PATH='assets/models/';
const SCENES=[
 {title:'31ST STREET TO THE 6',short:'155 E 31st St',category:'CITY / ARRIVAL AT STATION',description:'Walk between the textured NYC buildings, follow the west sidewalk, cross at the signed intersection and reach the downtown 6 entrance on the other side.',notice:'Notice how everyone adjusts their pace to pass, wait, and avoid obstacles.',spawn:{x:-8.2,z:11.8,yaw:0}, portal:{x:8.2,z:IC_ENTRANCE.spec(0).portal.z,target:1,caption:'DESCEND TO 33 ST'},sky:'#b9d9e8'},
 {title:'33 ST / DOWNTOWN PLATFORM',short:'33 St · Downtown 6',category:'STATION / BOARDING',description:'Find your way past fare control toward the platform. The yellow edge, columns, and passengers guide the flow toward train doors.',notice:'The train door is a temporary bottleneck: watch commuters negotiate who moves first.',spawn:{x:-2.80,z:6.3,yaw:0},portal:{x:1.15,z:-21.0,target:2,caption:'BOARD THE 6'},sky:'#354f59'},
 {title:'INSIDE THE DOWNTOWN 6',short:'Inside the 6 train',category:'TRAIN / SHARED INTERIOR',description:'Move through the carriage aisle. Standing commuters adjust around poles and seats, while some passengers prepare for Union Square.',notice:'One person stopping can redirect everybody behind them.',spawn:{x:0,z:-9.25,yaw:0},portal:{x:0,z:-21.9,target:3,caption:'ARRIVE / UNION SQ'},sky:'#31444d'},
 {title:'14 ST–UNION SQUARE',short:'Union Square platform',category:'STATION / EXIT',description:'Exit the train, navigate the larger platform and find the street. Different streams of people intersect at stairs and circulation points.',notice:'A station exit concentrates many possible trajectories into a few narrow openings.',spawn:{x:-2.80,z:-3.3,yaw:0},portal:{x:-2.80,z:-35.0,target:4,caption:'EMERGE ON THE STREET'},sky:'#354b56'},
 {title:'UNION SQUARE TO 13TH',short:'25 E 13th St',category:'CITY / ARRIVAL',description:'Emerge from the Union Square subway, navigate through the surrounding city blocks, cross the intersection and arrive at Parsons East.',notice:'The finished drawing belongs to everyone who moved through the space.',spawn:{...IC_ENTRANCE.spec(4).exitSpawn},portal:{x:-8.2,z:-82,target:0,caption:'REPLAY THE COMMUTE'},sky:'#c4d8e1'},
];
const modelDefs={
 car:'r62a_car.glb', gate:'turnstile.glb', man:'walking_man_inplace.glb',woman:'walking_woman.glb',casual:'casual_walker.glb',
 // The four central characters use their validated compact meshes in both
 // views. The exact higher-detail originals remain in the 14.2 backup.
 maya:'commuter_maya_vr.glb',sam:'commuter_sam_vr.glb',jordan:'commuter_jordan_vr.glb',harper:'commuter_harper_vr.glb',
 sedan:'black_sedan.glb',bluecar:'blue_sedan.glb',suv:'black_suv.glb',champagne:'champagne_sedan.glb',fastback:'fastback_sedan.glb',
 bench:'concrete_bench.glb',bus:'bus_stop.glb',meter:'parking_meter.glb',lamp:'street_light.glb',signal:'pedestrian_signal.glb',trash:'trash_can.glb',planter:'street_planter.glb',
 nyc31:'nyc_demo_frontages_31st.glb',nyc13:'nyc_demo_frontages_13th.glb',proc13:'procedural_city_union_frontages.glb',
 empire:'empire_state_building.glb',chrysler:'chrysler_real.glb',flatiron:'landmark_flatiron.glb',wtc:'landmark_one_world_trade_center.glb',parsons:'landmark_parsons_east.glb',
 office270:'skyline_270_park.glb',office383:'skyline_383_madison.glb',historic:'detailed_old_nyc_building.glb',
 brickMid:'nyc_brick_midrise.glb',glassMid:'nyc_glass_tower.glb'
};
const MODEL_CHARACTERS=['maya','sam','jordan','harper'];
// Desktop detail is remembered independently. Headset assets are selected before
// the covered scene is built, never swapped halfway through visible locomotion.
const vrModelDefs=Object.fromEntries(['car','maya','sam','jordan','harper','man','woman','casual','sedan','bluecar','suv','champagne','fastback','bench','bus','meter','lamp','signal','trash','planter','nyc31','nyc13','proc13','empire','chrysler','office270','office383','historic','brickMid','glassMid'].map(key=>[key,modelDefs[key].endsWith('_vr.glb')?modelDefs[key]:modelDefs[key].replace(/\.glb$/,'_vr.glb')]));
// This is only an early asset hint, never a capability test or an XR session.
// A Quest browser should not first allocate the desktop texture set in its flat
// webpage and then immediately discard it when the participant chooses Enter VR.
const standaloneBrowserHint=/OculusBrowser|\bQuest\b/i.test(navigator.userAgent);
function useVRProfile(){const p=window.IC_VR_PERF?.profile();return !!(standaloneBrowserHint||p?.active||p?.prepared||$scene.renderer?.xr.isPresenting);}
function modelFile(key){return useVRProfile()&&vrModelDefs[key]?vrModelDefs[key]:modelDefs[key];}
function effectiveQuality(){return useVRProfile()?'vr-comfort':qualityReduced?'balanced':detailTier;}
const TRAFFIC_MODELS=['sedan','bluecar','suv','champagne','fastback'];
const VEHICLE_SPEED=2.5;
const BOTTOM_FLOOR=0.015;
const STATION_PLATFORM_Y=0.01;
const TEXTURE='assets/textures/';
const completedPaths=Array.from({length:5},()=>[]);
const participantPaths=Array.from({length:5},()=>[]);
let participantSampleTimer=0;
const TRAIN_FLOOR=.47204,PLAYER_RADIUS=.26;
// Initialization and movement must reserve the same clearance. A spawn inside
// the runtime margin cannot take even an outward swept step and would deadlock.
const CROWD_MARGIN=.018;
let transitioning=false,transitionStarted=0,lastTransition=-10000,lastPlayerWorld=null,qualityReduced=false;
const navigation=IC_NAV.create(THREE,{radius:PLAYER_RADIUS,eyeHeight:1.65,maxStep:.205});
const locomotion=IC_LOCOMOTION.create({canMove:(from,to)=>canPlayerMove(from,to),floorAt:(x,z)=>floorHeight(active,x,z)});
let lastHorizontalForward={x:0,z:-1},lastSafetyCheck=0,lastCrowdPlayer=null;
const movementMetrics={lastCpuMs:0,maxCpuMs:0,totalCpuMs:0,samples:0,lastAnimationCpuMs:0,lastCrowdCpuMs:0,animationUpdates:0};
let transitionState=null,pendingXREntry=null,lastSafePlayer=null,lastXRRoutePose=null,pendingDesktopProfile=false;
let assetFlushTimer=null;
const transitionHistory=[];
const sceneGuides=Array(5).fill(null);
const crowdDiagnostics={overlaps:[],minClearance:null,collisionsPrevented:0};
const perf={samples:[],history:[],lowSince:0,lastRead:0,lastMap:0,qualityChanges:0};
const baselinePaths=Array.from({length:5},()=>[]);
let finalDrawing=null;
const vehiclesByScene=Array.from({length:5},()=>[]);
const obstaclesByScene=Array.from({length:5},()=>[]);
let noteMetrics=Array.from({length:5},()=>({encounters:0,interventions:0}));
const $scene=$('worldScene'),root=$('stageRoot'),rig=$('rig'),camera=$('head');
let active=0, modeTrails=false, modeForecast=false, guided=false, started=false, activeGroup=null, currentArea='street', guidedWaypointIndex=1;
const groups=Array(5).fill(null), agentsByScene=Array.from({length:5},()=>[]), portalRefs=Array(5).fill(null);
let portalDwell=0,lastPortalActivation=-10000;const PORTAL_MANUAL_RANGE=2.15, PORTAL_AUTO_RANGE=0.83;
const VEHICLE_FORWARD_Z={sedan:1,bluecar:1,suv:1,champagne:1,fastback:1};
const activeAssetNames=new Set(),modelReady=new Set(),keydown=new Set();
let detailTier = 'balanced'; // Desktop graphics preference, independent of XR rendering.
let journeyCrowdTier=null; // Preserve the authored population selected before starting.
let intervene=false, selectedRole=-1, influenceCount=0, encounterCount=0, playerWasNear=new Set(), renderWarned=false;
const ROLES=[{name:'THE RUSHER',color:'#ffa46c',description:'Moves quickly through the gap, asking others to adjust.'},{name:'THE YIELDER',color:'#6cdcc3',description:'Slows down and makes room when paths converge.'},{name:'THE DRIFTER',color:'#aeb6ff',description:'Changes lanes while navigating the same constraints.'},{name:'THE OBSERVER',color:'#f8d78c',description:'Pauses, watches, and then continues moving.'}];
const stillObservers=Array.from({length:5},()=>[]);
const crowdCache=Array(5).fill(null);
const crowdBodyCache=Array(5).fill(null);

let loadFails=0, loadingCount=0,lastToast=0,lastFps=0,frameCounter=0,toastTimeout=0, sceneTickNow=0;
const make=(tag,attrs={},parent=null)=>{const e=document.createElement(tag);if(tag==='a-text')e.setAttribute('font','vendor/mozillavr.fnt');for(const [k,v] of Object.entries(attrs)){if(k==='className')e.setAttribute('class',v);else if(k==='textContent')e.textContent=v;else if(v!==undefined)e.setAttribute(k,typeof v==='string'?v:String(v));}if(parent)(parent.appendChild(e));return e;};
const walkSurface=e=>{e.classList.add('walkable-surface');return e;};
const coords=(x,y,z)=>`${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`;
const box=(parent,x,y,z,w,h,d,color,more={})=>make('a-box',{position:coords(x,y,z),width:w,height:h,depth:d,material:`color: ${color}; roughness: 0.95; metalness: 0`,...more},parent);
const plane=(parent,x,y,z,w,d,color,opacity=1)=>make('a-plane',{position:coords(x,y,z),rotation:'-90 0 0',width:w,height:d,material:`color: ${color}; roughness: 0.94; opacity:${opacity}; transparent:${opacity<1}`},parent);
const cylinder=(parent,x,y,z,r,h,color)=>make('a-cylinder',{position:coords(x,y,z),radius:r,height:h,material:`color:${color}; roughness:.86; metalness:.03`},parent);
const sphere=(parent,x,y,z,r,color)=>make('a-sphere',{position:coords(x,y,z),radius:r,color,segmentsWidth:10,segmentsHeight:7},parent);
const label=(parent,text,x,y,z,width=3,color='#ffffff',align='center',size=4)=>make('a-text',{value:text,position:coords(x,y,z),width:size,align,color,'wrap-count':30,'side':'double','baseline':'center','font':'vendor/mozillavr.fnt'},parent);
const mat=(color,roughness=0.9)=>`color:${color};roughness:${roughness};metalness:0.02`;
const TO_RAD=Math.PI/180;
function texBox(parent,x,y,z,w,h,d,which,repeat='1 1',extras={}){
 return make('a-box',{position:coords(x,y,z),width:w,height:h,depth:d,material:`src: url(${TEXTURE}${which}); repeat: ${repeat}; roughness: .98; metalness: 0`,...extras},parent);
}
function addObstruction(stage,x,z,rx,rz,kind='solid'){
 const node={x,z,rx,rz,kind};obstaclesByScene[stage].push(node);return node;
}
function touchesObstacle(stage,x,z,r=.38){
 return obstaclesByScene[stage].some(o=>Math.abs(x-o.x)<o.rx+r && Math.abs(z-o.z)<o.rz+r);
}

// Normalizes arbitrary GLB axes and scales. Keeps user-authored geometry intact.
AFRAME.registerComponent('model-fit',{
 schema:{height:{default:0},length:{default:0},yaw:{default:0},footprintMax:{default:0}},
 init(){this.onReady=this.onReady.bind(this);this.onError=()=>onModelFailure(this.el);this.el.addEventListener('model-loaded',this.onReady);this.el.addEventListener('model-error',this.onError);},
 onReady(){
  const source=this.el.getObject3D('mesh');if(!source||source.userData.icFitted)return;
  // Fit a detached wrapper in its LOCAL coordinate system. Keep source axes,
  // bone transforms and clips intact; world coordinates never become local offsets.
  this.el.removeObject3D('mesh');const wrapper=new THREE.Group();wrapper.add(source);wrapper.rotation.y=this.data.yaw*TO_RAD;
  let poseMixer=null;const clips=source.animations||[],poseClip=clips.find(c=>c.name==='Idle_Standing'||/^idle$/i.test(c.name))||(['man','woman'].includes(this.el.dataset.modelId)?clips.find(c=>/walk/i.test(c.name))||clips[0]:null);
  if(poseClip){poseMixer=new THREE.AnimationMixer(source);poseMixer.clipAction(poseClip).play();poseMixer.setTime(0);source.updateMatrixWorld(true);source.traverse(o=>o.skeleton?.update());}
  wrapper.updateMatrixWorld(true);let bounds=new THREE.Box3().setFromObject(wrapper,!!poseClip),size=bounds.getSize(new THREE.Vector3());
  if(size.y<.0001){this.el.setObject3D('mesh',source);return;}
  let scale=this.data.length>0?this.data.length/Math.max(size.x,size.z):this.data.height>0?this.data.height/size.y:1;
  wrapper.scale.setScalar(scale);wrapper.updateMatrixWorld(true);
  if(this.data.footprintMax>0){size=new THREE.Box3().setFromObject(wrapper).getSize(size);const ratio=Math.min(1,this.data.footprintMax/Math.max(size.x,size.z));wrapper.scale.x*=ratio;wrapper.scale.z*=ratio;wrapper.updateMatrixWorld(true);}
  bounds=new THREE.Box3().setFromObject(wrapper,!!poseClip);const center=bounds.getCenter(new THREE.Vector3());
  wrapper.position.set(-center.x,-bounds.min.y,-center.z);wrapper.animations=source.animations;wrapper.userData.icFitted=true;wrapper.userData.icSharedAsset=true;
  if(poseMixer){poseMixer.stopAllAction();poseMixer.uncacheRoot(source);}
  this.el.setObject3D('mesh',wrapper);this.el.dataset.ready='true';this.el.dataset.failed='false';modelReady.add(this.el.getAttribute('ic-model'));updateLoadStatus();this.el.emit('model-fitted',{model:wrapper});
 },remove(){this.el.removeEventListener('model-loaded',this.onReady);this.el.removeEventListener('model-error',this.onError);}
});

function onModelFailure(el){
 // A cancelled request from a removed stage is not a failure in the new stage.
 if(!el.isConnected||(activeGroup&&!activeGroup.contains(el)))return;
 if(el.dataset.failed!=='true')loadFails++;el.dataset.failed='true';updateLoadStatus();
 if(!el.dataset.retried){el.dataset.retried='true';const src=el.getAttribute('ic-model');setTimeout(()=>{if(!el.isConnected||(activeGroup&&!activeGroup.contains(el)))return;el.dataset.failed='false';loadFails=Math.max(0,loadFails-1);el.setAttribute('ic-model','');el.setAttribute('ic-model',src);updateLoadStatus();},1200);}
 else{toast('A required model could not load. Retry or choose Next Location.');if(transitioning&&transitionState)transitionState.assetError=true;}
}
function addAsset(parent,model,x,y,z,fit={},name=''){
 const wrap=make('a-entity',{position:coords(x,y,z)},parent);
 const e=make('a-entity',{'ic-model':'url('+PATH+modelFile(model)+')', 'model-fit':`height:${fit.height||0};length:${fit.length||0};yaw:${fit.yaw||0};footprintMax:${fit.footprintMax||0}`},wrap);
 e.dataset.modelId=model;e.dataset.instanceName=name||model;
 activeAssetNames.add(model);loadingCount++;return e;
}
// For artist-arranged street GLBs, keep baked world coordinates intact.
// model-fit would re-center the entire city block and displace it from the pavement.
function addStreetGeometry(parent,id,description){
 const e=make('a-entity',{'ic-model':'url('+PATH+modelFile(id)+')'},parent);
 e.dataset.modelId=id;
 e.dataset.instanceName=description;
 activeAssetNames.add(id);loadingCount++;
 e.addEventListener('model-loaded',()=>{
  const mesh=e.getObject3D('mesh');
  if(mesh)mesh.traverse(obj=>{if(obj.isMesh){obj.castShadow=false;obj.receiveShadow=false;}});e.dataset.ready='true';
  modelReady.add(e.getAttribute('ic-model'));updateLoadStatus();
 });
 e.addEventListener('model-error',()=>onModelFailure(e));
 return e;
}
function addSky(){
 const sky=$('sky');
 const exterior=active===0||active===4;
 if(exterior){
  sky.setAttribute('color','#ffffff');
  $scene.setAttribute('fog',`type:exponential; color:${timeMode==='day'?'#b8d6df':'#263243'}; density:${timeMode==='day'?.002:.003}`);
  sky.setAttribute('src',timeMode==='day'?(window.__daySkyData||makeDaySky()):(window.__nightSkyData||makeNightSky()));
 }else{
  sky.removeAttribute('src');
  sky.setAttribute('color',timeMode==='day'?'#41545d':'#202a31');
  $scene.setAttribute('fog',`type:exponential; color:#2a3438; density:.006`);
 }
 applyLighting(exterior);
}
function makeDaySky(){const c=document.createElement('canvas');c.width=1024;c.height=512;const cx=c.getContext('2d');const g=cx.createLinearGradient(0,0,0,512);g.addColorStop(0,'#7fb4d1');g.addColorStop(.48,'#b3d7e7');g.addColorStop(.83,'#dfe5e2');g.addColorStop(1,'#ece4d6');cx.fillStyle=g;cx.fillRect(0,0,1024,512);cx.globalAlpha=.10;
 for(let i=0;i<24;i++){const x=(i*171)%1090,y=80+(i*51)%210,w=50+(i*41)%150;cx.fillStyle='#ffffff';cx.beginPath();cx.ellipse(x,y,w,7+(i%3)*5,0,0,Math.PI*2);cx.fill();}
 window.__daySkyData=c.toDataURL('image/jpeg',.84);return window.__daySkyData;}
function makeNightSky(){const c=document.createElement('canvas');c.width=1024;c.height=512;const cx=c.getContext('2d');const g=cx.createLinearGradient(0,0,0,512);g.addColorStop(0,'#09121d');g.addColorStop(.55,'#162638');g.addColorStop(.88,'#283545');g.addColorStop(1,'#38414b');cx.fillStyle=g;cx.fillRect(0,0,1024,512);for(let i=0;i<90;i++){const x=(i*97)%1024,y=(i*53)%240+18,r=(i%7===0)?2:1;cx.fillStyle=i%5===0?'#f8ddb0':'#ffffff';cx.beginPath();cx.arc(x,y,r,0,Math.PI*2);cx.fill();}
 window.__nightSkyData=c.toDataURL('image/jpeg',.9);return window.__nightSkyData;}
function applyLighting(exterior){
 const ambient=$('worldLights')?.querySelector('[light]');
 const sun=$('sunLight');
 if(ambient)ambient.setAttribute('light',`type: ambient; color: ${timeMode==='day'?'#fff5e2':'#96a7c0'}; intensity: ${exterior?(timeMode==='day'?0.95:0.46):(timeMode==='day'?0.82:0.7)}`);
 if(sun){
  sun.setAttribute('light',`type: directional; color: ${timeMode==='day'?'#fff1d8':'#7aa2c7'}; intensity: ${exterior?(timeMode==='day'?1.25:0.18):(timeMode==='day'?0.42:0.18)}; castShadow: false`);
  sun.object3D.position.set(timeMode==='day'?-18:-5,timeMode==='day'?30:18,timeMode==='day'?2:16);
 }
 document.querySelectorAll('.night-lamp').forEach(el=>el.setAttribute('visible',String(exterior&&timeMode==='night')));
 document.querySelectorAll('.night-window').forEach(el=>el.setAttribute('visible',String(exterior&&timeMode==='night')));
 if(window.IC_CITY && (active===0||active===4))window.IC_CITY.setTime(groups[active],timeMode==='night');
 const btn=$('timeBtn');
 if(btn){btn.textContent=timeMode==='day'?'☼ DAY MODE':'☾ NIGHT MODE';btn.setAttribute('aria-pressed',String(timeMode==='night'));}
}

// Walkable NYC street grid. The imported *buildings themselves* make both sides of the street.
// Footprints were baked into the scene with these clearance limits:
// walking sidewalks: -11.6..-4.4 and +4.4..+11.6; imported building edges start beyond |x|=12.5;
// perpendicular crossings at z=-30 and z=-57 stay clear of all building geometry.
const CROSSINGS=[-30,-57];
const PEDESTRIAN_ROUTE={
 0:[[-8.2,11.8],[-8.2,-25.7],[-8.2,-30],[8.2,-30],[8.2,-52],[8.2,-73],[8.2,IC_ENTRANCE.spec(0).portal.z]],
 1:[[-2.8,6.3],[-2.8,-4],[-2.2,-18],[1.15,-21]],
 2:[[0,-9.25],[0,-21.9]],
 3:[[-2.8,-3.3],[-2.8,-35]],
 4:[...IC_ENTRANCE.bypassRoute(4),[8.2,-27],[8.2,-53],[8.2,-57],[-8.2,-57],[-8.2,-82]]
};
function addDirectionalSidewalkMark(group,x,z,word,heading=0){
 const sign=make('a-entity',{position:coords(x,0,z),rotation:coords(0,heading,0)},group);
 box(sign,0,.09,0,1.6,.025,.75,'#416d71');
 label(sign,word,0,.105,.02,2.5,'#f6e7cf','center',2.1);
}
// Pavement openings are actual missing triangles: no horizontal slab crosses the stairwell.
// The four surrounding ground panels leave a physical 4.1 x 8.5 metre opening.
function addOuterGround(group,stage){
 const {minX:xa,maxX:xb,minZ:za,maxZ:zb}=IC_ENTRANCE.voidRect(stage),half=600;
 function patch(xa,xb,za,zb){if(xb<=xa||zb<=za)return;walkSurface(texBox(group,(xa+xb)/2,-.31,(za+zb)/2,xb-xa,.13,zb-za,'asphalt.jpg',`${Math.max(1,Math.round((xb-xa)/8))} ${Math.max(1,Math.round((zb-za)/8))}`));}
 patch(-half,half,-half,za);patch(-half,half,zb,half);patch(-half,xa,za,zb);patch(xb,half,za,zb);
}
function addUndergroundEntrance(group,variant=0){
 return IC_ENTRANCE.build(group,variant===0?0:4,{make,box,texBox,cylinder,sphere,label,coords,addObstruction});
}

function authoredFloorHeight(stage,x,z){
 if(stage===2)return TRAIN_FLOOR;
 if(stage===0||stage===4){
  const stair=IC_ENTRANCE.surface(stage,x,z);if(stair!==null)return stair;
  if(Math.abs(x)<12.1&&z>-92&&z<19){
   if(CROSSINGS.some(c=>Math.abs(z-c)<4))return -.015;
   return Math.abs(x)<4?-.045:.115;
  }
  return window.IC_CITY?.floorHeight?.(groups[stage],x,z)??-.245;
 }
 return STATION_PLATFORM_Y;
}
function floorHeight(stage,x,z){
 const measured=navigation.floorAt(stage,x,z);
 return Number.isFinite(measured)?measured:authoredFloorHeight(stage,x,z);
}

function cityBlock(group,variant=0){
 const first=variant===0;
 // Shallow site ground instead of the 260-metre blank plane previously visible beyond the street.
 addOuterGround(group,first?0:4);
 // East/west sidewalks are broken at both cross-streets; the crossing itself is asphalt.
 walkSurface(texBox(group,0,-.135,-42,8,.18,128,'asphalt.jpg','2 28'));
 for(const [a,b] of [[19,-26],[-34,-53],[-61,-90]]){
  const z=(a+b)/2, len=a-b;
  walkSurface(texBox(group,-8,.005,z,8,.22,len,'sidewalk.jpg',`2 ${Math.max(1,Math.round(len/5))}`));
  const hole=IC_ENTRANCE.voidRect(first?0:4),holeZ=first?-78:7,holeA=hole.maxZ,holeB=hole.minZ;
  if(holeZ<a&&holeZ>b){
   for(const [top,bottom] of [[a,holeA],[holeB,b]])if(top-bottom>.02)
    walkSurface(texBox(group,8,.005,(top+bottom)/2,8,.22,top-bottom,'sidewalk.jpg',`2 ${Math.max(1,Math.round((top-bottom)/5))}`));
   for(const [lx,rx] of [[4,hole.minX],[hole.maxX,12]])walkSurface(texBox(group,(lx+rx)/2,.005,(holeA+holeB)/2,rx-lx,.22,holeA-holeB,'sidewalk.jpg','1 2'));
  }else walkSurface(texBox(group,8,.005,z,8,.22,len,'sidewalk.jpg',`2 ${Math.max(1,Math.round(len/5))}`));
  for(let tile=a-.6;tile>=b+.6;tile-=5.5){
   box(group,-8,.12,tile,7.9,.012,.045,'#9d9a93');
   if(tile<holeB-.08||tile>holeA+.08)box(group,8,.12,tile,7.9,.012,.045,'#9d9a93');
  }
 }
 for(const z of CROSSINGS){
  // Fully traversable perpendicular street between blocks, with two real curb-opening crossings.
  walkSurface(texBox(group,0,-.11,z,78,.19,8.0,'asphalt.jpg','17 2'));
  for(let col=-3;col<=3;col++)box(group,col*1.08,.006,z,.66,.012,3.35,'#ede9d9');
  for(const sidewalkX of [-8,8])for(let dz=-2.8;dz<=2.8;dz+=.88)
   box(group,sidewalkX,.006,z+dz,2.35,.013,.46,'#efece1');
  for(const x of [-12.1,12.1]){
   box(group,x,.075,z-4.15,.12,.15,.9,'#d9d0b6');
   box(group,x,.075,z+4.15,.12,.15,.9,'#d9d0b6');
  }
  for(const x of [-13.05,13.05])addTrafficSignal(group,x,z-3.6);
 }
 // Curb along the central road is omitted at corners to prevent invisible collision walls.
 for(const [a,b] of [[19,-26],[-34,-53],[-61,-90]]){
  for(const x of [-4.02,4.02])box(group,x,.021,(a+b)/2,.13,.19,a-b,'#d2bfa2');
 }
 for(let z=-87;z<=15;z+=7)if(CROSSINGS.every(c=>Math.abs(c-z)>4.2))
  box(group,0,-.03,z,.10,.015,3.3,'#e4ca91');
 // The first commute is flanked by textured buildings from nyc_demo-1.glb on both sides.
 // At the final stop, a city-demo frontage lines the left sidewalk, and four distinctive
 // procedural_city_6.glb blocks line the right sidewalk. These are genuinely walk-by models.
 if(window.IC_CITY)window.IC_CITY.build(group,variant,effectiveQuality());
 if(first){addStreetGeometry(group,'nyc31','31st Street: NYC demo buildings on both sidewalks');}
 else{
  addStreetGeometry(group,'nyc13','13th Street: NYC demo historic storefronts at sidewalk edge');
  addStreetGeometry(group,'proc13','13th Street: procedural city towers framing the right sidewalk');
 }
 // Distant skyline remains distinct from the real walkable frontage.
 addLandmarkSkyline(group,variant);
 // Same-side subway entrance after the 31st Street crosswalk;
 // Union Square exit is on the east sidewalk, arrival at Parsons is across the -57 crossing.
 const entranceX=8.2,entranceZ=first?-78:7;
 addUndergroundEntrance(group,variant);
 if(first){
  addStreetSign(group,-4.45,-26,'CROSS TO 6');
  addStreetSign(group,4.45,-73,'33 ST 6');
  addDirectionalSidewalkMark(group,-8.0,-25,'6  >');
  addDirectionalSidewalkMark(group,8.0,-38,'6  DOWN');
 }else{
  addStreetSign(group,4.45,-51,'CROSS TO PARSONS');
  addStreetSign(group,-4.45,-71,'E 13 ST');
  addDirectionalSidewalkMark(group,8.0,-52,'PARSONS <');
  addDirectionalSidewalkMark(group,-8.0,-67,'PARSONS');
 }
// Real furnished street: lamps, bins, planters and crossing signals are supplied GLBs.
 for(const z of [-12,-20,-41,-48,-69,-85]){
  addAsset(group,'lamp',first?-4.45:4.45,.115,z,{height:6.4,yaw:90},'steel NYC streetlight');
  if(!useVRProfile())make('a-entity',{className:'night-lamp',position:coords(first?-4.2:4.2,5.35,z),visible:'false',light:'type:point; color:#ffd6a3; intensity:.74; distance:13; decay:2; castShadow:false'},group);
  if(z!==-85)addAsset(group,'planter',first?11.75:-11.75,.115,z-1.1,{height:1.15,yaw:0},'street planting');
 }
 for(const z of [-16,-66]){
  addAsset(group,'trash',first?11.9:-11.9,.115,z,{height:1.05,yaw:0},'metal sidewalk trash can');
  addAsset(group,'meter',first?-11.9:11.9,.115,z-7,{height:1.25,yaw:0},'parking meter');
 }
 for(const z of [-21,-72])addAsset(group,'bench',first?11.1:-11.1,.115,z,{height:.85,yaw:0},'concrete sidewalk bench');
 const signs=first?['31 ST','DOWNTOWN 6']:['UNION SQ','E 13 ST'];
 addStreetSign(group,first?-4.45:4.45,-25,signs[0]);
 addStreetSign(group,first?4.45:-4.45,-72,signs[1]);
 addAsset(group,'bus',first?-11.8:11.8,.115,-42,{height:2.65,yaw:90},'street bus shelter');
 addObstruction(first?0:4,first?-11.1:11.1,-42,1.15,1.9);
 spawnTraffic(group,first?0:4);

}
function addTrafficSignal(group,x,z){
 addAsset(group,'signal',x,.105,z,{height:3.25,yaw:x<0?90:-90},'pedestrian crossing signal');
}
function addLandmarkSkyline(group,variant){
 // Physically grounded landmark models, well beyond the 8m motor road and two sidewalks.
 // Geographically approximate to support orientation, not a surveyed map.
 if(variant===0){
  addAsset(group,'empire',-185,0,-250,{height:365,yaw:7,footprintMax:72},'Empire State Building · original uploaded mesh');
  addAsset(group,'chrysler',163,0,-240,{height:304,yaw:12},'Chrysler Building · original uploaded mesh');
  addAsset(group,'flatiron',-70,0,-172,{height:65,yaw:-18},'Flatiron · representational model');
  addAsset(group,'wtc',110,0,-420,{height:365,yaw:0},'One World Trade Center · representational model');
 }else{
  addAsset(group,'empire',-187,0,240,{height:365,yaw:12,footprintMax:72},'Empire State Building · original uploaded mesh');
  addAsset(group,'chrysler',165,0,258,{height:304,yaw:-8},'Chrysler Building · original uploaded mesh');
  addAsset(group,'flatiron',-80,0,-162,{height:65,yaw:-18},'Flatiron · representational model');
  addAsset(group,'wtc',115,0,-420,{height:365,yaw:0},'World Trade Center · representational model');
  addAsset(group,'parsons',-18.9,0,-79.3,{height:24,yaw:90},'Parsons East / 25 E 13th Street');
  box(group,-13.44,4.18,-79.3,.16,.62,6.8,'#b52838');
  make('a-text',{value:'PARSONS EAST',position:coords(-13.32,4.19,-79.3),rotation:'0 90 0',width:6.6,align:'center',color:'#ffffff',side:'double','wrap-count':24,'baseline':'center'},group);
 }
 // Smaller real downloaded office buildings in mid-distance give the skyline depth.
 addAsset(group,'office270',-65,0,-106,{height:60,yaw:180},'mid-distance Park Avenue office building');
 addAsset(group,'office383',65,0,-103,{height:73,yaw:160},'mid-distance Madison Avenue office building');
}
function spawnTraffic(group,stage){
 const budget=useVRProfile()?2:detailTier==='immersive'?5:3;
 // Traffic is lane based: each direction owns one lane and vehicle spacing is measured in metres.
 const cars=[
  {x:1.82,z:7,key:'sedan',dir:-1,speed:2.6},
  {x:-1.86,z:-48,key:'suv',dir:1,speed:2.3},
  {x:1.87,z:-72,key:'champagne',dir:-1,speed:2.1},
  {x:-1.86,z:-8,key:'bluecar',dir:1,speed:2.4},
  {x:1.86,z:-39,key:'fastback',dir:-1,speed:2.3}
 ];
 cars.slice(0,budget).forEach((c,i)=>{
  const correctedYaw=c.dir*(VEHICLE_FORWARD_Z[c.key]||1)>0?0:180;
  const container=make('a-entity',{position:coords(c.x,-.044,c.z),rotation:coords(0,correctedYaw,0)},group);
  const body=make('a-entity',{'ic-model':'url('+PATH+modelFile(c.key)+')','model-fit':`height:${c.key==='suv'?1.79:1.45};yaw:0`},container);
  body.dataset.modelId=c.key;loadingCount++;activeAssetNames.add(c.key);
  vehiclesByScene[stage].push({el:container,mesh:body,x:c.x,z:c.z,dir:c.dir,speed:c.speed,key:c.key,id:i,actualSpeed:0,length:c.key==='suv'?4.9:4.6});
 });
}
function updateTraffic(stage,dt){
 const people=agentsByScene[stage], cars=vehiclesByScene[stage];
 for(const v of cars){
  const pos=v.el.object3D.position;
  let targetSpeed=v.speed;
  // Stop before occupied pedestrian crossings, never drive through crossing commuters.
  for(const cz of CROSSINGS){
   const ahead=(cz-pos.z)*v.dir;
   const occupied=people.some(p=>p.crossing&&Math.abs(p.el.object3D.position.z-cz)<2.5&&Math.abs(p.el.object3D.position.x)<4.45);
   if(ahead>-1&&ahead<8&&occupied)targetSpeed=0;
  }
  // Physical lane headway prevents the distorted overlapping-car pairs visible in VR12.
  for(const other of cars){if(other===v||other.dir!==v.dir||Math.abs(other.x-v.x)>.65)continue;
   const ahead=(other.el.object3D.position.z-pos.z)*v.dir;
   const spacing=(v.length+other.length)*.5+2.4;
   if(ahead>0&&ahead<spacing+3.5)targetSpeed=Math.min(targetSpeed,Math.max(0,(ahead-spacing)*.72));
  }
  v.actualSpeed+= (targetSpeed-v.actualSpeed)*Math.min(1,dt*2.5);
  const test=pos.z+v.dir*v.actualSpeed*dt;
  if(test< -93||test>21){
   const destination=v.dir<0?20:-92;
   const free=cars.every(o=>o===v||o.dir!==v.dir||Math.abs(o.x-v.x)>.65||Math.abs(o.el.object3D.position.z-destination)>9.2);
   if(free){pos.z=destination;v.actualSpeed=.0;}else v.actualSpeed=0;
  }else pos.z=test;
 }
}

function paintCollective(){
 if(!finalDrawing)return;const {canvas,texture}=finalDrawing,ctx=canvas.getContext('2d');
 ctx.fillStyle='#0e2630';ctx.fillRect(0,0,1024,512);ctx.fillStyle='#e7eee5';ctx.font='bold 28px system-ui';ctx.fillText('COLLECTIVE PATHS / FIVE MOVING BODIES',30,47);
 ctx.font='17px system-ui';ctx.fillStyle='#bcd2cc';ctx.fillText('Four commuters in colour · You in white · Dashed lines: routes without interruptions',30,79);
 const colors=ROLES.map(r=>r.color),names=['31 ST','33 ST','DOWNTOWN 6','UNION SQ','13 ST'];
 for(let scene=0;scene<5;scene++){
  const x0=15+scene*203,width=196;ctx.fillStyle='#173944';ctx.fillRect(x0,108,width,333);ctx.fillStyle='#d6e5dc';ctx.font='bold 16px system-ui';ctx.fillText(names[scene],x0+12,135);
  const paths=scene===active?agentsByScene[scene].filter(a=>a.primary).sort((a,b)=>a.j-b.j).map(a=>a.wholeHistory):completedPaths[scene];
  const baseline=baselinePaths[scene],mine=participantPaths[scene],base=scene===0||scene===4?[-12,12,-86,18]:scene===2?[-1.2,1.2,-23,-8]:[-6,2,-40,10];
  const points=[...paths.flat(),...baseline.flat(),...mine],xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);
  const bounds=[Math.min(base[0],...xs),Math.max(base[1],...xs),Math.min(base[2],...zs),Math.max(base[3],...zs)];
  const project=p=>[x0+12+(p[0]-bounds[0])/(bounds[1]-bounds[0])*172,157+(bounds[3]-p[1])/(bounds[3]-bounds[2])*262];
  function line(points,color,dashed=false){if(!points?.length)return;ctx.strokeStyle=color;ctx.lineWidth=dashed?1.2:2.4;ctx.globalAlpha=dashed?.4:.95;ctx.setLineDash(dashed?[4,4]:[]);ctx.beginPath();points.forEach((p,k)=>{const q=project(p);k?ctx.lineTo(...q):ctx.moveTo(...q);});ctx.stroke();if(points.length===1){const q=project(points[0]);ctx.beginPath();ctx.arc(...q,2.5,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();}}
  ctx.save();ctx.beginPath();ctx.rect(x0+3,146,width-6,286);ctx.clip();for(let i=0;i<4;i++)line(baseline[i],colors[i],true);for(let i=0;i<4;i++)line(paths[i],colors[i]);line(mine,'#ffffff');ctx.restore();ctx.setLineDash([]);ctx.globalAlpha=1;
  if(!points.length){ctx.fillStyle='#88a5a5';ctx.font='13px system-ui';ctx.fillText('Not yet recorded',x0+14,290);}
  ctx.font='12px system-ui';ctx.fillStyle='#abc9c5';ctx.fillText(`${noteMetrics[scene].encounters} adjustments · ${noteMetrics[scene].interventions} bottlenecks`,x0+6,460);
 }
 ctx.font='15px system-ui';ctx.fillStyle='#d9e7dd';ctx.fillText('The drawing belongs to everyone who moved through the space.',30,493);texture.needsUpdate=true;finalDrawing.updatedAt=performance.now();
}
function createFinalCollective(group){
 const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=512;
 const wall=make('a-entity',{className:'dynamic-interaction',position:coords(-11.2,2.75,-78.6),rotation:'0 90 0'},group);box(wall,0,0,-.075,6.2,3.18,.12,'#101f28');
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;const plane=make('a-entity',{},wall);
 plane.setObject3D('mesh',new THREE.Mesh(new THREE.PlaneGeometry(6.1,3.06),new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide})));plane.object3D.position.z=.01;
 finalDrawing={canvas,plane,texture,wall,updatedAt:0};paintCollective();
 label(group,'THE DRAWING BELONGS TO EVERYONE',-9.6,1.1,-78.6,4.8,'#a4dfd1','center',4.3);
}
function addStreetSign(group,x,z,txt){cylinder(group,x,1.45,z,.04,2.9,'#576a6a');const sign=box(group,x+(x<0?-.38:.38),2.66,z,.72,.22,.08,'#244d60');label(group,txt,x+(x<0?-.38:.38),2.67,z+.05,1.9,'#f1f5ef','center',2.0);}
// 1 unit = 1 metre. Complete station structure is designed around an R62A clearance envelope.
function stationGeometry(group,name,stage){
 const stageIsUnion=stage===3;
 // Platform and track are separate elevation levels. Walkable platform top is y=0.01.
 walkSurface(texBox(group,-1.9,-.15,-17.5,8.25,.32,55,'sidewalk.jpg','3 13'));
 texBox(group,2.26,.066,-17.5,.38,.058,54.3,'tactile.jpg','1 7');
 // Track-bed below the platform top; keep off-limits to users and pedestrians.
 box(group,4.03,-.91,-17.5,4.0,.25,55,'#272b2b');
 for(const x of [3.10,4.63])box(group,x,-.70,-17.5,.12,.15,55,'#858987');
 for(let z=-43;z<=9;z+=.91)box(group,3.87,-.81,z,3.25,.18,.25,'#574a3f');
 // Enclosed tiled platform and dark beam ceiling: no open sky can appear.
 box(group,-6.2,1.9,-17.5,.4,4.08,55,'#bcb9b2');
 make('a-plane',{position:coords(-5.985,1.93,-17.5),rotation:'0 90 0',width:55,height:3.55,material:`src:url(${TEXTURE}subway_tile.jpg);repeat:12 2;side:double;roughness:1`},group);
 box(group,7.43,1.88,-17.5,.55,4.08,55,'#555b5b');
 texBox(group,.62,3.91,-17.5,13.95,.27,55,'green_steel.jpg','6 14');
 box(group,.62,1.84,-45.1,14.0,4.1,.25,'#525658');
 box(group,.62,1.84,10.1,14.0,4.1,.25,'#525658');
 // Full-height green steel I-columns; the running passenger corridor lies to their right.
 for(let z=-37;z<=5;z+=6.0){
  texBox(group,-5.1,1.78,z,.34,3.55,.34,'green_steel.jpg','1 4');
  box(group,-5.10,1.78,z,.50,.19,.40,'#497568');
  box(group,-5.10,3.55,z,.95,.16,.78,'#497568');
  texBox(group,-3.6,3.54,z,5.6,.18,.34,'green_steel.jpg','5 1');
  addObstruction(stage,-5.1,z,.29,.33);
 }
 for(let z=-37;z<=5;z+=5.9){
  box(group,-2.9,3.65,z,4.5,.07,.44,'#f0e9d6', {material:'color:#f0e9d6; emissive:#f0e0b9; emissiveIntensity:.46'});
 }
 if(!useVRProfile())for(let z=-26;z<=-8;z+=18)make('a-entity',{position:coords(-2.7,3.48,z),light:'type:point; color:#fff1d2; intensity:.47; distance:13; decay:2; castShadow:false'},group);
 // Signs placed on tiled wall, separate from interaction prompts.
 for(const z of [-7,-26]){
  box(group,-5.96,2.43,z,.07,.68,5.5,'#111e24');
  make('a-text',{position:coords(-5.89,2.49,z),rotation:'0 90 0',value:name,color:'#ffffff',align:'center',width:5.3,'wrap-count':22,'side':'double'},group);
  make('a-circle',{position:coords(-5.86,2.45,z-1.9),rotation:'0 90 0',radius:.23,material:'color:#148458;side:double'},group);
 }
 // Real, correctly scaled R62A shell with interior seats and structural components.
 const train=addAsset(group,'car',3.87,-1.04,-17.3,{length:15.5,yaw:90},'NYCT R62A / downtown 6');
 train.addEventListener('model-fitted',()=>{
  const r=train.getObject3D('mesh'); if(!r)return;
  // Glass is important on an indoor mesh; use appropriate transparency and double-sided material.
  r.traverse(x=>{if(x.isMesh && x.material && /glass/i.test(x.name||'')){
   const materials=Array.isArray(x.material)?x.material:[x.material];materials.forEach(m=>{m.transparent=true;m.opacity=Math.min(m.opacity||1,.42);m.depthWrite=false;m.side=THREE.DoubleSide;m.needsUpdate=true;});
  }});
 });
 // Arrival staircases end on the platform; scene-transition portals handle full change in elevation.
 for(let k=0;k<9;k++){
  const z=stageIsUnion?(-41+k*.65):(9.0-k*.65);
  const height=(stageIsUnion?8-k:k+1)*.16;
  box(group,-5.05,height/2,z,1.55,Math.max(.13,height),.63,'#858f8e');
 }
 for(const x of [-5.98,-4.11]){
  box(group,x,1.25,stageIsUnion?-38.5:6.3,.07,2.45,6.2,'#596c68');
 }
 // Fare control is at 33rd Street only; do not block the middle passage.
 if(!stageIsUnion){
  for(const x of [-4.5,-1.1])addAsset(group,'gate',x,0,3.75,{height:1.12,yaw:0},'fare gate');
  box(group,-2.8,2.94,4.42,4.9,.52,.14,'#111e22');
  label(group,'33 ST / 6 / DOWNTOWN',-2.8,3,4.52,5.9,'#e4f1e8','center',5.0);
 }else{
  box(group,-2.8,2.94,-32.9,4.9,.52,.14,'#111e22');
  label(group,'14 ST UNION SQUARE / EXIT',-2.8,3,-32.8,5.9,'#e4f1e8','center',5.0);
 }
}
function station33(group){
 stationGeometry(group,'33 ST',1);
 addWaitingCommuter(group,1,-4.05,-10.5,'harper',145);
 addWaitingCommuter(group,1,-4.00,-27.0,'sam',30);
 addPortal(group,2,1.15,-21.0,'BOARD THE DOWNTOWN 6');
}
function unionStation(group){
 stationGeometry(group,'14 ST / UNION SQ',3);
 addWaitingCommuter(group,3,-4.00,-9.5,'jordan',165);
 addWaitingCommuter(group,3,-3.83,-22.5,'harper',30);
 addPortal(group,4,-2.80,-35.0,'EXIT TO UNION SQUARE');
}
function trainInterior(group){
 // R62A includes actual seats, glass, doors and interior hardware; retain this geometry.
 walkSurface(addAsset(group,'car',0,-.69,-15.55,{length:15.5,yaw:90},'R62A carriage / full interior'));
 // No duplicate floor: the actual R62A interior deck is the only visible walking surface.
 // Stable unobstructed central aisle for safe locomotion. No extra walls intersect existing seats.
 if(!useVRProfile())for(const z of [-12.3,-18.1]){
  make('a-entity',{position:coords(0,2.35,z),light:'type:point; color:#fff6de; intensity:.32; distance:8; decay:2; castShadow:false'},group);
 }
 // Standing passengers occupy verified door bays; the central aisle stays clear.
 addPortal(group,3,0,-21.9,'ARRIVE AT UNION SQ');
}
function addWaitingCommuter(parent,stage,x,z,name,yaw){
 const p=make('a-entity',{className:'dynamic-interaction',position:coords(x,floorHeight(stage,x,z),z),rotation:coords(0,yaw,0)},parent);
 const body=make('a-entity',{'ic-model':'url('+PATH+modelFile(name)+')','model-fit':`height:1.70;yaw:0`},p);
 body.dataset.modelId=name; activeAssetNames.add(name);loadingCount++;
 const who={el:p,mesh:body,modelKey:name,height:1.70,originX:x,originZ:z,yaw,elapsed:0,mixer:null,stationary:true,role:MODEL_CHARACTERS.indexOf(name)};
 body.addEventListener('model-fitted',ev=>{const model=ev.detail.model;const clip=(model.animations||[]).find(a=>a.name==='Idle_Standing'||/^idle$/i.test(a.name));
  if(clip){who.mixer=new THREE.AnimationMixer(model);who.mixer.clipAction(clip).play();who.mixer.update(0);}
 });
 stillObservers[stage].push(who);crowdCache[stage]=null;crowdBodyCache[stage]=null;
 return who;
}
function updateStillObservers(stage,dt){
 for(const a of stillObservers[stage]){if(a.mixer)a.mixer.update(dt);}
}
function addPortal(group,to,x,z,txt){
 const elevation=floorHeight(active,x,z),small=active===2;
 const p=make('a-entity',{position:coords(x,elevation,z),className:'dynamic-interaction'},group);
 p.__target=to;p.__activation={x,z,y:elevation};p.dataset.to=to;
 const ring=make('a-ring',{position:'0 .09 0',rotation:'-90 0 0','radius-inner':small?.30:.75,'radius-outer':small?.38:.83,material:'color:#86e8d6;shader:flat;transparent:true;opacity:.85;side:double'},p);
 ring.classList.add('clickable');ring.addEventListener('click',()=>tryActivatePortal('ring-click'));
 make('a-ring',{position:'0 .10 0',rotation:'-90 0 0','radius-inner':small?.21:.50,'radius-outer':small?.23:.52,material:'color:#f4b983;shader:flat;transparent:true;opacity:.7;side:double'},p);
 // The visible ring is hollow. A full disc lets a controller aimed at its
 // centre select it, instead of requiring a precise hit on the thin outline.
 const disc=make('a-circle',{className:'clickable','data-portal-target':'true',position:'0 .11 0',rotation:'-90 0 0',radius:small?.46:.90,material:'color:#ffffff;shader:flat;transparent:true;opacity:.001;side:double;depthWrite:false'},p);
 disc.addEventListener('click',()=>tryActivatePortal('ring-centre'));
 const panel=make('a-entity',{position:'0 .94 -.20',visible:'false'},p);box(panel,0,0,0,2.36,.48,.065,'#183941');
 p.__captionLabel=label(panel,txt,0,.015,.042,2.2,'#ffffff','center',3.0);p.__caption=txt;p.__controlIsXR=null;
 const hit=make('a-plane',{'className':'clickable',position:'0 0 .09',width:2.4,height:.55,material:'color:#ffffff;transparent:true;opacity:.001;side:double;depthWrite:false'},panel);
 hit.addEventListener('click',()=>tryActivatePortal('click'));
 p.__prompt=panel;portalRefs[active]=p;
}
function portalEligibility(radius=PORTAL_MANUAL_RANGE){
 const portal=portalRefs[active];if(!portal)return {allowed:false,reason:'The next location is still loading.'};
 const goal=portal.__activation;const pos=getPlayerWorld();
 const distance=Math.hypot(goal.x-pos.x,goal.z-pos.z);
 const vertical=Math.abs(goal.y-rig.object3D.position.y);
 return {allowed:distance<=radius&&vertical<=1.45,distance,vertical,goal,target:portal.__target,portal,
   reason:distance>radius?'Move onto the destination ring.':vertical>1.45?'Continue down the stairs to the ring.':''};
}
function tryActivatePortal(source){
 if(!started)return false;if(transitioning){toast('This location is still loading. Y opens Next Location.');return false;}
 const status=portalEligibility();
 if(!status.allowed){
  if(source!=='auto')toast(status.reason);
  console.info('[IC14 portal] unavailable',source,{stage:active,metres:status.distance,vertical:status.vertical});
  return false;
 }
 const now=performance.now();if(now-lastPortalActivation<900)return false;
 lastPortalActivation=now;portalDwell=0;
 return goto(status.target,source);
}

function buildScene(i){
 const stage=make('a-entity',{'id':'stage-'+i},root);groups[i]=stage;
 if(i===0||i===4){
  cityBlock(stage,i===4?1:0);
  addPortal(stage,SCENES[i].portal.target,SCENES[i].portal.x,SCENES[i].portal.z,i===4?'REPLAY THE COMMUTE':'DESCEND TO 33 ST');
  const where=i===0?[[-10.65,-23.6,'harper'],[10.5,-48,'jordan']]:[[10.5,-19,'harper'],[-10.6,-69,'sam']];
  where.forEach((w,j)=>addWaitingCommuter(stage,i,w[0],w[1],w[2],j?160:20));
 }else if(i===1)station33(stage);
 else if(i===2)trainInterior(stage);
 else if(i===3)unionStation(stage);
 buildPedestrianTracks(i).forEach((track,j)=>spawnWalker(stage,i,j,track));
 initializeCrowd(i);buildGuidance(i,stage);
 if(i===4)createFinalCollective(stage);
 return stage;
}
function pedestrianBudget(stage){
 if(stage===2)return 6;
 const population=journeyCrowdTier||detailTier;
 if(stage===1||stage===3)return population==='immersive'?10:8;
 return population==='immersive'?16:12;
}
function buildPedestrianTracks(stage,budget=pedestrianBudget(stage)){
 if(stage===2){
  return [[.75,-10.95],[-.75,-10.95],[-.75,-15.55],[.75,-20.15],[.75,-15.55],[-.75,-20.15]].slice(0,budget).map((p,i)=>({points:[p.slice(),p.slice()],speed:.12,pause:0,variant:i,standing:true}));
 }
 if(stage===1||stage===3){
  const starts=[[-2.55,4.6],[-3.3,-13],[-1.1,-24],[-3.5,-31.5],[-.5,-8],[-2.8,-21],[-3.7,-5],[-.8,-34],[-2,-29],[-3.7,-17]];
  return starts.slice(0,budget).map(([x,z],i)=>({points:[[x,z],[x,i<4?(stage===1?-26:-35):i%2?-5:-33]],speed:[.72,.64,.82,.60,.73,.78,.86,.68,.70,.76][i],pause:i===3?1.5:i===7?1:0,variant:i}));
 }
 const primary=[
  {points:[[-8.3,9],[-8.3,-27],[-8.3,-30],[8.3,-30],[8.3,-69]],speed:1.03,crossing:true},
  {points:[[8.4,-20],[8.4,-30],[-8.4,-30],[-8.4,-69]],speed:.78,crossing:true},
  {points:[[-7.0,-13],[-7.0,-46],[-7.0,-57],[8.4,-57],[8.4,-68]],speed:.94,crossing:true},
  {points:[[9.2,-40],[9.2,-57],[-8.5,-57],[-8.5,-78]],speed:.79,crossing:true,pause:1.5}
 ];
 const extras=[
  {points:[[-10.2,5],[-10.2,-78]],speed:.88},
  {points:[[10.6,-68],[10.6,-18]],speed:.80},
  {points:[[-6.2,-71],[-6.2,-13]],speed:1.02},
  {points:[[6.0,-15],[6.0,-66]],speed:.86},
  {points:[[-9.5,-38],[-9.5,-85]],speed:.77,pause:.8},
  {points:[[9.8,-46],[9.8,-67]],speed:.92},
  {points:[[-9.4,-52],[-9.4,-57],[7.1,-57],[7.1,-68]],speed:.72,crossing:true},
  {points:[[10.1,-8],[10.1,-24]],speed:.84,pause:1.2},
  {points:[[-72.5,-38],[-72.5,-48]],speed:.76,outer:true},
  {points:[[72.5,-16],[72.5,38]],speed:.91,outer:true},
  {points:[[87.5,-39],[87.5,-48]],speed:.71,outer:true},
  {points:[[-7,-84],[-7,-64]],speed:.83}
 ];
 return primary.concat(extras).slice(0,budget);
}

function attachAnimation(actor,visual,key){
 visual.addEventListener('model-fitted',ev=>{
  const m=ev.detail.model,clips=m.animations||[];
  if(!clips.length){console.warn('No animation clips for',key);return;}
  actor.mixer=new THREE.AnimationMixer(m);
  const walkName=actor.role===0?'Walk_Brisk':actor.role===2?'Walk_Carry':'Walk_Relaxed';
  actor.walkClip=clips.find(c=>c.name===walkName)||clips.find(c=>/walk/i.test(c.name))||clips[0];
  actor.idleClip=clips.find(c=>c.name==='Idle_Standing'||/^idle$/i.test(c.name))||actor.walkClip;
  actor.walkAction=actor.mixer.clipAction(actor.walkClip);
  actor.idleAction=actor.mixer.clipAction(actor.idleClip);
  actor.walkAction.setLoop(THREE.LoopRepeat,Infinity);actor.walkAction.timeScale=.75+actor.speed*.25;
  if(actor.standing){actor.idleAction.play();actor.idleAction.time=actor.idleClip.duration?(actor.j*.37)%actor.idleClip.duration:0;actor.animState='idle';}
  else{actor.walkAction.play();if(actor.walkClip.duration>0)actor.walkAction.time=((actor.j*1.27)%actor.walkClip.duration);actor.animState='walk';}
  actor.mixer.update(0);
  if(actor.primary){const hit=make('a-cylinder',{className:'clickable',position:'0 .9 0',radius:.28,height:1.5,'segments-radial':8,material:'shader:flat;opacity:0;transparent:true;depthWrite:false'},actor.el);hit.addEventListener('click',event=>{selectedRole=actor.role;updateChoice();toast(ROLES[actor.role].name+' — '+ROLES[actor.role].description);event.stopPropagation();});}
 });
}
function setWalking(actor,isWalking){
 if(!actor.mixer)return;
 if(actor.walkAction===actor.idleAction){actor.walkAction.paused=!isWalking;return;}
 const wanted=isWalking?'walk':'idle';if(wanted===actor.animState)return;
 const next=isWalking?actor.walkAction:actor.idleAction,previous=isWalking?actor.idleAction:actor.walkAction;
 next.reset().fadeIn(.20).play();previous.fadeOut(.20);actor.animState=wanted;
}
function spawnWalker(stageElement,index,j,track){
 const points=track.points,role=j%4,primary=j<4;
 const key=primary?MODEL_CHARACTERS[j]:track.standing?'casual':['woman','casual','man','jordan','harper','maya','sam','casual','woman','man','sam','harper'][(j-4)%12];
 const height=primary?[1.70,1.77,1.75,1.63][role]:key==='woman'?1.66:key==='casual'?(track.standing?1.70:1.75):key==='man'?1.72:[1.69,1.74,1.70,1.65][role];
 const p=make('a-entity',{className:'dynamic-interaction',position:coords(points[0][0],floorHeight(index,points[0][0],points[0][1]),points[0][1])},stageElement);
 const actor={el:p,index,j,modelKey:key,height,outer:!!track.outer,points,originalPoints:points.map(p=>p.slice()),standing:!!track.standing,segment:0,elapsed:0,speed:track.speed,paused:0,pauseDuration:track.pause||0,trace:null,ideal:null,mixer:null,routeColor:ROLES[role].color,role,primary,crossing:!!track.crossing,crossingZ:track.crossingZ||0,encountered:false,history:[],wholeHistory:[],animState:'walk'};
 // All visible bodies use imported rigged GLBs; no sphere/box fallback people.
 const human=make('a-entity',{'ic-model':'url('+PATH+modelFile(key)+')','model-fit':`height:${height};yaw:0`},p);
 human.dataset.modelId=key;activeAssetNames.add(key);loadingCount++;
 actor.visual=human;attachAnimation(actor,human,key);
 if(actor.standing)p.object3D.rotation.y=points[0][0]>0?-Math.PI/2:Math.PI/2;
 else if(points[1])p.object3D.rotation.y=Math.atan2(points[1][0]-points[0][0],points[1][1]-points[0][1]);
 if(primary){
  make('a-ring',{position:'0 .026 0',rotation:'-90 0 0','radius-inner':.20,'radius-outer':.27,material:`color:${ROLES[role].color};shader:flat;transparent:true;opacity:.75;side:double`},p);
 }
 // Subtle contact discs are on the floor, not substitute bodies.
 make('a-circle',{position:'0 .014 0',rotation:'-90 0 0',radius:.28,material:'color:#172d2f; transparent:true;opacity:.22;side:double'},p);
 if(primary){const tracePositions=new Float32Array(250*3);const g1=new THREE.BufferGeometry();g1.setAttribute('position',new THREE.BufferAttribute(tracePositions,3).setUsage(THREE.DynamicDrawUsage));g1.setDrawRange(0,0);
 const pathline=new THREE.Line(g1,new THREE.LineBasicMaterial({color:actor.routeColor,transparent:true,opacity:.84}));pathline.visible=modeTrails;stageElement.object3D.add(pathline);actor.trace=pathline;
 const g2=new THREE.BufferGeometry().setFromPoints(points.map(pt=>new THREE.Vector3(pt[0],floorHeight(index,pt[0],pt[1])+.016,pt[1])));
 const baseline=new THREE.Line(g2,new THREE.LineDashedMaterial({color:0xf4b983,dashSize:.45,gapSize:.3,transparent:true,opacity:.46}));baseline.computeLineDistances();baseline.visible=modeForecast;stageElement.object3D.add(baseline);actor.ideal=baseline;
 baselinePaths[index][j]=points.map(p=>p.slice());}
 agentsByScene[index].push(actor);crowdCache[index]=null;crowdBodyCache[index]=null;
 return actor;
}
function crowdPeople(index){
 // Population does not change during a scene. Reuse this list in movement,
 // crowd and collision queries instead of allocating/filtering it repeatedly.
 return crowdCache[index]||(crowdCache[index]=[...agentsByScene[index],...stillObservers[index]].filter(a=>!a.body?.placementFailed&&!a.removed));
}
function ensureBody(a,index,k){
 if(!a.body){
  // Newly appended A-Frame entities can still have a zero object3D pose before
  // their position component initializes. Start the solver from authored data.
  const point=a.originalPoints?.[0]||a.points?.[0];
  const p=a.stationary?{x:a.originX,z:a.originZ}:point?{x:point[0],z:point[1]}:a.el.object3D.position;
  const walkingRadius=a.modelKey==='woman'?.55:a.modelKey==='casual'?.56:a.modelKey==='man'?.54:.63;
  a.body={id:`${index}:${a.stationary?'waiting':'moving'}:${a.j??k}`,x:p.x,z:p.z,vx:0,vz:0,radius:index===2||a.stationary?.39:walkingRadius,personalSpace:[1.0,1.5,1.3,1.35][Math.max(0,a.role)],priority:a.role===0?3:a.role===1?0:1,fixed:!!a.stationary,actor:a};
 }return a.body;
}
function commitSpawnPose(body,index){
 const pose={x:body.x,y:floorHeight(index,body.x,body.z),z:body.z};
 // Persist repaired coordinates in component data as well as the live transform;
 // a delayed component initialization must not restore an obsolete spawn.
 body.actor.el.setAttribute('position',pose);
 body.actor.el.object3D.position.set(pose.x,pose.y,pose.z);
}
function initializeCrowd(index,verifyGeometry=false){
 const people=[...agentsByScene[index],...stillObservers[index]].filter(a=>!a.removed),bodies=people.map((a,k)=>ensureBody(a,index,k));
 const spawn=transitionState?.preferred||SCENES[index].spawn;
 const options={valid:(b,x,z)=>allowedNpcPosition(index,b.actor,x,z),obstacles:obstaclesByScene[index],player:{...spawn,radius:PLAYER_RADIUS},margin:CROWD_MARGIN,maxPlacementDistance:2};
 const result=IC_CROWD.placeBodies(bodies,options);
 // Recover invalid authoring positions before revealing the scene. Existing
 // valid reservations stay fixed; no passenger is deleted to make a count fit.
 if(result.failed.length){
  const failed=bodies.filter(b=>b.placementFailed),placed=bodies.filter(b=>!b.placementFailed);
  const recovery=IC_CROWD.placeAdditional(failed,placed,{...options,maxPlacementDistance:4});
  result.moved.push(...recovery.moved);result.failed=recovery.failed;result.ok=recovery.ok;
 }
 for(const body of bodies){body.actor.el.setAttribute('visible',String(!body.placementFailed));if(!body.placementFailed)commitSpawnPose(body,index);}
 crowdCache[index]=null;crowdBodyCache[index]=null;
 crowdDiagnostics.spawnFailures=result.failed.slice();
 crowdDiagnostics.spawnRepairs=result.moved.slice();
 crowdDiagnostics.primarySpawnFailures=bodies.filter(b=>b.placementFailed&&b.actor.primary).map(b=>b.id);
 if(verifyGeometry){crowdDiagnostics.architectureVerified=true;crowdDiagnostics.geometryCheckedPeople=bodies.filter(b=>!b.placementFailed).length;}
 if(crowdDiagnostics.primarySpawnFailures.length)console.error('Primary commuter placement needs recovery',crowdDiagnostics.primarySpawnFailures);
 return result;
}
function animateCommuter(a,dt,player){
 if(!a.mixer)return;
 const p=a.el.object3D.position,dist=Math.hypot(p.x-player.x,p.z-player.z);
 // Head tracking and locomotion remain frame driven. Secondary skin animation
 // can run more slowly at distance without changing the participant's camera.
 const interval=useVRProfile()?(dist<12?1/36:dist<35?1/24:1/12):(dist<12?0:dist<35?1/30:1/12);
 // Spread secondary animation work across render frames instead of making
 // every avatar's 36 Hz update land on the same frame.
 if(a.animationDebt===undefined)a.animationDebt=interval*((((a.j??a.role??0)+1)*.381966)%1);
 a.animationDebt+=dt;
 if(a.animationDebt>=interval){
  const began=performance.now();a.mixer.update(a.animationDebt);a.animationDebt=0;
  movementMetrics.lastAnimationCpuMs+=performance.now()-began;movementMetrics.animationUpdates++;
 }
}
function updateWalkers(index,dt,player,previousPlayer){
 const crowdBegan=performance.now(),people=crowdPeople(index);
 const bodies=crowdBodyCache[index]||(crowdBodyCache[index]=people.map((a,k)=>ensureBody(a,index,k)));
 for(const a of people){
  const b=a.body,p=a.el.object3D.position;b.x=p.x;b.z=p.z;b.desiredX=b.desiredZ=0;
  if(a.stationary)continue;
  if(a.standing){
   const origin=a.originalPoints[0],near=Math.hypot(player.x-p.x,player.z-p.z)<(intervene?2.2:1.45);
   const targetX=origin[0],targetZ=origin[1]+(near?(p.z>=player.z?.025:-.025):0),dx=targetX-p.x,dz=targetZ-p.z;
   b.desiredX=Math.abs(dx)>.002?Math.sign(dx)*Math.min(.10,Math.abs(dx)/Math.max(dt,.001)):0;
   b.desiredZ=Math.abs(dz)>.002?Math.sign(dz)*Math.min(.10,Math.abs(dz)/Math.max(dt,.001)):0;
   // Slow weight shifts remain in the idle animation; the narrow aisle stays free.
   a.yieldRequested=near&&Math.hypot(dx,dz)>.008;
   if(!near)a.encountered=false;
   continue;
  }
  if(a.paused>0){a.paused-=dt;continue;}
  let target=a.points[Math.min(a.segment+1,a.points.length-1)],dx=target[0]-p.x,dz=target[1]-p.z,len=Math.hypot(dx,dz);
  if(len<.22){a.segment++;if(a.segment>=a.points.length-1){a.points.reverse();a.segment=0;}a.paused=a.pauseDuration;target=a.points[a.segment+1];dx=target[0]-p.x;dz=target[1]-p.z;len=Math.hypot(dx,dz);}
  let speed=a.speed;
  if((index===0||index===4)&&Math.abs(p.x)>4.5&&Math.abs(target[0]-p.x)>4){
   const crossing=CROSSINGS.find(c=>Math.abs(c-p.z)<2.2);
   if(crossing!==undefined&&vehiclesByScene[index].some(v=>Math.abs(v.el.object3D.position.z-crossing)<7))speed=0;
  }
  if(len>.01){
   const yaw=Math.atan2(dx,dz),diff=Math.atan2(Math.sin(yaw-a.el.object3D.rotation.y),Math.cos(yaw-a.el.object3D.rotation.y));
   // Turn the body toward a reversing route before taking the next step.
   if(Math.abs(diff)>.7){a.el.object3D.rotation.y+=Math.sign(diff)*Math.min(Math.abs(diff),dt*3);speed*=Math.max(0,Math.cos(diff));}
   b.desiredX=dx/len*speed;b.desiredZ=dz/len*speed;
  }
 }
 const result=IC_CROWD.step(bodies,dt,{valid:(b,x,z)=>allowedNpcPosition(index,b.actor,x,z),obstacles:obstaclesByScene[index],player:{x:player.x,z:player.z,prevX:previousPlayer.x,prevZ:previousPlayer.z,radius:PLAYER_RADIUS},playerSpace:intervene?2.2:1.15,margin:CROWD_MARGIN});
 movementMetrics.lastCrowdCpuMs=performance.now()-crowdBegan;
 Object.assign(crowdDiagnostics,result);
 for(const a of people){
  const b=a.body,p=a.el.object3D.position;p.set(b.x,floorHeight(index,b.x,b.z),b.z);
  if(a.stationary){animateCommuter(a,dt,player);continue;}
  const speed=Math.hypot(b.vx,b.vz);
  if(a.standing&&a.yieldRequested&&speed>.008&&!a.encountered){a.encountered=true;influenceCount++;noteMetrics[index].encounters++;updateInfluence();}
  if(!a.standing&&speed>.05){const yaw=Math.atan2(b.vx,b.vz),diff=Math.atan2(Math.sin(yaw-a.el.object3D.rotation.y),Math.cos(yaw-a.el.object3D.rotation.y));a.el.object3D.rotation.y+=diff*Math.min(1,dt*8);}
  if(a.walkAction)a.walkAction.timeScale=Math.max(.1,Math.min(1.4,speed/Math.max(.4,a.speed)));
  const facing=speed>.001?(Math.sin(a.el.object3D.rotation.y)*b.vx+Math.cos(a.el.object3D.rotation.y)*b.vz)/speed:1;
  setWalking(a,!a.standing&&speed>.04&&facing>.45);animateCommuter(a,dt,player);
  if(b.yieldedToPlayer&&!a.encountered&&!a.standing){a.encountered=true;influenceCount++;noteMetrics[index].encounters++;updateInfluence();}
  if(Math.hypot(b.x-player.x,b.z-player.z)>2.6)a.encountered=false;
  a.elapsed+=dt;
  if(a.primary&&a.elapsed>.16){a.elapsed=0;const last=a.history[a.history.length-1];
   if(!last||Math.hypot(last.x-p.x,last.z-p.z)>.025){
    a.history.push(new THREE.Vector3(p.x,p.y+.028,p.z));if(a.history.length>250)a.history.shift();
    if(a.primary){a.wholeHistory.push([p.x,p.z]);if(a.wholeHistory.length>2400)a.wholeHistory.shift();}
    const attr=a.trace.geometry.attributes.position;a.history.forEach((q,k)=>attr.setXYZ(k,q.x,q.y,q.z));attr.needsUpdate=true;a.trace.geometry.setDrawRange(0,a.history.length);a.trace.geometry.computeBoundingSphere();
   }
  }
 }
}
function allowedNpcPosition(index,actor,x,z){
 const r=actor.body?.radius??.51;
 if(touchesObstacle(index,x,z,r))return false;
 let allowed=false;
 if(actor.stationary)allowed=Math.hypot(x-actor.originX,z-actor.originZ)<.03;
 else if(index===2){const [ox,oz]=actor.originalPoints[0];allowed=Math.sign(x)===Math.sign(ox)&&Math.abs(x)>=.735&&Math.abs(x)<=.755&&Math.abs(z-oz)<.065;}
 else if(index===1||index===3)allowed=x>-5.98+r&&x<2.05-r&&z>-38.5+r&&z<8.5-r;
 else{
  const sidewalk=(x>4.1+r&&x<12-r)||(x< -4.1-r&&x> -12+r);
  const crossing=CROSSINGS.some(c=>Math.abs(z-c)<1.7-r);
  const hole=IC_ENTRANCE.voidRect(index);
  if(hole&&x>hole.minX-r&&x<hole.maxX+r&&z>hole.minZ-r&&z<hole.maxZ+r)return false;
  allowed=actor.outer?!!window.IC_CITY?.walkable(groups[index],x,z,r):z>-88&&z<17&&(sidewalk||crossing);
 }
 if(!allowed)return false;
 // Use the actual loaded architecture with the fitted person's body radius.
 // Feet need a support footprint, not an artificially shoulder-wide stance.
 return !navigation.has(index)||navigation.test(index,x,z,{people:false,bodyRadius:r,supportRadius:.18,headHeight:(actor.height||1.70)-.12});
}

function setLayers(){const footer=document.querySelector('.control-footer');if(footer)footer.dataset.paths=String(modeTrails||modeForecast);for(const arr of agentsByScene)for(const a of arr){if(a.trace)a.trace.visible=modeTrails;if(a.ideal)a.ideal.visible=modeForecast;}}
function corridorValid(s,x,z){
 if(s===0||s===4){
  if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>155||z<-200||z>155||!IC_ENTRANCE.allows(s,x,z,PLAYER_RADIUS))return false;
  // A connected two-block exploration radius replaces the corridor-only VR12 movement clamp.
  // Actual road and sidewalk meshes determine support. Crosswalk markings guide
  // the route, but no invisible band prevents exploring the complete street.
  const central=z>-92&&z<18&&Math.abs(x)<12.1;
  if(central){
   return !touchesObstacle(s,x,z,PLAYER_RADIUS+.025);
  }
  // Real secondary street and sidewalk grid, with footprint collision from city.js.
  return window.IC_CITY?.walkable?.(groups[s],x,z,PLAYER_RADIUS+.025)===true&&!touchesObstacle(s,x,z,PLAYER_RADIUS+.025);
 }
 if(s===1||s===3)return x>-5.7&&x<1.72&&z>-38.5&&z<8.7&&!touchesObstacle(s,x,z,PLAYER_RADIUS+.025);
 // Seats and rails, measured from the real GLB, set the variable aisle width.
 // Door bays are accessible; a constant narrow centre strip no longer blocks them.
 if(s===2)return x>=-.88&&x<=.88&&z>=-22.0&&z<=-9.1;
 return true;
}

function getPlayerWorld(){
 const native=window.IC_XR?.getTrackedPose();
 if($scene.renderer?.xr.isPresenting&&native){rig.object3D.updateWorldMatrix(true,false);return new THREE.Vector3(...native.position).applyMatrix4(rig.object3D.matrixWorld);}
 const p=new THREE.Vector3();($scene.camera||camera.object3D).getWorldPosition(p);return p;
}
function getPlayerQuaternion(){
 const q=new THREE.Quaternion(),native=window.IC_XR?.getTrackedPose();
 if($scene.renderer?.xr.isPresenting&&native){rig.object3D.getWorldQuaternion(q);return q.multiply(new THREE.Quaternion(...native.quaternion));}
 ($scene.camera||camera.object3D).getWorldQuaternion(q);return q;
}
function facingYaw(){const d=new THREE.Vector3(0,0,-1).applyQuaternion(getPlayerQuaternion());return Math.atan2(-d.x,-d.z);}
function canPlayerMove(from,to){
 if(!corridorValid(active,to.x,to.z)||!navigation.checkMovement(active,from,to))return false;
 if((active===0||active===4)&&!IC_ENTRANCE.canMove(active,from,to,PLAYER_RADIUS))return false;
 const player={x:from.x,z:from.z,radius:PLAYER_RADIUS};
 for(const a of crowdPeople(active)){const p=a.el.object3D.position,b=a.body||{x:p.x,z:p.z,radius:.5};
  const start=Math.hypot(player.x-b.x,player.z-b.z),end=Math.hypot(to.x-b.x,to.z-b.z);
  // Physical room-scale movement cannot be constrained by software. Permit a
  // controlled retreat out of a tracked overlap rather than trapping the wearer.
  if(start<player.radius+b.radius+.015){if(end<=start)return false;}
  else if(!IC_CROWD.sweptClear(player,to,b,b,.015))return false;
 }
 return true;
}
function initializeNavigation(){
 const s=SCENES[active];
 return navigation.register(active,activeGroup,{spawn:s.spawn,
  // Measured clear deck bounds from the supplied R62A (train-layout.json).
  supportBounds:active===2?{minX:-1.24,maxX:1.24,minZ:-22.3,maxZ:-8.8}:null,
  headHeight:()=>$scene.renderer?.xr.isPresenting?(window.IC_XR?.getTrackedPose()?.position[1]??1.65):1.65,
  spawnHeightRange:active===0||active===4?[.06,.20]:active===2?[TRAIN_FLOOR-.05,TRAIN_FLOOR+.05]:[-.03,.06],
  safeAlternatives:active===4?IC_ENTRANCE.spec(4).exitFallbacks:active===0?[{x:-7,z:13.5,yaw:0},{x:-9.6,z:14,yaw:0}]:active===2?[{x:0,z:-9.5,yaw:0},{x:0,z:-9.8,yaw:0}]:[{x:-2.1,z:s.spawn.z+1,yaw:0},{x:-3.3,z:s.spawn.z+1,yaw:0}],
  expectedFloor:(x,z)=>authoredFloorHeight(active,x,z),walkable:(x,z)=>corridorValid(active,x,z),
  people:()=>crowdPeople(active).map(a=>({id:a.body?.id,x:a.el.object3D.position.x,z:a.el.object3D.position.z,radius:a.body?.radius??.51}))});
}
function positionOnSurface(solution){
 if(!solution?.valid)throw new Error('Player placement requires a verified surface.');
 const xr=$scene.renderer?.xr.isPresenting,body=rig.object3D;
 if(xr){
  const native=window.IC_XR.getTrackedPose();if(!native)return false;
  const target=IC_XR.solveRigPose(native,{x:solution.x,z:solution.z,floorY:solution.floor,yaw:solution.yaw??0});
  body.rotation.set(0,target.yaw,0,'YXZ');body.position.fromArray(target.position);
 }else{
  const look=camera.components['look-controls'];
  look?.pitchObject.rotation.set(0,0,0);look?.yawObject.rotation.set(0,0,0);
  camera.setAttribute('position',{x:0,y:1.65,z:0});camera.setAttribute('rotation',{x:0,y:0,z:0});
  camera.object3D.position.set(0,1.65,0);camera.object3D.rotation.set(0,0,0,'YXZ');
  body.rotation.set(0,solution.yaw??0,0,'YXZ');body.position.set(solution.x,solution.floor,solution.z);
 }
 body.updateWorldMatrix(true,true);lastPlayerWorld=getPlayerWorld();lastSafePlayer={x:solution.x,z:solution.z,floor:solution.floor};
 locomotion.reset(lastSafePlayer);lastCrowdPlayer={x:solution.x,z:solution.z};lastSafetyCheck=0;
 const heading=new THREE.Vector3(0,0,-1).applyQuaternion(getPlayerQuaternion());heading.y=0;if(heading.lengthSq()>.04){heading.normalize();lastHorizontalForward={x:heading.x,z:heading.z};}
 keydown.clear();return true;
}
function transitionError(message){
 if(!transitionState)return;transitionState.phase='failed';transitionState.error=message;
 window.IC_XR?.setTransition({active:true,opacity:1,error:true,message});
 const overlay=$('stageLoading');if(overlay){overlay.hidden=false;$('stageLoadingText').textContent=message;$('stageRetry').hidden=false;}
 console.error('[IC14.1 transition]',message);
}
function prepareVerifiedPlacement(preferred){
 if(!navigation.has(active))initializeNavigation();
 const portal=SCENES[active].portal,destination=navigation.validateDestination(active,portal);
 if(!destination.valid){transitionError('The destination surface is not ready. Retry this location.');return false;}
 const p=portalRefs[active];if(p){p.__activation.y=destination.floor;p.object3D.position.y=destination.floor;}
 const proposed=preferred?navigation.inspect(active,preferred.x,preferred.z,{raycast:true,people:true}):null;
 const solution=proposed?.valid?{...proposed,yaw:preferred.yaw??SCENES[active].spawn.yaw??0}:navigation.resolveSpawn(active);
 if(!solution.valid){transitionError('A clear arrival position could not be verified. Retry this location.');return false;}
 if(!positionOnSurface(solution))return false;
 transitionState.placementAttempts=(transitionState.placementAttempts||0)+1;
 transitionState.spawn=solution;transitionState.phase='verify';transitionState.placedAt=performance.now();transitionState.verifyFrames=0;
 return true;
}
function resetPosition(){
 if(transitioning)return false;
 transitionState={phase:'fade-out',kind:'reset',next:active,began:performance.now(),built:false};transitioning=true;
 window.IC_XR?.onTransition();window.IC_XR?.setTransition({active:true,opacity:0,error:false,message:'Returning to a clear position…'});keydown.clear();return true;
}
function retryTransition(){
 if(!transitionState||transitionState.phase!=='failed')return false;
 const next=transitionState.next??active;transitionState={phase:'fade-out',kind:'stage',next,began:performance.now(),retry:true,initial:true};
 window.IC_XR?.setTransition({active:false,opacity:0,error:false});window.IC_XR?.setTransition({active:true,opacity:1,error:false,message:'Retrying '+SCENES[next].short+'…'});return true;
}
function buildDestination(){
 const state=transitionState,next=state.next,replay=active===4&&next===0;
 // Entering/leaving XR changes asset LOD under the same opaque cover used for
 // location changes. Preserve the participant's route and four recorded paths.
 const profileChange=state.kind==='xr-entry'||state.kind==='xr-exit';
 const oldPeople=profileChange?new Map(agentsByScene[active].map(a=>[a.j,{x:a.el.object3D.position.x,z:a.el.object3D.position.z,yaw:a.el.object3D.rotation.y,segment:a.segment,points:a.points.map(p=>p.slice()),paused:a.paused,wholeHistory:a.wholeHistory.map(p=>p.slice()),history:a.history.map(p=>p.clone())}])):null;
 if(activeGroup){releaseScene(active);activeGroup=null;}
 if(replay){influenceCount=0;for(let k=0;k<5;k++){completedPaths[k]=[];participantPaths[k]=[];baselinePaths[k]=[];}noteMetrics=Array.from({length:5},()=>({encounters:0,interventions:0}));}
 active=next;selectedRole=-1;portalDwell=0;participantSampleTimer=0;transitionStarted=performance.now();perf.samples=[];
 modelReady.clear();loadFails=0;loadingCount=0;activeAssetNames.clear();
 activeGroup=buildScene(next);activeGroup.dataset.profile=effectiveQuality();activeGroup.setAttribute('visible',false);
 if(oldPeople)for(const a of agentsByScene[next]){const old=oldPeople.get(a.j);if(!old)continue;
  a.segment=old.segment;a.points=old.points;a.paused=old.paused;a.wholeHistory=old.wholeHistory;a.history=old.history;
  const body=ensureBody(a,next,a.j);body.x=old.x;body.z=old.z;commitSpawnPose(body,next);a.el.object3D.rotation.y=old.yaw;
  if(a.trace){const pos=a.trace.geometry.attributes.position;a.history.forEach((p,k)=>pos.setXYZ(k,p.x,p.y,p.z));pos.needsUpdate=true;a.trace.geometry.setDrawRange(0,a.history.length);a.trace.geometry.computeBoundingSphere();}
 }
 root.object3D.updateMatrixWorld(true);
 addSky();hud();setLayers();setSceneSound();applyQuality();state.phase='loading';state.built=true;
 if($('stageLoading')){$('stageLoading').hidden=false;$('stageLoadingText').textContent='Preparing '+SCENES[next].short+'…';$('stageRetry').hidden=true;}
}
function advanceTransition(){
 const state=transitionState;if(!transitioning||!state)return;
 const now=performance.now(),fade=window.IC_XR?.getTransitionState(),eyes=$scene.renderer?.xr.isPresenting?2:1;
 if(state.phase==='fade-out'){
  window.IC_XR?.setTransition({active:true,opacity:state.initial?1:Math.min(1,(now-state.began)/180),error:false,message:'Preparing '+SCENES[state.next].short+'…'});
  if(fade?.opacity>=.999&&fade.opaqueDraws>=eyes){
   if(state.kind==='reset'){prepareVerifiedPlacement();}else buildDestination();
  }
 }else if(state.phase==='xr-exit'){
  if(fade?.opaqueDraws>=1){if(standaloneBrowserHint&&activeGroup?.dataset.profile==='vr-comfort')prepareVerifiedPlacement(state.preferred);else buildDestination();}
 }else if(state.phase==='loading'){
  if(state.assetError){transitionError('A required model could not load. Retry this location.');return;}
  if(coreReady()){
   initializeNavigation();initializeCrowd(active,true);
   if(crowdDiagnostics.spawnFailures.length){transitionError('A commuter needs a clear starting position. Retry this location.');return;}
   prepareVerifiedPlacement(state.preferred);
  }
 }else if(state.phase==='verify'){
  // Render at least two completed frames at the verified destination while the
  // cover is still opaque. Native head tracking remains live throughout.
  state.verifyFrames++;
  const head=getPlayerWorld(),check=navigation.inspect(active,head.x,head.z,{raycast:true,people:false});
  if(!check.valid){
   if(state.placementAttempts<3){prepareVerifiedPlacement();return;}
   transitionError('The arrival position is obstructed. Retry this location.');return;
  }
  if(state.verifyFrames>=2){
   activeGroup.setAttribute('visible',true);window.IC_ASSETS?.batchStatics(activeGroup);applyQuality();
   // Compile/upload the actual visible destination while the cover is still
   // opaque. Two completed rendered frames precede the start of the fade.
   state.phase='warm-up';state.warmupDraws=fade?.opaqueDraws||0;state.verified=check;
  }
 }else if(state.phase==='warm-up'){
  if((fade?.opaqueDraws||0)>=state.warmupDraws+eyes*2){state.phase='fade-in';state.revealAt=now;if($('stageLoading'))$('stageLoading').hidden=true;}
 }else if(state.phase==='fade-in'){
  const alpha=Math.max(0,1-(now-state.revealAt)/280);window.IC_XR?.setTransition({active:true,opacity:alpha,error:false});
  if(alpha===0){
   window.IC_XR?.setTransition({active:false,opacity:0,error:false});transitioning=false;keydown.clear();
   if(pendingDesktopProfile&&!$scene.renderer?.xr.isPresenting){pendingDesktopProfile=false;beginDesktopProfile(state.spawn||SCENES[active].spawn);return;}
   const record={stage:active,kind:state.kind||'stage',entry:state.source||'navigation',spawn:state.spawn,verified:state.verified,at:now};transitionHistory.push(record);if(transitionHistory.length>30)transitionHistory.shift();
   state.phase='ready';lastPlayerWorld=getPlayerWorld();
   window.dispatchEvent(new CustomEvent('ic-stage-ready',{detail:{stage:active,spawn:state.spawn}}));
   toast(active===4?'Back on the Union Square sidewalk. Continue ahead toward Parsons.':SCENES[active].short+' — ready');
  }
 }
}
function beforeXREnter(){
 if(transitioning){toast('Wait for this location to finish loading before entering VR.');return false;}
 const head=getPlayerWorld();pendingXREntry={x:head.x,z:head.z,yaw:facingYaw()};transitioning=true;
 transitionState={phase:'xr-entry',kind:'xr-entry',next:active,began:performance.now()};
 window.IC_XR?.setTransition({active:true,opacity:1,error:false,message:'Entering VR…'});return true;
}
function onXRReady(){
 if(!pendingXREntry)return;
 qualityReduced=false;perf.lowSince=0;
 if(activeGroup?.dataset.profile==='vr-comfort'){const preferred=pendingXREntry;pendingXREntry=null;prepareVerifiedPlacement(preferred);return;}
 transitionState={phase:'fade-out',kind:'xr-entry',next:active,preferred:{...pendingXREntry},began:performance.now(),initial:true};pendingXREntry=null;
}
function onXREnterFailure(){
 pendingXREntry=null;if(transitionState?.phase==='xr-entry'){transitionState.phase='fade-in';transitionState.revealAt=performance.now();}
}
function beginDesktopProfile(preferred){
 pendingXREntry=null;qualityReduced=false;transitioning=true;
 transitionState={phase:'xr-exit',kind:'xr-exit',next:active,preferred:{...preferred},began:performance.now()};
 window.IC_XR?.setTransition({active:true,opacity:1,error:false,message:'Returning to the desktop view…'});
}

function snapTurn(angle){
 if(!angle)return;const before=getPlayerWorld();rig.object3D.rotation.y+=angle;rig.object3D.updateMatrixWorld(true);const after=getPlayerWorld();rig.object3D.position.x+=before.x-after.x;rig.object3D.position.z+=before.z-after.z;rig.object3D.updateMatrixWorld(true);
 const x=lastHorizontalForward.x,z=lastHorizontalForward.z;
 lastHorizontalForward={x:x*Math.cos(angle)+z*Math.sin(angle),z:-x*Math.sin(angle)+z*Math.cos(angle)};
}
const input={moveX:0,moveY:0,turn:0},tempForward=new THREE.Vector3(),tempRight=new THREE.Vector3();
function coreReady(){
 if(!activeGroup)return false;
 return activeGroup.hasLoaded&&[...activeGroup.querySelectorAll('[ic-model]')].every(e=>!!e.getObject3D('mesh'))&&[...activeGroup.querySelectorAll('.walkable-surface')].every(e=>!!e.getObject3D('mesh'));
}
function recordPerformance(time,delta){
 // Keep slow real frames in the measurement. Dropping intervals above 500 ms
 // would hide the very stalls this monitor is meant to expose. A backgrounded
 // tab or long suspended-session gap is not a useful active-render sample.
 const session=$scene.renderer?.xr?.getSession();
 const visible=document.visibilityState==='visible'&&(!session||session.visibilityState==='visible');
 if(delta>0&&delta<10000&&!transitioning&&visible){perf.samples.push(delta);if(perf.samples.length>180)perf.samples.shift();}
 if(time-perf.lastRead<1800)return;perf.lastRead=time;
 const a=perf.samples.slice().sort((a,b)=>a-b),avg=a.reduce((s,n)=>s+n,0)/(a.length||1),p95=a[Math.floor((a.length-1)*.95)]||0;
 const info=$scene.renderer?.info,entry={stage:active,quality:detailTier,effective:effectiveQuality(),xr:!!$scene.renderer?.xr?.isPresenting,frameMs:+avg.toFixed(2),p95Ms:+p95.toFixed(2),fps:avg?Math.round(1000/avg):0,drawCalls:info?.render.calls??0,triangles:info?.render.triangles??0,textures:info?.memory.textures??0,geometries:info?.memory.geometries??0,heapBytes:performance.memory?.usedJSHeapSize??null,at:Math.round(time)};
 perf.latest=entry;perf.history.push(entry);if(perf.history.length>120)perf.history.shift();$('fps').textContent=entry.fps?entry.fps+' FPS':'';
 // XR starts with its optimized rendering profile; it never spends the first 16 seconds
 // rendering the desktop Immersive setting or asks the wearer to hunt for it.
 if(entry.fps&&entry.fps<30&&!transitioning)$('performanceHint').textContent=entry.xr?'VR Comfort is active. Use X to pause or continue to the next location.':'Frame rate is low on this device. Balanced Detail reduces rendering detail.';
 else $('performanceHint').textContent='';
}
AFRAME.registerComponent('free-commute',{tick(time,delta){
 if(!started)return;const rawDt=Number.isFinite(delta)?Math.max(delta/1000,0):0,dt=Math.min(rawDt,.1);sceneTickNow=time;
 movementMetrics.lastAnimationCpuMs=0;movementMetrics.lastCrowdCpuMs=0;movementMetrics.animationUpdates=0;
 window.IC_XR?.tick(time,delta);
 advanceTransition();
 const modal=window.IC_XR?.isModal()||false;
 const inXR=!!$scene.renderer?.xr.isPresenting;
 const sessionVisible=!inXR||$scene.renderer.xr.getSession()?.visibilityState==='visible';
 const tracked=!inXR||!!window.IC_XR?.getTrackedPose();
 const ctl=window.IC_XR?.getMovement()||{x:0,y:0,snap:0};
 if(!modal&&!transitioning&&tracked&&sessionVisible)snapTurn(ctl.snap);
 const cpuStart=performance.now(),starting=getPlayerWorld();let f=ctl.y,r=ctl.x,motionBlocked=false;
 if(!modal&&!transitioning&&tracked&&sessionVisible){if(!inXR){if(keydown.has('w')||keydown.has('arrowup'))f++;if(keydown.has('s')||keydown.has('arrowdown'))f--;if(keydown.has('d')||keydown.has('arrowright'))r++;if(keydown.has('a')||keydown.has('arrowleft'))r--;}}
 else{f=r=0;keydown.clear();locomotion.stop();}
 const magnitude=Math.hypot(f,r);
 if(!transitioning&&!modal&&tracked&&sessionVisible&&navigation.has(active)){
  if($scene.renderer?.xr.isPresenting)locomotion.synchronizeHead(starting);
  const q=getPlayerQuaternion();
  tempForward.set(0,0,-1).applyQuaternion(q);tempForward.y=0;
  // Retain the last useful horizontal heading when looking straight up/down.
  // Normalizing a nearly vertical direction amplifies tiny tracking changes.
  if(tempForward.lengthSq()>.04){tempForward.normalize();lastHorizontalForward={x:tempForward.x,z:tempForward.z};}
  else tempForward.set(lastHorizontalForward.x,0,lastHorizontalForward.z);
  tempRight.set(-tempForward.z,0,tempForward.x);
  const speed=(active===2?1.05:1.6)/Math.max(1,magnitude);
  const desired={x:(tempForward.x*f+tempRight.x*r)*speed,z:(tempForward.z*f+tempRight.z*r)*speed};
  // The solver bounds/substeps elapsed time itself and records real stall
  // clamping. Do not erase the original frame interval before it sees it.
  const motion=locomotion.step(desired,rawDt),rp=rig.object3D.position;motionBlocked=!!motion.blocked;
  rp.x+=motion.dx||0;rp.z+=motion.dz||0;
  rp.y=IC_LOCOMOTION.approachFloor(rp.y,motion.body.floor,dt);rig.object3D.updateMatrixWorld(true);
 }
 const player=getPlayerWorld(),previous=lastPlayerWorld||starting;
 const bodyState=locomotion.snapshot(),crowdPlayer=bodyState.ready?bodyState.body:{x:player.x,z:player.z};
 if($scene.renderer?.xr.isPresenting&&!transitioning)lastXRRoutePose={x:player.x,z:player.z,yaw:facingYaw()};
 if(!transitioning&&navigation.has(active)&&time-lastSafetyCheck>250){lastSafetyCheck=time;const safe=navigation.inspect(active,crowdPlayer.x,crowdPlayer.z,{people:false});if(safe.valid)lastSafePlayer={x:crowdPlayer.x,z:crowdPlayer.z,floor:safe.floor};}
 if(!transitioning&&sessionVisible){updateWalkers(active,dt,crowdPlayer,lastCrowdPlayer||crowdPlayer);lastCrowdPlayer={x:crowdPlayer.x,z:crowdPlayer.z};if(active===0||active===4){updateTraffic(active,dt);window.IC_CITY?.tick?.(groups[active],dt);}}
 movementMetrics.lastCpuMs=performance.now()-cpuStart;movementMetrics.maxCpuMs=Math.max(movementMetrics.maxCpuMs,movementMetrics.lastCpuMs);movementMetrics.totalCpuMs+=movementMetrics.lastCpuMs;movementMetrics.samples++;
 window.IC_VR_PERF?.recordLocomotion(crowdPlayer,transitioning?'transition':modal?'menu':!sessionVisible?'session-obscured':!tracked?'tracking-unavailable':motionBlocked?'collision':null,movementMetrics.lastCpuMs,{animation:movementMetrics.lastAnimationCpuMs,crowd:movementMetrics.lastCrowdCpuMs});
 const displacement=Math.hypot(player.x-previous.x,player.z-previous.z);participantSampleTimer+=dt;
 if(!transitioning&&participantSampleTimer>.12){participantSampleTimer=0;const trace=participantPaths[active],p=trace[trace.length-1];if(!p||Math.hypot(player.x-p[0],player.z-p[1])>.07){trace.push([player.x,player.z]);if(trace.length>3200)trace.shift();}}
 lastPlayerWorld=player.clone();
 if(!soundMuted){const direction=new THREE.Vector3(),up=new THREE.Vector3(0,1,0),orient=getPlayerQuaternion();direction.set(0,0,-1).applyQuaternion(orient);up.applyQuaternion(orient);
 window.IC_AUDIO?.tick(active,player,vehiclesByScene[active],displacement/Math.max(dt,.001),direction,dt,{position:player,forward:direction,up});}
 if(active===4&&finalDrawing&&time-finalDrawing.updatedAt>4000&&player.distanceTo(finalDrawing.wall.object3D.position)<20)paintCollective();
 const proximity=portalEligibility(),portal=portalRefs[active];
 if(portal?.__prompt){const show=!modal&&!transitioning&&proximity.allowed;if(portal.__promptVisible!==show){portal.__prompt.setAttribute('visible',show);portal.__promptVisible=show;}if(show){const y=Math.atan2(player.x-portal.__activation.x,player.z-portal.__activation.z);portal.__prompt.object3D.rotation.y=y;const xr=!!$scene.renderer?.xr.isPresenting;if(xr!==portal.__controlIsXR){portal.__captionLabel.setAttribute('value',portal.__caption+'\n'+(xr?'TRIGGER / A: CONTINUE':'E: CONTINUE'));portal.__controlIsXR=xr;}}}
 // The final ring is Replay: keep it explicit so arrival does not erase the
 // collective drawing before the participant has time to view it.
 if(active<4&&!modal&&!transitioning&&document.visibilityState==='visible'&&portalEligibility(PORTAL_AUTO_RANGE).allowed){const now=performance.now();if(!portalDwell)portalDwell=now;if(now-portalDwell>=900)tryActivatePortal('auto');}else portalDwell=0;
 if(!$scene.renderer?.xr.isPresenting&&time-perf.lastMap>250){perf.lastMap=time;drawMap();$('helper').textContent=transitioning?'Loading this location…':proximity.allowed?'Destination reached · E or click the ring to continue':'WASD / arrow keys · Drag to look · E at destination · Help for controls';}
 recordPerformance(time,delta);
 }});
rig.setAttribute('free-commute','');


let soundMuted=true,timeMode='day';
function initSound(){window.IC_AUDIO?.init();}
function setSceneSound(){window.IC_AUDIO?.setStage(active);}
function toggleSound(){soundMuted=!soundMuted;window.IC_AUDIO?.setMuted(soundMuted);$('soundBtn').textContent=soundMuted?'♫ SOUND OFF':'♫ SOUND ON';$('soundBtn').setAttribute('aria-pressed',String(!soundMuted));}
function toggleTime(){timeMode=timeMode==='day'?'night':'day';addSky();applyQuality();toast(timeMode==='day'?'Day view enabled':'Night view enabled');}

function stageCards(){const node=$('routeStops');node.innerHTML='';SCENES.forEach((s,i)=>{const div=document.createElement('div');div.className=i===active?'active':i<active?'done':'';div.innerHTML=`<strong>${s.short}</strong><span>${['Street and subway entrance','Fare control, platform and boarding','Carriage and commuters','Platform and street exit','Walk to East 13th Street'][i]}</span>`;node.appendChild(div);});
 const progress=$('stageProgress');progress.innerHTML='';SCENES.forEach((_,i)=>{const e=document.createElement('i');e.className=i===active?'active':i<active?'done':'';progress.appendChild(e);});}
function updateLoadStatus(){$('assetStatus').textContent=`${modelReady.size} assets available${loadFails?', '+loadFails+' missing':''}`;}
function hud(){const s=SCENES[active];$('stageName').textContent=s.title;$('stageCaption').textContent=s.description;$('stageNumber').textContent=`${String(active+1).padStart(2,'0')} / 05`;$('areaType').textContent=s.category;$('observation').textContent=s.notice;stageCards();updateChoice();updateInfluence();$('previousBtn').disabled=active===0;
 $('nextBtn').textContent=active===4?'REPLAY JOURNEY ↻':'NEXT LOCATION →';$('trailBtn').setAttribute('aria-pressed',String(modeTrails));$('forecastBtn').setAttribute('aria-pressed',String(modeForecast));$('followBtn').setAttribute('aria-pressed',String(guided));}
function toast(s){window.IC_XR?.showNotice(s);$('toast').textContent=s;$('toast').classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>$('toast').classList.remove('show'),3000)}
function goto(idx,source='navigation'){
 const now=performance.now(),next=(idx+SCENES.length)%SCENES.length;
 const wasFailed=transitionState?.phase==='failed';
 if(transitioning&&transitionState?.phase!=='failed')return false;
 if(next===active&&activeGroup&&transitionState?.phase!=='failed')return false;if(now-lastTransition<700)return false;lastTransition=now;
 window.IC_XR?.onTransition();keydown.clear();transitioning=true;
 transitionState={phase:'fade-out',kind:'stage',next,source,began:now,initial:!activeGroup||wasFailed};
 window.IC_XR?.setTransition({active:true,opacity:!activeGroup||wasFailed?1:0,error:false,message:'Preparing '+SCENES[next].short+'…'});return true;
}

function toggleTrails(){modeTrails=!modeTrails;setLayers();hud();toast(modeTrails?'Four marble paths are now visible':'Movement trails hidden');}
function updateInfluence(){if($('influenceValue'))$('influenceValue').textContent=String(influenceCount);}
function updateChoice(){if($('roleLabel'))$('roleLabel').textContent=selectedRole<0?($scene.renderer?.xr?.isPresenting?'POINT + TRIGGER TO OBSERVE':'CLICK A COMMUTER TO OBSERVE'):ROLES[selectedRole].name+' · '+ROLES[selectedRole].description;}
function toggleFocus(){const on=document.body.classList.toggle('focus-view');$('focusBtn').textContent=on?'▣ SHOW INTERFACE':'▣ FOCUS VIEW';}
function toggleIntervene(){intervene=!intervene;const b=$('interveneBtn');if(b){b.setAttribute('aria-pressed',String(intervene));b.textContent=intervene?'◉ RELEASE THE BOTTLENECK':'◉ CREATE A BOTTLENECK';}
 if(intervene)noteMetrics[active].interventions++;
 toast(intervene?'Your presence now changes the crowd flow more strongly.':'Commuters return to normal personal-space avoidance.');}
function releaseScene(i){
 const g=groups[i];if(!g)return;
 const ordered=agentsByScene[i].filter(a=>a.primary).sort((a,b)=>a.j-b.j);
 if(ordered.some(a=>a.wholeHistory.length>0))completedPaths[i]=ordered.map(a=>a.wholeHistory.map(p=>p.slice()));
 for(const a of crowdPeople(i)){if(a.mixer){const model=a.mixer.getRoot();a.mixer.stopAllAction();a.mixer.uncacheRoot(model);}}
 navigation.clear(i);window.IC_ASSETS?.disposeBatches(g);window.IC_CITY?.dispose(g);
 // GLB resources have one reference-counted owner in assets.js. Only custom
 // per-stage paths, guides and canvases are disposed here; no shared GLB texture
 // is destroyed while another instance or async clone still needs it.
 for(const a of agentsByScene[i])for(const l of [a.trace,a.ideal])if(l){g.object3D.remove(l);l.geometry.dispose();l.material.dispose();}
 const guides=sceneGuides[i];if(guides){guides.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});g.object3D.remove(guides);sceneGuides[i]=null;}
 if(i===4&&finalDrawing){finalDrawing.texture?.dispose();const m=finalDrawing.plane.getObject3D('mesh');m?.geometry.dispose();m?.material.dispose();finalDrawing=null;}
 agentsByScene[i]=[];stillObservers[i]=[];vehiclesByScene[i]=[];obstaclesByScene[i]=[];portalRefs[i]=null;
 crowdCache[i]=null;crowdBodyCache[i]=null;
 g.remove();groups[i]=null;
 // Drop unreferenced source GLBs before the next stage is uploaded. A single
 // deferred sweep also covers A-Frame component removals from this turn.
 window.IC_ASSETS?.flush();clearTimeout(assetFlushTimer);assetFlushTimer=setTimeout(()=>{window.IC_ASSETS?.flush();assetFlushTimer=null;},0);
}
function applyQuality(){
 const effective=effectiveQuality(),vr=useVRProfile();
 const renderer=$scene.renderer;if(renderer&&!vr){renderer.xr.setFoveation(effective==='immersive'?.35:1);if(!renderer.xr.isPresenting)renderer.setPixelRatio(Math.min(devicePixelRatio,effective==='immersive'?1.5:1));}
 // Quality changes affect rendering/decorative detail only. No commuter is
 // added, hidden or deleted, and no scene rebuild,
 // render-target resize in XR, model replacement or player transform writes.
 for(const a of vehiclesByScene[active])a.el.object3D.visible=a.id<(vr?2:effective==='immersive'?5:3);
 window.IC_CITY?.setQuality?.(groups[active],effective);
 groups[active]?.querySelectorAll('.night-lamp').forEach((e,i)=>e.setAttribute('visible',timeMode==='night'&&i<(effective==='immersive'?4:2)));
 $('qualityBtn').textContent=vr?($scene.renderer?.xr.isPresenting?'◈ VR COMFORT · AUTOMATIC':'◈ HEADSET COMFORT · AUTOMATIC'):'◈ '+(detailTier==='immersive'?'IMMERSIVE DETAIL':'BALANCED DETAIL');$('qualityBtn').disabled=vr;
 document.querySelectorAll('[data-detail]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.detail===detailTier)));
 const legend=document.querySelector('.control-footer');if(legend)legend.dataset.paths=String(modeTrails||modeForecast);
}
function switchDetail(mode){
 if(!['balanced','immersive'].includes(mode))return;
 if(useVRProfile()){detailTier=mode;applyQuality();toast('VR Comfort stays automatic. Your detail choice is saved for the desktop view.');return;}
 detailTier=mode;qualityReduced=false;perf.lowSince=0;perf.qualityChanges++;
 // The population chosen when the journey started remains unchanged.
 applyQuality();$('performanceHint').textContent='';toast((mode==='immersive'?'Immersive':'Balanced')+' Detail. VR remains a separate action.');
}

function toggleForecast(){modeForecast=!modeForecast;setLayers();hud();toast(modeForecast?'Dashed routes show a rule-based idealized prediction':'Prediction layer hidden');}
function buildGuidance(index,stage){
 const route=PEDESTRIAN_ROUTE[index],group=new THREE.Group();group.name='Optional floor route';
 const material=new THREE.MeshBasicMaterial({color:0x91dfcc,transparent:true,opacity:.72,side:THREE.DoubleSide,depthWrite:false});
 const shape=new THREE.Shape();shape.moveTo(0,-.34);shape.lineTo(.25,.18);shape.lineTo(0,.05);shape.lineTo(-.25,.18);shape.closePath();const geo=new THREE.ShapeGeometry(shape);
 for(let k=1;k<route.length;k++){const a=route[k-1],b=route[k],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);for(let t=1;t<len;t+=2.8){const x=a[0]+dx*t/len,z=a[1]+dz*t/len;const arrow=new THREE.Mesh(geo,material);arrow.rotation.set(-Math.PI/2,0,Math.atan2(dx,-dz));arrow.position.set(x,floorHeight(index,x,z)+.035,z);group.add(arrow);}}
 stage.object3D.add(group);sceneGuides[index]=group;group.visible=guided;
}
function toggleFollow(){guided=!guided;if(sceneGuides[active])sceneGuides[active].visible=guided;hud();toast(guided?'Follow the mint arrows. You control every step and turn.':'Route arrows hidden.');}
function getDiagnostics(){
 const renderer=$scene.renderer;let meshes=0,skinnedMeshes=0,lights=0;
 activeGroup?.object3D.traverse(o=>{if(o.isMesh)meshes++;if(o.isSkinnedMesh)skinnedMeshes++;if(o.isLight)lights++;});
 return {version:14.4,navigation:navigation.diagnostics(active),locomotion:{...locomotion.snapshot(),cpu:{...movementMetrics,meanCpuMs:movementMetrics.totalCpuMs/Math.max(1,movementMetrics.samples)}},transition:transitionState,transitionHistory,stage:active,quality:detailTier,effectiveProfile:effectiveQuality(),sceneProfile:activeGroup?.dataset.profile,vrPerformance:window.IC_VR_PERF?.snapshot(),adaptive:qualityReduced,transitioning,xrActive:!!renderer?.xr.isPresenting,performance:perf.latest??null,history:perf.history,assets:window.IC_ASSETS?.stats(),crowd:{...crowdDiagnostics,populationTier:journeyCrowdTier||detailTier,expectedMoving:pedestrianBudget(active),expectedWaiting:active===2?0:2,agents:crowdPeople(active).filter(a=>!a.stationary).length,waiting:stillObservers[active].length,models:[...new Set(crowdPeople(active).map(a=>a.modelKey))]},meshes,skinnedMeshes,lights,canvasCount:document.querySelectorAll('canvas.a-canvas').length,audio:window.IC_AUDIO?.getStatus(),pose:{rig:rig.object3D.position.toArray(),head:getPlayerWorld().toArray()},loadedModels:[...modelReady],failedModels:loadFails};
}
function showCollective(){
 if(active!==4){toast('The collective drawing is at Parsons East in the fifth movement.');return;}
 paintCollective();
 if($scene.renderer?.xr.isPresenting){const p=getPlayerWorld(),direction=new THREE.Vector3();($scene.camera||camera.object3D).getWorldDirection(direction);direction.y=0;direction.normalize();finalDrawing.wall.object3D.position.copy(p).addScaledVector(direction,2.3);finalDrawing.wall.object3D.position.y=p.y-.1;finalDrawing.wall.object3D.rotation.y=Math.atan2(-direction.x,-direction.z);finalDrawing.wall.object3D.scale.setScalar(.48);toast('Your collective paths are displayed in front of you.');}
 else{const dlg=$('collectiveDialog');if(dlg){const c=dlg.querySelector('canvas');c.getContext('2d').drawImage(finalDrawing.canvas,0,0,c.width,c.height);dlg.showModal();}else toast('Find the collective drawing beside the Parsons arrival ring.');}
}
window.IC_APP={getDiagnostics,debugNavigation:({stage=active,x,z}={})=>{const s=SCENES[stage],px=x??getPlayerWorld().x,pz=z??getPlayerWorld().z;return {stage,floor:navigation.floorAt(stage,px,pz),walkable:corridorValid(stage,px,pz),inspection:navigation.inspect(stage,px,pz,{raycast:true,people:false}),spawn:{...s.spawn,y:floorHeight(stage,s.spawn.x,s.spawn.z)},portal:s.portal,obstacles:obstaclesByScene[stage],navigation:navigation.diagnostics(stage),transitionState};},auditSpawn:(candidate)=>navigation.resolveSpawn(active,candidate),transition:goto,switchDetail,toggleFollow,resetPosition,showCollective,getState:()=>({active,started,detailTier,transitioning,guided}),debugSnapshot:()=>({people:crowdPeople(active).map(a=>({id:a.body?.id,x:a.el.object3D.position.x,y:a.el.object3D.position.y,z:a.el.object3D.position.z,radius:a.body?.radius,standing:a.standing,primary:a.primary})),player:getPlayerWorld().toArray(),traces:participantPaths.map(a=>a.length),baseline:baselinePaths.map(a=>a.length),guides:sceneGuides.map(a=>!!a),models:[...activeGroup?.querySelectorAll('[ic-model]')||[]].map(e=>({name:e.dataset.modelId,ready:e.dataset.ready==='true'}))})};

$('soundBtn').addEventListener('click',toggleSound);
$('timeBtn')?.addEventListener('click',toggleTime);
$('interveneBtn').addEventListener('click',toggleIntervene);
$('focusBtn').addEventListener('click',toggleFocus);
$('qualityBtn').addEventListener('click',()=>switchDetail(detailTier==='immersive'?'balanced':'immersive'));
document.querySelectorAll('[data-detail]').forEach(b=>b.addEventListener('click',()=>switchDetail(b.dataset.detail)));
$('trailBtn').addEventListener('click',toggleTrails);$('forecastBtn').addEventListener('click',toggleForecast);$('followBtn').addEventListener('click',toggleFollow);
$('nextBtn').addEventListener('click',()=>goto(active+1,'next-button'));$('previousBtn').addEventListener('click',()=>goto(Math.max(0,active-1),'previous-button'));
$('stageRetry')?.addEventListener('click',retryTransition);
$('startBtn').addEventListener('click',()=>{
  journeyCrowdTier=detailTier;
  $('qualityBtn').textContent='◈ '+(detailTier==='immersive'?'IMMERSIVE DETAIL':'BALANCED DETAIL');
  document.querySelectorAll('[data-detail]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.detail===detailTier)));$('splash').style.display='none';$('app').style.display='block';started=true;initSound();goto(0);});
window.addEventListener('keydown',e=>{if(window.IC_XR?.isModal())return;if(!started || ['input','textarea'].includes(e.target.tagName?.toLowerCase()))return;const k=e.key.toLowerCase();keydown.add(k);
 if(['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k))e.preventDefault();
 if(e.repeat)return;
 if(k==='e'||e.code==='KeyE'){e.preventDefault();tryActivatePortal('keyboard');}
 if(k==='b')toggleTrails();if(k==='p')toggleForecast();if(k==='i')toggleIntervene();if(k==='h')toggleFocus();if(k==='g')toggleFollow();if(k==='t')toggleTime();if(k==='n')goto(active+1);if(k==='r')resetPosition();
});window.addEventListener('keyup',e=>keydown.delete(e.key.toLowerCase()));window.addEventListener('blur',()=>{keydown.clear();input.moveX=0;input.moveY=0});

// Desktop fullscreen never changes the camera rig or tracked eye height.
$('fullscreenBtn')?.addEventListener('click',()=>{
 const target=$('app');
 if($scene.renderer?.xr.isPresenting)return;
 if(document.fullscreenElement)document.exitFullscreen?.();else target.requestFullscreen?.().catch(err=>toast('Fullscreen unavailable: '+err.message));
});
window.IC_XR?.init({scene:$scene,rig,head:camera,getState:()=>({started,active,stageTitle:SCENES[active].short,nextTitle:SCENES[(active+1)%5].short,quality:detailTier,guided,trails:modeTrails,forecast:modeForecast,intervene,soundMuted,timeMode,transitioning,qualityReduced}),
 transition:goto,activatePortal:tryActivatePortal,resetPosition,retryTransition,onBeforeXREnter:beforeXREnter,onXRReady,onXREnterFailure,toggleTrails,toggleForecast,toggleFollow,toggleIntervene,toggleSound,toggleTime,switchDetail,toast,showCollective,getDiagnostics});
$scene.addEventListener('exit-vr',()=>{
 if(!started)return;
 const placed=transitioning&&['verify','warm-up','fade-in'].includes(transitionState?.phase),entering=transitionState?.kind==='xr-entry';
 if(transitioning&&!placed&&!entering){pendingDesktopProfile=true;return;}
 const preferred=entering?(pendingXREntry||transitionState.preferred):placed?transitionState.spawn:lastXRRoutePose;if(!preferred)return;
 beginDesktopProfile(preferred);
});

function drawMap(){
 const canvas=$('mapCanvas');if(!canvas || !started)return;
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);
 ctx.fillStyle='#112d36';ctx.fillRect(0,0,w,h);
 const street=active===0||active===4,train=active===2;
 const mapX=(x)=>street?(x+15)/30*w:(x+5)/10*w;
 const mapY=(z)=>street?(18-z)/110*h:(10-z)/(train?34:52)*h;
 if(street){ctx.fillStyle='#586568';ctx.fillRect(mapX(-4),0,mapX(4)-mapX(-4),h);
  ctx.fillStyle='#45666a';ctx.fillRect(mapX(-11),0,mapX(-4)-mapX(-11),h);ctx.fillRect(mapX(4),0,mapX(11)-mapX(4),h);
  ctx.fillStyle='#a5a59d';for(const crossing of CROSSINGS)ctx.fillRect(mapX(-11.5),mapY(crossing)-2,mapX(11.5)-mapX(-11.5),4);
  const trail=PEDESTRIAN_ROUTE[active];ctx.save();ctx.strokeStyle='#f0c296';ctx.lineWidth=2;ctx.setLineDash([5,5]);ctx.beginPath();trail.forEach((v,i)=>{if(i===0)ctx.moveTo(mapX(v[0]),mapY(v[1]));else ctx.lineTo(mapX(v[0]),mapY(v[1]));});ctx.stroke();ctx.restore();
 }else{ctx.fillStyle='#335a60';ctx.fillRect(mapX(train?-1.15:-3.5),0,mapX(train?1.15:3.5)-mapX(train?-1.15:-3.5),h);}
 const goal=SCENES[active].portal;
 ctx.strokeStyle='#dcb287';ctx.lineWidth=2;ctx.beginPath();ctx.arc(mapX(goal.x),mapY(goal.z),6,0,Math.PI*2);ctx.stroke();
 for(const a of agentsByScene[active]){
  const p=a.el.object3D.position;ctx.fillStyle=a.routeColor;ctx.beginPath();ctx.arc(mapX(p.x),mapY(p.z),a.primary?3.1:1.8,0,Math.PI*2);ctx.fill();
 }
 const p=getPlayerWorld();ctx.fillStyle='#ffffff';ctx.strokeStyle='#ffffff';ctx.beginPath();ctx.arc(mapX(p.x),mapY(p.z),5.1,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle='#10282f';ctx.stroke();
}
function validate(){console.log('Invisible Choreography / assets' ,modelDefs,'scenes',SCENES.length);}
validate();hud();
})();
