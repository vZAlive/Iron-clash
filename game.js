/* game.js: state machine, rendering, vehicle physics, host-authoritative combat, camera, HUD, input. */
'use strict';
(() => {
const T = THREE, V3 = T.Vector3, $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
const r2 = v => Math.round(v * 100) / 100;

/* ---------- settings ---------- */
const defaults = { name: 'Driver' + (100 + Math.random() * 900 | 0), car: 0, gfx: 'auto', controls: 'classic', map: 'foundry', sfx: 80, music: 30, aim: 100, steer: 100, camDist: 100, fps: false, respawn: 15, shake: true };
let cfg = Object.assign({}, defaults);
try { Object.assign(cfg, JSON.parse(localStorage.getItem('ironclash') || '{}')); } catch (e) { /* storage blocked */ }
// Auto picks a starting level from the device; the frame loop lowers it if the frame rate drops.
const autoLevel = () => !touch ? 2 : (navigator.deviceMemory || 4) >= 6 && (navigator.hardwareConcurrency || 4) >= 8 ? 2 : 1;
let level = cfg.gfx === 'auto' ? autoLevel() : clamp(+cfg.gfx || 0, 0, 3);
const save = () => { try { localStorage.setItem('ironclash', JSON.stringify(cfg)); } catch (e) { /* storage blocked */ } };

/* ---------- weapons ---------- */
const WEAPONS = [
  { name: 'MACHINE GUN', cd: .1, speed: 150, dmg: 17, mag: 60, reload: 1.6, life: 1.1, sound: 'gun' },
  { name: 'ROCKETS', cd: .85, speed: 58, dmg: 190, splash: 9, mag: 6, reload: 2.6, life: 3, sound: 'rocket' },
  { name: 'ENERGY CANNON', cd: 1.6, speed: 90, dmg: 110, chargeDmg: 190, mag: 4, reload: 2.4, life: 2, sound: 'energy' }
];
const MINE = { cd: 8, life: 25, dmg: 240, radius: 3.2 };

/* ---------- renderer & scenes ---------- */
let renderer, scene, camera, pipeline, sun, hemi, skyMesh, mapRoot, world, fx, envMap, air, starsGot = 0, checkpoint = null;
let garage, garageCam, garageCar = null;
let state = 'LOADING', mode = 'free', online = false, pendingMode = 'free';
const me = makePlayer(0), foe = makePlayer(1);
let targets = [], pickups = [], mines = [], shots = [], shotSeq = 0;
let score = [0, 0], rematchReady = [false, false], matchTime = 0;

function makePlayer(i) {
  return { i, name: '', car: null, type: 0, spec: null, pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, roll: 0, aim: 0, steer: 0,
    hp: 1, max: 1, alive: false, ground: true, boost: 1, weapon: 0, ammo: [60, 6, 4], reloading: 0, cool: 0, mineCool: 0, charge: 0,
    buffs: { speed: 0, shield: 0, damage: 0, rapid: 0 }, invuln: 0, drift: 0, boosting: false, braking: false,
    sus: 0, susV: 0, leanX: 0, leanZ: 0, wheelSpin: 0, lastSkid: [null, null], snaps: [], seq: -1, ramCool: 0, serverCool: [0, 0, 0], serverAmmo: [60, 6, 4], serverReload: [0, 0, 0] };
}

function boot() {
  renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: level === 0 && !touch, powerPreference: 'high-performance' });
  renderer.outputEncoding = T.sRGBEncoding; renderer.toneMappingExposure = .95;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  pipeline = new GFX.Pipeline(renderer);
  const steps = [
    ['Forging textures…', () => A.materials()],
    ['Lighting the sky…', () => { envMap = A.environment(renderer); }],
    ['Building the arena…', () => buildScene()],
    ['Tuning engines…', () => buildGarage()],
    ['Warming up graphics…', () => { applySettings(); warmUp(); }],
    ['Ready', () => { bindUI(); bindInput(); setState('MAIN_MENU'); showCar(cfg.car); requestAnimationFrame(frame); }]
  ];
  let i = 0;
  const next = () => {
    $('loadText').textContent = steps[i][0]; $('loadBar').style.width = (i + 1) / steps.length * 100 + '%';
    setTimeout(() => { steps[i][1](); if (++i < steps.length) next(); else $('loading').classList.add('gone'); }, 60);
  };
  next();
}

// compile every shader before the first match, so joining a game does not freeze the device
function warmUp() {
  const cars = A.SPECS.map((s, i) => { const c = A.makeCar(i); scene.add(c); return c; });
  renderer.setRenderTarget(pipeline.active ? pipeline.hdr : null);
  renderer.compile(scene, camera);
  cars.forEach(c => { scene.remove(c); A.dispose(c); });
  renderer.setRenderTarget(null);
}
/* ---------- maps ---------- */
function loadMap(id) {
  if (world && world.id === id) return;
  if (mapRoot) { // free everything except the materials shared between maps
    const shared = new Set([A.materials(), MAPS.mats()].flatMap(m => Object.values(m).flat()));
    scene.remove(mapRoot);
    mapRoot.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => shared.has(m) || m.dispose()); });
  }
  mapRoot = new T.Group(); scene.add(mapRoot);
  world = A.buildArena(mapRoot, level > 0, id);
  air = GFX.atmosphere(mapRoot, world, level);
  pickups = world.pickups.map(([x, y, z], i) => {
    const type = i % 5, mesh = A.makePickup(type); mesh.position.set(x, y, z); mapRoot.add(mesh);
    return { i, type, x, y, z, mesh, on: true, timer: 0 };
  });
  world.starMeshes = world.stars.map(([x, y, z]) => { const m = makeStar(); m.position.set(x, y + 1.8, z); mapRoot.add(m); return m; });
  applyTheme();
}
function makeStar() {
  const shape = new T.Shape();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? .55 : 1.3; i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const g = new T.ExtrudeGeometry(shape, { depth: .3, bevelEnabled: false }); g.translate(0, 0, -.15);
  return new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xffd23d, emissive: 0xffb000, emissiveIntensity: 1.6 }));
}
function applyTheme() {
  const th = world.theme, post = pipeline.supported && level > 0;
  scene.fog.color.set(th.fog); if (post) scene.fog.color.convertSRGBToLinear(); scene.fog.density = th.density;
  sun.color.set(th.sun); sun.intensity = th.sunI; hemi.color.set(th.hemi); hemi.groundColor.set(th.hemiGround); hemi.intensity = th.hemiI;
  skyMesh.material.uniforms.tint.value.set(...th.sky);
  document.body.classList.toggle('peaceful', !!world.peaceful);
}
function updateStars(dt) {
  world.starMeshes.forEach(m => {
    if (!m.visible) return;
    m.rotation.y += dt * 2.5;
    if (!me.alive || Math.hypot(me.pos.x - m.position.x, me.pos.z - m.position.z) > 3.4 || Math.abs(me.pos.y + 1.8 - m.position.y) > 3) return;
    m.visible = false; starsGot++; Snd.play('pickup');
    if (me.ground) checkpoint = { x: me.pos.x, y: me.pos.y, z: me.pos.z, yaw: me.yaw };
    for (let i = 0; i < 24; i++) fx.fire.emit(m.position.x, m.position.y, m.position.z, (Math.random() - .5) * 10, Math.random() * 8, (Math.random() - .5) * 10, .7, .9, .1, 0xffd23d, 1, 6);
    toast(starsGot === world.starMeshes.length ? 'ALL STARS COLLECTED!' : `STAR ${starsGot} / ${world.starMeshes.length}`);
  });
}
function returnToCheckpoint() {
  if (!world.peaceful || !inMatch() || !me.alive) return;
  const s = world.spawns[online ? me.i : 0], c = checkpoint || { x: s[0], y: 0, z: s[1], yaw: s[2] };
  me.pos.set(c.x, c.y, c.z); me.vel.set(0, 0, 0); me.yaw = c.yaw; me.ground = true; me.lastSkid = [null, null];
  camYaw = c.yaw; camPos.set(c.x - Math.sin(c.yaw) * 12, c.y + 5, c.z - Math.cos(c.yaw) * 12);
  if (state === 'PAUSED') resume();
}
function buildScene() {
  scene = new T.Scene(); scene.environment = envMap; scene.fog = new T.FogExp2(0x8d7265, .0048);
  camera = new T.PerspectiveCamera(62, 1, .3, 900);
  skyMesh = A.sky(); scene.add(skyMesh);
  hemi = new T.HemisphereLight(0x9db6e8, 0x54402e, .42); scene.add(hemi);
  sun = new T.DirectionalLight(0xffc48a, 2.7); sun.position.copy(GFX.SUN).multiplyScalar(80); scene.add(sun, sun.target);
  const c = sun.shadow.camera; c.left = c.bottom = -38; c.right = c.top = 38; c.far = 200; sun.shadow.bias = -.0005; sun.shadow.normalBias = .03;
  fx = new FX(scene, Math.min(level, 2));
  loadMap(MAPS.list[cfg.map] ? cfg.map : 'foundry');
  buildProjectilePool();
}
function buildGarage() {
  garage = new T.Scene(); garage.environment = envMap; garage.background = new T.Color(0x0b0d11); garage.fog = new T.Fog(0x0b0d11, 16, 40);
  garageCam = new T.PerspectiveCamera(36, 1, .1, 100);
  const M = A.materials();
  const floorMat = M.concrete.clone(); floorMat.roughness = .42; floorMat.metalness = .3; floorMat.color.set(0x5a5d66);
  const floor = new T.Mesh(new T.CircleGeometry(30, 48), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; garage.add(floor);
  const pod = new T.Mesh(new T.CylinderGeometry(4.3, 4.6, .35, 48), M.plate); pod.position.y = .17; pod.receiveShadow = true; garage.add(pod);
  const ring = new T.Mesh(new T.TorusGeometry(4.45, .05, 8, 80), new T.MeshBasicMaterial({ color: 0xff8a1f })); ring.rotation.x = Math.PI / 2; ring.position.y = .36; garage.add(ring);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2, p = new T.Mesh(new T.BoxGeometry(6, 8, .4), M.container[i % 5]); p.position.set(Math.cos(a) * 17, 4, Math.sin(a) * 17); p.lookAt(0, 4, 0); garage.add(p);
    const l = new T.Mesh(new T.BoxGeometry(.18, 6, .18), M.lamp); l.position.set(Math.cos(a + .35) * 16, 4, Math.sin(a + .35) * 16); garage.add(l);
  }
  garage.add(new T.HemisphereLight(0x8fa4c8, 0x201810, .5));
  for (const [x, y, z, col, I] of [[6, 9, 6, 0xffffff, 1.6], [-9, 5, -3, 0xff7a20, 1.3], [3, 4, -9, 0x3a8cff, 1.3]]) {
    const l = new T.SpotLight(col, I, 45, .65, .6); l.position.set(x, y, z); if (I > 1.5) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); } garage.add(l);
  }
}
function showCar(type) {
  if (garageCar) { garage.remove(garageCar); A.dispose(garageCar); }
  garageCar = A.makeCar(type); garageCar.position.y = .35; garageCar.userData.beam.visible = false;
  garageCar.userData.weapons.forEach((w, i) => w.visible = i === A.SPECS[type].weapon); garage.add(garageCar);
}

/* ---------- settings ---------- */
function applySettings() {
  renderer.shadowMap.enabled = level > 0;
  const size = [1024, 1024, touch ? 1536 : 2048, touch ? 2048 : 4096][level];
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  sun.castShadow = level > 0;
  const post = pipeline.supported && level > 0;
  renderer.toneMapping = post ? T.NoToneMapping : T.ACESFilmicToneMapping; // the post pass tone-maps HDR itself
  applyTheme();
  air.setLevel(level);
  for (const s of [scene, garage]) s.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
  fx.smoke.mat.uniforms.lin.value = fx.fire.mat.uniforms.lin.value = post ? 2.2 : 1;
  renderScale = 1;
  Snd.volume(cfg.sfx / 100, cfg.music / 100);
  $('fps').hidden = !cfg.fps;
  applyControls();
  resize();
}
function applyControls() {
  releaseInput();
  document.body.classList.toggle('joymode', cfg.controls === 'joystick');
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, [.85, 1.15, 1.4, 1.9][level]) * renderScale;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  pipeline.setup(level, Math.floor(w * ratio), Math.floor(h * ratio));
  for (const c of [camera, garageCam]) if (c) { c.aspect = w / h; c.updateProjectionMatrix(); }
}

/* ---------- state machine & screens ---------- */
const SCREENS = { MAIN_MENU: 'menu', VEHICLE_SELECTION: 'garage', MULTIPLAYER_LOBBY: 'lobby', CONNECTING: 'lobby', WAITING_FOR_PLAYER: 'lobby', PAUSED: 'pause', PLAYER_DESTROYED: 'result', MATCH_FINISHED: 'result' };
let overlay = null; // settings / help shown above another screen
const inMatch = () => ['PLAYING', 'PAUSED', 'PLAYER_DESTROYED', 'MATCH_FINISHED'].includes(state);
function setState(s) {
  state = s; overlay = null; refreshScreens();
  if (s !== 'PLAYING') { releaseInput(); if (document.pointerLockElement) document.exitPointerLock(); }
}
function refreshScreens() {
  const active = overlay || SCREENS[state];
  document.querySelectorAll('.screen').forEach(e => e.classList.toggle('show', e.id === active));
  document.body.classList.toggle('ingame', inMatch());
  document.body.classList.toggle('playing', state === 'PLAYING' && !overlay);
}
function goFullscreen() {
  if (!touch) return;
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {});
  try { if (!document.fullscreenElement && req) Promise.resolve(req.call(el, { navigationUI: 'hide' })).then(lock).catch(() => {}); else lock(); } catch (e) { /* unsupported (iPhone Safari) */ }
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else { const el = document.documentElement, f = el.requestFullscreen || el.webkitRequestFullscreen; if (f) Promise.resolve(f.call(el)).catch(() => {}); else toast('Full screen is not supported here. On iPhone use Share → Add to Home Screen.'); }
}

function bindUI() {
  document.addEventListener('pointerdown', () => Snd.init(), { capture: true });
  document.addEventListener('keydown', () => Snd.init(), { capture: true });
  document.querySelectorAll('button').forEach(b => b.addEventListener('click', () => Snd.play('ui')));
  const on = (id, fn) => $(id).addEventListener('click', fn);
  on('bPlay', () => { overlay = 'modes'; refreshScreens(); });
  on('mFree', () => openLobby('free')); on('mSurvival', () => openLobby('survival'));
  on('mPractice', () => { goFullscreen(); startMatch('practice', 0); });
  on('bMulti', () => openLobby('free'));
  on('bGarage', () => { setState('VEHICLE_SELECTION'); selectCar(cfg.car); });
  on('bSettings', () => openOverlay('settings')); on('bHelp', () => openOverlay('help'));
  on('bPauseSettings', () => openOverlay('settings')); on('bPauseHelp', () => openOverlay('help'));
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => {
    if (overlay) { overlay = null; refreshScreens(); } else { Net.close(); setState('MAIN_MENU'); showCar(cfg.car); }
  }));
  on('bCreate', () => {
    goFullscreen(); online = true; setState('CONNECTING'); $('roomBox').hidden = true; lobbyBusy(true); Net.create();
  });
  on('bJoin', join);
  $('codeIn').addEventListener('input', e => e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6));
  $('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
  on('bCancel', () => { Net.close(); openLobby(pendingMode); });
  on('bCopy', () => {
    const done = () => { $('bCopy').textContent = 'COPIED ✓'; setTimeout(() => $('bCopy').textContent = 'COPY ROOM ID', 1500); };
    const fallback = () => { const t = document.createElement('textarea'); t.value = Net.code; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done(); };
    navigator.clipboard ? navigator.clipboard.writeText(Net.code).then(done, fallback) : fallback();
  });
  on('bResume', resume); on('bPause', pause);
  on('bLeave', leave); on('bQuit', leave);
  on('bAgain', again);
  on('bFull', toggleFullscreen); on('bFullMenu', toggleFullscreen);
  $('nameIn').value = cfg.name;
  $('nameIn').addEventListener('change', e => { cfg.name = e.target.value.replace(/[<>]/g, '').trim().slice(0, 14) || defaults.name; e.target.value = cfg.name; save(); });
  for (const key of ['gfx', 'controls', 'sfx', 'music', 'aim', 'steer', 'camDist', 'respawn', 'fps', 'shake']) {
    const el = $('s_' + key), check = el.type === 'checkbox';
    if (check) el.checked = cfg[key]; else el.value = cfg[key];
    const text = key === 'gfx' || key === 'controls';
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      cfg[key] = check ? el.checked : text ? el.value : +el.value; save();
      if (key === 'gfx') { level = cfg.gfx === 'auto' ? autoLevel() : +cfg.gfx; applySettings(); }
      else if (key === 'controls') applyControls();
      else { Snd.volume(cfg.sfx / 100, cfg.music / 100); $('fps').hidden = !cfg.fps; }
    });
  }
  on('bCheckpoint', returnToCheckpoint); on('bReset', returnToCheckpoint);
  document.querySelectorAll('.mapList').forEach(list => Object.entries(MAPS.list).forEach(([id, m]) => {
    const b = document.createElement('button'); b.className = 'mapBtn'; b.dataset.map = id; b.innerHTML = `<b>${m.name}</b><small>${m.note}</small>`;
    b.addEventListener('click', () => { Snd.play('ui'); cfg.map = id; save(); markMap(); }); list.appendChild(b);
  }));
  markMap();
  A.SPECS.forEach((s, i) => {
    const b = document.createElement('button'); b.className = 'carTab'; b.innerHTML = `<b>${s.name}</b><small>${s.cls}</small>`;
    b.addEventListener('click', () => { Snd.play('ui'); selectCar(i); }); $('carTabs').appendChild(b);
  });
  window.addEventListener('resize', resize);
  document.addEventListener('fullscreenchange', () => setTimeout(resize, 100));
}
function markMap() { document.querySelectorAll('.mapBtn').forEach(b => b.classList.toggle('sel', b.dataset.map === cfg.map)); }
function openOverlay(n) { overlay = n; refreshScreens(); }
function openLobby(m) {
  pendingMode = m; setState('MULTIPLAYER_LOBBY'); $('roomBox').hidden = true; lobbyBusy(false);
  $('lobbyMode').textContent = m === 'survival' ? 'SURVIVAL COMBAT · one life each' : 'FREE COMBAT · unlimited respawns';
  status('Create a room and share the 6-digit code, or enter your friend\'s code.');
}
function lobbyBusy(b) { $('bCreate').disabled = $('bJoin').disabled = $('codeIn').disabled = b; $('bCancel').hidden = !b; $('spinner').hidden = !b; }
function status(text, bad) { $('status').textContent = text; $('status').classList.toggle('bad', !!bad); }
function join() {
  const code = $('codeIn').value;
  if (!/^\d{6}$/.test(code)) return status('Enter the 6-digit room code.', true);
  goFullscreen(); online = true; setState('CONNECTING'); lobbyBusy(true); Net.join(code);
}
function selectCar(i) {
  cfg.car = i; save(); showCar(i);
  const s = A.SPECS[i];
  document.querySelectorAll('.carTab').forEach((b, k) => b.classList.toggle('sel', k === i));
  const bar = (label, v, max) => `<div class="stat"><span>${label}</span><i><u style="width:${v / max * 100}%"></u></i></div>`;
  $('carStats').innerHTML = `<h3>${s.name}</h3><p>${WEAPONS[s.weapon].name} primary</p>` +
    bar('Top speed', s.speed, 47) + bar('Acceleration', s.accel, 31) + bar('Handling', s.turn * s.grip, 25) + bar('Braking', s.brake, 46) + bar('Armour', s.hp, 1600) + bar('Weight', s.mass, 2.6);
}

/* ---------- networking glue ---------- */
Net.on.status = (text, code) => {
  status(text);
  if (code) { $('roomBox').hidden = false; $('roomCode').textContent = code; setState('WAITING_FOR_PLAYER'); lobbyBusy(true); }
};
Net.on.failed = reason => {
  Net.close(); if (inMatch()) cleanupMatch();
  openLobby(pendingMode); status(reason, true);
};
Net.on.open = () => {
  $('netLost').hidden = true;
  if (!Net.isHost) Net.send({ t: 'hello', v: 1, name: cfg.name, car: cfg.car });
  else status('Friend connected. Loading arena…');
};
Net.on.lost = (reason, left) => {
  if (!inMatch()) { if (Net.isHost) { status('Player dropped. Waiting for a friend…'); } else Net.on.failed(reason); return; }
  $('netLost').hidden = false; releaseInput();
  $('lostText').textContent = left ? reason + '.' : reason + (Net.isHost ? '. Room ' + Net.code + ' stays open so your friend can rejoin.' : '. Trying to reconnect…');
  foe.alive = false; if (foe.car) foe.car.visible = false;
};
const num = (v, a, b) => Number.isFinite(v) ? clamp(v, a, b) : 0;
const vec = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const carId = v => Number.isInteger(v) && A.SPECS[v] ? v : 0;
Net.on.data = d => Net.isHost ? hostReceive(d) : guestReceive(d);

function hostReceive(d) {
  if (d.t === 'hello') {
    foe.name = String(d.name || 'Friend').replace(/[<>]/g, '').slice(0, 14);
    startMatch(pendingMode, 0, carId(d.car));
    Net.send({ t: 'start', mode, map: world.id, name: cfg.name, car: me.type, you: carId(d.car), pickups: pickups.map(p => p.on), score });
    sendSpawn(1);
    return;
  }
  if (!inMatch() || !foe.car) return;
  if (d.t === 's') return receiveSnap(d);
  if (d.t === 'fire') {
    const w = d.w | 0;
    if (!foe.alive || !WEAPONS[w] || !vec(d.p) || !vec(d.d) || typeof d.id !== 'string') return;
    const origin = new V3(...d.p), dir = new V3(...d.d).normalize();
    if (origin.distanceTo(foe.pos) > 14 || !dir.lengthSq()) return;
    hostFire(foe, w, origin, dir, num(d.c, 0, 1), d.id.slice(0, 12));
  }
  if (d.t === 'mine') hostMine(foe);
  if (d.t === 'respawn' && mode === 'free' && !foe.alive) sendSpawn(1);
  if (d.t === 'rematch' && state === 'MATCH_FINISHED') { rematchReady[1] = true; checkRematch(); }
}
function guestReceive(d) {
  if (d.t === 'start') {
    foe.name = String(d.name || 'Host').replace(/[<>]/g, '').slice(0, 14);
    startMatch(d.mode === 'survival' ? 'survival' : 'free', 1, carId(d.car), carId(d.you), String(d.map));
    (d.pickups || []).forEach((on, i) => pickups[i] && setPickup(pickups[i], on));
    if (d.score) score = [d.score[0] | 0, d.score[1] | 0];
    return;
  }
  if (!inMatch()) return;
  const who = d.who === 1 ? me : foe; // index 1 is the guest
  switch (d.t) {
    case 's': receiveSnap(d); break;
    case 'shot': if (vec(d.p) && vec(d.d)) { const o = d.o === 1 ? me : foe; spawnShot(d.id, o, d.w, new V3(...d.p), new V3(...d.d), d.c, false); muzzleFx(d.w, new V3(...d.p), new V3(...d.d)); } break;
    case 'end': endShot(d.id, d.p, d.hit); break;
    case 'hp': who.invuln = 0; applyHealth(who, d.hp, d.from && vec(d.from) ? d.from : null, d.amt, d.p); break;
    case 'dead': onDeath(who, d.by); if (d.score) score = d.score; break;
    case 'push': push(me, d.x, d.z, d.y); break;
    case 'spawn': spawn(who, d.x, d.z, d.yaw); break;
    case 'mineAdd': addMine(d.id, d.x, d.y, d.z, d.o); break;
    case 'mineEnd': removeMine(d.id, d.boom); break;
    case 'take': if (pickups[d.i]) { setPickup(pickups[d.i], false); collectFx(who, pickups[d.i]); } break;
    case 'spawnP': if (pickups[d.i]) setPickup(pickups[d.i], true); break;
    case 'buff': who.buffs = Object.assign(who.buffs, d.b); break;
  }
}
function sendState() {
  const u = me;
  Net.send({ t: 's', n: ++shotSeq, a: [u.pos.x, u.pos.y, u.pos.z, u.yaw, u.pitch, u.roll, u.vel.x, u.vel.y, u.vel.z, u.steer, u.aim, (u.braking ? 1 : 0) | (u.boosting ? 2 : 0) | (u.ground ? 4 : 0), u.drift, u.weapon].map(r2) });
}
function receiveSnap(d) {
  const a = d.a; if (!Array.isArray(a) || a.length !== 14 || !a.every(Number.isFinite) || d.n <= foe.seq) return;
  foe.seq = d.n;
  const h = world.half; a[0] = clamp(a[0], -h, h); a[1] = clamp(a[1], 0, 60); a[2] = clamp(a[2], -h, h);
  foe.snaps.push({ at: performance.now(), a }); if (foe.snaps.length > 12) foe.snaps.shift();
  foe.weapon = a[13] | 0;
}
function interpolateFoe() {
  const s = foe.snaps; if (!s.length) return;
  const t = performance.now() - 100;
  let i = s.length - 1; while (i > 0 && s[i].at > t) i--;
  const p = s[i], n = s[i + 1];
  if (n) {
    const k = clamp((t - p.at) / Math.max(1, n.at - p.at), 0, 1), L = (j) => p.a[j] + (n.a[j] - p.a[j]) * k, W = j => p.a[j] + wrap(n.a[j] - p.a[j]) * k;
    foe.pos.set(L(0), L(1), L(2)); foe.yaw = W(3); foe.pitch = L(4); foe.roll = L(5); foe.vel.set(L(6), L(7), L(8)); foe.steer = L(9); foe.aim = W(10);
  } else { // short extrapolation when a packet is late
    const e = clamp((t - p.at) / 1000, 0, .2), a = p.a;
    foe.pos.set(a[0] + a[6] * e, a[1] + a[7] * e, a[2] + a[8] * e); foe.yaw = a[3]; foe.pitch = a[4]; foe.roll = a[5]; foe.vel.set(a[6], a[7], a[8]); foe.steer = a[9]; foe.aim = a[10];
  }
  const a = (n || p).a; foe.braking = !!(a[11] & 1); foe.boosting = !!(a[11] & 2); foe.ground = !!(a[11] & 4); foe.drift = a[12];
}

/* ---------- match lifecycle ---------- */
function setCar(p, type, stripe) {
  if (p.car) { scene.remove(p.car); A.dispose(p.car); }
  p.type = type; p.spec = A.SPECS[type]; p.car = A.makeCar(type, stripe); scene.add(p.car);
  p.max = p.hp = p.spec.hp; 
}
function cleanupMatch() {
  for (const p of [me, foe]) if (p.car) { scene.remove(p.car); A.dispose(p.car); p.car = null; p.alive = false; }
  targets.forEach(t => { scene.remove(t.car); A.dispose(t.car); }); targets = [];
  mines.forEach(m => scene.remove(m.mesh)); mines = [];
  shots.forEach(s => { s.on = false; s.mesh.visible = false; });
  pickups.forEach(p => setPickup(p, true)); fx.clearMarks(); $('netLost').hidden = true; $('feed').innerHTML = '';
}
function startMatch(m, myIndex, foeType, myType, map = cfg.map) {
  cleanupMatch();
  map = MAPS.list[map] ? map : 'foundry';
  if (map !== world.id) { loadMap(map); warmUp(); }
  world.starMeshes.forEach(s => s.visible = true); starsGot = 0; checkpoint = null;
  if (world.peaceful && m === 'survival') m = 'free'; // nothing to survive without weapons
  mode = m; online = m !== 'practice'; matchTime = 0; score = [0, 0]; rematchReady = [false, false];
  me.i = myIndex; foe.i = 1 - myIndex; me.name = cfg.name;
  setCar(me, myType === undefined ? cfg.car : myType, myIndex ? 0x29b6ff : 0xff8a1f);
  if (online) setCar(foe, foeType, myIndex ? 0xff8a1f : 0x29b6ff);
  else { // practice: stationary target dummies, never presented as players
    foe.name = 'TARGETS';
    targets = (world.peaceful ? [] : [[0, -55], [14, -66], [-16, -70]]).map(([x, z], i) => {
      const car = A.makeCar(i === 1 ? 2 : 0, 0xffee00); car.userData.paint.color.set(0x777044); car.position.set(x, 0, z); car.rotation.y = i; scene.add(car);
      return { target: true, pos: new V3(x, 0, z), vel: new V3(), yaw: i, hp: 600, max: 600, alive: true, car, buffs: { shield: 0 }, invuln: 0, spec: A.SPECS[0], timer: 0, name: 'Target' };
    });
  }
  setState('PLAYING'); goFullscreen();
  const s = world.spawns[online ? myIndex : 0]; spawn(me, s[0], s[1], s[2]);
  if (online) { const o = world.spawns[1 - myIndex]; spawn(foe, o[0], o[1], o[2]); }
  $('meName').textContent = me.name; $('foeName').textContent = foe.name;
  camYaw = me.yaw; camPos.set(me.pos.x, 6, me.pos.z - 10);
  toast(world.peaceful ? 'SKY PARK: drive, jump and collect the stars' : mode === 'practice' ? 'PRACTICE: shoot the yellow targets' : mode === 'survival' ? 'SURVIVAL: one life. Make it count.' : 'FREE COMBAT: hunt your opponent');
}
function sendSpawn(i) { // host picks the spawn point farthest from the other car
  const p = i === me.i ? me : foe, other = p === me ? foe : me;
  let best = world.spawns[0], bd = -1;
  for (const s of world.spawns) { const d = other.alive ? Math.hypot(s[0] - other.pos.x, s[1] - other.pos.z) + Math.random() * 30 : Math.random(); if (d > bd) { bd = d; best = s; } }
  spawn(p, best[0], best[1], best[2]); p.serverAmmo = WEAPONS.map(w => w.mag); p.serverReload = [0, 0, 0];
  if (online) Net.send({ t: 'spawn', who: i, x: best[0], z: best[1], yaw: best[2] });
}
function spawn(p, x, z, yaw) {
  p.pos.set(x, 0, z); p.vel.set(0, 0, 0); p.yaw = yaw; p.pitch = p.roll = p.aim = 0; p.hp = p.max; p.alive = true; p.invuln = 3; p.boost = 1;
  p.ammo = WEAPONS.map(w => w.mag); p.reloading = p.cool = p.charge = p.mineCool = 0; p.weapon = p.spec.weapon; p.snaps.length = 0; p.lastSkid = [null, null];
  for (const k in p.buffs) p.buffs[k] = 0;
  p.car.visible = true; p.car.position.copy(p.pos); p.car.rotation.set(0, yaw, 0);
  if (p === me) { aimOff = 0; if (state === 'PLAYER_DESTROYED' || state === 'MATCH_FINISHED') setState('PLAYING'); }
  $('netLost').hidden = true;
}
function leave() { Net.close(); cleanupMatch(); online = false; setState('MAIN_MENU'); showCar(cfg.car); }
function pause() { if (state === 'PLAYING') setState('PAUSED'); }
function resume() { if (state === 'PAUSED') { setState('PLAYING'); goFullscreen(); } }
function again() {
  if (mode === 'practice') return sendSpawn(0);
  if (!Net.connected) return toast('Opponent is not connected.');
  if (mode === 'free') { if (Net.isHost) sendSpawn(0); else Net.send({ t: 'respawn' }); return; }
  $('bAgain').disabled = true; $('resultSub').textContent = 'Waiting for your opponent to accept the rematch…';
  if (Net.isHost) { rematchReady[0] = true; checkRematch(); } else Net.send({ t: 'rematch' });
}
function checkRematch() {
  if (!rematchReady[0] || !rematchReady[1]) { if (rematchReady[1]) toast(foe.name + ' wants a rematch'); return; }
  const sc = score.slice();
  startMatch(mode, 0, foe.type, undefined, world.id); score = sc;
  Net.send({ t: 'start', mode, map: world.id, name: cfg.name, car: me.type, you: foe.type, pickups: pickups.map(p => p.on), score });
  sendSpawn(1);
}

/* ---------- input ---------- */
const keys = {}, pad = { steer: 0, gas: 0, rev: 0, drift: 0, fire: 0, boost: 0 };
let fireTap = 0, mouseFire = false, aimOff = 0, aimPitch = 0, aimIdle = 0;
function releaseInput() { for (const k in keys) keys[k] = false; for (const k in pad) pad[k] = 0; mouseFire = false; fireTap = 0; me.charge = 0; resetStick(); document.querySelectorAll('.tbtn').forEach(b => b.classList.remove('down')); }
let resetStick = () => {};
function addAim(dx, dy) { aimOff = wrap(aimOff - dx * .0028 * cfg.aim / 100); aimPitch = clamp(aimPitch + dy * .002 * cfg.aim / 100, -.15, .35); aimIdle = 0; }
function bindInput() {
  window.addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (overlay) { overlay = null; refreshScreens(); } else if (state === 'PLAYING') pause(); else if (state === 'PAUSED') resume(); return; }
    if (state !== 'PLAYING') return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyR') reload();
    if (e.code === 'KeyE') useMine();
    if (e.code === 'KeyT') returnToCheckpoint();
    if (e.code === 'KeyQ') swap();
    if (/^Digit[123]$/.test(e.code)) setWeapon(+e.code[5] - 1);
  });
  window.addEventListener('keyup', e => keys[e.code] = false);
  window.addEventListener('blur', releaseInput);
  const view = $('view');
  view.addEventListener('mousedown', e => {
    if (touch || state !== 'PLAYING' || e.button !== 0) return;
    mouseFire = true;
    if (!document.pointerLockElement && view.requestPointerLock) { const r = view.requestPointerLock(); if (r && r.catch) r.catch(() => {}); }
  });
  window.addEventListener('mouseup', () => mouseFire = false);
  window.addEventListener('mousemove', e => { if (!touch && state === 'PLAYING' && (document.pointerLockElement || e.buttons)) addAim(e.movementX, e.movementY); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && state === 'PLAYING' && !touch) pause(); });
  window.addEventListener('contextmenu', e => { if (inMatch()) e.preventDefault(); });

  // multi-touch: every control tracks its own pointerId
  const stick = $('stick'), knob = $('knob'); let sid = null;
  const moveStick = e => {
    const r = stick.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    knob.style.transform = `translate(${x * R * .65}px,${y * R * .65}px)`;
    if (cfg.controls !== 'joystick') { pad.steer = clamp(x * 1.15 * cfg.steer / 100, -1, 1); return; }
    // one stick drives everything: up/down = throttle and brake/reverse, left/right = steering
    const axis = (v, full) => Math.sign(v) * clamp((Math.abs(v) - .14) / (full - .14), 0, 1); // dead zone, diagonals reach full
    pad.steer = clamp(axis(x, .8) * cfg.steer / 100, -1, 1);
    pad.gas = Math.max(0, axis(-y, .68)); pad.rev = Math.max(0, axis(y, .68));
    stick.dataset.dir = pad.gas ? 'fwd' : pad.rev ? 'back' : '';
  };
  resetStick = () => { sid = null; pad.steer = 0; if (cfg.controls === 'joystick') pad.gas = pad.rev = 0; stick.dataset.dir = ''; knob.style.transform = ''; };
  stick.addEventListener('pointerdown', e => { if (sid !== null) return; sid = e.pointerId; stick.setPointerCapture(sid); moveStick(e); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === sid) moveStick(e); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(ev, e => { if (e.pointerId === sid) resetStick(); });
  document.querySelectorAll('.tbtn').forEach(b => {
    const k = b.dataset.k; let id = null, lx = 0, ly = 0;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); if (state !== 'PLAYING') return;
      id = e.pointerId; lx = e.clientX; ly = e.clientY; b.setPointerCapture(id); b.classList.add('down');
      if (k === 'fire') fireTap = .15;
      if (k in pad) pad[k] = 1; else if (k === 'mine') useMine(); else if (k === 'swap') swap(); else if (k === 'reload') reload();
      if (navigator.vibrate) navigator.vibrate(12);
    });
    b.addEventListener('pointermove', e => { if (e.pointerId === id && k === 'fire') { addAim(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; } });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, e => { if (e.pointerId !== id) return; id = null; b.classList.remove('down'); if (k in pad) pad[k] = 0; });
  });
  // stop the browser scrolling, zooming or opening menus while driving
  for (const ev of ['touchstart', 'touchmove', 'touchend']) $('touch').addEventListener(ev, e => e.cancelable && e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (state === 'PLAYING' && e.cancelable) e.preventDefault(); }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => { if (inMatch()) e.preventDefault(); }, { passive: false });
  let aid = null, ax = 0, ay = 0; // drag empty screen space to aim
  view.addEventListener('pointerdown', e => { if (!touch || state !== 'PLAYING') return; goFullscreen(); if (aid === null) { aid = e.pointerId; ax = e.clientX; ay = e.clientY; view.setPointerCapture(aid); } });
  view.addEventListener('pointermove', e => { if (e.pointerId === aid) { addAim((e.clientX - ax) * 1.4, e.clientY - ay); ax = e.clientX; ay = e.clientY; } });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(ev, e => { if (e.pointerId === aid) aid = null; });
}
function setWeapon(w) { if (me.weapon === w) return; me.weapon = w; me.charge = 0; me.reloading = 0; me.cool = Math.max(me.cool, .25); Snd.play('reload', .6); }
function swap() { setWeapon((me.weapon + 1) % 3); }
function reload() { const w = WEAPONS[me.weapon]; if (me.alive && !me.reloading && me.ammo[me.weapon] < w.mag) { me.reloading = w.reload; Snd.play('reload'); } }

/* ---------- physics ---------- */
function rampHeight(r, x, z) {
  const t = r.along ? (x - r.x0) / (r.x1 - r.x0) : (z - r.z0) / (r.z1 - r.z0);
  return r.y0 + r.h * (r.s > 0 ? t : 1 - t);
}
function groundAt(x, z, y) {
  let g = 0;
  for (const r of world.ramps) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) { const h = rampHeight(r, x, z); if (h <= y + 1.1) g = Math.max(g, h); }
  for (const c of world.colliders) if (c.y1 <= y + .7 && c.y1 > g && x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) g = c.y1;
  return g;
}
function solidAt(x, y, z) {
  if (Math.abs(x) > world.half || Math.abs(z) > world.half || y <= 0) return true;
  for (const c of world.colliders) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && y > c.y0 && y < c.y1) return true;
  for (const r of world.ramps) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && y > r.y0 - .4 && y < rampHeight(r, x, z)) return true;
  return false;
}
function hitWall(p, nx, nz, depth) {
  p.pos.x += nx * depth; p.pos.z += nz * depth;
  const vn = p.vel.x * nx + p.vel.z * nz;
  if (vn < 0) {
    p.vel.x -= nx * vn * 1.35; p.vel.z -= nz * vn * 1.35;
    if (vn < -9) { Snd.play('crash', clamp(-vn / 30, .2, 1)); shake = Math.max(shake, -vn / 45); fx.sparks(p.pos.x - nx * 2, p.pos.y + .8, p.pos.z - nz * 2, 18); p.susV += -vn * .03; }
  }
}
function collide(p) {
  const fwdX = Math.sin(p.yaw), fwdZ = Math.cos(p.yaw), rad = p.spec.W * .55, off = p.spec.L / 2 - rad;
  for (const s of [off, -off]) { // two circles along the car
    for (const c of world.colliders) {
      if (p.pos.y >= c.y1 - .7 || p.pos.y + 1.6 <= c.y0) continue;
      const cx = p.pos.x + fwdX * s, cz = p.pos.z + fwdZ * s;
      const qx = clamp(cx, c.x0, c.x1), qz = clamp(cz, c.z0, c.z1), dx = cx - qx, dz = cz - qz, d2 = dx * dx + dz * dz;
      if (d2 >= rad * rad) continue;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); hitWall(p, dx / d, dz / d, rad - d); }
      else { const m = [[cx - c.x0, -1, 0], [c.x1 - cx, 1, 0], [cz - c.z0, 0, -1], [c.z1 - cz, 0, 1]].sort((a, b) => a[0] - b[0])[0]; hitWall(p, m[1], m[2], m[0] + rad); }
    }
    for (const r of world.ramps) { // tall sides of ramps behave like walls
      const cx = p.pos.x + fwdX * s, cz = p.pos.z + fwdZ * s, qx = clamp(cx, r.x0, r.x1), qz = clamp(cz, r.z0, r.z1), d = Math.hypot(cx - qx, cz - qz);
      if (d < rad && d > 1e-4 && r.y0 - p.pos.y < 1.6 && rampHeight(r, qx, qz) > p.pos.y + 1.1) hitWall(p, (cx - qx) / d, (cz - qz) / d, rad - d);
    }
  }
  const h = world.half - 1.5;
  if (p.pos.x > h) hitWall(p, -1, 0, p.pos.x - h); if (p.pos.x < -h) hitWall(p, 1, 0, -h - p.pos.x);
  if (p.pos.z > h) hitWall(p, 0, -1, p.pos.z - h); if (p.pos.z < -h) hitWall(p, 0, 1, -h - p.pos.z);
  for (const o of online ? [foe] : targets) { // car against car
    if (!o.alive || Math.abs(o.pos.y - p.pos.y) > 2) continue;
    const dx = p.pos.x - o.pos.x, dz = p.pos.z - o.pos.z, d = Math.hypot(dx, dz), min = (p.spec.L + o.spec.L) * .36;
    if (d < min && d > .01) {
      const nx = dx / d, nz = dz / d, rel = (p.vel.x - o.vel.x) * nx + (p.vel.z - o.vel.z) * nz, share = o.target ? 1 : o.spec.mass / (o.spec.mass + p.spec.mass);
      p.pos.x += nx * (min - d) * share; p.pos.z += nz * (min - d) * share;
      if (rel < 0) {
        p.vel.x -= nx * rel * 1.4 * share; p.vel.z -= nz * rel * 1.4 * share;
        if (rel < -8) { Snd.play('crash', 1); shake = Math.max(shake, .7); fx.sparks((p.pos.x + o.pos.x) / 2, p.pos.y + 1, (p.pos.z + o.pos.z) / 2, 30); }
      }
    }
  }
}
function drive(p, dt) {
  const s = p.spec, playing = state === 'PLAYING' && p.alive;
  const k = (a, b) => keys[a] || keys[b] ? 1 : 0;
  const gas = playing ? Math.max(k('KeyW', 'ArrowUp'), pad.gas) : 0, rev = playing ? Math.max(k('KeyS', 'ArrowDown'), pad.rev) : 0;
  const hand = playing && (keys.Space || pad.drift);
  const want = playing ? clamp(k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight') - pad.steer, -1, 1) : 0;
  p.steer += (want - p.steer) * Math.min(1, dt * 10);
  p.boosting = playing && (keys.ShiftLeft || keys.ShiftRight || pad.boost) && p.boost > .02 && !rev;
  p.boost = clamp(p.boost + (p.boosting ? -.32 : .11) * dt, 0, 1);
  const fx_ = Math.sin(p.yaw), fz = Math.cos(p.yaw);
  let vf = p.vel.x * fx_ + p.vel.z * fz, vl = p.vel.x * fz - p.vel.z * fx_;
  const top = s.speed * (p.boosting ? 1.35 : 1) * (p.buffs.speed > 0 ? 1.3 : 1), acc = s.accel * (p.buffs.speed > 0 ? 1.3 : 1);
  const before = vf;
  p.braking = false;
  if (p.ground) {
    if (gas || p.boosting) vf += (vf < 0 ? s.brake : acc * clamp(1.25 - vf / top, 0, 1) * (p.boosting ? 1.9 : 1)) * (p.boosting ? 1 : gas) * dt;
    if (rev) { if (vf > .8) { vf -= s.brake * rev * dt; p.braking = true; } else vf = Math.max(vf - acc * .65 * rev * dt, -s.speed * .38); }
    if (!gas && !rev && !p.boosting) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 5 * dt);
    if (vf > top) vf -= (vf - top) * dt * 2.5;
    if (hand) { vf -= vf * .45 * dt; p.braking = true; }
    vl *= Math.exp(-(hand ? 1.25 : s.grip) * dt);
    p.vel.x = fx_ * vf + fz * vl; p.vel.z = fz * vf - fx_ * vl;
    const turn = p.steer * s.turn * clamp(Math.abs(vf) / 9, 0, 1) * (1 - .35 * clamp(Math.abs(vf) / top, 0, 1)) * (vf < -.5 ? -1 : 1) * (hand ? 1.45 : 1);
    p.yaw = wrap(p.yaw + turn * dt);
  } else p.yaw = wrap(p.yaw + p.steer * .7 * dt);
  p.drift = p.ground && (Math.abs(vl) > 5 || (hand && Math.abs(vf) > 8) || (p.braking && vf > 20)) ? clamp(Math.abs(vl) / 14 + .35, 0, 1) : 0;

  const steps = Math.ceil(Math.hypot(p.vel.x, p.vel.z) * dt / .8) || 1; // sub-steps stop tunnelling
  for (let i = 0; i < steps; i++) { p.pos.x += p.vel.x * dt / steps; p.pos.z += p.vel.z * dt / steps; collide(p); }
  const g = groundAt(p.pos.x, p.pos.z, p.pos.y);
  if (p.ground) {
    if (g < p.pos.y - .25) p.ground = false; // drove off an edge or ramp: keep vertical speed
    else { p.vel.y = clamp((g - p.pos.y) / dt, -12, 16); p.pos.y = g; }
  }
  if (!p.ground) {
    const prevY = p.pos.y;
    p.vel.y -= 26 * dt; p.pos.y += p.vel.y * dt;
    const floor = groundAt(p.pos.x, p.pos.z, prevY); // judged from where we were, so fast falls land on thin decks
    if (p.pos.y <= floor) {
      p.pos.y = floor;
      if (p.vel.y < -7) { p.susV += p.vel.y * .12; shake = Math.max(shake, -p.vel.y / 30); Snd.play('crash', clamp(-p.vel.y / 25, .2, 1)); dust(p, 14); }
      if (p.vel.y < -13) p.vel.y *= -.25; else { p.vel.y = 0; p.ground = true; }
    }
  }
  const ahead = groundAt(p.pos.x + fx_ * 2, p.pos.z + fz * 2, p.pos.y + .5), behind = groundAt(p.pos.x - fx_ * 2, p.pos.z - fz * 2, p.pos.y + .5);
  const tp = p.ground ? clamp(-Math.atan2(ahead - behind, 4), -.45, .45) : clamp(-p.vel.y * .025, -.35, .35);
  p.pitch += (tp - p.pitch) * Math.min(1, dt * 9);
  p.accelF = (vf - before) / dt;
}
function dust(p, n) { for (let i = 0; i < n * fx.q; i++) fx.smoke.emit(p.pos.x + (Math.random() - .5) * 4, p.pos.y + .2, p.pos.z + (Math.random() - .5) * 4, (Math.random() - .5) * 8, 1, (Math.random() - .5) * 8, .9, 1.2, 4, 0x9a8b78, .45); }
function push(p, x, z, y) { p.vel.x += num(x, -30, 30); p.vel.z += num(z, -30, 30); p.vel.y = num(y, 0, 12); if (p.vel.y > 2) p.ground = false; p.susV -= 1; shake = 1; }

/* ---------- car presentation (both players) ---------- */
function animateCar(p, dt) {
  const u = p.car.userData, s = p.spec;
  const fwdX = Math.sin(p.yaw), fwdZ = Math.cos(p.yaw), vf = p.vel.x * fwdX + p.vel.z * fwdZ, vl = p.vel.x * fwdZ - p.vel.z * fwdX;
  p.car.position.copy(p.pos); p.car.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
  p.susV += (-p.sus * 140 - p.susV * 11) * dt; p.sus = clamp(p.sus + p.susV * dt, -.25, .2);
  p.leanZ += (clamp(p.steer * vf * .0035 + vl * .006, -.1, .1) - p.leanZ) * Math.min(1, dt * 7);
  p.leanX += (clamp(-(p.accelF || 0) * .0022, -.06, .08) - p.leanX) * Math.min(1, dt * 6);
  const bump = p.ground ? Math.sin(performance.now() * .04 + p.i * 3) * .006 * Math.min(1, Math.abs(vf) / 15) : 0;
  u.body.position.y = p.sus + bump; u.body.rotation.set(p.leanX, 0, p.leanZ);
  p.wheelSpin += vf / s.wheel * dt;
  u.wheels.forEach((w, i) => { w.userData.spin.rotation.x = p.wheelSpin; if (i < 2) w.rotation.y = p.steer * .48; w.position.y = s.wheel - (p.ground ? 0 : .18); });
  u.turret.rotation.y = p.aim; u.weapons.forEach((w, i) => w.visible = i === p.weapon);
  u.barrels.position.z += (.25 - u.barrels.position.z) * Math.min(1, dt * 12);
  u.tail.emissiveIntensity = p.braking ? 2.8 : .45;
  u.shield.visible = p.buffs.shield > 0 || p.invuln > 0; u.shield.rotation.y += dt * 2;
  u.beam.visible = p.ground && p.pos.y < .2 && level < 2 || (p !== me && p.ground && p.pos.y < .2);
  u.contact.visible = p.ground;
  if (!p.alive) return;
  const world_ = (x, y, z) => new V3(x, y, z).applyEuler(p.car.rotation).add(p.pos);
  // tyre smoke and skid marks
  [-1, 1].forEach((side, i) => {
    const q = world_(side * (s.W / 2 - .06), .04, -s.L * .315);
    if (p.drift > 0 && p.ground) {
      q.y = p.pos.y + .045 + i * .002;
      if (p.lastSkid[i]) fx.skid(p.lastSkid[i], q, s.key === 'tank' ? .52 : .38);
      p.lastSkid[i] = q;
      if (Math.random() < p.drift * .85 * fx.q) fx.smoke.emit(q.x, q.y + .2, q.z, p.vel.x * .15 + Math.random() - .5, 1.2, p.vel.z * .15 + Math.random() - .5, 1.1, .7, 3.6, 0xc9c5bf, .4);
    } else p.lastSkid[i] = null;
    if (p.ground && Math.abs(vf) > 18 && Math.random() < .12 * fx.q) fx.smoke.emit(q.x, q.y + .1, q.z, 0, .8, 0, .8, .5, 2.4, 0x8d7d69, .28);
    const e = world_(side * s.W * .27, s.clear + .08, -s.L / 2 - .35);
    if (p.boosting) for (let n = 0; n < 2; n++) fx.fire.emit(e.x, e.y, e.z, -fwdX * 12 + p.vel.x, 0, -fwdZ * 12 + p.vel.z, .12, .8, .15, n ? 0x55aaff : 0xffa030, .95);
    else if (Math.random() < .06) fx.smoke.emit(e.x, e.y, e.z, -fwdX * 2, .6, -fwdZ * 2, .9, .2, 1.2, 0x555555, .3);
  });
  // damage: smoke, then fire and sparks
  const h = p.hp / p.max, hood = world_(0, s.clear + 1, s.L * .3);
  if (h < .65 && Math.random() < (.65 - h) * 1.1) fx.smoke.emit(hood.x, hood.y, hood.z, Math.random() - .5, 2.4, Math.random() - .5, 1.8, .6, 3.4, h < .35 ? 0x141210 : 0x66615c, .65);
  if (h < .25) { if (Math.random() < .5) fx.fire.emit(hood.x, hood.y - .1, hood.z, 0, 2.5, 0, .35, 1.1, .2, 0xff7a18, .9); if (Math.random() < .03) fx.sparks(hood.x, hood.y, hood.z, 8, 8); }
  u.paint.color.set(s.color).multiplyScalar(.35 + .65 * Math.min(1, h * 1.2));
}

/* ---------- projectiles (pooled) ---------- */
function buildProjectilePool() {
  const add = (c) => new T.MeshBasicMaterial({ color: c, blending: T.AdditiveBlending, transparent: true, depthWrite: false });
  const tracerG = new T.CylinderGeometry(.06, .06, 2.6, 6); tracerG.rotateX(Math.PI / 2);
  const bodyG = new T.CylinderGeometry(.14, .14, .9, 10); bodyG.rotateX(Math.PI / 2);
  const noseG = new T.ConeGeometry(.14, .4, 10); noseG.rotateX(Math.PI / 2);
  const orbG = new T.SphereGeometry(.38, 12, 10), tracerM = add(0xffd870), orbM = add(0x66eaff), finG = new T.BoxGeometry(.55, .03, .22);
  const red = new T.MeshStandardMaterial({ color: 0xc22818, metalness: .5, roughness: .4 }), M = A.materials();
  const make = [
    () => new T.Mesh(tracerG, tracerM),
    () => { const g = new T.Group(); g.add(new T.Mesh(bodyG, M.chrome)); const n = new T.Mesh(noseG, red); n.position.z = .65; g.add(n); for (const r of [0, Math.PI / 2]) { const f = new T.Mesh(finG, red); f.position.z = -.35; f.rotation.z = r; g.add(f); } return g; },
    () => { const g = new T.Group(); g.add(new T.Mesh(orbG, orbM)); const s = new T.Sprite(new T.SpriteMaterial({ map: A.softDot(), color: 0x28b8ff, blending: T.AdditiveBlending, depthWrite: false })); s.scale.set(3, 3, 1); g.add(s); return g; }
  ];
  [70, 16, 10].forEach((n, w) => { for (let i = 0; i < n; i++) { const mesh = make[w](); mesh.visible = false; scene.add(mesh); shots.push({ w, mesh, on: false, pos: new V3(), vel: new V3() }); } });
}
function spawnShot(id, owner, w, origin, dir, charge, authoritative) {
  const W = WEAPONS[w]; if (!W) return;
  const s = shots.find(s => s.w === w && !s.on); if (!s) return;
  Object.assign(s, { on: true, id, owner, life: W.life, charge: num(charge, 0, 1), authoritative });
  s.pos.copy(origin); s.vel.copy(dir).normalize().multiplyScalar(W.speed);
  s.mesh.position.copy(origin); s.mesh.lookAt(origin.clone().add(dir)); s.mesh.visible = true;
  s.mesh.scale.setScalar(w === 2 ? .7 + s.charge * .9 : 1);
  s.dmg = (W.dmg + (W.chargeDmg || 0) * s.charge) * (owner.buffs.damage > 0 ? 1.4 : 1);
  return s;
}
function muzzleFx(w, p, d) {
  fx.muzzle(p, d, w === 2 ? 0x44ccff : 0xffa838);
  Snd.play(WEAPONS[w].sound, clamp(1 - p.distanceTo(me.pos) / 110, .08, 1));
}
function fire(dt) { // local player's trigger handling
  const W = WEAPONS[me.weapon];
  me.cool = Math.max(0, me.cool - dt); me.mineCool = Math.max(0, me.mineCool - dt);
  if (me.reloading) { me.reloading = Math.max(0, me.reloading - dt); if (!me.reloading) me.ammo[me.weapon] = W.mag; }
  const trigger = state === 'PLAYING' && me.alive && !world.peaceful && (mouseFire || pad.fire || fireTap > 0 || keys.KeyF);
  fireTap = me.weapon === 2 || !me.cool ? 0 : Math.max(0, fireTap - dt); // a quick tap is never lost between frames
  if (me.weapon === 2) { // hold to charge, release to fire
    if (trigger && !me.cool && !me.reloading && me.ammo[2] > 0) { me.charge = Math.min(1, me.charge + dt / 1.2); return; }
    if (!me.charge || state !== 'PLAYING' || !me.alive) { me.charge = 0; return; }
  } else if (!trigger || me.cool || me.reloading) return;
  if (me.ammo[me.weapon] <= 0) return reload();
  const u = me.car.userData; me.car.updateMatrixWorld(true);
  const origin = u.barrels.localToWorld(new V3(me.weapon ? 0 : (me.ammo[0] % 2 ? .11 : -.11), 0, 1.2));
  const yaw = me.yaw + me.aim, dir = new V3(Math.sin(yaw), -aimPitch * .25 - me.pitch * .7, Math.cos(yaw));
  // aim assist toward a visible opponent close to the crosshair
  const cone = touch ? .2 : .1;
  let best = cone, lock = null;
  for (const o of online ? [foe] : targets) {
    if (!o.alive) continue;
    const dx = o.pos.x - origin.x, dz = o.pos.z - origin.z, dist = Math.hypot(dx, dz), diff = Math.abs(wrap(Math.atan2(dx, dz) - yaw));
    if (diff < best && dist < 110) { best = diff; lock = o; }
  }
  if (lock) {
    const lead = lock.pos.distanceTo(origin) / W.speed * .8;
    dir.copy(lock.pos).addScaledVector(lock.vel, lead).add(new V3(0, 1, 0)).sub(origin);
  }
  dir.normalize();
  if (me.weapon === 0) { dir.x += (Math.random() - .5) * .018; dir.z += (Math.random() - .5) * .018; dir.normalize(); }
  const charge = me.charge; me.charge = 0;
  me.ammo[me.weapon]--; me.cool = W.cd * (me.buffs.rapid > 0 ? .55 : 1); u.barrels.position.z = .08;
  if (me.weapon) shake = Math.max(shake, .25);
  muzzleFx(me.weapon, origin, dir);
  const id = (me.i ? 'g' : 'h') + (++shotSeq);
  if (!online || Net.isHost) hostFire(me, me.weapon, origin, dir, charge, id);
  else { spawnShot(id, me, me.weapon, origin, dir, charge, false); Net.send({ t: 'fire', id, w: me.weapon, p: origin.toArray().map(r2), d: dir.toArray(), c: charge }); }
  if (me.ammo[me.weapon] <= 0) reload();
}
/* host-only: validate cooldown and ammo, then create the authoritative projectile */
function hostFire(p, w, origin, dir, charge, id) {
  if (world.peaceful) return;
  const W = WEAPONS[w], now = performance.now() / 1000;
  if (p !== me) {
    if (now < p.serverCool[w] - .06) return;
    if (p.serverReload[w] && now >= p.serverReload[w] - .3) { p.serverAmmo[w] = W.mag; p.serverReload[w] = 0; }
    if (p.serverAmmo[w] <= 0) { if (!p.serverReload[w]) p.serverReload[w] = now + W.reload; return; }
    if (--p.serverAmmo[w] <= 0) p.serverReload[w] = now + W.reload;
    p.serverCool[w] = now + W.cd * (p.buffs.rapid > 0 ? .55 : 1);
    muzzleFx(w, origin, dir);
  }
  const s = spawnShot(id, p, w, origin, dir, charge, true);
  if (s && online && p === me) Net.send({ t: 'shot', id, o: p.i, w, p: origin.toArray().map(r2), d: dir.toArray(), c: charge });
}
function victimsOf(owner) { return online ? [owner === me ? foe : me] : owner === me ? targets : [me]; }
function updateShots(dt) {
  for (const s of shots) {
    if (!s.on) continue;
    s.life -= dt;
    const dist = s.vel.length() * dt, steps = Math.max(1, Math.ceil(dist / .9));
    let hit = null, wall = false;
    for (let i = 0; i < steps && !hit && !wall; i++) {
      s.pos.addScaledVector(s.vel, dt / steps);
      for (const v of victimsOf(s.owner)) {
        if (!v.alive) continue;
        const dx = s.pos.x - v.pos.x, dz = s.pos.z - v.pos.z, f = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw), r = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
        const grow = s.w === 2 ? .6 : .25;
        if (Math.abs(f) < v.spec.L / 2 + grow && Math.abs(r) < v.spec.W / 2 + grow && s.pos.y > v.pos.y - .2 && s.pos.y < v.pos.y + 2.8) { hit = v; break; }
      }
      if (!hit && solidAt(s.pos.x, s.pos.y, s.pos.z)) wall = true;
    }
    s.mesh.position.copy(s.pos);
    if (s.w === 1) { // exhaust flame and dirty smoke trail
      const b = s.vel;
      fx.fire.emit(s.pos.x - b.x * .012, s.pos.y - b.y * .012, s.pos.z - b.z * .012, 0, 0, 0, .1, 1.4, .3, 0xff9a28, 1);
      for (let i = 0; i < 2; i++) if (Math.random() < fx.q) fx.smoke.emit(s.pos.x - b.x * (.02 + i * .008), s.pos.y, s.pos.z - b.z * (.02 + i * .008), (Math.random() - .5) * 1.5, .5 + Math.random(), (Math.random() - .5) * 1.5, 1.6, .5, 3.2, 0x6d6863, .55);
    }
    if (s.w === 2) fx.fire.emit(s.pos.x, s.pos.y, s.pos.z, (Math.random() - .5) * 4, (Math.random() - .5) * 4, (Math.random() - .5) * 4, .25, 1.1, .1, 0x44d0ff, .8);
    if (!hit && !wall && s.life > 0) continue;
    if (s.authoritative) resolveShot(s, hit);
    else { s.on = false; s.mesh.visible = false; if (hit && s.w === 0) fx.sparks(s.pos.x, s.pos.y, s.pos.z, 14); }
  }
}
function impactFx(w, p, car) {
  const vol = clamp(1 - Math.hypot(p[0] - me.pos.x, p[2] - me.pos.z) / 120, .08, 1);
  if (w === 1) { fx.explode(p[0], Math.max(0, p[1] - 1), p[2], 1); Snd.play('explode', vol); shake = Math.max(shake, vol * vol * .8); }
  else if (w === 2) { fx.explode(p[0], Math.max(0, p[1] - 1), p[2], .5); for (let i = 0; i < 30; i++) fx.fire.emit(p[0], p[1], p[2], (Math.random() - .5) * 22, Math.random() * 12, (Math.random() - .5) * 22, .5, 1.5, .1, 0x3cc8ff, 1, 8, 2); Snd.play('energy', vol * .6); }
  else { fx.sparks(p[0], p[1], p[2], car ? 16 : 8); if (car) Snd.play('hit', vol); else fx.smoke.emit(p[0], p[1], p[2], 0, 1, 0, .6, .4, 1.6, 0xa09484, .5); }
}
function resolveShot(s, hit) { // host (or practice) decides what was damaged
  const W = WEAPONS[s.w], p = s.pos.toArray().map(r2);
  s.on = false; s.mesh.visible = false;
  impactFx(s.w, p, !!hit);
  if (online) Net.send({ t: 'end', id: s.id, p, hit: !!hit });
  const from = s.owner.pos.toArray();
  if (hit) damage(hit, s.dmg, s.owner, from, p);
  if (W.splash) splash(s.pos, W.splash, s.dmg * .6, s.owner, hit);
}
function splash(pos, radius, dmg, owner, skip) {
  for (const v of online ? [me, foe] : [me, ...targets]) {
    if (!v.alive || v === skip) continue;
    const d = v.pos.distanceTo(pos); if (d > radius) continue;
    const k = 1 - d / radius;
    damage(v, dmg * k * (v === owner ? .35 : 1), owner, pos.toArray(), null);
    knock(v, pos, 22 * k / v.spec.mass, 8 * k / v.spec.mass);
  }
  if (skip && skip.alive) knock(skip, pos, 14 / skip.spec.mass, 6 / skip.spec.mass);
}
function knock(v, from, h, up) {
  if (v.target) return;
  const dx = v.pos.x - from.x, dz = v.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
  if (v === me) push(me, dx / d * h, dz / d * h, up); else Net.send({ t: 'push', x: r2(dx / d * h), z: r2(dz / d * h), y: r2(up) });
}
function endShot(id, p, hit) {
  const s = shots.find(s => s.on && s.id === id);
  if (vec(p)) impactFx(s ? s.w : 0, p, hit);
  if (s) { s.on = false; s.mesh.visible = false; }
}

/* ---------- health ---------- */
function damage(v, amt, by, from, at) { // only ever runs on the host / in practice
  if (!v.alive || v.invuln > 0 || state === 'MATCH_FINISHED') return;
  if (v.buffs.shield > 0) amt *= .4;
  amt = Math.round(amt); if (amt <= 0) return;
  const hp = Math.max(0, v.hp - amt), who = v === me ? me.i : foe.i;
  applyHealth(v, hp, from, amt, at, by === me);
  if (online) Net.send({ t: 'hp', who, hp, from, amt, p: at });
  if (hp <= 0) {
    if (online && by !== v) score[by.i]++;
    onDeath(v, by ? by.i : -1);
    if (online) Net.send({ t: 'dead', who, by: by.i, score });
  }
}
function applyHealth(v, hp, from, amt, at, mine) {
  v.hp = clamp(num(hp, 0, v.max), 0, v.max);
  if (mine === undefined) mine = v === foe;
  if (v === me) {
    shake = Math.max(shake, clamp(amt / 160, .12, 1)); Snd.play('hit', clamp(amt / 100, .35, 1));
    flashEl($('hurt'));
    if (from) { const a = Math.atan2(from[0] - me.pos.x, from[2] - me.pos.z) - camYaw, el = $('dmgDir'); el.style.transform = `rotate(${-a}rad)`; flashEl(el); }
  } else if (mine) {
    flashEl($('hitmark')); Snd.play('hit', .5);
    popNumber(at || [v.pos.x, v.pos.y + 1.5, v.pos.z], amt);
  }
}
function onDeath(v, by) {
  if (!v.alive) return;
  v.alive = false; v.hp = 0;
  fx.explode(v.pos.x, v.pos.y, v.pos.z, 1.8); Snd.play('explode', 1); shake = Math.max(shake, v === me ? 1.4 : .6);
  if (v.target) { v.car.visible = false; v.timer = 5; feed('Target destroyed'); return; }
  v.car.userData.paint.color.set(0x111111); v.susV = 4; v.deadTime = 0;
  const killer = by === me.i ? me : foe;
  feed(killer === v ? v.name + ' self-destructed' : killer.name + ' ✖ ' + v.name);
  if (v === foe) toast('ENEMY DESTROYED');
  const won = v !== me;
  if (mode === 'survival') { rematchReady = [false, false]; showResult(won ? 'VICTORY' : 'DEFEAT', `${killer.name} wins · survived ${fmt(matchTime)}`, 'REMATCH', 'MATCH_FINISHED'); }
  else if (!won) showResult('DESTROYED', (killer === me ? 'You caught your own blast.' : foe.name + ' wins this round.') + ` Score ${score[me.i]} : ${score[foe.i]}`, 'RESPAWN', 'PLAYER_DESTROYED');
}
let resultTimer = 0;
function showResult(title, sub, button, st) {
  const token = ++resultTimer;
  if (st === 'MATCH_FINISHED' && state === 'PLAYING') releaseInput();
  setTimeout(() => {
    if (token !== resultTimer || !inMatch() || (st === 'PLAYER_DESTROYED' && me.alive)) return;
    $('resultTitle').textContent = title; $('resultSub').textContent = sub; $('bAgain').textContent = button; $('bAgain').disabled = false;
    $('resultTitle').className = title === 'VICTORY' ? 'win' : 'lose'; setState(st);
  }, 1700);
}

/* ---------- mines, power-ups ---------- */
function useMine() {
  if (state !== 'PLAYING' || !me.alive || me.mineCool > 0 || world.peaceful) return;
  me.mineCool = MINE.cd; Snd.play('mine');
  if (!online || Net.isHost) hostMine(me); else Net.send({ t: 'mine' });
}
function hostMine(p) {
  const now = performance.now() / 1000;
  if (!p.alive || world.peaceful || (p !== me && now < (p.mineReady || 0) - .2)) return;
  p.mineReady = now + MINE.cd;
  const x = r2(p.pos.x - Math.sin(p.yaw) * 3.6), z = r2(p.pos.z - Math.cos(p.yaw) * 3.6), y = r2(groundAt(x, z, p.pos.y)), id = 'm' + (++shotSeq);
  addMine(id, x, y, z, p.i);
  if (online) Net.send({ t: 'mineAdd', id, x, y, z, o: p.i });
}
let mineGeo;
function addMine(id, x, y, z, owner) {
  const M = A.materials(), g = new T.Group();
  mineGeo = mineGeo || { base: new T.CylinderGeometry(.75, .95, .3, 16), cap: new T.SphereGeometry(.22, 10, 8), pin: new T.ConeGeometry(.1, .35, 6) };
  const base = new T.Mesh(mineGeo.base, M.hazard); base.position.y = .15; g.add(base);
  const light = new T.Mesh(mineGeo.cap, new T.MeshBasicMaterial({ color: 0xff2020 })); light.position.y = .38; g.add(light);
  for (let i = 0; i < 6; i++) { const pin = new T.Mesh(mineGeo.pin, M.dark); pin.position.set(Math.cos(i) * .55, .42, Math.sin(i) * .55); g.add(pin); }
  g.position.set(x, y, z); scene.add(g);
  mines.push({ id, mesh: g, light, owner, age: 0 });
}
function removeMine(id, boom) {
  const i = mines.findIndex(m => m.id === id); if (i < 0) return;
  const m = mines[i], p = m.mesh.position;
  if (boom) { fx.explode(p.x, p.y, p.z, 1.1); Snd.play('explode', clamp(1 - p.distanceTo(me.pos) / 120, .1, 1)); }
  scene.remove(m.mesh); m.light.material.dispose(); mines.splice(i, 1);
}
function updateMines(dt, authority) {
  for (let i = mines.length - 1; i >= 0; i--) {
    const m = mines[i]; m.age += dt;
    m.light.visible = m.age < 1.2 || (m.age * (m.age > MINE.life - 5 ? 8 : 2.5)) % 1 < .6;
    if (!authority) continue;
    const owner = m.owner === me.i ? me : foe;
    const victim = m.age > 1.2 && (online ? [me, foe] : [me, ...targets]).find(v => v.alive && v.pos.distanceTo(m.mesh.position) < MINE.radius);
    if (!victim && m.age < MINE.life) continue;
    const pos = m.mesh.position.clone(); removeMine(m.id, !!victim);
    if (online) Net.send({ t: 'mineEnd', id: m.id, boom: !!victim });
    if (victim) { damage(victim, MINE.dmg * (owner.buffs.damage > 0 ? 1.4 : 1), owner, pos.toArray(), null); knock(victim, pos.add(new V3(.1, 0, .1)), 10 / victim.spec.mass, 10 / victim.spec.mass); }
  }
}
function setPickup(p, on) { p.on = on; p.mesh.visible = on; }
function collectFx(player, p) {
  for (let i = 0; i < 24; i++) fx.fire.emit(p.x, p.y + 1.5, p.z, (Math.random() - .5) * 10, Math.random() * 8, (Math.random() - .5) * 10, .6, .9, .1, A.PICKUPS[p.type].color, 1, 6);
  if (player === me) { Snd.play('pickup'); toast(A.PICKUPS[p.type].name + ' COLLECTED'); if (p.type === 4) me.ammo = WEAPONS.map(w => w.mag); }
}
function grantBuff(v, type) {
  const who = v === me ? me.i : foe.i;
  if (type === 0) { const hp = Math.min(v.max, v.hp + 350); v.hp = hp; if (online) Net.send({ t: 'hp', who, hp, amt: 0 }); return; }
  const key = [null, 'speed', 'shield', 'damage', 'rapid'][type], sec = [0, 8, 10, 10, 10][type];
  v.buffs[key] = sec; if (type === 4) v.serverAmmo = WEAPONS.map(w => w.mag);
  if (online) Net.send({ t: 'buff', who, b: { [key]: sec } });
}
function updatePickups(dt, authority, t) {
  for (const p of pickups) {
    if (p.on) { p.mesh.userData.icon.rotation.y += dt * 2; p.mesh.userData.icon.position.y = 1.7 + Math.sin(t * 2.5 + p.i) * .25; }
    if (!authority) continue;
    if (!p.on) { p.timer -= dt; if (p.timer <= 0) { setPickup(p, true); if (online) Net.send({ t: 'spawnP', i: p.i }); } continue; }
    for (const v of online ? [me, foe] : [me]) {
      if (!v.alive || Math.hypot(v.pos.x - p.x, v.pos.z - p.z) > 2.8 || Math.abs(v.pos.y - p.y) > 2) continue;
      if (mode === 'survival' && p.type === 0 && v.hp >= v.max) continue;
      setPickup(p, false); p.timer = cfg.respawn; collectFx(v, p); grantBuff(v, p.type);
      if (online) Net.send({ t: 'take', i: p.i, who: v === me ? me.i : foe.i });
      break;
    }
  }
}

/* ---------- camera ---------- */
let camYaw = 0, shake = 0; const camPos = new V3(), camLook = new V3();
function updateCamera(dt) {
  aimIdle += dt;
  if (aimIdle > 2.5 && !mouseFire && !pad.fire && Math.abs(me.vel.x) + Math.abs(me.vel.z) > 6) { aimOff *= Math.exp(-dt * 1.6); aimPitch *= Math.exp(-dt); }
  me.aim = aimOff;
  camYaw = wrap(camYaw + wrap(me.yaw + aimOff - camYaw) * Math.min(1, dt * 7));
  const dist = (9.5 + me.spec.L * .4) * cfg.camDist / 100 * (camera.aspect < 1 ? 1.5 : 1), height = dist * (.36 + aimPitch * .5);
  const head = new V3(me.pos.x, me.pos.y + 2.2, me.pos.z);
  const want = new V3(me.pos.x - Math.sin(camYaw) * dist, me.pos.y + height, me.pos.z - Math.cos(camYaw) * dist);
  let k = 1; // pull the camera in front of walls
  for (let i = 1; i <= 10; i++) { const f = i / 10; if (solidAt(head.x + (want.x - head.x) * f, head.y + (want.y - head.y) * f, head.z + (want.z - head.z) * f)) { k = Math.max(.25, f - .12); break; } }
  want.lerpVectors(head, want, k); want.y += (1 - k) * 3;
  camPos.lerp(want, Math.min(1, dt * 9));
  camera.position.copy(camPos);
  if (cfg.shake && shake > 0) { camera.position.x += (Math.random() - .5) * shake; camera.position.y += (Math.random() - .5) * shake * .7; camera.position.z += (Math.random() - .5) * shake; }
  shake = Math.max(0, shake - dt * 2.2);
  camLook.set(me.pos.x + Math.sin(camYaw) * 6, me.pos.y + 1.7 - aimPitch * 3, me.pos.z + Math.cos(camYaw) * 6);
  camera.lookAt(camLook);
  const fov = 62 + (me.boosting ? 13 : 0) + clamp(Math.hypot(me.vel.x, me.vel.z) - 25, 0, 30) * .25;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 5); camera.updateProjectionMatrix();
  sun.position.copy(GFX.SUN).multiplyScalar(80).add(me.pos); sun.target.position.copy(me.pos);
}

/* ---------- HUD ---------- */
const fmt = t => `${t / 60 | 0}:${String(t % 60 | 0).padStart(2, '0')}`;
function flashEl(e) { e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
function toast(text) { const e = $('toast'); e.textContent = text; flashEl(e); }
function feed(text) { const d = document.createElement('div'); d.textContent = text; $('feed').appendChild(d); setTimeout(() => d.remove(), 4200); }
const proj = new V3();
function popNumber(at, amt) {
  if (!amt) return;
  proj.set(at[0], at[1] + .6, at[2]).project(camera); if (proj.z > 1) return;
  const d = document.createElement('b'); d.className = 'pop'; d.textContent = amt;
  d.style.left = (proj.x + 1) * 50 + '%'; d.style.top = (1 - proj.y) * 50 + '%'; $('pops').appendChild(d); setTimeout(() => d.remove(), 800);
}
let hudTimer = 0, warnTimer = 0;
function updateHUD(dt) {
  const enemy = online ? foe : targets.find(t => t.alive);
  const arrow = $('arrow'), tag = $('tag');
  if (enemy && enemy.alive) {
    proj.set(enemy.pos.x, enemy.pos.y + 3.2, enemy.pos.z).project(camera);
    const on = proj.z < 1 && Math.abs(proj.x) < .95 && Math.abs(proj.y) < .9;
    tag.hidden = !on; arrow.hidden = on;
    if (on) { tag.style.left = (proj.x + 1) * 50 + '%'; tag.style.top = (1 - proj.y) * 50 + '%'; tag.firstElementChild.textContent = `${enemy.name} · ${enemy.pos.distanceTo(me.pos) | 0}m`; tag.querySelector('u').style.width = enemy.hp / enemy.max * 100 + '%'; }
    else { const a = wrap(Math.atan2(enemy.pos.x - me.pos.x, enemy.pos.z - me.pos.z) - camYaw); arrow.style.transform = `rotate(${-a}rad)`; }
  } else tag.hidden = arrow.hidden = true;
  $('cross').classList.toggle('charging', me.charge > 0); $('cross').style.setProperty('--c', me.charge);
  hudTimer -= dt; if (hudTimer > 0) return; hudTimer = .07;
  const h = me.hp / me.max, W = WEAPONS[me.weapon];
  $('hpFill').style.width = h * 100 + '%'; $('hpNum').textContent = `${me.hp} / ${me.max}`;
  $('cond').textContent = h > .65 ? 'ARMOUR OK' : h > .35 ? 'DAMAGED' : h > 0 ? 'CRITICAL' : 'WRECKED';
  $('hpBox').classList.toggle('low', h <= .3); document.body.classList.toggle('lowhp', h <= .3 && me.alive);
  if (h <= .3 && me.alive && (warnTimer -= .07) <= 0) { Snd.play('warn'); warnTimer = 1.1; }
  $('boostFill').style.width = me.boost * 100 + '%';
  const kmh = Math.hypot(me.vel.x, me.vel.z) * 3.6 | 0; $('speed').textContent = kmh; $('dial').style.setProperty('--p', Math.min(1, kmh / 220));
  $('wName').textContent = W.name; $('wAmmo').textContent = me.reloading ? 'RELOADING' : `${me.ammo[me.weapon]} / ${W.mag}`;
  $('mineCd').textContent = me.mineCool > 0 ? Math.ceil(me.mineCool) + 's' : 'READY'; $('tMine').style.setProperty('--cd', me.mineCool / MINE.cd);
  $('buffs').innerHTML = ['speed', 'shield', 'damage', 'rapid'].filter(k => me.buffs[k] > 0).map(k => `<i>${k} ${Math.ceil(me.buffs[k])}s</i>`).join('');
  const e = online ? foe : null;
  $('foeHp').style.width = e ? e.hp / e.max * 100 + '%' : '0'; $('foeBox').style.visibility = e ? '' : 'hidden';
  $('score').textContent = world.peaceful ? `★ ${starsGot} / ${world.starMeshes.length}` : mode === 'practice' ? 'PRACTICE' : mode === 'survival' ? fmt(matchTime) : `${score[me.i]} : ${score[foe.i]}`;
  $('conn').textContent = !online ? 'OFFLINE' : Net.connected ? `● ${Net.ping} ms` : '● DISCONNECTED'; $('conn').className = !online || Net.connected ? '' : 'bad';
  drawRadar(enemy);
}
function drawRadar(enemy) {
  const c = $('radar'), g = c.getContext('2d'), R = c.width / 2, k = R / 95;
  g.clearRect(0, 0, c.width, c.height); g.save(); g.translate(R, R);
  g.beginPath(); g.arc(0, 0, R - 1, 0, 7); g.clip(); g.fillStyle = 'rgba(8,12,16,.65)'; g.fill(); g.rotate(camYaw + Math.PI);
  const dot = (x, z, col, r) => { g.fillStyle = col; g.beginPath(); g.arc((x - me.pos.x) * k, (z - me.pos.z) * k, r, 0, 7); g.fill(); };
  g.fillStyle = 'rgba(160,170,185,.35)';
  for (const b of world.colliders) if (b.y1 > 2) g.fillRect((b.x0 - me.pos.x) * k, (b.z0 - me.pos.z) * k, (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
  for (const p of pickups) if (p.on) dot(p.x, p.z, '#' + A.PICKUPS[p.type].color.toString(16).padStart(6, '0'), 2.5);
  if (enemy && enemy.alive) { const d = enemy.pos.distanceTo(me.pos), f = Math.min(1, 88 / d); dot(me.pos.x + (enemy.pos.x - me.pos.x) * f, me.pos.z + (enemy.pos.z - me.pos.z) * f, '#ff3b30', 5); }
  g.restore(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(R, R - 6); g.lineTo(R + 4, R + 5); g.lineTo(R - 4, R + 5); g.fill();
}

/* ---------- main loop ---------- */
let last = 0, netTimer = 0, fpsN = 0, fpsT = 0, slow = 0, renderScale = 1;
function step(dt, t) {
  const frozen = state === 'PAUSED' && !online; // only practice can truly pause
  if (frozen) return;
  matchTime += state === 'MATCH_FINISHED' ? 0 : dt;
  const authority = !online || (Net.isHost && Net.connected);
  if (online && Net.connected && foe.car) { interpolateFoe(); if (foe.snaps.length) foe.car.visible = true; }
  for (const p of [me, foe]) { p.invuln = Math.max(0, p.invuln - dt); for (const k in p.buffs) p.buffs[k] = Math.max(0, p.buffs[k] - dt); }
  if (me.alive) drive(me, dt); else { me.vel.multiplyScalar(Math.exp(-2 * dt)); me.boosting = false; me.drift = 0; }
  updateCamera(dt); fire(dt); updateShots(dt); updateMines(dt, authority); updatePickups(dt, authority, t); updateStars(dt);
  animateCar(me, dt);
  if (online && foe.car) animateCar(foe, dt);
  for (const p of [me, foe]) if (!p.alive && p.car && p.car.visible && Math.random() < .5) { fx.smoke.emit(p.pos.x, p.pos.y + 1, p.pos.z, Math.random() - .5, 3, Math.random() - .5, 2.4, 1, 5, 0x131110, .7); fx.fire.emit(p.pos.x + Math.random() * 2 - 1, p.pos.y + 1, p.pos.z + Math.random() * 2 - 1, 0, 2, 0, .4, 1.5, .2, 0xff6a10, .9); }
  for (const g of targets) if (!g.alive && (g.timer -= dt) <= 0) { g.alive = true; g.hp = g.max; g.car.visible = true; }
  if (online && Net.connected && (netTimer += dt) >= .05) { netTimer = 0; sendState(); }
  fx.update(dt, camera, renderer.domElement.height);
  const sf = me.spec ? clamp(Math.hypot(me.vel.x, me.vel.z) / me.spec.speed, 0, 1) : 0;
  Snd.drive(sf, keys.KeyW || pad.gas ? 1 : 0, me.drift, me.boosting, state === 'PLAYING' && me.alive);
  Snd.other(online && foe.spec ? clamp(Math.hypot(foe.vel.x, foe.vel.z) / foe.spec.speed, 0, 1) : 0, foe.pos.distanceTo(me.pos), online && foe.alive);
  updateHUD(dt);
}
function frame(ms) {
  requestAnimationFrame(frame);
  const raw = (ms - last) / 1000 || .016; last = ms;
  const dt = Math.min(.05, raw), t = ms / 1000;
  fpsN++; if (ms - fpsT > 500) { $('fps').textContent = Math.round(fpsN * 1000 / (ms - fpsT)) + ' FPS'; fpsN = 0; fpsT = ms; }
  if (inMatch()) {
    step(dt, t);
    // adaptive quality: drop resolution first, then (in Auto) a whole level
    slow = raw > 1 / 36 ? slow + Math.min(raw, .25) : Math.max(0, slow - raw);
    if (slow > 3) {
      slow = 0;
      if (renderScale > .72) { renderScale -= .14; resize(); }
      else if (cfg.gfx === 'auto' && level > 0) { level--; applySettings(); renderScale = .86; resize(); }
    }
    air.update(dt, t, fx, camera, me.pos, me.yaw);
    pipeline.render(scene, camera, { mode: 0, exposure: world.theme.exposure, wet: world.theme.wet });
  } else {
    Snd.drive(0, 0, 0, false, false); Snd.other(0, 0, false);
    if (garageCar) garageCar.rotation.y += dt * .4;
    const wide = garageCam.aspect > 1, d = wide ? 12.5 : 19;
    garageCam.position.set(d * .62, d * .3, d * .72);
    garageCam.lookAt(0, state === 'VEHICLE_SELECTION' && !wide ? -.4 : 1, 0);
    // keep the showcased car beside the menu panel on wide screens
    const w = window.innerWidth, h = window.innerHeight;
    if (wide) garageCam.setViewOffset(w, h, state === 'VEHICLE_SELECTION' ? w * .1 : -w * .18, 0, w, h); else garageCam.setViewOffset(w, h, 0, h * .12, w, h);
    pipeline.render(garage, garageCam, { mode: 1, exposure: 1 });
  }
}

window.GAME = { get state() { return state; }, get world() { return world; }, get stars() { return starsGot; }, get level() { return level; }, get post() { return pipeline.active; }, me, foe, get score() { return score; }, keys, pad, Net, // debug / test hook
  fire: v => mouseFire = v };
window.addEventListener('load', boot);
})();
