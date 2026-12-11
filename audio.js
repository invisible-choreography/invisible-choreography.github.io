/* Invisible Choreography · Prototype 14
 * Authentic, locally supplied CC0 field recordings. See AUDIO_CREDITS.md.
 * Two persistent streamed media elements, one AudioContext, no decoded long-loop
 * AudioBuffers, oscillators, synthetic footsteps or per-frame audio allocations.
 */
(function () {
  'use strict';
  const FADE_SECONDS = 0.65;
  const SOURCES = {
    sidewalk: 'assets/audio/nyc-sidewalk.mp3',
    street: 'assets/audio/nyc-w41-street.mp3',
    platform: 'assets/audio/subway-platform.mp3'
  };
  const STAGES = [
    {key: 'sidewalk', level: 0.72, lowpass: 18000},
    {key: 'platform', level: 0.72, lowpass: 18000},
    // The user supplied no moving-car recording. A quieter filtered platform
    // recording suggests transit ambience without fabricating source provenance.
    {key: 'platform', level: 0.42, lowpass: 1600},
    {key: 'platform', level: 0.72, lowpass: 18000},
    {key: 'street', level: 0.68, lowpass: 18000}
  ];
  let engine = null, currentStage = 0, muted = true, sequence = 0;
  let muteTimer = 0, hidden = false, listenerElapsed = 0, lastError = '';

  function emitStatus() {
    window.dispatchEvent(new CustomEvent('ic-audio-state', {detail: getStatus()}));
  }

  function ramp(parameter, target, seconds = FADE_SECONDS) {
    if (!engine) return;
    const now = engine.context.currentTime;
    if (parameter.cancelAndHoldAtTime) parameter.cancelAndHoldAtTime(now);
    else {
      parameter.cancelScheduledValues(now);
      parameter.setValueAtTime(parameter.value, now);
    }
    parameter.linearRampToValueAtTime(target, now + seconds);
  }

  function clearStop(layer) {
    if (layer.stopTimer) clearTimeout(layer.stopTimer);
    layer.stopTimer = 0;
  }

  function release(layer) {
    clearStop(layer);
    layer.media.pause();
    layer.media.removeAttribute('src');
    layer.media.load();
    layer.key = null;
    if (engine) {
      layer.gain.gain.cancelScheduledValues(engine.context.currentTime);
      layer.gain.gain.value = 0;
    }
  }

  async function init() {
    if (!engine) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) {
        lastError = 'This browser does not provide Web Audio.';
        emitStatus();
        return false;
      }
      try {
        const context = new AudioContext({latencyHint: 'interactive'});
        const output = context.createGain();
        output.gain.value = muted ? 0 : 0.8;
        output.connect(context.destination);
        const layers = [0, 1].map(() => {
          const media = new Audio();
          media.preload = 'none';
          media.loop = true;
          media.playsInline = true;
          media.disableRemotePlayback = true;
          const source = context.createMediaElementSource(media);
          const filter = context.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 18000;
          filter.Q.value = 0.4;
          const gain = context.createGain();
          gain.gain.value = 0;
          source.connect(filter).connect(gain).connect(output);
          return {media, source, filter, gain, key: null, stopTimer: 0};
        });
        engine = {context, output, layers, active: -1};
      } catch (error) {
        lastError = 'Audio could not start: ' + error.message;
        emitStatus();
        return false;
      }
    }
    try {
      if (engine.context.state === 'suspended') await engine.context.resume();
      if (!muted && !hidden) await cueStage();
      emitStatus();
      return true;
    } catch (error) {
      lastError = 'Select Sound On to enable audio: ' + error.message;
      emitStatus();
      return false;
    }
  }

  async function cueStage() {
    if (!engine || muted || hidden) return;
    const localEngine = engine;
    const config = STAGES[currentStage] || STAGES[0];
    const token = ++sequence;
    let index = engine.layers.findIndex(layer => layer.key === config.key);
    if (index < 0) index = engine.active === 0 ? 1 : 0;
    const layer = engine.layers[index];
    clearStop(layer);
    if (layer.key !== config.key) {
      release(layer);
      layer.key = config.key;
      layer.media.src = SOURCES[config.key];
      layer.media.load();
    }
    engine.active = index;
    ramp(layer.filter.frequency, config.lowpass, 0.4);
    try {
      await layer.media.play();
      if (engine !== localEngine || token !== sequence || muted || hidden) return;
      lastError = '';
      ramp(engine.output.gain, 0.8, 0.18);
      ramp(layer.gain.gain, config.level);
      for (let otherIndex = 0; otherIndex < engine.layers.length; otherIndex++) {
        if (otherIndex === index) continue;
        const other = engine.layers[otherIndex];
        clearStop(other);
        ramp(other.gain.gain, 0);
        other.stopTimer = setTimeout(() => {
          if (engine === localEngine && engine.active !== otherIndex) release(other);
        }, (FADE_SECONDS + 0.1) * 1000);
      }
      emitStatus();
    } catch (error) {
      // A rapid transition intentionally cancels the previous media request.
      if (engine !== localEngine || token !== sequence || error.name === 'AbortError') return;
      lastError = 'Audio could not play. Check the local audio files or select Sound On again.';
      console.warn('[IC audio]', error.message);
      emitStatus();
    }
  }

  function setStage(stage) {
    currentStage = Math.max(0, Math.min(4, Number(stage) || 0));
    if (engine && !muted && !hidden) void cueStage();
  }

  function setMuted(value) {
    muted = !!value;
    clearTimeout(muteTimer);
    if (!muted) {
      void init(); // Called from the desktop button or XR select user gesture.
    } else if (engine) {
      ++sequence;
      ramp(engine.output.gain, 0, 0.16);
      const localEngine = engine;
      muteTimer = setTimeout(() => {
        if (engine === localEngine && muted) for (const layer of engine.layers) layer.media.pause();
      }, 210);
    }
    emitStatus();
  }

  function setListenerPose(position, forward, up) {
    if (!engine || !position) return;
    const listener = engine.context.listener, now = engine.context.currentTime;
    const f = forward || {x: 0, y: 0, z: -1};
    const u = up || {x: 0, y: 1, z: 0};
    if (listener.positionX) {
      listener.positionX.setValueAtTime(position.x, now);
      listener.positionY.setValueAtTime(position.y, now);
      listener.positionZ.setValueAtTime(position.z, now);
      listener.forwardX.setValueAtTime(f.x, now);
      listener.forwardY.setValueAtTime(f.y, now);
      listener.forwardZ.setValueAtTime(f.z, now);
      listener.upX.setValueAtTime(u.x, now);
      listener.upY.setValueAtTime(u.y, now);
      listener.upZ.setValueAtTime(u.z, now);
    } else {
      listener.setPosition(position.x, position.y, position.z);
      listener.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  function tick(stage, player, vehicles, movementSpeed, direction, dt, headPose) {
    // These full stereo field recordings are diffuse ambience, not a car engine
    // attached to an arbitrary vehicle. No sound is triggered by a held key.
    if (!engine || muted || hidden) return;
    listenerElapsed += Number(dt) || 0;
    if (listenerElapsed < 0.05) return;
    listenerElapsed = 0;
    if (headPose && headPose.position) {
      setListenerPose(headPose.position, headPose.forward, headPose.up);
    } else if (player) {
      // Compatibility for older callers. P14 passes the actual tracked eye pose.
      setListenerPose({x: player.x, y: player.y + 1.65, z: player.z}, direction);
    }
  }

  function getStatus() {
    return {
      initialized: !!engine, muted, stage: currentStage, error: lastError,
      state: engine ? engine.context.state : 'not-started',
      source: STAGES[currentStage].key,
      mediaElements: engine ? engine.layers.length : 0,
      playingElements: engine ? engine.layers.filter(layer => !layer.media.paused).length : 0,
      decodedLoopBuffers: 0
    };
  }

  function dispose() {
    ++sequence;
    clearTimeout(muteTimer);
    if (!engine) return;
    for (const layer of engine.layers) {
      release(layer);
      layer.source.disconnect();
      layer.filter.disconnect();
      layer.gain.disconnect();
    }
    engine.output.disconnect();
    void engine.context.close();
    engine = null;
  }

  document.addEventListener('visibilitychange', () => {
    // An XR session can own presentation while its flat document is hidden.
    const immersive = document.querySelector('a-scene')?.is?.('vr-mode');
    hidden = document.hidden && !immersive;
    if (!engine) return;
    if (hidden) {
      ++sequence;
      for (const layer of engine.layers) layer.media.pause();
    } else if (!muted) void init();
  });
  window.addEventListener('pagehide', dispose);
  window.IC_AUDIO = {init, setStage, setMuted, tick, setListenerPose, getStatus, dispose};
})();
