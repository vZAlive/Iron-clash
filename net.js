/* net.js: PeerJS transport only (no game rules here).
 *
 * MESSAGE TYPES  (G = guest, H = host; the host is authoritative)
 *  hello {v,name,car}          G>H  join request
 *  start {mode,name,car,...}   H>G  match accepted / started
 *  s {n,a[14]}                 both movement snapshot, 20 per second
 *  fire {id,w,p,d,c}           G>H  request to shoot (host checks cooldown, ammo and position)
 *  mine {}                     G>H  request to drop a mine
 *  shot {id,o,w,p,d,c}         H>G  projectile created
 *  end {id,p,hit}              H>G  projectile resolved
 *  hp {who,hp,from,amt,p}      H>G  health changed     dead {who,by}
 *  push {x,z,y}                H>G  explosion knock-back
 *  mineAdd / mineEnd           H>G  mine state
 *  take {i} / spawnP {i,type}  H>G  power-up collected / respawned
 *  respawn {} / rematch {}     G>H                     spawn {who,x,z,yaw}
 *  ping {t} / pong {t}         heartbeat     bye {}    full {}
 */
'use strict';
const NET_CONFIG = {
  prefix: 'ironclash-v1-',
  // To use your own PeerServer, e.g.: peer: { host: 'my.server.com', port: 443, path: '/', secure: true }
  peer: {},
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
    // Add a TURN server here for mobile data / strict networks (see README):
    // , { urls: 'turn:YOUR_TURN_HOST:3478', username: 'USER', credential: 'PASSWORD' }
  ]
};
// Optional override used for local testing: ?peer=localhost:9000
(() => {
  const q = new URLSearchParams(location.search).get('peer');
  if (q) { const [host, port] = q.split(':'); NET_CONFIG.peer = { host, port: +port || 9000, path: '/', secure: false }; }
})();

const Net = {
  peer: null, conn: null, pending: null, guestToken: null, token: Math.random().toString(36).slice(2), isHost: false, code: '', connected: false, lastRx: 0, ping: 0, timer: null, retryTimer: null, session: 0,
  on: { status() {}, open() {}, data() {}, lost() {}, failed() {} },

  create() { this.close(); this.isHost = true; this._host(0); },
  _newPeer(id) {
    const opts = Object.assign({ config: { iceServers: NET_CONFIG.iceServers }, debug: 0 }, NET_CONFIG.peer);
    return id ? new Peer(id, opts) : new Peer(opts);
  },
  _host(tries) {
    if (typeof Peer === 'undefined') return this.on.failed('PeerJS did not load. Check your internet connection.');
    const buf = new Uint32Array(1); crypto.getRandomValues(buf);
    this.code = String(100000 + buf[0] % 900000);
    const s = this.session, peer = this.peer = this._newPeer(NET_CONFIG.prefix + this.code);
    this.on.status('Contacting matchmaking server…');
    peer.on('open', () => { if (s === this.session) this.on.status('Room open. Waiting for your friend…', this.code); });
    peer.on('connection', c => {
      const same = !!c.metadata && c.metadata.token === this.guestToken; // our own guest coming back
      if (this.conn && this.conn.open && !same) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); }); return; }
      if (same && this.conn) { const old = this.conn; this.conn = null; try { old.close(); } catch (e) { /* already closed */ } }
      this._bind(c);
    });
    peer.on('disconnected', () => { if (s === this.session && !peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500); });
    peer.on('error', e => {
      if (s !== this.session) return;
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); this._host(tries + 1); }
      else if (!this.connected && ['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(e.type)) this.on.failed('Matchmaking server unreachable (' + e.type + ').');
    });
  },
  join(code) {
    this.close(); this.isHost = false;
    if (!/^\d{6}$/.test(code)) return this.on.failed('Enter the 6-digit room code.');
    if (typeof Peer === 'undefined') return this.on.failed('PeerJS did not load. Check your internet connection.');
    this.code = code;
    const s = this.session, peer = this.peer = this._newPeer();
    this.on.status('Contacting matchmaking server…');
    let timeout = setTimeout(() => { if (s === this.session && !this.connected) this.on.failed('Connection timed out. Your networks may need a TURN server.'); }, 20000);
    peer.on('open', () => { if (s !== this.session) return; this.on.status('Connecting to room ' + code + '…'); this._connect(); });
    peer.on('disconnected', () => { if (s === this.session && !peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500); });
    peer.on('error', e => {
      if (s !== this.session || this.retryTimer) return;
      clearTimeout(timeout);
      if (!this.connected) this.on.failed(e.type === 'peer-unavailable' ? 'No room with code ' + code + '. Check the digits.' : 'Connection error: ' + e.type);
    });
  },
  _connect() {
    if (this.pending && this.pending !== this.conn) try { this.pending.close(); } catch (e) { /* never opened */ }
    this.pending = this.peer.connect(NET_CONFIG.prefix + this.code, { reliable: true, serialization: 'json', metadata: { token: this.token } });
    this._bind(this.pending);
  },
  _bind(c) {
    const s = this.session;
    c.on('open', () => {
      if (s !== this.session) return;
      if (this.isHost && this.conn && this.conn !== c && this.conn.open) return c.close();
      this.conn = c; this.connected = true; this.lastRx = performance.now();
      if (this.isHost) this.guestToken = c.metadata && c.metadata.token;
      clearInterval(this.retryTimer); this.retryTimer = null; clearInterval(this.timer);
      let tick = performance.now();
      this.timer = setInterval(() => {
        const now = performance.now();
        if (now - tick > 2500) this.lastRx = now; // this device froze (loading, app switch): not the network's fault
        tick = now;
        this.send({ t: 'ping', at: now });
        if (now - this.lastRx > 15000) this._drop('Connection timed out');
      }, 1000);
      this.on.open();
    });
    c.on('data', d => {
      if (s !== this.session || !d || typeof d.t !== 'string') return;
      if (this.conn !== c) { if (d.t === 'full') this.on.failed('That room already has two players.'); else return; }
      this.lastRx = performance.now();
      if (d.t === 'ping') return this.send({ t: 'pong', at: d.at });
      if (d.t === 'pong') { this.ping = Math.round(performance.now() - d.at); return; }
      if (d.t === 'bye') return this._drop('Opponent left the match', true);
      if (d.t === 'full') return this.on.failed('That room already has two players.');
      this.on.data(d);
    });
    c.on('close', () => { if (s === this.session && this.conn === c) this._drop('Connection closed'); });
    c.on('error', () => { if (s === this.session && this.conn === c) this._drop('Connection error'); });
  },
  _drop(reason, left) {
    if (!this.connected) return;
    this.connected = false; clearInterval(this.timer);
    const c = this.conn; this.conn = null; try { c && c.close(); } catch (e) { /* already closed */ }
    this.on.lost(reason, left);
    if (!this.isHost && !left) { // automatic reconnect for ~30 s
      let n = 0;
      this.retryTimer = setInterval(() => {
        if (++n > 6 || !this.peer || this.peer.destroyed) { clearInterval(this.retryTimer); this.retryTimer = null; this.on.failed('Could not reconnect.'); return; }
        if (this.peer.disconnected) this.peer.reconnect(); else this._connect();
      }, 5000);
    }
  },
  send(msg) { if (this.conn && this.conn.open) try { this.conn.send(msg); } catch (e) { /* channel closing */ } },
  close() {
    this.session++; clearInterval(this.timer); clearInterval(this.retryTimer); this.retryTimer = null;
    if (this.connected) this.send({ t: 'bye' });
    this.connected = false; this.conn = this.pending = this.guestToken = null; this.ping = 0;
    const p = this.peer; this.peer = null; if (p) setTimeout(() => p.destroy(), 150);
  }
};
window.addEventListener('pagehide', () => Net.connected && Net.send({ t: 'bye' }));
