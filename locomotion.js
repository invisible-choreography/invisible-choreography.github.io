/* Prototype 14.4 — one locomotion body, independent of the tracked head.
 * Collision clips requested movement; it never applies a spring, pushes the
 * camera out of a wall, or rewrites WebXR tracking. All distances are metres.
 */
(function(global){
 'use strict';
 const finite=(n,f=0)=>Number.isFinite(n)?n:f;
 const length=v=>Math.hypot(v.x,v.z);
 function chooseMove(from,delta,canMove){
  const requested=length(delta);
  if(requested<1e-7)return {x:from.x,z:from.z,blocked:false};
  const end={x:from.x+delta.x,z:from.z+delta.z};
  if(canMove(from,end))return {...end,blocked:false};
  // Rank real progress along the intended direction. A zero X component can
  // never win over a useful Z slide (the previous X-first fallback did this).
  const candidates=[{x:end.x,z:from.z},{x:from.x,z:end.z}]
   .map(p=>({p,progress:((p.x-from.x)*delta.x+(p.z-from.z)*delta.z)/requested}))
   .filter(c=>c.progress>1e-6).sort((a,b)=>b.progress-a.progress);
  for(const candidate of candidates)if(canMove(from,candidate.p))return {...candidate.p,blocked:true};
  // Stop at the actual boundary, without pushing back on subsequent frames.
  let low=0,high=1;
  for(let i=0;i<7;i++){const t=(low+high)/2,p={x:from.x+delta.x*t,z:from.z+delta.z*t};if(canMove(from,p))low=t;else high=t;}
  return low*requested>.0002?{x:from.x+delta.x*low,z:from.z+delta.z*low,blocked:true}:{x:from.x,z:from.z,blocked:true};
 }
 function create({canMove,floorAt,acceleration=4.5,deceleration=8,maxDelta=.1,maxPhysicalStep=.65}={}){
  let body={x:0,z:0,floor:0},velocity={x:0,z:0},ready=false,detachedDirection=null;
  const stats={frames:0,blockedFrames:0,requestedDistance:0,acceptedDistance:0,physicalAdoptions:0,detachedHead:false,headOffset:0,clampedFrames:0};
  function reset(point){body={x:finite(point.x),z:finite(point.z),floor:finite(point.floor??point.floorY)};velocity={x:0,z:0};ready=true;detachedDirection=null;stats.detachedHead=false;stats.headOffset=0;return snapshot();}
  function synchronizeHead(point){
   if(!ready)return;
   const offset={x:point.x-body.x,z:point.z-body.z},distance=length(offset);stats.headOffset=distance;
   if(distance<.008){stats.detachedHead=false;detachedDirection=null;return;}
   // A rejected physical lean stays a lean until the participant returns toward
   // the body. Passing a wider doorway must not silently adopt that old offset
   // and then trap the capsule against the next seat. Only the body is latched;
   // native head tracking and virtual forward travel continue unchanged.
   if(detachedDirection&&distance>.10&&offset.x*detachedDirection.x+offset.z*detachedDirection.z>0){stats.detachedHead=true;return;}
   // The body follows real walking only across verified surfaces. Leaning past
   // an aisle's body clearance leaves the body at its last valid foot position;
   // the real head remains free and forward joystick movement stays available.
   if(distance<=maxPhysicalStep&&canMove(body,point)){
    body.x=point.x;body.z=point.z;const y=floorAt(body.x,body.z);if(Number.isFinite(y))body.floor=y;
    stats.physicalAdoptions++;stats.detachedHead=false;stats.headOffset=0;detachedDirection=null;
   }else{stats.detachedHead=true;detachedDirection=offset;}
  }
  function step(desired,deltaSeconds){
   if(!ready)return snapshot();
   const raw=Math.max(0,finite(deltaSeconds)),dt=Math.min(raw,maxDelta);if(raw>maxDelta)stats.clampedFrames++;
   if(!dt)return snapshot();stats.frames++;
   const target={x:finite(desired.x),z:finite(desired.z)},change={x:target.x-velocity.x,z:target.z-velocity.z};
   const old={...velocity},difference=length(change),stopping=length(target)<length(velocity),rate=stopping?deceleration:acceleration;
   const accelerationTime=difference&&rate>0?Math.min(dt,difference/rate):0;
   const ratio=difference?rate*accelerationTime/difference:0;
   velocity.x+=change.x*ratio;velocity.z+=change.z*ratio;
   // Integrate only until the target velocity is reached, then hold it for the
   // remainder of this frame. Averaging start/end velocity across the whole
   // frame under-travels when acceleration finishes partway through a slow
   // frame, making starts and stops depend on the rendering refresh rate.
   const accelerationArea=difference?rate*accelerationTime*(dt-accelerationTime*.5)/difference:0;
   const request={x:old.x*dt+change.x*accelerationArea,z:old.z*dt+change.z*accelerationArea},distance=length(request);
   stats.requestedDistance+=distance;
   const before={x:body.x,z:body.z},count=Math.max(1,Math.ceil(distance/.045));let blocked=false;
   for(let k=0;k<count;k++){
    const move=chooseMove(body,{x:request.x/count,z:request.z/count},canMove);
    body.x=move.x;body.z=move.z;blocked=blocked||move.blocked;
   }
   const moved={x:body.x-before.x,z:body.z-before.z};stats.acceptedDistance+=length(moved);
   if(blocked){stats.blockedFrames++;if(Math.abs(moved.x)<Math.abs(request.x)*.85)velocity.x=0;if(Math.abs(moved.z)<Math.abs(request.z)*.85)velocity.z=0;}
   const floor=floorAt(body.x,body.z);if(Number.isFinite(floor))body.floor=floor;
   return {...snapshot(),dx:moved.x,dz:moved.z,blocked,dt};
  }
  function stop(){velocity.x=velocity.z=0;}
  function snapshot(){return {ready,body:{...body},velocity:{...velocity},stats:{...stats}};}
  return {reset,synchronizeHead,step,stop,snapshot};
 }
 function approachFloor(current,target,dt){
  if(!Number.isFinite(target))return current;
  const difference=target-current;if(Math.abs(difference)<.0005)return target;
  const step=difference*(1-Math.exp(-14*Math.max(0,Math.min(.1,finite(dt))))),limit=.95*Math.max(0,Math.min(.1,finite(dt)));
  return current+Math.max(-limit,Math.min(limit,step));
 }
 const api={create,chooseMove,approachFloor};global.IC_LOCOMOTION=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
