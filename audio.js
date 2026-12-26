/* audio.js: everything is synthesised with the Web Audio API (no audio files). */
'use strict';
const Snd = (() => {
  let ctx, sfx, music, noiseBuf, engine, remote, skid, boost, musicTimer, step = 0, next = 0;
  let sfxVol = .8, musVol = .35;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
    sfx = ctx.createGain(); music = ctx.createGain(); sfx.connect(comp); music.connect(comp); volume(sfxVol, musVol);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    engine = makeEngine(); remote = makeEngine();
    skid = loop('bandpass', 1900, 7); boost = loop('lowpass', 900, 1);
    musicTimer = setInterval(sequence, 60);
  }
  function volume(s, m) { sfxVol = s; musVol = m; if (ctx) { sfx.gain.value = s; music.gain.value = m; } }
  function makeEngine() {
    const g = ctx.createGain(), f = ctx.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 3;
    f.connect(g); g.connect(sfx);
    const o = [['sawtooth', 1], ['square', .5], ['sawtooth', 1.505]].map(([type, mul]) => { const s = ctx.createOscillator(); s.type = type; s.frequency.value = 50 * mul; s.connect(f); s.start(); return { s, mul }; });
    return { g, f, o };
  }
  function loop(type, freq, q) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(sfx); s.start(); return g;
  }
  function setEngine(e, speedFrac, throttle, vol) {
    if (!ctx) return;
    const gear = speedFrac * 4, rev = speedFrac < .02 ? 0 : .3 + (gear % 1) * .7 + Math.floor(Math.min(gear, 3)) * .22;
    const hz = 42 + rev * 62, t = ctx.currentTime;
    for (const o of e.o) o.s.frequency.setTargetAtTime(hz * o.mul, t, .05);
    e.f.frequency.setTargetAtTime(280 + rev * 700 + throttle * 450, t, .08);
    e.g.gain.setTargetAtTime(vol * (.07 + throttle * .05), t, .08);
  }
  const drive = (speedFrac, throttle, drifting, boosting, on) => {
    if (!ctx) return;
    setEngine(engine, speedFrac, throttle, on ? 1 : 0);
    skid.gain.setTargetAtTime(on ? drifting * .16 : 0, ctx.currentTime, .05);
    boost.gain.setTargetAtTime(on && boosting ? .4 : 0, ctx.currentTime, .08);
  };
  const other = (speedFrac, dist, on) => setEngine(remote, speedFrac, .5, on ? Math.max(0, 1 - dist / 80) * .7 : 0);

  function tone(type, f0, f1, dur, vol, at = 0, out = sfx) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .02);
  }
  function burst(freq, f1, dur, vol, type = 'lowpass') {
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfx); s.start(t, Math.random()); s.stop(t + dur + .02);
  }
  const FX = {
    gun: v => { burst(3800, 500, .09, .5 * v); tone('square', 190, 60, .07, .25 * v); },
    rocket: v => { burst(600, 3200, .5, .5 * v, 'bandpass'); tone('sawtooth', 140, 50, .4, .3 * v); },
    energy: v => { tone('sawtooth', 950, 90, .45, .4 * v); tone('sine', 1900, 200, .3, .25 * v); },
    explode: v => { burst(1800, 60, 1.3, 1.1 * v); tone('sine', 110, 28, .9, .8 * v); },
    hit: v => { burst(5000, 1500, .06, .4 * v, 'highpass'); tone('triangle', 900, 200, .1, .3 * v); },
    crash: v => { burst(900, 120, .28, .8 * v); tone('square', 90, 35, .18, .3 * v); },
    pickup: v => [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, .14, .3 * v, i * .06)),
    mine: v => { tone('square', 700, 700, .07, .2 * v); tone('square', 500, 500, .09, .2 * v, .1); },
    reload: v => { tone('square', 260, 180, .05, .2 * v); tone('square', 420, 300, .05, .2 * v, .18); },
    ui: v => tone('triangle', 640, 960, .07, .18 * v),
    warn: v => tone('square', 880, 870, .12, .14 * v)
  };
  const play = (name, vol = 1) => { if (ctx && vol > .02 && ctx.state === 'running') FX[name](vol); };
  function sequence() { // dark synth bass and drum loop
    if (!ctx || ctx.state !== 'running' || musVol <= 0) return;
    if (next < ctx.currentTime) next = ctx.currentTime + .05;
    const bass = [55, 55, 65.4, 55, 49, 49, 73.4, 65.4];
    while (next < ctx.currentTime + .2) {
      const at = next - ctx.currentTime, f = bass[(step >> 3) % 8];
      if (step % 2 === 0) tone('sawtooth', f, f * .98, .18, .16, at, music);
      if (step % 4 === 0) tone('sine', 120, 35, .18, .55, at, music);
      if (step % 8 === 4) tone('triangle', 220, 90, .12, .3, at, music);
      if (step % 16 === 0) tone('triangle', f * 4, f * 4, 1.6, .08, at, music);
      step++; next += .15;
    }
  }
  return { init, volume, play, drive, other };
})();
