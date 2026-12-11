/* Invisible Choreography 14.4 — one WebXR input path and one reusable modal panel.
 * No camera poses, projection matrices, render loops or XR sessions are replaced here.
 * xr-standard thumbsticks: WebXR Gamepads Module §3.3.
 * Face buttons: published Meta Quest Touch Plus / Oculus Touch registry layouts.
 * Trigger selection is handled ONLY by XRSession select events, never gamepad polling.
 */
(function (global) {
  'use strict';
  const TOUCH_PROFILES = new Set(['meta-quest-touch-plus', 'meta-quest-touch-plus-v2',
    'meta-quest-touch-pro', 'oculus-touch-v3', 'oculus-touch-v2', 'oculus-touch']);
  const DEADZONE = 0.18, SNAP_ANGLE = Math.PI / 6;
  function mappingFor(source) {
    if (!source?.gamepad || source.gamepad.mapping !== 'xr-standard') return null;
    const touch = (source.profiles || []).some(id => TOUCH_PROFILES.has(id));
    return { x: 2, y: 3, primary: touch ? 4 : null, secondary: touch ? 5 : null, touch };
  }
  function stick(x, y) {
    x = Number.isFinite(x) ? x : 0; y = Number.isFinite(y) ? y : 0;
    const mag = Math.hypot(x, y);
    if (mag <= DEADZONE) return { x: 0, y: 0 };
    const k = Math.min(1, (mag - DEADZONE) / (1 - DEADZONE)) / mag;
    return { x: x * k, y: -y * k };
  }
  function horizontalYaw(quaternion, fallback = 0) {
    const [x,y,z,w] = quaternion, n = Math.hypot(x,y,z,w);
    if (!Number.isFinite(n) || n < 1e-8) throw new TypeError('A finite, nonzero viewer quaternion is required.');
    const qx=x/n,qy=y/n,qz=z/n,qw=w/n;
    const fx=-2*(qx*qz+qw*qy),fz=-(1-2*(qx*qx+qy*qy));
    // Near-vertical gaze has no reliable horizontal heading. Keep the last
    // native yaw rather than magnifying tiny tracking changes into a turn.
    return Math.hypot(fx,fz)>.1 ? Math.atan2(-fx,-fz) : fallback;
  }
  // Pure placement math. Applying this result is the navigation owner's job.
  // A local-floor pose supplies the person's real height; floorY is the rig base.
  function solveRigPose(pose, destination) {
    const p=pose?.position,q=pose?.quaternion,d=destination;
    if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||!Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||
       !d||![d.x,d.z,d.floorY,d.yaw].every(Number.isFinite))throw new TypeError('Finite viewer pose and destination x/z/floorY/yaw are required.');
    const nativeYaw=horizontalYaw(q,Number.isFinite(pose.yaw)?pose.yaw:0);
    const yaw=Math.atan2(Math.sin(d.yaw-nativeYaw),Math.cos(d.yaw-nativeYaw)),c=Math.cos(yaw),sn=Math.sin(yaw);
    return {position:[d.x-(c*p[0]+sn*p[2]),d.floorY,d.z-(-sn*p[0]+c*p[2])],yaw,
      eye:[d.x,d.floorY+p[1],d.z],headHeight:p[1],nativeYaw};
  }
  class InputState {
    constructor() { this.reset(); }
    reset() { this.sources = new WeakMap(); this.leftSource = this.rightSource = null; this.snapLatch = false; this.lastSnap = -1e6; }
    sample(sources, now) {
      const result = { x: 0, y: 0, snap: 0, neutral: true, leftNeutral: true, rightNeutral: true,
        leftPresent: false, rightPresent: false, leftConnected: false, rightConnected: false, actions: [], profiles: [] };
      for (const source of sources || []) {
        const mapping = mappingFor(source);
        if (!mapping) continue;
        const pad = source.gamepad, hand = source.handedness;
        if (hand !== 'left' && hand !== 'right') continue;
        result.profiles.push({ hand, ids: source.profiles || [], faceButtons: mapping.touch });
        const primary = mapping.primary == null ? false : !!pad.buttons[mapping.primary]?.pressed;
        const secondary = mapping.secondary == null ? false : !!pad.buttons[mapping.secondary]?.pressed;
        const connected = (hand === 'left' ? this.leftSource : this.rightSource) !== source;
        const previous = connected ? null : this.sources.get(source);
        // Seed on every connection, including the same object returning after
        // absence. A held button on reconnection is not a fresh press.
        this.sources.set(source, { primary, secondary });
        if (previous) {
          if (primary && !previous.primary) result.actions.push(hand === 'left' ? 'menu' : 'confirm');
          if (secondary && !previous.secondary) result.actions.push(hand === 'left' ? 'next' : 'cancel');
        }
        const xy = stick(pad.axes[mapping.x], pad.axes[mapping.y]);
        if (hand === 'left') {
          result.leftPresent = true; result.leftConnected = connected; this.leftSource = source;
          result.leftNeutral = Math.hypot(xy.x,xy.y) <= .01;
          result.x = xy.x; result.y = xy.y;
        }
        else {
          result.rightPresent = true; result.rightConnected = connected; this.rightSource = source;
          const rawX = Number.isFinite(pad.axes[mapping.x]) ? pad.axes[mapping.x] : 0;
          // Only right X is bound to turning. Unused right Y must not keep
          // walking locked after a menu. Match the snap latch's reset threshold.
          result.rightNeutral = Math.abs(rawX) < .25;
          if (!previous) { this.snapLatch = Math.abs(rawX) > .25; continue; }
          if (Math.abs(rawX) < 0.25) this.snapLatch = false;
          else if (Math.abs(rawX) > 0.72 && !this.snapLatch && now - this.lastSnap > 300) {
            result.snap = -Math.sign(rawX) * SNAP_ANGLE;
            this.snapLatch = true; this.lastSnap = now;
          }
        }
      }
      if (!result.leftPresent) this.leftSource = null;
      if (!result.rightPresent) { this.rightSource = null; this.snapLatch = false; }
      result.neutral = result.leftNeutral && result.rightNeutral;
      return result;
    }
  }

  // Each stick is armed separately after a menu, scene change or tracking loss.
  // A held turn stick must never keep a released left stick from walking. Each
  // channel still requires its own neutral sample, so dismissing a menu while
  // a stick is held cannot trigger an unexpected movement or snap turn.
  class MotionGate {
    constructor() { this.reset(); }
    reset() { this.walkReady = false; this.turnReady = false; }
    apply(sample, blocked = false) {
      if (blocked) { this.reset(); return { x: 0, y: 0, snap: 0 }; }
      // A disconnected controller supplies no neutral evidence. Require a real
      // released sample from the reconnected hand without locking the other.
      if (!sample.leftPresent || sample.leftConnected) this.walkReady = false;
      if (!sample.rightPresent || sample.rightConnected) this.turnReady = false;
      const walkReady = this.walkReady, turnReady = this.turnReady;
      if (!walkReady && sample.leftPresent && sample.leftNeutral) this.walkReady = true;
      if (!turnReady && sample.rightPresent && sample.rightNeutral) this.turnReady = true;
      return { x: walkReady ? sample.x : 0, y: walkReady ? sample.y : 0, snap: turnReady ? sample.snap : 0 };
    }
  }

  let adapter, T, scene, rig, head, xrSession = null, initialized = false;
  let panel, panelTexture, panelCanvas, panelContext, notice, noticeCanvas, noticeTexture;
  let transitionMesh=null, transitionLabel=null, transitionCanvas=null, transitionTexture=null, transitionLabelKey='', trackedPose=null, firstXRFramePending=false;
  let sampledFrame=null, sampledAt=-1, trackedMatrix=null, trackingValid=false;
  const transition={active:false,opacity:0,message:'',error:false,opaqueSince:0,opaqueDraws:0,draws:0,activation:0};
  let page = 'journey', modal = false, tutorialSeen = false, pendingEntry = null, confirmation = null, meaningPage = 0;
  let buttons = [], hoverId = null, activeHover = null, epoch = 0, lastAction = -1e6;
  let now = 0, noticeUntil = 0, lastStateKey = '', nextUIUpdate = 0;
  let neutralSince=0,lastNeutralHint=-1e6;
  let movement = { x: 0, y: 0, snap: 0 }, profiles = [], pendingSelects = new WeakMap();
  const inputs = new InputState(), motionGate = new MotionGate(), rays = {}, W = 1024, H = 896;
  const debug = { menuOpens: 0, menuDraws: 0, selects: 0, actions: 0, xrSessions: 0, viewerPoseSamples: 0, trackingLosses: 0,neutralHints:0 };
  let raycaster, origin, direction, poseMatrix, combinedMatrix, headPosition, headDirection;
  function state() { return adapter?.getState?.() || {}; }
  function setTransition(options={}) {
    const wasActive=transition.active,wasError=transition.error,oldOpacity=transition.opacity;
    if(typeof options.active==='boolean')transition.active=options.active;
    if(Number.isFinite(options.opacity))transition.opacity=Math.min(1,Math.max(0,options.opacity));
    if(typeof options.message==='string')transition.message=options.message;
    if(typeof options.error==='boolean')transition.error=options.error;else if(transition.active&&!wasActive)transition.error=false;
    if(transition.opacity>=.999&&oldOpacity<.999)transition.opaqueSince=performance.now();else if(transition.opacity<.999)transition.opaqueSince=0;
    if(transition.active&&(!wasActive||(wasError&&!transition.error))){
      transition.activation++;transition.opaqueDraws=0;transition.draws=0;
      close();inputs.reset();pendingSelects=new WeakMap();motionGate.reset();
      if(notice)notice.visible=false;Object.values(rays).forEach(r=>r.group.visible=false);
    }
    if(!transition.active){transition.opacity=0;transition.error=false;transition.opaqueSince=0;if(wasActive){inputs.reset();pendingSelects=new WeakMap();motionGate.reset();}}
    movement={x:0,y:0,snap:0};
    if(transitionMesh){transitionMesh.visible=transition.active&&transition.opacity>0;transitionMesh.material.uniforms.fadeOpacity.value=transition.opacity;}
    if(panel)panel.renderOrder=transition.error?1000020:10000;
    for(const r of Object.values(rays)){r.line.renderOrder=transition.error?1000022:10002;r.dot.renderOrder=transition.error?1000023:10003;}
    updateTransitionLabel();
    return {...transition};
  }
  function updateTransitionLabel() {
    if(!transitionLabel)return;
    const show=transition.active&&transition.opacity>=.999&&!modal&&(transition.error||performance.now()-transition.opaqueSince>=1000);
    transitionLabel.visible=show;if(!show)return;
    const key=transition.error+'|'+!!xrSession+'|'+transition.message;if(key===transitionLabelKey)return;transitionLabelKey=key;
    const ctx=transitionCanvas.getContext('2d');ctx.clearRect(0,0,1024,448);ctx.textAlign='center';ctx.textBaseline='top';
    ctx.font='700 35px Arial';ctx.fillStyle=transition.error?'#f6bb83':'#9fe3d4';
    ctx.fillText(transition.error?'THIS LOCATION COULD NOT OPEN':'PREPARING YOUR NEXT LOCATION',512,32);
    ctx.font='500 34px Arial';ctx.fillStyle='#ecf5f1';let y=111,row='';
    for(const word of (transition.message||'One moment…').split(/\s+/)){const trial=row?row+' '+word:word;if(ctx.measureText(trial).width>940&&row){ctx.fillText(row,512,y);y+=44;row=word;}else row=trial;}
    if(row)ctx.fillText(row,512,y);
    if(transition.error){ctx.font='700 30px Arial';ctx.fillStyle='#a0e5d6';ctx.fillText(xrSession?'A — RETRY   ·   Y — NEXT LOCATION':'USE RETRY OR NEXT LOCATION',512,325);ctx.font='500 28px Arial';ctx.fillStyle='#cadbd7';ctx.fillText(xrSession?'X or trigger — recovery menu':'Choose an action in the interface.',512,375);}
    transitionTexture.needsUpdate=true;
  }
  function sampleTrackedPose(frame) {
    if(!xrSession||!frame)return trackedPose;
    // A single immutable native pose is authoritative for this simulation tick.
    // Repeated movement, audio, panel and diagnostic queries must not re-read it.
    if(frame===sampledFrame&&sampledAt===now)return trackingValid?trackedPose:null;
    sampledFrame=frame;sampledAt=now;debug.viewerPoseSamples++;
    let pose;try{pose=frame.getViewerPose(scene.renderer.xr.getReferenceSpace());}catch(error){pose=null;}
    if(!pose){if(trackingValid)debug.trackingLosses++;trackingValid=false;trackedPose=null;trackedMatrix=null;return null;}
    const p=pose.transform.position,q=pose.transform.orientation,quaternion=[q.x,q.y,q.z,q.w];
    trackedPose={position:[p.x,p.y,p.z],quaternion,yaw:horizontalYaw(quaternion,trackedPose?.yaw||0),
      timestamp:now,source:'xr-viewer',referenceSpaceType:'local-floor'};
    trackedMatrix=Array.from(pose.transform.matrix);trackingValid=true;
    return trackedPose;
  }
  function getTrackedPose() {
    if(!xrSession)return null;
    const value=sampleTrackedPose(scene?.renderer?.xr?.getFrame?.());
    return value?{...value,position:value.position.slice(),quaternion:value.quaternion.slice()}:null;
  }
  function visible(object) { for (let p = object; p; p = p.parent) if (!p.visible) return false; return true; }
  function safeStateKey(s) { return [s.active,s.quality,s.guided,s.trails,s.forecast,s.intervene,s.soundMuted,s.timeMode,s.qualityReduced].join('|'); }
  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  }
  function text(value, x, y, size = 30, color = '#eaf4ef', weight = 500, align = 'left') {
    panelContext.font = `${weight} ${size}px Arial, sans-serif`; panelContext.fillStyle = color;
    panelContext.textAlign = align; panelContext.textBaseline = 'top'; panelContext.fillText(value, x, y);
  }
  function paragraph(value, x, y, width = 900, size = 29, color = '#bdd4cf', line = 38) {
    panelContext.font = `500 ${size}px Arial, sans-serif`;
    const words = value.split(/\s+/); let row = '';
    for (const word of words) {
      const trial = row ? row + ' ' + word : word;
      if (panelContext.measureText(trial).width > width && row) { text(row,x,y,size,color); y += line; row = word; }
      else row = trial;
    }
    if (row) { text(row,x,y,size,color); y += line; }
    return y;
  }
  function button(id, label, x, y, w, h, action, accent = false, disabled = false) {
    const isHover = hoverId === id;
    roundRect(panelContext,x,y,w,h,16,disabled ? '#20373f' : accent ? '#f6bb83' : isHover ? '#3f7176' : '#21464f',isHover ? '#e1fff4' : '#496971');
    let fontSize = 29;
    panelContext.font = `700 ${fontSize}px Arial, sans-serif`;
    while (fontSize > 23 && panelContext.measureText(label).width > w - 28) panelContext.font = `700 ${--fontSize}px Arial, sans-serif`;
    text(label,x+w/2,y+(h-fontSize)/2,fontSize,disabled ? '#789a96' : accent ? '#16323a' : '#f1f7f3',700,'center');
    buttons.push({ id, x, y, w, h, action, disabled });
  }
  function navigate(nextPage) { page = nextPage; confirmation = null; hoverId = null; epoch++; draw(); }
  function action(fn) { if (now - lastAction < 220) return; lastAction = now; debug.actions++; fn(); }
  function close() {
    modal = false; if(panel)panel.visible = false; confirmation = null; hoverId = null; activeHover = null;
    movement.x = movement.y = movement.snap = 0; motionGate.reset(); epoch++;
    if(xrSession&&state().transitioning)showNotice('Loading this location. X opens the journey menu.',4);
  }
  function getHead() {
    const frame = scene.renderer?.xr?.getFrame?.();
    if (xrSession && frame) {
      const pose=sampleTrackedPose(frame);
      if (pose&&trackedMatrix) {
        rig.object3D.updateWorldMatrix(true,false);poseMatrix.fromArray(trackedMatrix);
        combinedMatrix.multiplyMatrices(rig.object3D.matrixWorld,poseMatrix);
        headPosition.setFromMatrixPosition(combinedMatrix);headDirection.set(0,0,-1).transformDirection(combinedMatrix);
        headDirection.y=0;if(headDirection.lengthSq()<.001)headDirection.set(0,0,-1);else headDirection.normalize();
        return;
      }
    }
    const cam = scene.camera || head.getObject3D('camera') || head.object3D;
    cam.getWorldPosition(headPosition); cam.getWorldDirection(headDirection);
    headDirection.y = 0;
    if(headDirection.lengthSq() < .001)headDirection.set(0,0,-1); else headDirection.normalize();
  }
  function place(object, below = 0.12, distance = 1.35) {
    getHead(); object.position.copy(headPosition).addScaledVector(headDirection,distance);
    object.position.y = headPosition.y - below;
    object.rotation.set(0,Math.atan2(-headDirection.x,-headDirection.z),0);
    object.updateMatrixWorld(true);
  }
  function open(nextPage = 'journey') {
    if(!xrSession || !state().started || (transition.active&&!transition.error)) return;
    page = transition.error&&nextPage==='journey'?'recovery':nextPage; confirmation = null; hoverId = null; activeHover = null; modal = true; epoch++;
    place(panel); panel.visible = true; if(notice)notice.visible=false;if(transitionLabel)transitionLabel.visible=false;
    movement.x = movement.y = movement.snap = 0; debug.menuOpens++; draw();
  }
  function toggleMenu() { if(modal)close(); else open('journey'); }
  function requestNext() {
    const s = state(); if(!xrSession || !s.started || (transition.active&&!transition.error)) return;
    if(!modal)open('confirm'); else {page='confirm';hoverId=null;epoch++;}
    confirmation = { index: (s.active + 1) % 5, title: s.nextTitle || ['33 St station','Downtown 6 train','14 St–Union Square','Parsons East','East 31st Street'][s.active] };
    draw();
  }
  function doTransition(index) { close(); adapter.transition(index); }
  function invoke(buttonInfo) { if(buttonInfo && !buttonInfo.disabled)action(buttonInfo.action); }
  function back() { if(!modal)return; if(page==='journey'||page==='tutorial'||page==='recovery')close(); else navigate(transition.error?'recovery':'journey'); }
  function call(name, ...args) { adapter[name]?.(...args); draw(); }
  function draw() {
    if(!panelContext)return;
    const s = state(); debug.menuDraws++; buttons=[];
    panelContext.clearRect(0,0,W,H);
    roundRect(panelContext,0,0,W,H,32,'#102b36','#739a96');
    text('INVISIBLE CHOREOGRAPHY',44,30,24,'#9fe3d4',700);
    const titles={recovery:'Continue safely',journey:'Journey menu',explore:'Explore the choreography',settings:'Your experience',tutorial:'How to move',controls:'How to move',meaning:'What the paths mean',confirm:'Continue your journey?',diagnostics:'Performance on this device'};
    text(titles[page]||'Journey menu',44,73,43,'#f6bb83',700);
    text(`${String((s.active||0)+1).padStart(2,'0')} / 05  ·  ${s.stageTitle||'Your commute'}`,44,133,25,'#b9d2ce');
    const isMain=['journey','explore','settings'].includes(page);
    if(page==='recovery') {
      paragraph(transition.message||'This location is unavailable. Retry it, or continue to the next location.',48,210,928,32);
      button('retry','RETRY THIS LOCATION  ·  A',44,426,936,92,()=>{close();adapter.retryTransition?.();},true);
      button('recover-next','NEXT LOCATION  ·  Y',44,548,936,92,requestNext);
      button('close','CLOSE MENU  ·  X / B',44,746,936,92,close);
    } else if(isMain) {
      ['journey','explore','settings'].forEach((tab,i)=>button('tab-'+tab,['JOURNEY','EXPLORE','SETTINGS'][i],44+i*314,182,298,58,()=>navigate(tab),page===tab));
      if(page==='journey') {
        button('next',s.active===4?'REPLAY JOURNEY':'NEXT LOCATION',44,266,936,92,requestNext,true);
        button('previous','PREVIOUS LOCATION',44,378,456,80,()=>doTransition(Math.max(0,s.active-1)),false,s.active===0);
        button('reset','RESET POSITION',524,378,456,80,()=>{close();adapter.resetPosition?.();});
        button('controls','CONTROLS',44,478,456,80,()=>navigate('controls'));
        button('meaning','WHAT IT MEANS',524,478,456,80,()=>{meaningPage=0;navigate('meaning');});
        if(s.active===4)button('collective','REVEAL OUR COLLECTIVE DRAWING',44,579,936,82,()=>{close();adapter.showCollective?.();});
        else paragraph('If a route is blocked, Next Location lets you continue. You will be asked to confirm.',52,588,916,29);
      } else if(page==='explore') {
        button('paths',s.trails?'HIDE PATHS':'REVEAL PATHS',44,266,936,82,()=>call('toggleTrails'),s.trails);
        button('prediction',s.forecast?'HIDE PREDICTED ROUTES':'PREDICTED ROUTES',44,366,936,82,()=>call('toggleForecast'),s.forecast);
        button('follow',s.guided?'STOP FOLLOW ROUTE':'FOLLOW ROUTE',44,466,936,82,()=>call('toggleFollow'),s.guided);
        button('bottleneck',s.intervene?'RELEASE BOTTLENECK':'CREATE A BOTTLENECK',44,566,936,82,()=>call('toggleIntervene'),s.intervene);
      } else {
        button('quality','VR COMFORT  ·  AUTOMATIC',44,266,936,82,()=>navigate('diagnostics'));
        button('sound',s.soundMuted?'SOUND OFF — TURN ON':'SOUND ON — TURN OFF',44,366,456,82,()=>call('toggleSound'),!s.soundMuted);
        button('day',s.timeMode==='night'?'NIGHT — SWITCH TO DAY':'DAY — SWITCH TO NIGHT',524,366,456,82,()=>call('toggleTime'));
        button('diagnostics','PERFORMANCE',44,466,936,82,()=>navigate('diagnostics'));
        paragraph('VR keeps every commuter and uses a lighter rendering profile. Your desktop detail setting is saved.',52,583,916,29);
      }
      button('close','CLOSE MENU  ·  X / B',44,746,936,92,close);
    } else if(page==='tutorial'||page==='controls') {
      const rows=[['LEFT THUMBSTICK','Walk and move sideways'],['RIGHT THUMBSTICK','Snap turn in 30° steps'],['MOVE YOUR HEAD','Look around naturally'],['TRIGGER / A','Point and select / confirm'],['X','Open or close the journey menu'],['Y','Ask to go to the next location'],['B','Cancel or go back']];
      rows.forEach((row,i)=>{text(row[0],48,196+i*69,25,'#a0e5d6',700);text(row[1],407,196+i*69,27);});
      paragraph('After closing a menu, release the left stick before walking. Follow Route shows directions; you control movement.',48,695,928,27,'#bdd4cf',33);
      button('start',page==='tutorial'?'START VR JOURNEY':'BACK TO MENU',44,794,936,66,page==='tutorial'?close:()=>navigate('journey'),true);
    } else if(page==='confirm') {
      paragraph(s.active===4?'Replay from East 31st Street? Your current journey drawing will be cleared.':`Continue to ${confirmation?.title||s.nextTitle||'the next location'}?`,48,230,928,40,'#eef7f2',52);
      paragraph('You can continue without reaching the ring. The headset stays in VR.',48,429,928,30);
      button('continue','CONTINUE  ·  A',44,608,936,98,()=>{if(confirmation)doTransition(confirmation.index);},true);
      button('cancel','CANCEL  ·  B',44,730,936,94,()=>navigate(transition.error?'recovery':'journey'));
    } else if(page==='meaning') {
      const topics = meaningPage===0 ? [
        ['FOUR COMMUTERS / ONE SHARED SPACE','Four movement habits share the city. Select a commuter to observe their role.'],
        ['YOUR IMPACT','Counts separate moments when someone slows or yields to your presence. Zero means none counted yet.'],
        ['A COMMUTE IN FIVE MOVEMENTS','The route connects East 31st Street, the subway, Union Square and Parsons East.'],
        ['FOLLOW ROUTE','Directions lead to the next ring. You control walking and turning.']
      ] : [
        ['REVEAL PATHS','Solid lines trace actual movement in this simulation. Your final route is white.'],
        ['PREDICTED ROUTES','Dashed lines show the planned route before encounters. This is a rule-based comparison.'],
        ['CREATE A BOTTLENECK','Commuters give you more space, making your effect on the crowd easier to see.'],
        ['FOCUS VIEW','Hides desktop panels. In VR, X always opens this small journey menu.']
      ];
      let y=198;
      topics.forEach(([title,body])=>{text(title,48,y,26,'#a0e5d6',700);y=paragraph(body,48,y+36,928,28,'#bdd4cf',35)+23;});
      button('more',meaningPage===0?'MORE MEANINGS →':'← PREVIOUS MEANINGS',44,772,600,78,()=>{meaningPage=1-meaningPage;epoch++;hoverId=null;draw();});
      button('back','MENU',668,772,312,78,()=>navigate('journey'));
    } else if(page==='diagnostics') {
      const report=adapter.getDiagnostics?.()||{},v=global.IC_VR_PERF?.snapshot(),d=v?.resources||report.performance||report;
      const rows=[['Active profile','VR Comfort — automatic'],['Nominal XR rate',v?.nominalRate.actual?`${v.nominalRate.actual} Hz`:'Runtime default'],
        ['Callback interval (ms)',v?.steady.xrFrameIntervals.meanMs??'Collecting'],['CPU render submit (ms)',v?.steady.cpuRenderSubmission.meanMs??'Collecting'],
        ['GPU elapsed (ms)',v?.gpuTimer.supported?(v.steady.gpuElapsed.meanMs??'Collecting'):'Not exposed'],['Draw calls / triangles',`${d.drawCalls??'—'} / ${d.triangles??'—'}`],
        ['Textures / geometries',`${d.textures??'—'} / ${d.geometries??'—'}`],['Heap (MB)',d.heapBytes?Math.round(d.heapBytes/1048576):'Not exposed']];
      rows.forEach(([k,v],i)=>{text(k,48,203+i*52,27,'#a0e5d6');text(String(v),492,203+i*52,27);});
      paragraph('Live readings from this device. Nominal rate is a setting; callback intervals and CPU time do not measure headset display latency.',48,654,928,27,'#bdd4cf',35);
      button('back','BACK TO SETTINGS',44,782,936,74,()=>navigate('settings'));
    }
    panelTexture.needsUpdate=true;
  }
  function showNotice(message, seconds=3.2) {
    if(!xrSession||modal||!notice||transition.active)return;
    const ctx=noticeCanvas.getContext('2d');ctx.clearRect(0,0,1024,144);
    roundRect(ctx,0,0,1024,144,22,'#102b36','#719b93');
    ctx.fillStyle='#e8f5ee';ctx.font='600 32px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
    const words=String(message).split(/\s+/);let first='',second='';
    for(const word of words) {if(!second&&ctx.measureText(first+' '+word).width<950)first+=(first?' ':'')+word;else second+=(second?' ':'')+word;}
    ctx.fillText(first,512,second?49:72);if(second)ctx.fillText(second,512,95);
    noticeTexture.needsUpdate=true;place(notice,.52,1.35);notice.visible=true;noticeUntil=now+seconds*1000;
  }
  function makeVisuals() {
    const coverGeometry=new T.BufferGeometry();
    coverGeometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0],3));
    const coverMaterial=new T.ShaderMaterial({
      uniforms:{fadeOpacity:{value:transition.opacity}},
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader:'uniform float fadeOpacity; void main(){gl_FragColor=vec4(0.0,0.0,0.0,fadeOpacity);}',
      transparent:true,depthTest:false,depthWrite:false,toneMapped:false,fog:false,side:T.DoubleSide
    });
    transitionMesh=new T.Mesh(coverGeometry,coverMaterial);transitionMesh.name='IC14_1_TransitionFade';
    transitionMesh.renderOrder=1000000;transitionMesh.frustumCulled=false;transitionMesh.layers.enableAll();
    transitionMesh.visible=transition.active&&transition.opacity>0;
    transitionMesh.onAfterRender=()=>{transition.draws++;if(transition.opacity>=.999)transition.opaqueDraws++;};
    scene.object3D.add(transitionMesh);
    transitionCanvas=document.createElement('canvas');transitionCanvas.width=1024;transitionCanvas.height=448;
    transitionTexture=new T.CanvasTexture(transitionCanvas);transitionTexture.colorSpace=T.SRGBColorSpace;transitionTexture.generateMipmaps=false;transitionTexture.minFilter=T.LinearFilter;
    const labelMaterial=new T.ShaderMaterial({uniforms:{labelMap:{value:transitionTexture},clipScale:{value:new T.Vector2(.68,.24)}},
      vertexShader:'uniform vec2 clipScale; varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy*clipScale,0.0,1.0);}',
      fragmentShader:'uniform sampler2D labelMap; varying vec2 vUv; void main(){gl_FragColor=texture2D(labelMap,vUv);}',
      transparent:true,depthTest:false,depthWrite:false,toneMapped:false,fog:false,side:T.DoubleSide});
    transitionLabel=new T.Mesh(new T.PlaneGeometry(2,2),labelMaterial);transitionLabel.name='IC14_1_TransitionLabel';
    transitionLabel.renderOrder=1000010;transitionLabel.frustumCulled=false;transitionLabel.layers.enableAll();transitionLabel.visible=false;
    const viewport=new T.Vector4();transitionLabel.onBeforeRender=(renderer,renderScene,viewCamera)=>{const v=viewCamera.viewport||renderer.getCurrentViewport(viewport);const aspect=v.w>0?v.z/v.w:1;labelMaterial.uniforms.clipScale.value.set(.68,.68*aspect/(1024/448));};
    scene.object3D.add(transitionLabel);
    panelCanvas=document.createElement('canvas');panelCanvas.width=W;panelCanvas.height=H;panelContext=panelCanvas.getContext('2d');
    panelTexture=new T.CanvasTexture(panelCanvas);panelTexture.colorSpace=T.SRGBColorSpace;panelTexture.generateMipmaps=false;panelTexture.minFilter=T.LinearFilter;
    panel=new T.Mesh(new T.PlaneGeometry(.9,.7875),new T.MeshBasicMaterial({map:panelTexture,depthTest:false,depthWrite:false,toneMapped:false}));
    panel.name='IC14_JourneyMenu';panel.renderOrder=10000;panel.visible=false;panel.frustumCulled=false;scene.object3D.add(panel);
    noticeCanvas=document.createElement('canvas');noticeCanvas.width=1024;noticeCanvas.height=144;
    noticeTexture=new T.CanvasTexture(noticeCanvas);noticeTexture.colorSpace=T.SRGBColorSpace;noticeTexture.generateMipmaps=false;noticeTexture.minFilter=T.LinearFilter;
    notice=new T.Mesh(new T.PlaneGeometry(.84,.118),new T.MeshBasicMaterial({map:noticeTexture,depthTest:false,depthWrite:false,toneMapped:false}));
    notice.name='IC14_ContextHint';notice.renderOrder=10001;notice.visible=false;scene.object3D.add(notice);
    for(const hand of ['left','right']) {
      const group=new T.Group();group.matrixAutoUpdate=false;group.visible=false;
      const points=new Float32Array([0,0,0,0,0,-4]);const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(points,3));
      const line=new T.Line(geometry,new T.LineBasicMaterial({color:hand==='right'?'#f6bb83':'#9fe3d4',depthTest:false,depthWrite:false,toneMapped:false,transparent:true,opacity:.75}));line.renderOrder=10002;line.frustumCulled=false;group.add(line);
      const dot=new T.Mesh(new T.SphereGeometry(.009,8,6),new T.MeshBasicMaterial({color:'#eafff4',depthTest:false,depthWrite:false,toneMapped:false}));dot.renderOrder=10003;group.add(dot);
      scene.object3D.add(group);rays[hand]={group,line,dot,geometry};
    }
    raycaster=new T.Raycaster();origin=new T.Vector3();direction=new T.Vector3();poseMatrix=new T.Matrix4();combinedMatrix=new T.Matrix4();headPosition=new T.Vector3();headDirection=new T.Vector3();
    draw();
  }
  function setRay(source,frame) {
    if(!source?.targetRaySpace||!frame)return false;
    let pose;try{pose=frame.getPose(source.targetRaySpace,scene.renderer.xr.getReferenceSpace());}catch(e){return false;}
    if(!pose)return false;
    rig.object3D.updateWorldMatrix(true,false);poseMatrix.fromArray(pose.transform.matrix);combinedMatrix.multiplyMatrices(rig.object3D.matrixWorld,poseMatrix);
    origin.setFromMatrixPosition(combinedMatrix);direction.set(0,0,-1).transformDirection(combinedMatrix);
    raycaster.set(origin,direction);raycaster.far=modal?3:8;return true;
  }
  function hit(source,frame) {
    if(!setRay(source,frame))return null;
    if(transition.error&&!modal)return null;
    if(modal) {
      const p=raycaster.intersectObject(panel,false)[0];if(!p)return null;
      const x=p.uv.x*W,y=(1-p.uv.y)*H;
      const b=buttons.find(b=>!b.disabled&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h);
      return {key:b?'menu:'+b.id:'panel',button:b,distance:p.distance};
    }
    const entities=Array.from(scene.querySelectorAll('.clickable')).filter(el=>el.object3D&&visible(el.object3D));
    const intersections=raycaster.intersectObjects(entities.map(el=>el.object3D),true);
    for(const p of intersections) {
      if(!visible(p.object))continue;
      let o=p.object,el=null;
      while(o&&!el){if(o.el)el=o.el;o=o.parent;}
      el=el?.closest?.('.clickable');
      if(el)return {key:el.object3D.uuid,element:el,intersection:p,distance:p.distance};
    }
    return null;
  }
  function selectStart(event) { if(transition.active&&!transition.error)return;const target=hit(event.inputSource,event.frame);pendingSelects.set(event.inputSource,{epoch,key:target?.key||null}); }
  function select(event) {
    const pending=pendingSelects.get(event.inputSource);pendingSelects.delete(event.inputSource);
    if((transition.active&&!transition.error)||!pending||pending.epoch!==epoch||(xrSession?.visibilityState&&xrSession.visibilityState!=='visible'))return;
    const target=hit(event.inputSource,event.frame);
    if((target?.key||null)!==pending.key)return;
    debug.selects++;
    if(modal) {invoke(target?.button);return;}
    if(transition.error){action(()=>open('recovery'));return;}
    if(target?.element)action(()=>target.element.emit('click',{icXR:true,intersection:target.intersection,inputSource:event.inputSource},false));
    else if(!mappingFor(event.inputSource)?.touch)action(()=>open('journey'));
  }
  function visibilityChanged() {
    movement={x:0,y:0,snap:0};motionGate.reset();pendingSelects=new WeakMap();inputs.reset();
  }
  function sessionEnd() {
    global.IC_VR_PERF?.endSession();
    if(xrSession){xrSession.removeEventListener('selectstart',selectStart);xrSession.removeEventListener('select',select);xrSession.removeEventListener('visibilitychange',visibilityChanged);xrSession.removeEventListener('end',sessionEnd);}
    xrSession=null;trackedPose=null;trackedMatrix=null;sampledFrame=null;sampledAt=-1;trackingValid=false;firstXRFramePending=false;pendingEntry=null;neutralSince=0;close();inputs.reset();pendingSelects=new WeakMap();if(notice)notice.visible=false;
    Object.values(rays).forEach(r=>r.group.visible=false);document.body.classList.remove('vr-active');
    const button=document.getElementById('enterVrBtn');if(button){button.disabled=false;button.textContent='ENTER VR';}
  }
  function bindSession(session) {
    if(xrSession===session)return;
    if(xrSession)sessionEnd();if(!session)return;
    xrSession=session;trackedPose=null;trackedMatrix=null;sampledFrame=null;sampledAt=-1;trackingValid=false;firstXRFramePending=true;debug.xrSessions++;inputs.reset();pendingSelects=new WeakMap();motionGate.reset();
    global.IC_VR_PERF?.startSession(session);
    session.addEventListener('selectstart',selectStart);session.addEventListener('select',select);session.addEventListener('visibilitychange',visibilityChanged);session.addEventListener('end',sessionEnd);
    document.body.classList.add('vr-active');
    document.getElementById('helpDialog')?.close();
    pendingEntry=tutorialSeen?'hint':'tutorial';
  }
  function processAction(a) {
    if(transition.active&&!transition.error)return;
    if(transition.error&&a==='confirm'&&!modal){action(()=>{close();adapter.retryTransition?.();});return;}
    if(a==='cancel'){action(back);return;}
    if(a==='menu'){action(toggleMenu);return;}
    if(a==='next'){action(requestNext);return;}
    if(a==='confirm') {
      if(modal) {
        const b=page==='confirm'?buttons.find(b=>b.id==='continue'):page==='tutorial'?buttons.find(b=>b.id==='start'):page==='recovery'?buttons.find(b=>b.id==='retry'):activeHover;
        invoke(b);
      } else action(()=>adapter.activatePortal?.('controller-a'));
    }
  }
  function tick(time) {
    if(!initialized)return;now=time||performance.now();updateTransitionLabel();
    const session=scene.renderer?.xr?.getSession?.()||null;if(session!==xrSession)bindSession(session);
    if(xrSession){const s=state();global.IC_VR_PERF?.frame(performance.now(),{stage:s.active,transitioning:s.transitioning||transition.active||!!xrSession.visibilityState&&xrSession.visibilityState!=='visible'});}
    if(now>nextUIUpdate) {
      nextUIUpdate=now+500;const s=state(),key=safeStateKey(s),legend=document.getElementById('pathLegend');
      if(legend)legend.hidden=!(s.trails||s.forecast);
      if(modal&&(key!==lastStateKey||page==='diagnostics'))draw();lastStateKey=key;
    }
    if(!xrSession){movement={x:0,y:0,snap:0};return;}
    if(xrSession.visibilityState&&xrSession.visibilityState!=='visible'){movement={x:0,y:0,snap:0};motionGate.reset();return;}
    const frame=scene.renderer.xr.getFrame?.();const nativePose=sampleTrackedPose(frame);
    // Headset tracking loss is a stop, not permission to locomote using the last
    // remembered eye location. Resume only after tracking and neutral controls.
    if(!nativePose){movement={x:0,y:0,snap:0};motionGate.reset();Object.values(rays).forEach(r=>r.group.visible=false);return;}
    if(firstXRFramePending&&nativePose){firstXRFramePending=false;adapter.onXRReady?.(getTrackedPose());}
    if(transition.active&&!transition.error){movement={x:0,y:0,snap:0};motionGate.reset();Object.values(rays).forEach(r=>r.group.visible=false);return;}
    if(pendingEntry&&frame&&!transition.active) {
      if(pendingEntry==='tutorial'){tutorialSeen=true;open('tutorial');}else showNotice('X — Journey menu   ·   Y — Next location');
      pendingEntry=null;
    }
    const sample=inputs.sample(xrSession.inputSources,now);profiles=sample.profiles;
    const a=['cancel','menu','next','confirm'].find(a=>sample.actions.includes(a));if(a)processAction(a);
    movement=motionGate.apply(sample,modal||transition.active);
    if(modal||transition.active||motionGate.walkReady)neutralSince=0;
    else {
      if(!neutralSince)neutralSince=now;
      if(now-neutralSince>350&&now-lastNeutralHint>6000){
        showNotice('Release the left thumbstick, then push it forward to walk.',3.5);lastNeutralHint=now;debug.neutralHints++;
      }
    }
    global.IC_VR_PERF?.observeInput(sample,{blockedReason:modal?'menu':transition.active?'transition':!motionGate.walkReady?'neutral-stick':null});
    let hovered=null;let hasRight=false;
    Object.values(rays).forEach(r=>r.group.visible=false);
    for(const source of xrSession.inputSources) {
      if(transition.active&&!modal)break;
      const r=rays[source.handedness];if(!r||!setRay(source,frame))continue;
      r.group.matrix.copy(combinedMatrix);r.group.visible=true;r.group.matrixWorldNeedsUpdate=true;
      const refresh=modal||now-(r.lastHitAt||-1e6)>100;
      if(refresh){r.target=hit(source,frame);r.lastHitAt=now;}
      const target=r.target,length=Math.min(4,target?.distance||4);
      r.geometry.attributes.position.array[5]=-length;r.geometry.attributes.position.needsUpdate=true;r.dot.position.set(0,0,-length);
      r.dot.visible=!!target;
      if(source.handedness==='right'){hasRight=true;hovered=target?.button||null;}
      else if(!hasRight&&target?.button)hovered=target.button;
    }
    activeHover=hovered;
    if(modal&&(hovered?.id||null)!==hoverId){hoverId=hovered?.id||null;draw();}
    if(notice&&now>noticeUntil)notice.visible=false;
  }
  function requestHelp(topic='controls') {
    if(xrSession){open(topic);return;}
    const dialog=document.getElementById('helpDialog');if(!dialog)return;
    const meaning=topic==='meaning';
    document.getElementById('controlsHelp').hidden=meaning;document.getElementById('meaningHelp').hidden=!meaning;
    document.getElementById('controlsTab').setAttribute('aria-selected',String(!meaning));document.getElementById('meaningTab').setAttribute('aria-selected',String(meaning));
    if(!dialog.open)dialog.showModal();
  }
  function init(options) {
    if(initialized)return;adapter=options;scene=options.scene;rig=options.rig;head=options.head;T=global.THREE||global.AFRAME?.THREE;
    if(!T||!scene||!rig||!head)throw new Error('IC_XR requires scene, rig, head and Three.js.');
    initialized=true;global.IC_VR_PERF?.init(scene,{getState:state});makeVisuals();
    // One native XR selection path. Block old A-Frame cursor events before they reach actors/rings.
    scene.addEventListener('click',event=>{if(xrSession&&!event.detail?.icXR){event.preventDefault();event.stopImmediatePropagation();}},true);
    const byId=id=>document.getElementById(id),help=byId('helpDialog');
    byId('helpBtn')?.addEventListener('click',()=>requestHelp());byId('focusHelpBtn')?.addEventListener('click',()=>requestHelp());
    byId('meaningBtn')?.addEventListener('click',()=>requestHelp('meaning'));
    byId('controlsTab')?.addEventListener('click',()=>requestHelp('controls'));byId('meaningTab')?.addEventListener('click',()=>requestHelp('meaning'));
    byId('closeHelpBtn')?.addEventListener('click',()=>help.close());byId('doneHelpBtn')?.addEventListener('click',()=>help.close());
    help?.addEventListener('keydown',e=>e.stopPropagation());
    const collective=byId('collectiveDialog');
    byId('closeCollectiveBtn')?.addEventListener('click',()=>collective?.close());
    byId('doneCollectiveBtn')?.addEventListener('click',()=>collective?.close());
    collective?.addEventListener('keydown',e=>e.stopPropagation());
    byId('saveCollectiveBtn')?.addEventListener('click',()=>{
      const canvas=collective?.querySelector('canvas');if(!canvas)return;
      const a=document.createElement('a');a.download='Invisible_Choreography_My_Journey.png';a.href=canvas.toDataURL('image/png');a.click();
    });
    const button=byId('enterVrBtn');if(button){
      button.hidden=false;button.disabled=true;button.textContent='CHECKING VR…';
      const unavailable=()=>{button.disabled=true;button.textContent='ENTER VR ON HEADSET';button.title='Open this HTTPS link in Meta Quest Browser to enter VR.';};
      if(navigator.xr?.isSessionSupported)navigator.xr.isSessionSupported('immersive-vr').then(ok=>{if(!ok){unavailable();return;}button.disabled=false;button.textContent='ENTER VR';}).catch(unavailable);else unavailable();
      button.addEventListener('click',async()=>{
        if(!state().started){adapter.toast?.('Enter the commute first, then choose Enter VR.');return;}
        if(adapter.onBeforeXREnter?.()===false)return;
        global.IC_VR_PERF?.prepareSession();
        button.disabled=true;
        try{await scene.enterVR();const session=scene.renderer?.xr?.getSession?.();if(session)bindSession(session);}
        catch(error){global.IC_VR_PERF?.cancelPreparation();adapter.onXREnterFailure?.(error);adapter.toast?.('VR could not start. Open the HTTPS link in Quest Browser and allow VR.');console.error('WebXR entry:',error);}
        finally{button.disabled=false;}
      });
    }
    scene.addEventListener('exit-vr',sessionEnd);
  }
  global.IC_XR={init,tick,setTransition,getTransitionState(){return {...transition};},getTrackedPose,solveRigPose,getMovement(){const value={...movement};movement.snap=0;return value;},
    isModal(){return transition.active||modal||!!document.getElementById('helpDialog')?.open||!!document.getElementById('collectiveDialog')?.open;},toggleMenu,requestNext,requestHelp,showNotice,
    onTransition(){close();if(xrSession)showNotice('X — Journey menu   ·   Y — Next location');},
    getDebug(){return {...debug,active:!!xrSession,modal,page,profiles,menuObjects:panel?1:0,requireNeutral:!motionGate.walkReady,requireTurnNeutral:!motionGate.turnReady,trackingValid,movement:{...movement},transition:{...transition},trackedPose:getTrackedPose()};},
    test:{InputState,MotionGate,mappingFor,stick,solveRigPose,horizontalYaw}};
  if(typeof module!=='undefined'&&module.exports)module.exports={InputState,MotionGate,mappingFor,stick,solveRigPose,horizontalYaw};
})(typeof window!=='undefined'?window:globalThis);
