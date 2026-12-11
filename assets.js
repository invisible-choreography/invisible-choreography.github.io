/* Prototype 14.4 — bounded, reference-counted GLB loading.
 * Uses A-Frame 1.7.1's pinned GLTFLoader through a temporary source entity.
 * Each asset is parsed once while active. Instances share immutable geometry,
 * materials and textures; skinned instances receive independent bones/skeletons.
 */
(function(){'use strict';
 if(!window.AFRAME)return;
 const T=AFRAME.THREE,entries=new Map(),queue=[];let running=0;
 // The parsed cache below owns GLB lifetime. Avoid a second unbounded raw-buffer cache.
 T.Cache.enabled=false;T.Cache.clear();
 // Offline CPU-skinned clip unions, sampled at >=30 Hz +15% margin.
 // See qa/crowd142_animation_bounds.json and THREE r173 validation report.
 // Unrecognized assets retain uncullable skins rather than risking missing limbs.
 const HUMAN_BOUNDS={"commuter_maya.glb":{"eyebrow006":{"center":[-0.0,1.2308923,-0.0015873],"radius":0.2995521},"eyelashes01":{"center":[-0.0,1.2194184,0.0011007],"radius":0.2911414},"female_casualsuit01":{"center":[-2.98e-05,0.6485115,0.0282328],"radius":0.949562},"Hairline | fine scalp roots":{"center":[0.0001967,1.2139634,-0.1365791],"radius":0.306065},"low-poly":{"center":[-0.0,1.2203058,-0.0088549],"radius":0.2970595},"Maya | anatomical body":{"center":[-0.0110498,0.9486005,0.0699015],"radius":0.8602118},"Original skinned ankle lining l":{"center":[0.1408237,0.2505495,0.0228159],"radius":0.6593701},"Original skinned ankle lining r":{"center":[-0.1408406,0.250603,0.0223023],"radius":0.6603037},"Phone":{"center":[-0.2863875,0.7917342,0.1734406],"radius":0.3742314},"ponytail01":{"center":[-0.0002556,1.1666776,-0.1155639],"radius":0.5059943},"shoes03":{"center":[0.0,0.2345007,0.0718423],"radius":0.7974242},"teeth_base":{"center":[-5e-07,1.1563299,-0.0282007],"radius":0.3150565}},"commuter_sam.glb":{"eyebrow001":{"center":[0.0,1.3945643,0.0090121],"radius":0.3433337},"eyelashes01":{"center":[0.0,1.3843743,0.0145704],"radius":0.3349286},"Hairline | fine scalp roots":{"center":[2.99e-05,1.372257,-0.1507017],"radius":0.3504143},"low-poly":{"center":[0.0,1.386271,0.0032045],"radius":0.3419111},"male_casualsuit02":{"center":[-0.0005779,0.7443422,0.0191406],"radius":1.1328193},"Original skinned ankle lining l":{"center":[0.1719266,0.2742826,0.0126622],"radius":0.713302},"Original skinned ankle lining r":{"center":[-0.1719234,0.273772,0.0124354],"radius":0.7139014},"Phone":{"center":[-0.304026,0.884275,0.1673317],"radius":0.4287278},"Sam | anatomical body":{"center":[-0.0180863,0.8888,0.0313074],"radius":1.1519209},"shoes01":{"center":[-2.96e-05,0.2220283,0.0596992],"radius":0.8818168},"short01":{"center":[-0.0017868,1.4067045,-0.0847475],"radius":0.4944787},"teeth_base":{"center":[-6e-07,1.3079351,-0.0228183],"radius":0.3636614}},"commuter_jordan.glb":{"afro01":{"center":[0.0,1.4265399,-0.0778883],"radius":0.5211643},"Briefcase":{"center":[-0.3361118,0.7153891,0.0958187],"radius":0.5099733},"eyebrow001":{"center":[0.0,1.4023197,0.0176913],"radius":0.3520135},"eyelashes01":{"center":[0.0,1.391519,0.0211821],"radius":0.3424872},"Hairline | fine scalp roots":{"center":[-6.5e-06,1.3902303,-0.1314011],"radius":0.386358},"Jordan | anatomical body":{"center":[-0.02193,0.9056133,0.0388177],"radius":1.1478727},"low-poly":{"center":[0.0,1.3944967,0.0116042],"radius":0.3494471},"male_elegantsuit01":{"center":[-0.0148395,0.7664528,0.02979],"radius":1.1677822},"Original skinned ankle lining l":{"center":[0.1815052,0.2733347,0.0168991],"radius":0.7031023},"Original skinned ankle lining r":{"center":[-0.1815036,0.2732426,0.0164116],"radius":0.7041058},"shoes04":{"center":[-1.6e-05,0.2184217,0.0671105],"radius":0.889386},"teeth_base":{"center":[-6e-07,1.3178788,-0.00648],"radius":0.3670704}},"commuter_harper.glb":{"Briefcase":{"center":[-0.3247671,0.6676486,0.1198546],"radius":0.4949952},"eyebrow006":{"center":[0.0,1.3531047,0.0126543],"radius":0.3263059},"eyelashes01":{"center":[0.0,1.3396154,0.0142507],"radius":0.3149293},"Hairline | fine scalp roots":{"center":[4.02e-05,1.3305409,-0.1331092],"radius":0.3295787},"Harper | anatomical body":{"center":[-0.0215416,0.8549291,0.0516044],"radius":1.109778},"low-poly":{"center":[0.0,1.3413649,0.0046657],"radius":0.3218033},"male_elegantsuit01":{"center":[-0.0134063,0.7212236,0.0523477],"radius":1.1314044},"Original skinned ankle lining l":{"center":[0.1622959,0.2782801,0.0271948],"radius":0.7199163},"Original skinned ankle lining r":{"center":[-0.1623767,0.2781133,0.0265566],"radius":0.720703},"shoes04":{"center":[1.81e-05,0.2209501,0.077887],"radius":0.8786425},"short01":{"center":[-0.0010792,1.3635681,-0.0721196],"radius":0.459014},"teeth_base":{"center":[-6e-07,1.2762144,-0.0163264],"radius":0.3409199}},"walking_man_inplace.glb":{"Object_96":{"center":[-0.5761379,92.1640378,8.2312726],"radius":128.7152043}},"walking_woman.glb":{"Object_7":{"center":[1.805816,149.8147622,3.0959516],"radius":9.3315764},"Object_9":{"center":[0.4893293,151.1202653,-1.7290886],"radius":30.6809898},"Object_10":{"center":[0.2206056,107.1443924,-0.9079062],"radius":51.4378157},"Object_11":{"center":[2.9789036,104.7173969,7.9320242],"radius":74.437753},"Object_12":{"center":[0.171666,42.0285632,-0.6172099],"radius":78.6090235},"Object_13":{"center":[3.3821959,48.4378561,4.3621238],"radius":87.6535535},"Object_14":{"center":[1.9221416,156.4801808,5.4716212],"radius":11.8599019},"Object_16":{"center":[4.8139831,156.5184796,4.6005678],"radius":8.4829651},"Object_17":{"center":[4.8140009,156.5184395,4.4867518],"radius":8.3890167},"Object_18":{"center":[-0.9860483,156.8300912,4.7072175],"radius":7.9147874},"Object_19":{"center":[-0.9860765,156.8301869,4.7899672],"radius":7.9787529},"Object_21":{"center":[1.8038306,150.5953577,3.0144788],"radius":11.1194457},"Object_22":{"center":[1.7998239,150.5011684,3.6342418],"radius":10.1025828},"Object_24":{"center":[0.3591842,78.9184473,-0.4774835],"radius":29.8153593},"Object_25":{"center":[0.2589632,83.4989334,-1.1221146],"radius":31.5741108},"Object_26":{"center":[0.0288844,93.4084759,-1.7644752],"radius":27.3711886},"Object_28":{"center":[0.6538008,112.2371075,-1.2009717],"radius":52.4555964},"Object_29":{"center":[0.6984528,118.9714575,-3.6108563],"radius":34.1994052},"Object_30":{"center":[0.4096283,140.5109422,-4.5435073],"radius":18.8627883},"Object_31":{"center":[0.0517021,83.3244358,-1.5841479],"radius":30.6846233},"Object_33":{"center":[0.4335627,154.3138882,-9.6862406],"radius":41.954981},"Object_34":{"center":[1.3680786,159.3015532,-2.461883],"radius":23.1425774}},"casual_walker.glb":{"casual-walker":{"center":[-0.1828932,0.9061111,0.0784714],"radius":1.3805073}}};
 // VR atlases merge body meshes, so their bounds use the sampled union of all
 // seven clips (631 poses/person +15% margin), not the bind-pose silhouette.
 // Reproduction evidence: qa/vr143_human_animation_bounds.json.
 Object.assign(HUMAN_BOUNDS,{
  'commuter_maya_vr.glb':{Maya_VR_Animated:{center:[-.0111009,.7316972,.0714321],radius:1.1659714}},
  'commuter_sam_vr.glb':{Sam_VR_Animated:{center:[-.0067948,.8412972,.0596992],radius:1.3207882}},
  'commuter_jordan_vr.glb':{Jordan_VR_Animated:{center:[-.0345731,.8568666,.0673308],radius:1.3411327}},
  'commuter_harper_vr.glb':{Harper_VR_Animated:{center:[-.0249283,.8009418,.0777151],radius:1.285908}}
 });
 // Existing background people: all source clips sampled at >=30 Hz and
 // enclosed by mesh-local spheres with a 15% margin (1,055 total poses).
 // See qa/vr144_asset_pose_validation.json and vr144_asset_animation_bounds.json.
 Object.assign(HUMAN_BOUNDS,{"casual_walker_vr.glb":{"casual-walker":{"center":[-0.1828932,0.9062778,0.0784341],"radius":1.3803402}},"walking_man_inplace_vr.glb":{"Object_96":{"center":[-0.676895,92.1349747,8.2312726],"radius":128.6425544}},"walking_woman_vr.glb":{"Walking_Woman_VR_Animated":{"center":[2.9788991,88.6342202,-0.5811901],"radius":126.0094099}}});
 const counters={loads:0,clones:0,releases:0,disposed:0,errors:0,skeletonClones:0,boundedSkinMeshes:0,activeClones:0};
 function measureSource(model){
  const geometries=new Set(),materials=new Set(),textures=new Set(),buffers=new Set();let triangles=0,primitives=0,geometryBytes=0,estimatedTextureBytes=0;
  model.traverse(o=>{if(!o.isMesh)return;primitives++;const g=o.geometry;triangles+=(g.index?.count||g.attributes.position?.count||0)/3;geometries.add(g);for(const m of Array.isArray(o.material)?o.material:[o.material])if(m)materials.add(m);});
  for(const g of geometries)for(const a of [...Object.values(g.attributes),...(g.index?[g.index]:[])]){const buffer=a.array?.buffer||a.data?.array?.buffer;if(buffer&&!buffers.has(buffer)){buffers.add(buffer);geometryBytes+=buffer.byteLength;}}
  for(const m of materials)for(const value of Object.values(m))if(value?.isTexture)textures.add(value);
  for(const texture of textures){const image=texture.image||texture.source?.data;const width=image?.width||0,height=image?.height||0;estimatedTextureBytes+=width*height*4*(texture.generateMipmaps?4/3:1);}
  return {triangles,primitives,geometries:geometries.size,materials:materials.size,textures:textures.size,geometryBytes,estimatedRGBATextureBytes:Math.round(estimatedTextureBytes)};
 }
 function stats(){const all=[...entries.values()],resident=all.filter(e=>e.model);return {...counters,pending:queue.length+running,activeEntries:all.filter(e=>e.refs>0).length,cachedEntries:all.length,references:all.reduce((s,e)=>s+e.refs,0),residentGeometryBytes:resident.reduce((s,e)=>s+(e.measure?.geometryBytes||0),0),estimatedResidentRGBATextureBytes:resident.reduce((s,e)=>s+(e.measure?.estimatedRGBATextureBytes||0),0),resident:resident.map(e=>({file:e.src.split('/').pop(),references:e.refs,...e.measure})),memoryMeaning:'Source buffer bytes and estimated RGBA texture storage with mipmaps. Excludes render targets, driver allocation, skeletons and duplicate GPU formats; not measured GPU memory.'};}
 function prepareAnimationBounds(source,src){
  const defs=HUMAN_BOUNDS[String(src).split('/').pop().split('?')[0]];if(!defs)return;
  source.updateMatrixWorld(true);
  source.traverse(mesh=>{
   if(!mesh.isSkinnedMesh)return;
   let owner=mesh,def=null;
   while(owner){def=defs[owner.userData.name||owner.name];if(def)break;owner=owner.parent;}
   if(!def)return;
   const sphere=new T.Sphere(new T.Vector3(...def.center),def.radius);
   const local=new T.Matrix4().copy(mesh.matrixWorld).invert().multiply(owner.matrixWorld);
   mesh.boundingSphere=sphere.applyMatrix4(local);mesh.frustumCulled=true;
   mesh.userData.icConservativeAnimationBounds=true;counters.boundedSkinMeshes++;
  });
 }

 function skinClone(source){
  const clone=source.clone(true),sources=new Map(),clones=new Map(),skeletons=new Map();
  (function pair(a,b){sources.set(b,a);clones.set(a,b);for(let i=0;i<a.children.length;i++)pair(a.children[i],b.children[i]);})(source,clone);
  clone.traverse(node=>{
   if(!node.isSkinnedMesh)return;const original=sources.get(node);
   // Share a skeleton within one person, never between different people. The
   // original implementation allocated a separate bone palette for every mesh.
   let skeleton=skeletons.get(original.skeleton);
   if(!skeleton){skeleton=original.skeleton.clone();skeleton.bones=original.skeleton.bones.map(b=>clones.get(b));skeletons.set(original.skeleton,skeleton);counters.skeletonClones++;}
   node.skeleton=skeleton;node.bindMatrix.copy(original.bindMatrix);node.bind(skeleton,node.bindMatrix);
   node.boundingSphere=original.boundingSphere?.clone()||null;
   node.frustumCulled=original.userData.icConservativeAnimationBounds===true;
  });
  clone.animations=source.animations;return clone;
 }
 function disposeEntry(entry){
  if(entry.refs||!entry.model)return;
  const geos=new Set(),mats=new Set(),textures=new Set(),images=new Set(),skeletons=new Set();
  entry.model.traverse(o=>{if(o.geometry)geos.add(o.geometry);if(o.skeleton)skeletons.add(o.skeleton);for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m)mats.add(m);});
  for(const m of mats){for(const value of Object.values(m))if(value?.isTexture)textures.add(value);m.dispose();}
  for(const g of geos)g.dispose();for(const s of skeletons)s.dispose?.();
  for(const t of textures){if(t.image?.close)images.add(t.image);t.dispose();}for(const i of images)i.close();
  entry.model=null;entries.delete(entry.src);counters.disposed++;
 }
 function schedule(entry){clearTimeout(entry.timer);if(entry.refs===0&&entry.model)entry.timer=setTimeout(()=>disposeEntry(entry),2200);}
 function pump(){const profile=window.IC_VR_PERF?.profile(),limit=profile?.active||profile?.prepared?2:3;while(running<limit&&queue.length){const entry=queue.shift();if(!entry.refs){entries.delete(entry.src);entry.reject(new Error('Asset request cancelled'));continue;}running++;load(entry);}}
 function load(entry){
  const scene=document.querySelector('a-scene'),source=document.createElement('a-entity');source.setAttribute('visible',false);
  const finish=()=>{source.remove();running--;pump();};
  source.addEventListener('model-loaded',event=>{entry.model=event.detail.model;entry.model.traverse(o=>{o.userData.icSharedAsset=true;if(o.isMesh){o.castShadow=false;o.receiveShadow=false;}});prepareAnimationBounds(entry.model,entry.src);entry.measure=measureSource(entry.model);entry.resolve(entry.model);finish();schedule(entry);},{once:true});
  source.addEventListener('model-error',()=>{counters.errors++;entries.delete(entry.src);entry.reject(new Error('Could not load '+entry.src));finish();},{once:true});
  source.setAttribute('gltf-model','url('+entry.src+')');scene.appendChild(source);counters.loads++;
 }
 function acquire(src){
  let entry=entries.get(src);
  if(!entry){entry={src,refs:0,model:null,timer:null};entry.promise=new Promise((resolve,reject)=>{entry.resolve=resolve;entry.reject=reject;});entries.set(src,entry);queue.push(entry);}
  clearTimeout(entry.timer);entry.refs++;pump();return {entry,promise:entry.promise};
 }
 function release(entry,clone){
  if(clone){const skeletons=new Set();clone.traverse(o=>{if(o.isSkinnedMesh&&o.skeleton)skeletons.add(o.skeleton);});for(const skeleton of skeletons)skeleton.dispose?.();counters.releases++;counters.activeClones--;}
  entry.refs=Math.max(0,entry.refs-1);schedule(entry);
 }
 AFRAME.registerComponent('ic-model',{
  schema:{type:'model'},init(){this.token=0;this.ref=null;this.model=null;},
  update(){this.release();const src=this.data;if(!src)return;const token=++this.token,ref=acquire(src);this.ref=ref;
   ref.promise.then(source=>{if(token!==this.token||!this.el.isConnected)return;const clone=skinClone(source);this.model=clone;counters.clones++;counters.activeClones++;this.el.setObject3D('mesh',clone);this.el.emit('model-loaded',{format:'gltf',model:clone});}).catch(error=>{if(token===this.token&&this.el.isConnected)this.el.emit('model-error',{src,error:error.message});});
  },
  release(){this.token++;if(this.model){this.el.removeObject3D('mesh');}if(this.ref)release(this.ref.entry,this.model);this.ref=null;this.model=null;},
  remove(){this.release();}
 });

 function batchStatics(stage){
  if(!stage||stage.__staticBatches)return;const root=stage.object3D;root.updateMatrixWorld(true);
  const inverse=new T.Matrix4().copy(root.matrixWorld).invert(),sets=new Map();
  for(const el of stage.querySelectorAll('a-box,a-cylinder,a-sphere')){
   if(el.closest('.dynamic-interaction,.night-window,.night-lamp')||el.closest('[ic-model]'))continue;
   const mesh=el.getObject3D('mesh');if(!mesh||!mesh.isMesh||Array.isArray(mesh.material)||!mesh.visible)continue;
   const m=mesh.material;if(m.transparent||m.opacity<1)continue;
   const key=[m.type,m.color?.getHex(),m.emissive?.getHex(),m.emissiveIntensity,m.roughness,m.metalness,m.side,m.map?.uuid||'',m.normalMap?.uuid||''].join(':');
   if(!sets.has(key))sets.set(key,[]);sets.get(key).push(mesh);
  }
  const batches=[];
  for(const meshes of sets.values()){
   if(meshes.length<3)continue;const pos=[],norm=[],uv=[];const v=new T.Vector3(),n=new T.Vector3();
   for(const mesh of meshes){const g=mesh.geometry,p=g.getAttribute('position'),normal=g.getAttribute('normal'),u=g.getAttribute('uv'),index=g.index,mat=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld),nm=new T.Matrix3().getNormalMatrix(mat),count=index?index.count:p.count;
    for(let i=0;i<count;i++){const j=index?index.getX(i):i;v.fromBufferAttribute(p,j).applyMatrix4(mat);pos.push(v.x,v.y,v.z);if(normal)n.fromBufferAttribute(normal,j).applyNormalMatrix(nm);else n.set(0,1,0);norm.push(n.x,n.y,n.z);uv.push(u?u.getX(j):0,u?u.getY(j):0);}mesh.visible=false;
   }
   const geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(pos,3));geom.setAttribute('normal',new T.Float32BufferAttribute(norm,3));geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geom.computeBoundingSphere();
   const merged=new T.Mesh(geom,meshes[0].material);merged.name='Batched static architecture';merged.userData.sourceCount=meshes.length;root.add(merged);batches.push(merged);
  }
  stage.__staticBatches=batches;
 }
 function disposeBatches(stage){for(const mesh of stage?.__staticBatches||[]){mesh.removeFromParent();mesh.geometry.dispose();}if(stage)stage.__staticBatches=null;}
 window.IC_ASSETS={batchStatics,disposeBatches,stats,flush:()=>{for(const e of entries.values())if(!e.refs&&e.model){clearTimeout(e.timer);disposeEntry(e);}},skinClone,prepareAnimationBounds};
})();
