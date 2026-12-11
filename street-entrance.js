/* Invisible Choreography 14.1 — one specification for the street stairwells.
 * The opening, visible steps, floor queries and collision envelopes share these
 * dimensions. Units are metres; street scenes are 0 (31st St) and 4 (Union Sq).
 * surface() is the actual tread top. smoothSurface() is the optional comfort
 * ramp; its maximum offset above a visible tread is one riser (0.162 m).
 * All rendered floors carry .walkable-surface. Concrete, rails and the basement
 * roof carry .navigation-solid; roof collisions require height-aware testing.
 */
(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.IC_ENTRANCE=api;})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 const EPS=1e-9;
 function freeze(o){if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;}
 function createSpec(stage){
  const centerZ=stage===0?-78:7,centerX=8.2,streetY=.115,landingY=-2.47;
  const steps=16,treadDepth=.52,run=steps*treadDepth,topZ=centerZ+run/2,bottomZ=topZ-run;
  const clearWidth=3.6,clearMinX=centerX-clearWidth/2,clearMaxX=centerX+clearWidth/2,wall=.22;
  const backZ=bottomZ-2.30,thresholdNorth=topZ+.12;
  const voidRect={minX:clearMinX-wall,maxX:clearMaxX+wall,minZ:backZ-wall,maxZ:thresholdNorth};
  const rise=(streetY-landingY)/steps;
  const walls=[
   {x:clearMinX-wall/2,z:(voidRect.minZ+voidRect.maxZ)/2,rx:wall/2,rz:(voidRect.maxZ-voidRect.minZ)/2,kind:'stairwell left retaining wall and railing',minY:landingY-.18,maxY:streetY+1.15},
   {x:clearMaxX+wall/2,z:(voidRect.minZ+voidRect.maxZ)/2,rx:wall/2,rz:(voidRect.maxZ-voidRect.minZ)/2,kind:'stairwell right retaining wall and railing',minY:landingY-.18,maxY:streetY+1.15},
   {x:centerX,z:backZ-wall/2,rx:(voidRect.maxX-voidRect.minX)/2,rz:wall/2,kind:'stairwell closed back wall and railing',minY:landingY-.18,maxY:streetY+1.15}
  ];
  const treadSurfaces=Array.from({length:steps},(_,i)=>({index:i,minX:clearMinX,maxX:clearMaxX,minZ:topZ-(i+1)*treadDepth,maxZ:topZ-i*treadDepth,y:streetY-(i+1)*rise}));
  return freeze({stage,centerX,centerZ,streetY,landingY,steps,treadDepth,run,rise,clearWidth,clearMinX,clearMaxX,wall,topZ,bottomZ,backZ,thresholdNorth,voidRect,walls,treadSurfaces,
   roof:{minX:voidRect.minX,maxX:voidRect.maxX,minZ:voidRect.minZ,maxZ:bottomZ+.45,undersideY:.015,topY:streetY},
   landing:{minX:clearMinX,maxX:clearMaxX,minZ:backZ,maxZ:bottomZ,y:landingY},
   portal:{x:centerX,y:landingY,z:bottomZ-1.05},
   exitSpawn:stage===4?{x:5.0,y:streetY,z:12.5,yaw:0}:null,
   exitFallbacks:stage===4?[{x:5.0,y:streetY,z:14.5,yaw:0},{x:5.1,y:streetY,z:16,yaw:0},{x:10.9,y:streetY,z:13.3,yaw:0}]:[],
   bypassRoute:stage===4?[[5.0,12.5],[5.0,0.0],[8.2,-4.5]]:[],
   minimumBasementHeadroom:.015-(landingY+.45/run*(streetY-landingY)),
   maximumComfortRampOffset:rise,
   note:'The Union Square arrival is already outside the top of the stairs on the street-side bypass. Do not spawn in the basement landing.'});
 }
 const SPECS={0:createSpec(0),4:createSpec(4)};
 const spec=stage=>SPECS[stage]||null;
 const voidRect=stage=>spec(stage)?.voidRect||null;
 const obstacles=stage=>spec(stage)?.walls||[];
 function insideFloor(s,x,z){return !!s&&x>=s.clearMinX-EPS&&x<=s.clearMaxX+EPS&&z>=s.backZ-EPS&&z<=s.thresholdNorth+EPS;}
 function surface(stage,x,z){
  const s=spec(stage);if(!insideFloor(s,x,z))return null;
  if(z>=s.topZ)return s.streetY;
  if(z<=s.bottomZ)return s.landingY;
  // At a shared riser edge a downward ground ray meets the higher tread first.
  const i=Math.max(0,Math.min(s.steps-1,Math.ceil((s.topZ-z)/s.treadDepth-EPS)-1));
  return s.treadSurfaces[i].y;
 }
 function smoothSurface(stage,x,z){
  const s=spec(stage);if(!insideFloor(s,x,z))return null;
  const t=Math.max(0,Math.min(1,(s.topZ-z)/s.run));
  return s.streetY+(s.landingY-s.streetY)*t;
 }
 function overlapsRect(x,z,r,o){return x>o.x-o.rx-r+EPS&&x<o.x+o.rx+r-EPS&&z>o.z-o.rz-r+EPS&&z<o.z+o.rz+r-EPS;}
 function allows(stage,x,z,r=.26){
  if(!Number.isFinite(x)||!Number.isFinite(z))return false;
  return !obstacles(stage).some(o=>overlapsRect(x,z,r,o));
 }
 function segmentHitsRect(a,b,r,o){
  const p=[a.x,a.z],d=[b.x-a.x,b.z-a.z],lo=[o.x-o.rx-r,o.z-o.rz-r],hi=[o.x+o.rx+r,o.z+o.rz+r];let enter=0,leave=1;
  for(let k=0;k<2;k++){
   if(Math.abs(d[k])<EPS){if(p[k]<lo[k]||p[k]>hi[k])return false;}
   else{let x=(lo[k]-p[k])/d[k],y=(hi[k]-p[k])/d[k];if(x>y)[x,y]=[y,x];enter=Math.max(enter,x);leave=Math.min(leave,y);if(enter>leave)return false;}
  }return enter<=1&&leave>=0;
 }
 function canMove(stage,from,to,r=.26){return allows(stage,to.x,to.z,r)&&!obstacles(stage).some(o=>segmentHitsRect(from,to,r,o));}
 function containsVoid(stage,x,z){const q=voidRect(stage);return !!q&&x>q.minX&&x<q.maxX&&z>q.minZ&&z<q.maxZ;}
 function build(parent,stage,h){
  const s=spec(stage);if(!s)return null;
  const group=h.make('a-entity',{'className':'street-entrance','data-entrance-stage':stage},parent);
  const parts={floors:[],solids:[],decorations:[]};
  function mark(el,type,role){
   el.classList?.add(type==='floor'?'walkable-surface':'navigation-solid');
   if(el.dataset){el.dataset.entrancePart=role;el.dataset.entranceStage=String(stage);}
   if(el.object3D){el.object3D.userData.entrancePart=role;el.object3D.userData[type==='floor'?'walkableSurface':'navigationSolid']=true;}
   parts[type==='floor'?'floors':'solids'].push(el);return el;
  }
  function floorBox(x,z,w,d,top,base,role,texture='subway_tile.jpg'){
   return mark(h.texBox(group,x,(top+base)/2,z,w,top-base,d,texture,'3 2'),'floor',role);
  }
  function solidBox(x,y,z,w,height,d,color,role,extra){return mark(h.box(group,x,y,z,w,height,d,color,extra),'solid',role);}
  // Solid blocks, not suspended slabs: every riser connects down into the base.
  for(const t of s.treadSurfaces){
   const z=(t.minZ+t.maxZ)/2;
   mark(h.box(group,s.centerX,(t.y+s.landingY-.16)/2,z,s.clearWidth,t.y-s.landingY+.16,s.treadDepth,'#9d9e95'),'floor','tread-'+t.index);
   parts.decorations.push(h.box(group,s.centerX,t.y+.0015,t.maxZ-.020,s.clearWidth-.12,.003,.035,'#d5cf9d'));
  }
  floorBox(s.centerX,(s.backZ+s.bottomZ)/2,s.clearWidth,s.bottomZ-s.backZ,s.landingY,s.landingY-.16,'basement landing');
  floorBox(s.centerX,(s.topZ+s.thresholdNorth)/2,s.clearWidth,s.thresholdNorth-s.topZ,s.streetY,s.landingY-.16,'top threshold','sidewalk.jpg');
  const wallBase=s.landingY-.18,wallTop=s.streetY+.025;
  for(const o of s.walls){
   mark(h.texBox(group,o.x,(wallBase+wallTop)/2,o.z,o.rx*2,wallTop-wallBase,o.rz*2,'subway_tile.jpg','2 5'),'solid',o.kind);
  }
  // Roof overlaps the four basement edges. Its upper face is flush with the
  // sidewalk; it is not offered as a walkable surface across the railing.
  const roof=s.roof;
  solidBox((roof.minX+roof.maxX)/2,(roof.topY+roof.undersideY)/2,(roof.minZ+roof.maxZ)/2,roof.maxX-roof.minX,roof.topY-roof.undersideY,roof.maxZ-roof.minZ,'#818a84','basement roof');
  // Closed side/back guardrails, with a genuinely open mouth at the top.
  const railLow=s.streetY+.38,railHigh=s.streetY+1.08;
  for(const side of [s.walls[0],s.walls[1]]){
   for(const y of [railLow,railHigh])solidBox(side.x,y,side.z,.065,.075,side.rz*2,'#315f52','side railing');
   const segments=Math.ceil(side.rz*2/1.3);
   for(let i=0;i<=segments;i++){
    const z=s.voidRect.minZ+i*(side.rz*2)/segments;
    mark(h.cylinder(group,side.x,s.streetY+.56,z,.035,1.12,'#315f52'),'solid','railing post');
   }
  }
  for(const y of [railLow,railHigh])solidBox(s.centerX,y,s.walls[2].z,s.clearWidth+s.wall,.075,.065,'#315f52','back railing');
  // Globe posts and a small sign stay beside the open entry lane.
  for(const x of [s.walls[0].x,s.walls[1].x]){
   mark(h.cylinder(group,x,s.streetY+1.02,s.topZ+.045,.070,2.04,'#315f52'),'solid','entrance globe post');
   parts.decorations.push(h.sphere(group,x,s.streetY+2.12,s.topZ+.045,.15,'#dbe4d0'));
  }
  const signX=s.walls[1].x-.20,signZ=s.topZ+.12;
  solidBox(signX,s.streetY+2.52,signZ,2.62,.52,.075,'#10292c','entrance sign');
  const name=stage===0?'33 ST / DOWNTOWN 6':'14 ST / UNION SQUARE';
  h.label(group,name,signX,s.streetY+2.54,signZ+.042,2.5,'#f0f4e9','center',2.35);
  // Warm, local light illuminates the landing without filling the street view.
  solidBox(s.centerX,roof.undersideY-.025,s.bottomZ-.85,1.5,.035,.20,'#f0e8cf','ceiling light',{material:'color:#f0e8cf;emissive:#f0e8cf;emissiveIntensity:.6'});
  h.make('a-entity',{position:`${s.centerX} ${roof.undersideY-.15} ${s.bottomZ-1.05}`,light:'type:point;color:#fff1d4;intensity:.65;distance:5;decay:2;castShadow:false'},group);
  if(h.addObstruction)for(const o of s.walls)h.addObstruction(stage,o.x,o.z,o.rx,o.rz,o.kind);
  group.__entrance={spec:s,parts};return group;
 }
 return Object.freeze({spec,voidRect,obstacles,surface,smoothSurface,allows,canMove,containsVoid,build,bypassRoute:stage=>spec(stage)?.bypassRoute||[]});
});
