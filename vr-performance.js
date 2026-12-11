/* Invisible Choreography 14.4 — an automatic standalone XR rendering profile.
 * One application animation loop remains authoritative. This module observes it.
 * Framebuffer scale is configured BEFORE session creation, never during a session.
 * JavaScript render submission, XR frame intervals and optional GPU timers are
 * separate measurements. None is a measurement of motion-to-photon latency.
 */
(function (global) {
  'use strict';
  const SAFE = Object.freeze({name:'VR Comfort',framebufferScale:.70,foveation:1,targetFrameRate:72,
    shadows:false,postProcessing:false,populationPolicy:'authored journey population, unchanged by XR',
    textureLimit:1024,humanTextureLimit:1024});
  const LIMIT = 480;
  function finite(value) { return typeof value==='number'&&Number.isFinite(value); }
  function push(values,value) { if(!finite(value)||value<0)return;values.push(value);if(values.length>LIMIT)values.shift(); }
  function summarize(values) {
    if(!values.length)return {samples:0,meanMs:null,p50Ms:null,p95Ms:null,p99Ms:null,maxMs:null};
    const a=values.slice().sort((x,y)=>x-y);
    return {samples:a.length,meanMs:+(a.reduce((s,x)=>s+x,0)/a.length).toFixed(3),
      p50Ms:+a[Math.min(a.length-1,Math.floor(.50*a.length))].toFixed(3),
      p95Ms:+a[Math.min(a.length-1,Math.floor(.95*a.length))].toFixed(3),
      p99Ms:+a[Math.min(a.length-1,Math.floor(.99*a.length))].toFixed(3),maxMs:+a[a.length-1].toFixed(3)};
  }
  function supportedRates(session) {
    try{return Array.from(session?.supportedFrameRates||[]).filter(finite);}catch(error){return [];}
  }
  function newBucket() { return {intervals:[],submission:[],gpu:[],movement:[],animation:[],crowd:[],frames:0,overBudget:0,missedIntervals:0}; }
  function createMonitor(options={}) {
    const clock=options.now||(()=>global.performance.now());
    let scene=null,renderer=null,getState=()=>({}),prepared=false,active=false,session=null;
    let oldRender=null,wrappedRender=null,oldRateHook=null,rateOwner=null,savedSettings=null;
    let lastAt=null,lastStage=null,lastTransition=true,frameNumber=0,renderDepth=0,entryNumber=0;
    let current=newBucket(),stages=new Map(),lastResources=null,display=null,lastBody=null,pendingMove=null,lastIntent=false;
    let input={attempts:0,movementStarts:0,blockedFrames:0,blockedBy:{},observedToMovementMs:[],observedToMovementFrames:[]};
    let rateStates=new WeakMap(),rateState={supported:[],requested:null,actual:null,status:'inactive'};
    let framebuffer={requested:SAFE.framebufferScale,configured:false,status:'not prepared'};
    let foveation={requested:SAFE.foveation,supported:false,actual:null,status:'inactive'};
    let gpu={supported:false,status:'not initialized',extension:null,gl:null,pending:[],samples:0,disjointDiscarded:0};
    const completed=[];
    function bucket(stage) { if(!stages.has(stage))stages.set(stage,newBucket());return stages.get(stage); }
    function add(key,value,stage) { push(current[key],value);push(bucket(stage)[key],value); }
    function state() { try{return getState()||{};}catch(error){return {};} }
    function isTransition(s) { return !!s.transitioning; }
    function profile() { return {...SAFE,active,prepared}; }
    function discardQueries() {
      if(gpu.gl)for(const q of gpu.pending)try{gpu.gl.deleteQuery(q.query);}catch(error){}
      gpu.pending.length=0;
    }
    function initializeGPU() {
      discardQueries();
      const gl=renderer?.getContext?.();let ext=null;
      try{if(gl?.createQuery&&gl?.getQuery)ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');}catch(error){}
      gpu={supported:!!ext,status:ext?'available; sparse asynchronous sampling':'unavailable on this browser/context',extension:ext,gl,pending:[],samples:0,disjointDiscarded:0};
    }
    function pollGPU() {
      if(!gpu.supported||!gpu.pending.length)return;
      const gl=gpu.gl,ext=gpu.extension;
      try {
        if(gl.getParameter(ext.GPU_DISJOINT_EXT)){gpu.disjointDiscarded+=gpu.pending.length;discardQueries();return;}
        while(gpu.pending.length) {
          const entry=gpu.pending[0];
          if(!gl.getQueryParameter(entry.query,gl.QUERY_RESULT_AVAILABLE))break;
          const nanoseconds=gl.getQueryParameter(entry.query,gl.QUERY_RESULT);
          gpu.pending.shift();gl.deleteQuery(entry.query);
          if(finite(nanoseconds)&&nanoseconds>=0){add('gpu',nanoseconds/1e6,entry.stage);gpu.samples++;}
        }
      } catch(error){discardQueries();gpu.supported=false;gpu.status='timer query unavailable: '+error.message;}
    }
    function beginGPU(stage) {
      if(!gpu.supported||gpu.pending.length>=3||frameNumber%16!==0)return null;
      const gl=gpu.gl,ext=gpu.extension;let query=null;
      try {
        // Another profiler may own this target. Never nest or steal its query.
        if(gl.getQuery(ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY))return null;
        query=gl.createQuery();if(!query)return null;
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query);return {query,stage};
      } catch(error){if(query)try{gl.deleteQuery(query);}catch(ignored){}gpu.status='timer query unavailable: '+error.message;return null;}
    }
    function finishGPU(entry) {
      if(!entry)return;
      try{gpu.gl.endQuery(gpu.extension.TIME_ELAPSED_EXT);gpu.pending.push(entry);}
      catch(error){try{gpu.gl.deleteQuery(entry.query);}catch(ignored){}gpu.status='timer query unavailable: '+error.message;}
    }
    function resources() {
      const info=renderer?.info;
      return {drawCalls:info?.render.calls??null,triangles:info?.render.triangles??null,
        textures:info?.memory.textures??null,geometries:info?.memory.geometries??null,
        programs:info?.programs?.length??null,heapBytes:global.performance?.memory?.usedJSHeapSize??null};
    }
    function attachRenderObserver() {
      if(!renderer||wrappedRender)return;
      oldRender=renderer.render;
      wrappedRender=function(...args) {
        if(!active||renderDepth)return oldRender.apply(this,args);
        const s=state(),steady=!isTransition(s),t=clock(),query=steady?beginGPU(s.active):null;
        renderDepth++;
        try{return oldRender.apply(this,args);}
        finally {
          renderDepth--;finishGPU(query);
          if(steady)add('submission',clock()-t,s.active);
          lastResources=resources();
        }
      };
      renderer.render=wrappedRender;
    }
    function requestRate(target) {
      if(!target)return Promise.resolve(null);
      if(rateStates.has(target)) {rateState=rateStates.get(target);return rateState.promise;}
      const rates=supportedRates(target);
      const entry={supported:rates,requested:null,actual:finite(target.frameRate)?target.frameRate:null,status:'using runtime default',promise:null};
      rateStates.set(target,entry);rateState=entry;
      if(!rates.includes(SAFE.targetFrameRate)||typeof target.updateTargetFrameRate!=='function') {
        entry.status=rates.length?'72 Hz is not advertised; runtime default retained':'frame-rate selection is not exposed; runtime default retained';
        entry.promise=Promise.resolve(entry);return entry.promise;
      }
      entry.requested=SAFE.targetFrameRate;entry.status='requesting supported 72 Hz';
      try {
        entry.promise=Promise.resolve(target.updateTargetFrameRate(SAFE.targetFrameRate)).then(()=>{
          entry.actual=finite(target.frameRate)?target.frameRate:null;
          entry.status=entry.actual===72?'nominal 72 Hz selected':'72 Hz request accepted; nominal rate not confirmed';return entry;
        },error=>{entry.status='request rejected; runtime default retained: '+error.message;entry.actual=finite(target.frameRate)?target.frameRate:null;return entry;});
      } catch(error){entry.status='request rejected; runtime default retained: '+error.message;entry.promise=Promise.resolve(entry);}
      return entry.promise;
    }
    function attachRenderer() {
      if(renderer)return true;
      if(!scene?.renderer)return false;
      renderer=scene.renderer;
      attachRenderObserver();initializeGPU();
      // A-Frame 1.7.1 otherwise chooses 90 Hz from its renderer highRefreshRate
      // setting. Keep the existing lifecycle hook, but capability-check our
      // conservative request while this profile owns the XR entry.
      rateOwner=scene.systems?.renderer;
      if(typeof rateOwner?.setWebXRFrameRate==='function'){
        oldRateHook=rateOwner.setWebXRFrameRate;
        rateOwner.setWebXRFrameRate=function(targetSession){
          if(prepared||active){requestRate(targetSession);return;}
          return oldRateHook.call(this,targetSession);
        };
      }
      return true;
    }
    function init(target,settings={}) {
      if(scene)return api;
      scene=target;getState=settings.getState||getState;
      // App components are registered before A-Frame has constructed its
      // renderer. Do not turn that normal bootstrap ordering into a page error.
      if(!attachRenderer()){
        scene?.addEventListener?.('renderstart',attachRenderer,{once:true});
        scene?.addEventListener?.('loaded',attachRenderer,{once:true});
      }
      return api;
    }
    function prepareSession() {
      if(!attachRenderer())return false;
      if(active||renderer.xr?.isPresenting){framebuffer.status='already presenting; framebuffer left unchanged';return false;}
      if(!prepared)savedSettings={shadows:renderer.shadowMap?.enabled??false};
      prepared=true;framebuffer={requested:SAFE.framebufferScale,configured:false,status:'manager scale API unavailable'};
      if(typeof renderer.xr?.setFramebufferScaleFactor==='function') {
        renderer.xr.setFramebufferScaleFactor(SAFE.framebufferScale);
        framebuffer.configured=true;framebuffer.status='configured before session creation';
      }
      if(renderer.shadowMap)renderer.shadowMap.enabled=false;
      return true;
    }
    function configureFoveation() {
      let layer;try{layer=renderer.xr?.getBaseLayer?.()||session?.renderState?.baseLayer;}catch(error){}
      const supported=!!layer&&'fixedFoveation' in layer&&layer.fixedFoveation!==null;
      foveation={requested:SAFE.foveation,supported,actual:null,status:supported?'setting':'not exposed by the active XR layer'};
      if(!supported)return;
      try {
        if(typeof renderer.xr.setFoveation==='function')renderer.xr.setFoveation(SAFE.foveation);else layer.fixedFoveation=SAFE.foveation;
        foveation.actual=finite(layer.fixedFoveation)?layer.fixedFoveation:null;
        foveation.status=foveation.actual===SAFE.foveation?'applied':'requested; layer does not report the applied value';
      }catch(error){foveation.status='unavailable: '+error.message;}
    }
    function displayInfo() {
      const gl=renderer?.getContext?.(),base=session?.renderState?.baseLayer;
      return {canvas:renderer?.domElement?[renderer.domElement.width,renderer.domElement.height]:null,
        drawingBuffer:gl?[gl.drawingBufferWidth,gl.drawingBufferHeight]:null,
        baseLayer:base?[base.framebufferWidth,base.framebufferHeight]:null,
        referenceSpaceType:'local-floor',eyeViewports:renderer?.xr?.getCamera?.()?.cameras?.map(c=>c.viewport?.toArray?.()||null)||[]};
    }
    function startSession(target) {
      if(session===target&&active)return;
      if(!attachRenderer())return;
      session=target;active=!!target;prepared=false;if(!active)return;
      current=newBucket();stages=new Map();lastAt=null;lastStage=null;lastTransition=true;frameNumber=0;lastBody=null;pendingMove=null;lastIntent=false;entryNumber++;
      input={attempts:0,movementStarts:0,blockedFrames:0,blockedBy:{},observedToMovementMs:[],observedToMovementFrames:[]};
      initializeGPU();requestRate(target);configureFoveation();display=displayInfo();
      if(renderer.shadowMap)renderer.shadowMap.enabled=false;
    }
    function restoreSettings() {
      if(savedSettings&&renderer?.shadowMap)renderer.shadowMap.enabled=savedSettings.shadows;
      savedSettings=null;
    }
    function endSession() {
      if(active){completed.push(snapshot());if(completed.length>3)completed.shift();}
      active=false;prepared=false;session=null;lastAt=null;pendingMove=null;lastIntent=false;lastBody=null;discardQueries();restoreSettings();
      // No framebuffer or pixel-ratio change here. Desktop quality is the app's
      // responsibility after A-Frame has finished restoring its normal target.
    }
    function cancelPreparation() { if(!active){prepared=false;restoreSettings();} }
    function frame(at,meta={}) {
      if(!active)return;frameNumber++;pollGPU();
      const s=state(),stage=meta.stage??s.active,transitioning=meta.transitioning??isTransition(s);
      if(finite(at)&&finite(lastAt)&&at>lastAt&&!transitioning&&!lastTransition&&stage===lastStage){
        const interval=at-lastAt;add('intervals',interval,stage);current.frames++;bucket(stage).frames++;
        const rate=finite(session?.frameRate)?session.frameRate:rateState.actual;
        if(finite(rate)&&rate>0){
          if(interval>1000/rate){current.overBudget++;bucket(stage).overBudget++;}
          if(interval>1000/rate*1.5){current.missedIntervals++;bucket(stage).missedIntervals++;}
        }
      }
      lastAt=at;lastStage=stage;lastTransition=transitioning;
      if(frameNumber===2||frameNumber%120===0){display=displayInfo();rateState.actual=finite(session?.frameRate)?session.frameRate:null;}
      if(pendingMove&&at-pendingMove.at>4000){pendingMove=null;lastIntent=false;}
    }
    function observeInput(sample,settings={}) {
      if(!active)return;
      const intention=Math.hypot(sample?.x||0,sample?.y||0)>.01,reason=settings.blockedReason||null;
      if(reason){if(intention){input.blockedFrames++;input.blockedBy[reason]=(input.blockedBy[reason]||0)+1;}pendingMove=null;lastIntent=false;return;}
      if(intention&&!lastIntent){input.attempts++;pendingMove={at:clock(),frame:frameNumber,before:lastBody?{...lastBody}:null};}
      if(!intention)pendingMove=null;
      lastIntent=intention;
    }
    function recordLocomotion(body,reason=null,cpuMs=null,systems=null) {
      if(!active||!finite(body?.x)||!finite(body?.z))return;
      if(finite(cpuMs))add('movement',cpuMs,lastStage);
      if(finite(systems?.animation))add('animation',systems.animation,lastStage);
      if(finite(systems?.crowd))add('crowd',systems.crowd,lastStage);
      if(reason&&pendingMove){input.blockedBy[reason]=(input.blockedBy[reason]||0)+1;}
      if(pendingMove){
        const previous=pendingMove.before||lastBody;
        if(previous&&Math.hypot(body.x-previous.x,body.z-previous.z)>.0002){
          push(input.observedToMovementMs,clock()-pendingMove.at);push(input.observedToMovementFrames,frameNumber-pendingMove.frame);input.movementStarts++;pendingMove=null;
        }else if(!pendingMove.before)pendingMove.before={x:body.x,z:body.z};
      }
      lastBody={x:body.x,z:body.z};
    }
    function summarizeBucket(b) {
      const intervals=summarize(b.intervals);
      return {xrFrameIntervals:intervals,estimatedCallbackFps:intervals.meanMs?+(1000/intervals.meanMs).toFixed(2):null,
        overNominalBudgetFrames:b.overBudget,intervalsOverOneAndHalfBudgets:b.missedIntervals,observedFrames:b.frames,cpuRenderSubmission:summarize(b.submission),
        cpuLocomotion:summarize(b.movement),cpuCrowd:summarize(b.crowd),cpuSkinAnimation:summarize(b.animation),gpuElapsed:summarize(b.gpu)};
    }
    function snapshot() {
      const inputFrames=summarize(input.observedToMovementFrames);
      return {version:'14.4',profile:profile(),sessionNumber:entryNumber,framebuffer:{...framebuffer},
        nominalRate:{supported:rateState.supported.slice(),requested:rateState.requested,actual:rateState.actual,status:rateState.status},
        foveation:{...foveation},display,steady:summarizeBucket(current),
        stages:Array.from(stages,([stage,b])=>({stage,...summarizeBucket(b)})),resources:lastResources||resources(),
        gpuTimer:{supported:gpu.supported,status:gpu.status,samples:gpu.samples,pending:gpu.pending.length,disjointDiscarded:gpu.disjointDiscarded},
        input:{...input,observedToMovementMs:summarize(input.observedToMovementMs),observedToMovementFrames:{samples:inputFrames.samples,meanFrames:inputFrames.meanMs,p95Frames:inputFrames.p95Ms,maxFrames:inputFrames.maxMs},
          timingMeaning:'First application-observed stick intent to first virtual-body movement; excludes hardware, compositor and display latency.'},
        limits:['Nominal XR rate is a runtime setting, not measured headset FPS.','XR callback intervals exclude scene transitions and are not compositor/display timing.','CPU render submission time is not GPU time. GPU time is reported only from supported non-disjoint asynchronous timer queries.','Texture and geometry counts are resource counts, not GPU memory bytes.'],
        retainedCompletedSessions:completed.length};
    }
    const api={init,prepareSession,startSession,endSession,cancelPreparation,profile,frame,observeInput,recordLocomotion,snapshot};
    return api;
  }
  global.IC_VR_PERF=createMonitor();
  if(typeof module!=='undefined'&&module.exports)module.exports={createMonitor,supportedRates,summarize,SAFE};
})(typeof window!=='undefined'?window:globalThis);
