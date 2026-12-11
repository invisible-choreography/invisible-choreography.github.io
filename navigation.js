/* Prototype 14.3 — verified surfaces and allocation-bounded collision queries.
 * Spawn validation raycasts the actual, loaded walking mesh in world space.
 * Runtime support uses rectangles measured from those same mesh transforms;
 * the train uses its actual deck triangles. Static architecture is indexed once
 * in world space; locomotion never raycasts the complete GLB every frame.
 */
(function (global) {
  'use strict';
  class Grid {
    constructor(size=8){this.size=size;this.cells=new Map();this.global=[];this.queryCache=new Map();this.cacheHits=0;}
    insert(value,bounds){
      if(this.queryCache.size)this.queryCache.clear();
      const s=this.size,a=Math.floor(bounds.min.x/s),b=Math.floor(bounds.max.x/s),c=Math.floor(bounds.min.z/s),d=Math.floor(bounds.max.z/s);
      if((b-a+1)*(d-c+1)>400){this.global.push(value);return;}
      for(let x=a;x<=b;x++)for(let z=c;z<=d;z++){const k=x+':'+z;if(!this.cells.has(k))this.cells.set(k,[]);this.cells.get(k).push(value);}
    }
    at(x,z,r=0){
      const s=this.size,minX=Math.floor((x-r)/s),maxX=Math.floor((x+r)/s),minZ=Math.floor((z-r)/s),maxZ=Math.floor((z+r)/s);
      // A value is inserted either globally or once per covered cell. Floor
      // probes usually touch one cell, so their candidates need no Set/copy.
      if(minX===maxX&&minZ===maxZ){const bucket=this.cells.get(minX+':'+minZ);return this.global.length?(bucket?this.global.concat(bucket):this.global):(bucket||this.global);}
      // Static triangles do not change after registration. A body's exact
      // position can move within these same cells without changing the broad
      // phase candidate union. Cache that union, never a spatial clearance
      // approximation; every candidate still gets its exact narrow-phase test.
      const key=minX+':'+maxX+':'+minZ+':'+maxZ,cached=this.queryCache.get(key);
      if(cached){this.cacheHits++;return cached;}
      const result=new Set(this.global);
      for(let a=minX;a<=maxX;a++)for(let b=minZ;b<=maxZ;b++){const bucket=this.cells.get(a+':'+b);if(bucket)for(const v of bucket)result.add(v);}
      const values=[...result];if(this.queryCache.size>=128)this.queryCache.delete(this.queryCache.keys().next().value);this.queryCache.set(key,values);return values;
    }
  }
  const now=()=>typeof performance!=='undefined'?performance.now():Date.now();
  function clipHeight(vertices,count,out,height,above){
    let written=0;
    for(let i=0;i<count;i++){
      const a=i*3,b=(i+1<count?i+1:0)*3,ay=vertices[a+1],by=vertices[b+1],ina=above?ay>=height:ay<=height,inb=above?by>=height:by<=height;
      if(ina){out[written++]=vertices[a];out[written++]=ay;out[written++]=vertices[a+2];}
      if(ina!==inb){const t=(height-ay)/(by-ay);out[written++]=vertices[a]+(vertices[b]-vertices[a])*t;out[written++]=height;out[written++]=vertices[a+2]+(vertices[b+2]-vertices[a+2])*t;}
    }return written/3;
  }
  function polygonDistanceSquared(vertices,count,x,z){
    if(!count)return Infinity;
    let distance=Infinity,positive=false,negative=false,area=0;
    for(let i=0;i<count;i++){
      const a=i*3,b=(i+1<count?i+1:0)*3,ax=vertices[a],az=vertices[a+2],bx=vertices[b],bz=vertices[b+2],dx=bx-ax,dz=bz-az,len=dx*dx+dz*dz;
      const t=len?Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/len)):0;
      distance=Math.min(distance,(x-ax-dx*t)**2+(z-az-dz*t)**2);
      const cross=dx*(z-az)-dz*(x-ax);positive ||= cross>1e-9;negative ||= cross< -1e-9;area+=ax*bz-bx*az;
    }
    return Math.abs(area)>1e-9&&!(positive&&negative)?0:distance;
  }
  function create(T,options={}){
    const stages=new Map(),radius=options.radius||.26,eyeHeight=options.eyeHeight||1.65,maxStep=options.maxStep||.205;
    const down=new T.Vector3(0,-1,0),ray=new T.Raycaster(),normal=new T.Vector3(),normalMatrix=new T.Matrix3();
    // A triangle clipped by the two parallel height planes has at most five
    // vertices. Reuse double-precision storage instead of allocating a polygon
    // and several point arrays for every nearby triangle of every candidate.
    const clipA=new Float64Array(18),clipB=new Float64Array(18);
    function elementOf(object){for(let o=object;o;o=o.parent)if(o.el)return o.el;return null;}
    function register(stage,group,config){
      group.object3D.updateWorldMatrix(true,true);
      const surfaces=[],solids=[],surfaceMeshes=[],surfaceIndex=new Grid(),solidIndex=new Grid(),seen=new Set();
      function addSurface(mesh,box,instanceId=null){
        const region={mesh,instanceId,name:mesh.name||mesh.el?.id||mesh.el?.tagName||'walking surface',minX:box.min.x,maxX:box.max.x,minZ:box.min.z,maxZ:box.max.z,y:box.max.y};
        surfaces.push(region);surfaceIndex.insert(region,box);
      }
      group.object3D.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const el=elementOf(mesh),tagged=mesh.userData.icWalkable||el?.closest?.('.walkable-surface');
        if(!tagged)return;
        surfaceMeshes.push(mesh);
        if(stage===2&&el?.closest?.('[ic-model]'))return; // The GLB deck is raycast; a car-wide box is not a floor.
        seen.add(mesh);
        mesh.geometry.computeBoundingBox();
        if(mesh.isInstancedMesh){
          const m=new T.Matrix4();for(let i=0;i<mesh.count;i++){mesh.getMatrixAt(i,m);m.premultiply(mesh.matrixWorld);addSurface(mesh,mesh.geometry.boundingBox.clone().applyMatrix4(m),i);}
        }else addSurface(mesh,mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      });
      const characterIds=new Set(['maya','sam','jordan','harper','man','sedan','bluecar','suv','champagne','fastback']);
      group.object3D.traverse(mesh=>{
        if(!mesh.isMesh||mesh.isSkinnedMesh||seen.has(mesh)||mesh.isInstancedMesh)return;
        const el=elementOf(mesh),model=el?.closest?.('[ic-model]');
        if(el?.closest?.('.dynamic-interaction,.night-lamp,.night-window')||el?.closest?.('.clickable'))return;
        if(model&&characterIds.has(model.dataset.modelId))return;
        if(model?.getAttribute('visible')===false)return;
        if(!model&&!el?.closest?.('.navigation-solid')&&!['A-BOX','A-CYLINDER'].includes(el?.tagName))return;
        const bounds=new T.Box3().setFromObject(mesh);if(bounds.isEmpty())return;
        const item={mesh,bounds,name:mesh.name||model?.dataset.instanceName||el?.tagName||'architecture'};solids.push(item);solidIndex.insert(item,bounds);
      });
      const data={stage,group,config,surfaces,surfaceMeshes,surfaceIndex,solids,solidIndex,spawn:null,destination:null,checks:0,deckY:null,deckTriangles:[],deckIndex:new Grid(1.25),collisionCache:new Map(),collisionMetrics:{queries:0,cacheHits:0,trianglesTested:0,bakeMs:0}};
      stages.set(stage,data);
      if(stage===2){const d=probe(stage,config.spawn.x,config.spawn.z,config.expectedFloor(config.spawn.x,config.spawn.z));if(d)data.deckY=d.y;collectDeck(data);}
      bakeCollisions(data);
      return {surfaceCount:surfaces.length,walkingMeshes:surfaceMeshes.length,solidMeshes:solids.length,deckY:data.deckY,collisionTriangles:data.collisionTriangles?.count||0,bakeMs:data.collisionMetrics.bakeMs};
    }
    function forTriangles(mesh,visit){
      const geometry=mesh.geometry,p=geometry?.getAttribute?.('position');if(!p)return;
      const index=geometry.index,count=index?index.count:p.count,start=Math.max(0,geometry.drawRange?.start||0),end=Math.min(count,start+(geometry.drawRange?.count??Infinity));
      const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
      for(let i=start;i+2<end;i+=3){
        a.fromBufferAttribute(p,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(p,index?index.getX(i+1):i+1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(p,index?index.getX(i+2):i+2).applyMatrix4(mesh.matrixWorld);visit(a,b,c);
      }
    }
    function collectDeck(data){
      if(!Number.isFinite(data.deckY))return;
      for(const mesh of data.surfaceMeshes)if(mesh.name==='SubwayCar_metal_rough_0')forTriangles(mesh,(a,b,c)=>{
        if(Math.max(Math.abs(a.y-data.deckY),Math.abs(b.y-data.deckY),Math.abs(c.y-data.deckY))>.025)return;
        const abx=b.x-a.x,aby=b.y-a.y,abz=b.z-a.z,acx=c.x-a.x,acy=c.y-a.y,acz=c.z-a.z;
        const nx=aby*acz-abz*acy,ny=abz*acx-abx*acz,nz=abx*acy-aby*acx;
        if(Math.abs(ny)/Math.max(1e-12,Math.hypot(nx,ny,nz))<.72)return;
        const denominator=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);if(Math.abs(denominator)<1e-9)return;
        const item={a:[a.x,a.y,a.z],b:[b.x,b.y,b.z],c:[c.x,c.y,c.z],denominator,minX:Math.min(a.x,b.x,c.x),maxX:Math.max(a.x,b.x,c.x),minZ:Math.min(a.z,b.z,c.z),maxZ:Math.max(a.z,b.z,c.z)};
        data.deckTriangles.push(item);data.deckIndex.insert(item,{min:{x:item.minX,z:item.minZ},max:{x:item.maxX,z:item.maxZ}});
      });
    }
    function bakeCollisions(data){
      const start=now(),heights=data.stage===2?[data.deckY]:data.surfaces.map(r=>r.y).filter(Number.isFinite);
      const low=(heights.length?Math.min(...heights):data.config.expectedFloor(data.config.spawn.x,data.config.spawn.z))+.17;
      const high=(heights.length?Math.max(...heights):0)+3.65;
      const capacity=data.solids.reduce((n,o)=>n+Math.floor((o.mesh.geometry?.index?.count||o.mesh.geometry?.getAttribute?.('position')?.count||0)/3),0);
      const vertices=new Float32Array(capacity*9),bounds=new Float32Array(capacity*6),owners=new Uint32Array(capacity),grid=new Grid(1.25);let count=0;
      for(let owner=0;owner<data.solids.length;owner++){
        const item=data.solids[owner];
        forTriangles(item.mesh,(a,b,c)=>{
          const minY=Math.min(a.y,b.y,c.y),maxY=Math.max(a.y,b.y,c.y);if(maxY<low||minY>high)return;
          const minX=Math.min(a.x,b.x,c.x),maxX=Math.max(a.x,b.x,c.x),minZ=Math.min(a.z,b.z,c.z),maxZ=Math.max(a.z,b.z,c.z);
          const k=count++,v=k*9,q=k*6;vertices.set([a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z],v);bounds.set([minX,maxX,minY,maxY,minZ,maxZ],q);owners[k]=owner;
          grid.insert(k,{min:{x:minX,z:minZ},max:{x:maxX,z:maxZ}});
        });
      }
      data.collisionTriangles={vertices:vertices.slice(0,count*9),bounds:bounds.slice(0,count*6),owners:owners.slice(0,count),grid,count,low,high};data.collisionMetrics.bakeMs=now()-start;
    }
    function floorAt(stage,x,z){
      const data=stages.get(stage);if(!data||!Number.isFinite(x)||!Number.isFinite(z))return null;
      // A supporting floor is wider than the permitted player-centre corridor.
      // Otherwise the +/- body-radius probes would incorrectly reject the aisle.
      if(stage===2){
        const bounds=data.config.supportBounds;
        if(bounds&&(x<bounds.minX||x>bounds.maxX||z<bounds.minZ||z>bounds.maxZ))return null;
        let top=null;
        for(const t of data.deckIndex.at(x,z)){
          if(x<t.minX-1e-5||x>t.maxX+1e-5||z<t.minZ-1e-5||z>t.maxZ+1e-5)continue;
          const u=((t.b[2]-t.c[2])*(x-t.c[0])+(t.c[0]-t.b[0])*(z-t.c[2]))/t.denominator;
          const v=((t.c[2]-t.a[2])*(x-t.c[0])+(t.a[0]-t.c[0])*(z-t.c[2]))/t.denominator;
          if(u>=-1e-5&&v>=-1e-5&&u+v<=1.00001){const y=u*t.a[1]+v*t.b[1]+(1-u-v)*t.c[1];if(top===null||y>top)top=y;}
        }return top;
      }
      let top=null;
      for(const r of data.surfaceIndex.at(x,z))if(x>=r.minX-1e-5&&x<=r.maxX+1e-5&&z>=r.minZ-1e-5&&z<=r.maxZ+1e-5&&(top===null||r.y>top))top=r.y;
      return top;
    }
    function probe(stage,x,z,hint){
      const data=stages.get(stage);if(!data)return null;
      const expected=Number.isFinite(hint)?hint:floorAt(stage,x,z);if(!Number.isFinite(expected))return null;
      ray.set(new T.Vector3(x,expected+.31,z),down);ray.near=0;ray.far=.67;
      const trainDeck=stage===2;
      const objects=trainDeck?data.surfaceMeshes.filter(mesh=>mesh.name==='SubwayCar_metal_rough_0'):[...new Set(data.surfaceIndex.at(x,z).filter(r=>x>=r.minX-1e-4&&x<=r.maxX+1e-4&&z>=r.minZ-1e-4&&z<=r.maxZ+1e-4).map(r=>r.mesh))];
      // The supplied R62A deck has downward triangle winding. Check that
      // measured deck from both sides, at its actual height; accepting any
      // upward triangle would incorrectly choose the undercarriage below it.
      const sides=new Map();
      if(trainDeck)for(const mesh of objects)for(const material of (Array.isArray(mesh.material)?mesh.material:[mesh.material]))if(material&&!sides.has(material)){sides.set(material,material.side);material.side=T.DoubleSide;}
      try{
        for(const hit of ray.intersectObjects(objects,false)){
          if(!hit.face)continue;
          normal.copy(hit.face.normal);normalMatrix.getNormalMatrix(hit.object.matrixWorld);normal.applyNormalMatrix(normalMatrix);
          if((trainDeck?Math.abs(normal.y):normal.y)<.72||Math.abs(hit.point.y-expected)>(trainDeck?.025:.3))continue;
          return {x,z,y:hit.point.y,normalY:normal.y,normalWindingCorrected:trainDeck&&normal.y<0,mesh:hit.object.name||hit.object.el?.id||hit.object.el?.tagName||'loaded walking mesh',instanceId:hit.instanceId??null};
        }
        return null;
      }finally{for(const [material,side] of sides)material.side=side;}
    }
    function solidClearLegacy(data,x,y,z,bodyRadius=radius,headHeight=eyeHeight){
      const margin=.025,r=bodyRadius+margin;
      const near=data.solidIndex.at(x,z,r).filter(o=>o.bounds.min.y<y+headHeight+.12&&o.bounds.max.y>y+.12&&o.bounds.min.x<x+r&&o.bounds.max.x>x-r&&o.bounds.min.z<z+r&&o.bounds.max.z>z-r);
      if(!near.length)return {clear:true};
      const mats=new Map();for(const {mesh} of near)for(const m of (Array.isArray(mesh.material)?mesh.material:[mesh.material]))if(m&&!mats.has(m)){mats.set(m,m.side);m.side=T.DoubleSide;}
      let hit=null;
      try{
        for(const height of [.18,Math.min(.85,headHeight*.6),headHeight]){
          for(let k=0;k<12;k++){
            const a=k*Math.PI/6;ray.set(new T.Vector3(x,y+height,z),new T.Vector3(Math.cos(a),0,Math.sin(a)));ray.near=0;ray.far=r;
            const intersections=ray.intersectObjects(near.map(o=>o.mesh),false);
            if(intersections.length){hit={name:near.find(o=>o.mesh===intersections[0].object)?.name,distance:intersections[0].distance,height};break;}
          }if(hit)break;
        }
        if(!hit){ray.set(new T.Vector3(x,y+.12,z),new T.Vector3(0,1,0));ray.near=0;ray.far=headHeight+.05;const heads=ray.intersectObjects(near.map(o=>o.mesh),false);if(heads.length)hit={name:'overhead geometry',distance:heads[0].distance};}
      }finally{for(const [m,side] of mats)m.side=side;}
      return hit?{clear:false,obstacle:hit}:{clear:true};
    }
    function solidClear(data,x,y,z,bodyRadius=radius,headHeight=eyeHeight){
      const triangles=data.collisionTriangles;if(!triangles||y+.18<triangles.low-.01||y+headHeight+.12>triangles.high)return solidClearLegacy(data,x,y,z,bodyRadius,headHeight);
      data.collisionMetrics.queries++;
      // Exact spatial keys prevent a cached clear point from crossing a wall.
      // Height is conservatively rounded up by at most 5 mm, not written to XR.
      const height=Math.ceil(headHeight*200)/200,key=x.toFixed(5)+':'+y.toFixed(5)+':'+z.toFixed(5)+':'+bodyRadius.toFixed(4)+':'+height.toFixed(3);
      if(data.collisionCache.has(key)){data.collisionMetrics.cacheHits++;return data.collisionCache.get(key);}
      const r=bodyRadius+.015,low=y+.18,high=y+height+.12,rr=r*r;
      const {vertices,bounds,owners}=triangles;let result={clear:true};
      for(const id of triangles.grid.at(x,z,r)){
        const q=id*6;
        if(bounds[q]>x+r||bounds[q+1]<x-r||bounds[q+2]>high||bounds[q+3]<low||bounds[q+4]>z+r||bounds[q+5]<z-r)continue;
        data.collisionMetrics.trianglesTested++;
        const v=id*9;for(let k=0;k<9;k++)clipA[k]=vertices[v+k];
        let count=clipHeight(clipA,3,clipB,low,true);if(!count)continue;count=clipHeight(clipB,count,clipA,high,false);if(!count)continue;
        const distance=polygonDistanceSquared(clipA,count,x,z);
        if(distance<rr-1e-8){result={clear:false,obstacle:{name:data.solids[owners[id]].name,distance:Math.sqrt(distance),method:'indexed-world-triangle-body-clearance'}};break;}
      }
      if(data.collisionCache.size>=4096)data.collisionCache.delete(data.collisionCache.keys().next().value);
      data.collisionCache.set(key,result);return result;
    }
    function evaluate(stage,x,z,{raycast=false,people=true,spawn=false,bodyRadius=radius,supportRadius=bodyRadius,headHeight:heightOverride=null}={},details=true){
      const data=stages.get(stage);if(!data)return details?{valid:false,reason:'navigation-not-ready',stage,x,z}:false;data.checks++;
      if(!data.config.walkable(x,z))return details?{valid:false,reason:'outside-navigation-or-solid-boundary',stage,x,z}:false;
      const floor=floorAt(stage,x,z);if(!Number.isFinite(floor))return details?{valid:false,reason:'no-supporting-surface',stage,x,z}:false;
      const supports=details?[]:null;
      for(let i=0;i<5;i++){
        const sx=x+(i===1?supportRadius:i===2?-supportRadius:0),sz=z+(i===3?supportRadius:i===4?-supportRadius:0);
        const y=i===0?floor:floorAt(stage,sx,sz),sample=raycast?probe(stage,sx,sz,y):null,actualY=raycast?sample?.y:y;
        if(!Number.isFinite(actualY)||Math.abs(actualY-floor)>maxStep+.015)return details?{valid:false,reason:'incomplete-footprint-support',stage,x,z,floor,supports}:false;
        if(details)supports.push(raycast?sample:{x:sx,z:sz,y});
      }
      if(spawn&&data.config.spawnHeightRange&&(floor<data.config.spawnHeightRange[0]||floor>data.config.spawnHeightRange[1]))return details?{valid:false,reason:'wrong-designated-level',stage,x,z,floor}:false;
      const headHeight=Math.max(.3,Number(heightOverride)||Number(data.config.headHeight?.())||eyeHeight),collision=solidClear(data,x,floor,z,bodyRadius,headHeight);
      if(!collision.clear)return details?{valid:false,reason:'architecture-clearance',stage,x,z,floor,collision}:false;
      let personalSpace=Infinity;
      if(people)for(const person of data.config.people()){
        const distance=Math.hypot(x-person.x,z-person.z)-bodyRadius-person.radius;personalSpace=Math.min(personalSpace,distance);
        if(distance<(spawn ? .14 : .005))return details?{valid:false,reason:'commuter-clearance',stage,x,z,floor,person:person.id,personalSpace:distance}:false;
      }
      return details?{valid:true,stage,x,z,floor,eyeY:floor+headHeight,headHeight,heading:data.config.spawn.yaw||0,supports,raycast,personalSpace:Number.isFinite(personalSpace)?personalSpace:null}:true;
    }
    // The same checks serve both APIs. Crowd/movement need the boolean only;
    // spawn validation and diagnostics retain their full inspect() evidence.
    function inspect(stage,x,z,options){return evaluate(stage,x,z,options,true);}
    function test(stage,x,z,options){return evaluate(stage,x,z,options,false);}
    function resolveSpawn(stage,preferred){
      const data=stages.get(stage);if(!data)return {valid:false,reason:'navigation-not-ready'};
      const anchor=preferred||data.config.spawn,candidates=[anchor,...(data.config.safeAlternatives||[])];
      for(let ring=1;ring<=6;ring++)for(let k=0;k<16;k++){const a=k*Math.PI/8;candidates.push({x:anchor.x+Math.cos(a)*ring*.45,z:anchor.z+Math.sin(a)*ring*.45,yaw:anchor.yaw||0});}
      const rejected=[];
      for(const candidate of candidates){
        const check=inspect(stage,candidate.x,candidate.z,{raycast:true,people:true,spawn:true});
        if(check.valid){const result={...check,yaw:candidate.yaw??anchor.yaw??0,anchor:{x:anchor.x,z:anchor.z},recovered:rejected.length>0,rejected};data.spawn=result;return result;}
        rejected.push({x:candidate.x,z:candidate.z,reason:check.reason});
      }
      return {valid:false,reason:'no-verified-safe-spawn',stage,rejected};
    }
    function validateDestination(stage,point){
      const check=inspect(stage,point.x,point.z,{raycast:true,people:false});const data=stages.get(stage);if(data)data.destination=check;return check;
    }
    function checkMovement(stage,from,to){
      const a=floorAt(stage,from.x,from.z),b=floorAt(stage,to.x,to.z);
      if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>maxStep+.015)return false;
      const steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.z-from.z)/.1));
      for(let k=1;k<=steps;k++)if(!test(stage,from.x+(to.x-from.x)*k/steps,from.z+(to.z-from.z)*k/steps,{people:false}))return false;
      return true;
    }
    function nearestWalkable(stage,x,z,{origin=null,maxRadius=.6,people=false}={}){
      const originValid=origin&&test(stage,origin.x,origin.z,{people:false});
      const reachable=p=>!originValid||checkMovement(stage,origin,p);
      const direct=inspect(stage,x,z,{people});if(direct.valid&&reachable({x,z}))return {...direct,recovered:false,distance:0};
      const candidates=[];
      if(origin&&Math.hypot(origin.x-x,origin.z-z)<=maxRadius)candidates.push({x:origin.x,z:origin.z});
      for(let distance=.06;distance<=maxRadius+1e-6;distance+=.06)for(let k=0;k<16;k++){const angle=k*Math.PI/8;candidates.push({x:x+Math.cos(angle)*distance,z:z+Math.sin(angle)*distance});}
      candidates.sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));
      for(const p of candidates){const check=inspect(stage,p.x,p.z,{people});if(check.valid&&reachable(p))return {...check,recovered:true,distance:Math.hypot(p.x-x,p.z-z)};}
      return {valid:false,reason:'no-nearby-walkable-body-anchor',stage,x,z,originalReason:direct.reason};
    }
    return {register,floorAt,probe,inspect,test,resolveSpawn,validateDestination,checkMovement,nearestWalkable,has:stage=>stages.has(stage),clear:stage=>stages.delete(stage),
      diagnostics(stage){const d=stages.get(stage);return d?{ready:true,surfaces:d.surfaces.length,walkingMeshes:d.surfaceMeshes.length,solidMeshes:d.solids.length,deckY:d.deckY,deckTriangles:d.deckTriangles.length,checks:d.checks,collision:{...d.collisionMetrics,triangles:d.collisionTriangles?.count||0,cacheEntries:d.collisionCache.size,broadPhaseCacheEntries:d.collisionTriangles?.grid.queryCache.size||0,broadPhaseCacheHits:d.collisionTriangles?.grid.cacheHits||0},spawn:d.spawn,destination:d.destination}:{ready:false};}};
  }
  global.IC_NAV={create};
})(typeof window!=='undefined'?window:globalThis);
