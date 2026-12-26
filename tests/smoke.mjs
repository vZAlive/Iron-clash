// Live-site test: assets load, desktop + phone layouts, practice mode and a real two-player PeerJS match.
import { chromium } from 'playwright';
const url = process.argv[2];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
const errors = [];
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) process.exitCode = 1; };
async function open(name, options) {
  const page = await (await browser.newContext(options)).newPage();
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
  check(errors.length === 0, `no page errors or missing files ${errors.join(' | ')}`);
} catch (e) { check(false, e.message + ' ' + errors.join(' | ')); }
await browser.close();
