/* Invisible Choreography 14.3 — deterministic, swept-disc crowd movement.
 * Coordinates and speeds are metres and metres/second. No DOM, camera writes,
 * render loop, random teleportation, or per-frame position separation forces.
 * The caller supplies every nearby person (including stationary/background ones).
 * Bodies: {id,x,z,radius,desiredX,desiredZ,personalSpace,priority,fixed}.
 * desiredX/Z are preferred velocities. step() commits safe x/z and actual vx/vz.
 * Call placeBodies ONCE before revealing newly spawned people. It diagnoses
 * invalid spawn layouts; step never silently teleports a stalled character.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IC_CROWD = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const EPS = 1e-8, MAX_STEP = 1 / 60, TAU = Math.PI * 2;
  const finite = v => Number.isFinite(v) ? v : 0;
  const radius = b => Number.isFinite(b.radius) ? Math.max(.05, b.radius) : .4;
  const distance = (a, b) => Math.hypot(a.x-b.x, a.z-b.z);
  // Direction choices do not change between people or simulation substeps.
  // Keep the exact order/angles while avoiding repeated trigonometry and arrays.
  const choice=(angle,ratio,recovery=false)=>Object.freeze({angle,ratio,co:Math.cos(angle),si:Math.sin(angle),recovery});
  const preferred=[0,-.27,.27,-.55,.55,-.92,.92,-1.35,1.35].flatMap(angle=>[choice(angle,1),choice(angle,.55)]);
  const stopped=choice(0,0),normalChoices=Object.freeze([...preferred,stopped]);
  const recoveryChoices=Object.freeze([...preferred,...[-Math.PI/2,Math.PI/2,-1.95,1.95,Math.PI].map(angle=>choice(angle,.45,true)),stopped]);

  function sweptDistance(a, endA, b, endB) {
    const rx=a.x-b.x, rz=a.z-b.z;
    const vx=(endA.x-a.x)-(endB.x-b.x), vz=(endA.z-a.z)-(endB.z-b.z);
    const vv=vx*vx+vz*vz;
    const t=vv>EPS ? Math.max(0,Math.min(1,-(rx*vx+rz*vz)/vv)) : 0;
    return Math.hypot(rx+vx*t,rz+vz*t);
  }
  function sweptClear(a, endA, b, endB, gap=0) {
    return sweptDistance(a,endA,b,endB)+EPS >= radius(a)+radius(b)+gap;
  }
  function separatingMove(a,endA,b,endB,gap=0) {
    if(sweptClear(a,endA,b,endB,gap))return true;
    // Room-scale head movement can begin inside an NPC reservation. Do not
    // freeze that person there: permit only movement which monotonically
    // increases separation. This never moves the participant or ignores walls.
    const rx=a.x-b.x,rz=a.z-b.z,dx=(endA.x-a.x)-(endB.x-b.x),dz=(endA.z-a.z)-(endB.z-b.z);
    if(Math.hypot(rx,rz)>=radius(a)+radius(b)+gap-EPS)return false;
    return rx*dx+rz*dz>=-EPS&&Math.hypot(rx+dx,rz+dz)>Math.hypot(rx,rz)+EPS;
  }
  function spatialIndex(points,cellSize=2.5) {
    const cells=new Map();
    for(let i=0;i<points.length;i++){
      const p=points[i],key=Math.floor(p.x/cellSize)+','+Math.floor(p.z/cellSize);
      if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);
    }
    return (x,z,r)=>{
      const found=[],rr=r*r;
      for(let ix=Math.floor((x-r)/cellSize);ix<=Math.floor((x+r)/cellSize);ix++)for(let iz=Math.floor((z-r)/cellSize);iz<=Math.floor((z+r)/cellSize);iz++){
        const bucket=cells.get(ix+','+iz);if(!bucket)continue;
        for(const i of bucket){const p=points[i];if((p.x-x)**2+(p.z-z)**2<=rr)found.push(i);}
      }
      return found;
    };
  }
  function segmentHitsBox(a,b,o,r) {
    // Inflate solid rectangles by a disc radius. Conservative at corners.
    const mins=[o.x-o.rx-r,o.z-o.rz-r], maxs=[o.x+o.rx+r,o.z+o.rz+r];
    const p=[a.x,a.z],v=[b.x-a.x,b.z-a.z];let lo=0,hi=1;
    for(let j=0;j<2;j++) {
      if(Math.abs(v[j])<EPS){if(p[j]<mins[j]||p[j]>maxs[j])return false;}
      else {let t0=(mins[j]-p[j])/v[j],t1=(maxs[j]-p[j])/v[j];if(t0>t1)[t0,t1]=[t1,t0];lo=Math.max(lo,t0);hi=Math.min(hi,t1);if(lo>hi)return false;}
    }
    return lo<=1&&hi>=0;
  }
  function validMove(body,a,b,options) {
    if(!Number.isFinite(b.x)||!Number.isFinite(b.z))return false;
    // Rectangles are cheap rejection tests before mesh-backed navigation.
    for(const o of options.obstacles||[])if(segmentHitsBox(a,b,o,radius(body)))return false;
    const valid=options.valid;
    if(valid){
      if(!valid(body,b.x,b.z))return false;
      // A zero-displacement placement/wait has the same endpoint and midpoint.
      // All moving candidates still validate both, including very small steps.
      if((a.x!==b.x||a.z!==b.z)&&!valid(body,(a.x+b.x)/2,(a.z+b.z)/2))return false;
    }
    return true;
  }
  function pointClear(body,p,placed,options) {
    if(!validMove(body,p,p,options))return false;
    const gap=options.margin===undefined?.015:options.margin;
    for(const other of placed)if(Math.hypot(p.x-other.x,p.z-other.z)<radius(body)+radius(other)+gap-EPS)return false;
    if(options.player&&Math.hypot(p.x-options.player.x,p.z-options.player.z)<radius(body)+radius(options.player)+gap-EPS)return false;
    return true;
  }
  function place(bodies,existingBodies,options) {
    // Existing reservations are read-only. This also permits callers to freeze
    // them, and prevents quality changes from nudging active people or zeroing
    // their velocities while new background actors are added.
    const placed=existingBodies.slice(),moved=[],failed=[];
    const order=bodies.slice().sort((a,b)=>Number(!!b.fixed)-Number(!!a.fixed));
    for(const body of order) {
      body.x=finite(body.x);body.z=finite(body.z);body.vx=body.vz=0;
      const origin={x:body.x,z:body.z};let chosen=null;
      if(pointClear(body,origin,placed,options))chosen=origin;
      else {
        // Deterministic nearest rings: initialization only, before models appear.
        const max=options.maxPlacementDistance||3;
        for(let r=.06;r<=max&&!chosen;r+=.06) {
          const count=Math.max(12,Math.ceil(TAU*r/.06));
          for(let j=0;j<count;j++) {
            const angle=j*TAU/count,p={x:origin.x+Math.cos(angle)*r,z:origin.z+Math.sin(angle)*r};
            if(pointClear(body,p,placed,options)){chosen=p;break;}
          }
        }
      }
      body.placementFailed=!chosen;
      if(chosen){body.x=chosen.x;body.z=chosen.z;if(distance(origin,chosen)>EPS)moved.push(body.id);placed.push(body);}
      else failed.push(body.id);
    }
    return {moved,failed,ok:failed.length===0};
  }
  function placeBodies(bodies,options={}) {return place(bodies,[],options);}
  function placeAdditional(newBodies,existingBodies,options={}) {
    if(newBodies.some(b=>existingBodies.includes(b)))throw new TypeError('New and existing bodies must be disjoint.');
    return place(newBodies,existingBodies,options);
  }
  function diagnostics(bodies,margin=0) {
    const overlaps=[];let minClearance=Infinity,maxPenetration=0;
    for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++) {
      const clearance=distance(bodies[i],bodies[j])-radius(bodies[i])-radius(bodies[j])-margin;
      minClearance=Math.min(minClearance,clearance);
      if(clearance< -1e-6){overlaps.push([bodies[i].id,bodies[j].id]);maxPenetration=Math.max(maxPenetration,-clearance);}
    }
    return {overlaps,minClearance,maxPenetration};
  }
  function step(bodies,delta,options={}) {
    // Failed placements are explicitly reported by placeBodies. They must not
    // reserve invalid points and cascade into invisible barriers for everyone.
    const invalidBodies=bodies.filter(b=>b.placementFailed).map(b=>b.id);
    if(invalidBodies.length)bodies=bodies.filter(b=>!b.placementFailed);
    // A long suspended-browser frame does not fast-forward pedestrians through one another.
    const dt=Math.max(0,Math.min(finite(delta),.2));
    if(!dt)return {steps:0,collisionsPrevented:0,yielded:0,invalidBodies,...diagnostics(bodies)};
    const n=Math.max(1,Math.ceil(dt/MAX_STEP)),h=dt/n;
    const margin=options.margin===undefined?.015:Math.max(0,options.margin);
    // Start negotiating before opposing streams pack into an immovable cluster.
    // A 0.75 s horizon was collision-safe but deadlocked dense four-way flows.
    const horizon=options.horizon===undefined?1.6:Math.max(0,options.horizon);
    let collisionsPrevented=0,neighborChecks=0,navigationCandidates=0;
    const maxRadius=Math.max(.05,...bodies.map(radius));
    const maxSpeed=Math.max(0,...bodies.map(b=>b.fixed?0:Math.min(3,Math.max(Math.hypot(finite(b.desiredX),finite(b.desiredZ)),Math.hypot(finite(b.vx),finite(b.vz))))));
    const initial=bodies.map(b=>({x:b.x,z:b.z}));
    for(const b of bodies){b.yieldedToPlayer=false;b.waiting=false;b._avoidance=0;b._sideHold=Math.max(0,(b._sideHold||0)-dt);}
    for(let sub=0;sub<n;sub++) {
      const old=bodies.map(b=>({x:b.x,z:b.z,radius:radius(b)}));
      const ends=old.map(b=>({x:b.x,z:b.z}));
      const nearby=spatialIndex(old);
      // Priority affects who reserves a crossing first, never collision strength.
      const precedence=b=>(b.priority||0)+Math.min(1.25,(b.blockedTime||0)*.12);
      const order=bodies.map((b,i)=>i).sort((i,j)=>precedence(bodies[j])-precedence(bodies[i])||String(bodies[i].id).localeCompare(String(bodies[j].id)));
      const committed=new Set();
      let player0=null,player1=null;
      if(options.player) {
        const p=options.player,px=Number.isFinite(p.prevX)?p.prevX:p.x,pz=Number.isFinite(p.prevZ)?p.prevZ:p.z;
        player0={x:px+(p.x-px)*sub/n,z:pz+(p.z-pz)*sub/n,radius:radius(p)};
        player1={x:px+(p.x-px)*(sub+1)/n,z:pz+(p.z-pz)*(sub+1)/n};
      }
      for(const i of order) {
        const b=bodies[i],start=old[i],desired={x:finite(b.desiredX),z:finite(b.desiredZ)};
        const playerOverlap=player0&&distance(start,player0)<radius(b)+radius(player0)+margin-EPS;
        let speed=Math.min(3,Math.hypot(desired.x,desired.z));
        if(b.fixed||speed<.001&&!playerOverlap){committed.add(i);continue;}
        if(playerOverlap){
          desired.x=start.x-player0.x;desired.z=start.z-player0.z;
          if(Math.hypot(desired.x,desired.z)<.001){desired.x=1;desired.z=0;}
          speed=Math.max(.35,speed);
        }
        const len=Math.hypot(desired.x,desired.z)||1,ux=desired.x/len,uz=desired.z/len;
        // Candidate max speed and prediction horizon bound all relevant pairs.
        // Widely separated city blocks no longer pay all-pairs candidate cost.
        const neighbors=nearby(start.x,start.z,(speed+Math.max(.35,maxSpeed))*Math.max(h,horizon)+radius(b)+maxRadius+1.6).filter(j=>j!==i);
        // A consistent own-right preference avoids alternating left/right deadlock.
        // After waiting, bounded sideways/retreat choices use the same swept
        // and mesh checks. No new choices or collision exceptions are introduced.
        const choices=(b.blockedTime||0)>.6?recoveryChoices:normalChoices;
        let best=null,bestScore=Infinity,playerCaused=false;
        for(const velocity of choices) {
          const vx=velocity.ratio?(ux*velocity.co-uz*velocity.si)*speed*velocity.ratio:0,vz=velocity.ratio?(ux*velocity.si+uz*velocity.co)*speed*velocity.ratio:0;
          const end={x:start.x+vx*h,z:start.z+vz*h};
          let safe=true,predict=0;
          for(const j of neighbors) {
            neighborChecks++;
            const o=bodies[j];
            if(!sweptClear(start,end,old[j],ends[j],margin)){safe=false;break;}
            // Look ahead using current motion. Hard safety still uses the actual
            // current-frame reservations, including unprocessed stationary bodies.
            const ovx=o.fixed?0:committed.has(j)?(ends[j].x-old[j].x)/h:finite(o.vx);
            const ovz=o.fixed?0:committed.has(j)?(ends[j].z-old[j].z)/h:finite(o.vz);
            const futureA={x:start.x+vx*horizon,z:start.z+vz*horizon};
            const futureB={x:old[j].x+ovx*horizon,z:old[j].z+ovz*horizon};
            const d=sweptDistance(start,futureA,old[j],futureB);
            const comfort=Math.max(radius(b)+radius(o)+.08,Math.min(1.6,b.personalSpace||.95));
            if(d<comfort)predict+=Math.pow((comfort-d)/comfort,2)*2.1;
          }
          if(!safe){collisionsPrevented++;continue;}
          if(player0) {
            if(!(playerOverlap?separatingMove(start,end,player0,player1,margin):sweptClear(start,end,player0,player1,margin))){
              if(velocity.ratio===1&&velocity.angle===0)playerCaused=true;
              collisionsPrevented++;continue;
            }
            const pv={x:(player1.x-player0.x)/h,z:(player1.z-player0.z)/h};
            const d=sweptDistance(start,{x:start.x+vx*horizon,z:start.z+vz*horizon},player0,{x:player0.x+pv.x*horizon,z:player0.z+pv.z*horizon});
            const comfort=Math.max(radius(b)+radius(player0)+.1,options.playerSpace||b.personalSpace||1.15);
            if(d<comfort){predict+=Math.pow((comfort-d)/comfort,2)*3.4;if(velocity.ratio===1&&velocity.angle===0)playerCaused=true;}
          }
          const dirLoss=velocity.ratio ? 1-velocity.co : .35;
          const change=Math.hypot(vx-finite(b.vx),vz-finite(b.vz))/Math.max(.2,speed);
          const sideSwitch=b._sideHold>0&&velocity.ratio>0&&Math.abs(velocity.angle)>.2&&Math.sign(velocity.angle)!==b._passingSide?.08:0;
          const recoveryCredit=velocity.recovery?Math.min(.7,(b.blockedTime||0)*.08):0;
          const escapeCredit=playerOverlap?Math.max(0,distance(end,player1)-distance(start,player0))/h*3:0;
          const score=dirLoss*.7+(1-velocity.ratio)*.55+predict+change*.035+(velocity.angle>0?.006:0)+sideSwitch-recoveryCredit-escapeCredit;
          // Mesh-backed floor/solid inspection is considerably more expensive
          // than candidate scoring. A candidate which cannot beat the best
          // valid velocity never needs that query. Ranking and safety are
          // identical to checking all candidates first.
          if(score<bestScore){
            navigationCandidates++;
            if(!validMove(b,start,end,options))continue;
            bestScore=score;best={end,velocity:{x:vx,z:vz,angle:velocity.angle,ratio:velocity.ratio}};
          }
        }
        if(best){ends[i]=best.end;b.vx=best.velocity.x;b.vz=best.velocity.z;
          const modified=best.velocity.ratio<.9||Math.abs(best.velocity.angle)>.2;
          b.yieldedToPlayer=b.yieldedToPlayer||(playerCaused&&modified);
          b._avoidance=Math.max(b._avoidance,modified?1:0);
          if(Math.abs(best.velocity.angle)>.2&&best.velocity.ratio>0){b._passingSide=Math.sign(best.velocity.angle);b._sideHold=1.1;}
        }else{b.vx=b.vz=0;}
        committed.add(i);
      }
      for(let i=0;i<bodies.length;i++){bodies[i].x=ends[i].x;bodies[i].z=ends[i].z;}
    }
    for(let i=0;i<bodies.length;i++) {
      const b=bodies[i];b.vx=(b.x-initial[i].x)/dt;b.vz=(b.z-initial[i].z)/dt;
      b.waiting=Math.hypot(b.desiredX||0,b.desiredZ||0)>.05&&Math.hypot(b.vx,b.vz)<.05;
      const preferred=Math.hypot(b.desiredX||0,b.desiredZ||0),forward=preferred>.001?(b.vx*(b.desiredX||0)+b.vz*(b.desiredZ||0))/preferred:0;
      b.blockedTime=preferred>.05&&forward<preferred*.12?(b.blockedTime||0)+dt:Math.max(0,(b.blockedTime||0)-dt*2);
    }
    return {steps:n,collisionsPrevented,neighborChecks,navigationCandidates,invalidBodies,yielded:bodies.filter(b=>b.yieldedToPlayer).length,...diagnostics(bodies)};
  }
  return Object.freeze({step,placeBodies,placeAdditional,diagnostics,sweptClear,sweptDistance,separatingMove,segmentHitsBox});
});
