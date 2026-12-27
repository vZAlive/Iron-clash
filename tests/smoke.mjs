// Live-site test: assets load, desktop + phone layouts, practice mode and a real two-player PeerJS match.
import { chromium } from 'playwright';
const url = process.argv[2];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) process.exitCode = 1; };
async function open(name, options, settings = { gfx: '0' }) {
  const page = await (await browser.newContext(options)).newPage();
  await page.addInitScript(s => { if (!localStorage.getItem('ironclash')) localStorage.setItem('ironclash', JSON.stringify(s)); }, settings);
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${name}: ${r.status()} ${r.url()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.GAME && GAME.state === 'MAIN_MENU', null, { timeout: 90000 });
  check(true, `${name}: game loaded`);
  return page;
}
const until = (page, fn, what) => page.waitForFunction(fn, null, { timeout: 45000 }).then(() => check(true, what), () => check(false, what));
try {
  const host = await open('desktop', { viewport: { width: 1280, height: 720 } });
  const guest = await open('phone', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });

  await host.click('#bGarage'); await host.click('.carTab:nth-child(3)'); await host.click('#garage [data-back]');
  await host.click('#bPlay'); await host.click('#mPractice');
  await host.evaluate(() => { GAME.keys.KeyW = true; });
  await until(host, () => GAME.state === 'PLAYING' && GAME.me.pos.z > -95, 'practice: car drives');
  await host.click('#bPause'); await host.click('#bLeave');

  await host.click('#bMulti'); await host.click('#bCreate');
  await until(host, () => GAME.state === 'WAITING_FOR_PLAYER', 'multiplayer: room created');
  const code = await host.textContent('#roomCode');
  check(/^\d{6}$/.test(code), 'multiplayer: 6-digit code');
  await guest.click('#bMulti'); await guest.fill('#codeIn', code); await guest.click('#bJoin');
  await until(guest, () => GAME.state === 'PLAYING', 'multiplayer: guest joined');
  await until(host, () => GAME.state === 'PLAYING', 'multiplayer: host started');
  check(await guest.isVisible('#tGas') && await guest.isVisible('#stick'), 'phone: touch controls visible');

  await host.waitForTimeout(3500); // spawn protection
  await host.evaluate(() => { GAME.me.pos.set(0, 0, -24); GAME.me.yaw = 0; });
  await guest.evaluate(() => { GAME.me.pos.set(0, 0, -4); GAME.me.yaw = Math.PI; });
  await host.waitForTimeout(1500);
  await host.evaluate(() => { GAME.me.weapon = 0; GAME.fire(true); }); // machine gun (the APC default needs hold-and-release)
  await until(guest, () => GAME.me.hp < GAME.me.max, 'multiplayer: damage syncs');
  const dbg = () => ({ state: GAME.state, level: GAME.level, me: [GAME.me.hp, ...GAME.me.pos.toArray().map(v => v | 0), +GAME.me.invuln.toFixed(1), GAME.me.ammo[0]], foe: [GAME.foe.hp, ...GAME.foe.pos.toArray().map(v => v | 0), +GAME.foe.invuln.toFixed(1)] });
  console.log('      host', JSON.stringify(await host.evaluate(dbg)), '\n      guest', JSON.stringify(await guest.evaluate(dbg)));
  const linked = async () => (await host.evaluate(() => GAME.Net.connected)) && guest.evaluate(() => GAME.Net.connected && GAME.state === 'PLAYING');
  await guest.evaluate(() => { const end = Date.now() + 12000; while (Date.now() < end); }); // frozen phone
  await host.waitForTimeout(3000);
  check(await linked(), 'multiplayer: survives a 12 s freeze');
  await guest.evaluate(() => { GAME.Net.conn.close = () => {}; GAME.Net._drop('test'); }); // guest drops, host does not notice
  await until(guest, () => GAME.Net.connected && GAME.state === 'PLAYING', 'multiplayer: guest reconnects');
  await host.close(); await guest.close();

  // Joystick Control Mode on a small phone, with real multi-touch
  const joy = await open('joystick phone', { viewport: { width: 740, height: 360 }, isMobile: true, hasTouch: true });
  await joy.click('#bSettings'); await joy.selectOption('#s_controls', 'joystick'); await joy.click('#settings [data-back]');
  await joy.reload(); await joy.waitForFunction(() => window.GAME && GAME.state === 'MAIN_MENU', null, { timeout: 90000 });
  check(await joy.evaluate(() => document.body.classList.contains('joymode')), 'joystick: choice is remembered');
  await joy.click('#bPlay'); await joy.click('#mPractice'); await joy.waitForTimeout(1000);
  const shown = await joy.evaluate(() => [...document.querySelectorAll('.tbtn')].filter(b => b.offsetParent).map(b => b.dataset.k).sort().join());
  check(shown === 'boost,drift,fire,mine', `joystick: buttons shown (${shown})`);
  const centre = async sel => { const b = await joy.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; };
  const stick = await centre('#stick'), fire = await centre('#tFire'), drift = await centre('#tDrift'), mine = await centre('#tMine');
  const cdp = await joy.context().newCDPSession(joy);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([p, id, dx = 0, dy = 0]) => ({ x: p.x + dx, y: p.y + dy, id })) });
  const pad = () => joy.evaluate(() => ({ ...GAME.pad }));
  const R = stick.r;
  await touch('touchStart', [[stick, 1]]);
  await touch('touchMove', [[stick, 1, 0, -R]]); let p = await pad(); check(p.gas === 1 && !p.rev && !p.steer, 'joystick: up accelerates');
  await touch('touchMove', [[stick, 1, 0, R]]); p = await pad(); check(p.rev === 1 && !p.gas, 'joystick: down brakes / reverses');
  await touch('touchMove', [[stick, 1, -R, 0]]); p = await pad(); check(p.steer === -1 && !p.gas && !p.rev, 'joystick: sideways steers');
  await touch('touchMove', [[stick, 1, R * .7, -R * .7]]); p = await pad(); check(p.gas === 1 && p.steer > .7, 'joystick: diagonal drives and steers');
  await touch('touchMove', [[stick, 1, 0, -R]]);
  const before = await joy.evaluate(() => ({ z: GAME.me.pos.z, ammo: GAME.me.ammo[0] }));
  await touch('touchStart', [[stick, 1, 0, -R], [fire, 2]]);
  await touch('touchStart', [[stick, 1, 0, -R], [fire, 2], [drift, 3]]);
  await joy.waitForTimeout(2500);
  p = await pad(); check(p.gas === 1 && p.fire === 1 && p.drift === 1, 'joystick: stick + fire + drift together');
  check(await joy.evaluate(b => GAME.me.pos.z > b.z + 2 && GAME.me.ammo[0] < b.ammo, before), 'joystick: car moves and weapon fires');
  const boost = await centre('#tBoost');
  await touch('touchEnd', []);
  await touch('touchStart', [[stick, 1]]); await touch('touchMove', [[stick, 1, 0, -R]]);
  const tank = await joy.evaluate(() => GAME.me.boost);
  await touch('touchStart', [[stick, 1, 0, -R], [boost, 6]]);
  await until(joy, `GAME.pad.boost === 1 && GAME.pad.gas === 1 && GAME.me.boosting && GAME.me.boost < ${tank}`, 'joystick: boost works while driving');
  await touch('touchEnd', []); p = await pad(); check(Object.values(p).every(v => !v), 'joystick: neutral after release');
  await touch('touchStart', [[mine, 4]]); await touch('touchEnd', []);
  await until(joy, () => GAME.me.mineCool > 0, 'joystick: mine deploys');
  for (let i = 0; i < 3; i++) {
    const ammo = await joy.evaluate(() => GAME.me.ammo[0]);
    await touch('touchStart', [[fire, 5]]); await touch('touchEnd', []);
    await until(joy, `GAME.me.ammo[0] < ${ammo}`, `joystick: quick tap ${i + 1} fires`);
    await joy.waitForTimeout(300);
  }
  check(await joy.evaluate(() => scrollX === 0 && scrollY === 0 && visualViewport.scale === 1), 'joystick: page did not scroll or zoom');
  if (process.env.SHOT) await joy.screenshot({ path: process.env.SHOT + '/joy.png' });
  await joy.click('#bPause'); await joy.click('#bPauseSettings'); await joy.selectOption('#s_controls', 'classic'); await joy.click('#settings [data-back]'); await joy.click('#bResume');
  check(await joy.isVisible('#tGas') && await joy.isVisible('#tBoost'), 'joystick: original controls come back');
  await joy.close();

  // every map: builds, spawns and power-ups are clear, and a friend joins on the host's map
  const h2 = await open('maps host', { viewport: { width: 900, height: 500 } });
  for (const id of ['desert', 'city', 'frost', 'parkour', 'foundry']) {
    await h2.click('#bPlay'); await h2.click(`#modes .mapBtn[data-map=${id}]`); await h2.click('#mPractice');
    await h2.waitForTimeout(1500);
    const bad = await h2.evaluate(() => {
      const w = GAME.world, hit = (x, z, y, r) => w.colliders.some(c => y < c.y1 - .7 && y + 1.6 > c.y0 && x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r);
      return [...w.spawns.filter(([x, z]) => hit(x, z, 0, 2.5)), ...w.pickups.filter(([x, y, z]) => hit(x, z, y, .5))];
    });
    check(await h2.evaluate(i => GAME.world.id === i && GAME.state === 'PLAYING', id) && !bad.length, `map ${id}: loads with clear spawns ${JSON.stringify(bad)}`);
    await h2.click('#bPause'); await h2.click('#bLeave');
  }
  // parkour: climb the first ramp, take a star, return to the checkpoint
  await h2.click('#bPlay'); await h2.click('#modes .mapBtn[data-map=parkour]'); await h2.click('#mPractice');
  await h2.evaluate(() => { GAME.me.pos.set(40, 0, -92); GAME.me.vel.set(0, 0, 0); GAME.me.yaw = 0; GAME.keys.KeyW = true; });
  await until(h2, () => GAME.stars >= 1 && GAME.me.pos.y > 5, 'parkour: drives up the ramp and collects a star');
  await h2.evaluate(() => { GAME.keys.KeyW = false; GAME.me.pos.set(-20, 0, 0); });
  await h2.keyboard.press('KeyT');
  check(await h2.evaluate(() => GAME.me.pos.y > 5 && GAME.me.pos.x > 30), 'parkour: returns to checkpoint');
  await h2.click('#bPause'); await h2.click('#bLeave');
  await h2.click('#bMulti'); await h2.click('#lobby .mapBtn[data-map=desert]'); await h2.click('#bCreate');
  await until(h2, () => GAME.state === 'WAITING_FOR_PLAYER', 'maps: room created');
  const g2 = await open('maps guest', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  await g2.click('#bMulti'); await g2.fill('#codeIn', await h2.textContent('#roomCode')); await g2.click('#bJoin');
  await until(g2, () => GAME.state === 'PLAYING' && GAME.world.id === 'desert', "maps: guest gets the host's map");
  await h2.close(); await g2.close();

  // high-end graphics pipeline must compile without shader errors
  const gfx = await open('ultra graphics', { viewport: { width: 640, height: 360 } }, { gfx: '3' });
  await gfx.click('#bPlay'); await gfx.click('#mPractice'); await gfx.waitForTimeout(6000);
  check(await gfx.evaluate(() => GAME.post), 'graphics: post-processing active');

  check(errors.length === 0, `no page errors or missing files ${errors.join(' | ')}`);
} catch (e) { check(false, e.message + ' ' + errors.join(' | ')); }
await browser.close();
