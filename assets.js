/* assets.js: procedural PBR textures, vehicle models, arena, power-ups. No external images needed. */
'use strict';
const A = (() => {
  const T = THREE, V3 = T.Vector3;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const R = (a, b) => a + rnd() * (b - a);

  /* ---------- canvas textures ---------- */
  function canvas(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h); return c;
  }
  function tex(c, rx = 1, ry = 1, color = true) {
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8;
    if (color) t.encoding = T.sRGBEncoding;
    return t;
  }
  function normalFrom(c, strength) {
    const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data;
    return canvas(w, h, g => {
      const out = g.createImageData(w, h), d = out.data;
      const L = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (L(x - 1, y) - L(x + 1, y)) * strength, dy = (L(x, y + 1) - L(x, y - 1)) * strength;
        const n = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
        d[i] = (dx / n * .5 + .5) * 255; d[i + 1] = (dy / n * .5 + .5) * 255; d[i + 2] = (1 / n * .5 + .5) * 255; d[i + 3] = 255;
      }
      g.putImageData(out, 0, 0);
    });
  }
  function grain(g, w, h, amt) {
    const im = g.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const n = (rnd() - .5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(im, 0, 0);
  }
  function blobs(g, w, h, n, color, rmin, rmax) {
    for (let i = 0; i < n; i++) {
      const x = R(0, w), y = R(0, h), r = R(rmin, rmax), gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  function cracks(g, w, h, n) {
    g.strokeStyle = 'rgba(20,18,16,.55)';
    for (let i = 0; i < n; i++) {
      let x = R(0, w), y = R(0, h), a = R(0, 6.3); g.lineWidth = R(.5, 1.6); g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 18; k++) { a += R(-.7, .7); x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y); }
      g.stroke();
    }
  }
  const concreteC = () => canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#85827b'; g.fillRect(0, 0, w, h);
    blobs(g, w, h, 90, 'rgba(60,55,48,.22)', 10, 90); blobs(g, w, h, 60, 'rgba(180,176,166,.18)', 10, 70);
    blobs(g, w, h, 9, 'rgba(25,20,15,.4)', 10, 45); cracks(g, w, h, 14); grain(g, w, h, 34);
    g.strokeStyle = 'rgba(35,32,28,.8)'; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(210,205,195,.25)'; g.lineWidth = 1.5; g.strokeRect(4, 4, w - 8, h - 8);
  });
  const asphaltC = () => canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#34343a'; g.fillRect(0, 0, w, h); blobs(g, w, h, 25, 'rgba(10,10,12,.35)', 8, 50);
    for (let i = 0; i < 2600; i++) { const v = R(30, 115) | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(R(0, w), R(0, h), 1.5, 1.5); }
    cracks(g, w, h, 5);
  });
  const corrugatedC = base => canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      const gr = g.createLinearGradient(x, 0, x + 32, 0);
      gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(.35, 'rgba(255,255,255,.22)'); gr.addColorStop(.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.5)');
      g.fillStyle = gr; g.fillRect(x, 0, 32, h);
    }
    blobs(g, w, h, 30, 'rgba(120,58,18,.65)', 4, 30);
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(70,35,12,.3)'; g.fillRect(R(0, w), R(0, h), R(1, 3), R(10, 70)); }
    g.fillStyle = '#222'; g.fillRect(0, 0, w, 9); g.fillRect(0, h - 9, w, 9); grain(g, w, h, 22);
  });
  const rustC = () => canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#5b5049'; g.fillRect(0, 0, w, h); blobs(g, w, h, 80, 'rgba(150,72,22,.6)', 5, 45);
    blobs(g, w, h, 40, 'rgba(30,20,14,.5)', 4, 30); blobs(g, w, h, 20, 'rgba(160,160,165,.3)', 4, 30); grain(g, w, h, 45);
  });
  const plateC = () => canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#6c7076'; g.fillRect(0, 0, w, h); blobs(g, w, h, 30, 'rgba(30,30,34,.35)', 10, 60);
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) {
      g.save(); g.translate(x + 16, y + 16); g.rotate(((x + y) / 32 % 2) ? .785 : -.785);
      g.fillStyle = '#a2a7ae'; g.fillRect(-11, -3, 22, 6); g.restore();
    }
    grain(g, w, h, 20);
  });
  const brickC = () => canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#4a423c'; g.fillRect(0, 0, w, h);
    for (let y = 0, r = 0; y < h; y += 16, r++) for (let x = -32 * (r % 2); x < w; x += 64) {
      g.fillStyle = `hsl(${R(10, 22)},${R(28, 45)}%,${R(22, 36)}%)`; g.fillRect(x + 1, y + 1, 61, 14);
    }
    for (let y = 40; y < h - 60; y += 160) for (let x = 40; x < w - 60; x += 128) {
      g.fillStyle = '#1a1714'; g.fillRect(x - 6, y - 6, 76, 100);
      g.fillStyle = rnd() < .18 ? '#d29a4a' : '#23303a'; g.fillRect(x, y, 64, 88);
      g.fillStyle = '#111'; g.fillRect(x + 30, y, 4, 88); g.fillRect(x, y + 42, 64, 4);
      if (rnd() < .5) { g.fillStyle = '#050505'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + R(20, 60), y + R(10, 40)); g.lineTo(x + R(0, 20), y + R(30, 70)); g.fill(); }
    }
    blobs(g, w, h, 40, 'rgba(10,8,6,.4)', 10, 70); grain(g, w, h, 24);
  });
  const crateC = () => canvas(256, 256, (g, w, h) => {
    for (let x = 0; x < w; x += 42) { g.fillStyle = `hsl(30,${R(38, 50)}%,${R(28, 40)}%)`; g.fillRect(x, 0, 40, h); }
    g.strokeStyle = '#4b3318'; g.lineWidth = 30; g.strokeRect(12, 12, w - 24, h - 24);
    g.beginPath(); g.moveTo(20, 20); g.lineTo(236, 236); g.stroke();
    g.fillStyle = '#c9c2b4'; for (const p of [14, 242]) for (const q of [14, 242]) { g.beginPath(); g.arc(p, q, 5, 0, 7); g.fill(); }
    blobs(g, w, h, 25, 'rgba(25,12,4,.45)', 5, 40); grain(g, w, h, 30);
  });
  const hazardC = () => canvas(128, 128, (g, w, h) => {
    g.fillStyle = '#e0a812'; g.fillRect(0, 0, w, h); g.fillStyle = '#171717';
    for (let i = -128; i < 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 32, 0); g.lineTo(i - 96, 128); g.lineTo(i - 128, 128); g.fill(); }
    blobs(g, w, h, 20, 'rgba(40,25,10,.5)', 3, 20); grain(g, w, h, 30);
  });
  const treadC = () => canvas(256, 64, (g, w, h) => {
    g.fillStyle = '#1b1b1d'; g.fillRect(0, 0, w, h); g.strokeStyle = '#050505'; g.lineWidth = 5;
    for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 10, h / 2); g.lineTo(x, h); g.stroke(); }
    g.fillStyle = '#060606'; g.fillRect(0, 20, w, 4); g.fillRect(0, 42, w, 4); grain(g, w, h, 18);
  });

  let M = null;
  function materials() {
    if (M) return M;
    const std = o => new T.MeshStandardMaterial(o);
    const bumpy = (c, rx, ry, s, o) => std(Object.assign({ map: tex(c, rx, ry), normalMap: tex(normalFrom(c, s), rx, ry, false) }, o));
    const cont = ['#8e2f22', '#1f5273', '#3f6238', '#a4671b', '#6a6a70'].map(col => bumpy(corrugatedC(col), 3, 1, 2.5, { roughness: .6, metalness: .45 }));
    M = {
      ground: bumpy(concreteC(), 26, 26, 2.6, { roughness: .86, color: 0xaaa49c }),
      road: bumpy(asphaltC(), 1, 16, 1.5, { roughness: .86 }),
      concrete: bumpy(concreteC(), 1, 1, 2.2, { roughness: .9 }),
      brick: bumpy(brickC(), 1, 1, 2, { roughness: .88 }),
      rust: bumpy(rustC(), 1, 1, 2, { roughness: .7, metalness: .55 }),
      plate: bumpy(plateC(), 2, 2, 3, { roughness: .45, metalness: .75 }),
      crate: bumpy(crateC(), 1, 1, 2, { roughness: .85 }),
      hazard: std({ map: tex(hazardC(), 3, 1), roughness: .6, metalness: .2 }),
      container: cont,
      paintLine: std({ color: 0xd9c56a, roughness: .7, transparent: true, opacity: .8 }),
      tire: std({ map: tex(treadC(), 3, 1), roughness: .95 }),
      rubber: std({ color: 0x0d0d0f, roughness: .9 }),
      chrome: std({ color: 0xdde2e8, roughness: .18, metalness: 1 }),
      dark: std({ color: 0x17181b, roughness: .5, metalness: .7 }),
      glass: new T.MeshPhysicalMaterial({ color: 0x14222e, roughness: .03, metalness: .95, clearcoat: 1, envMapIntensity: 1.8 }),
      head: std({ color: 0xffffff, emissive: 0xfff1c8, emissiveIntensity: 2.2 }),
      lamp: std({ color: 0xffd08a, emissive: 0xffa640, emissiveIntensity: 2 })
    };
    GFX.wetten(M.ground); GFX.wetten(M.road);
    return M;
  }

  /* ---------- sky / reflections ---------- */
  const sky = () => GFX.sky();
  function environment(renderer) {
    const s = new T.Scene(); s.add(GFX.sky(40));
    const card = (x, y, z, w, h, color, k) => { const p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide })); p.position.set(x, y, z); p.lookAt(0, 0, 0); s.add(p); };
    // soft boxes and a dark skyline give paint and glass something structured to reflect
    card(0, 120, 40, 90, 22, 0xbfd4ff, 1.4); card(-130, 45, 60, 22, 60, 0x9fb8ff, 1.6); card(120, 40, 90, 14, 55, 0xffc890, 2.2);
    for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2; card(Math.cos(a) * 190, 6, Math.sin(a) * 190, 34, 14 + (i * 7) % 30, 0x1a1512, 1); }
    const pm = new T.PMREMGenerator(renderer), out = pm.fromScene(s, .015, 1, 900).texture; pm.dispose(); return out;
  }

  /* ---------- vehicles ---------- */
  const SPECS = [
    { key: 'muscle', name: 'RAVAGER V8', cls: 'Muscle Car', hp: 1000, speed: 35, accel: 21, turn: 2.25, brake: 34, grip: 7, mass: 1.2, weapon: 0, color: 0xb31d14, L: 4.7, W: 2.15, wheel: .48, clear: .34 },
    { key: 'sport', name: 'VIPER GT', cls: 'Sports Car', hp: 850, speed: 41, accel: 26, turn: 2.5, brake: 40, grip: 8, mass: 1, weapon: 0, color: 0x0b63c9, L: 4.4, W: 2.05, wheel: .45, clear: .28 },
    { key: 'tank', name: 'BASTION APC', cls: 'Heavy Combat', hp: 1600, speed: 25, accel: 14, turn: 1.8, brake: 26, grip: 9, mass: 2.6, weapon: 2, color: 0x515c38, L: 5.3, W: 2.6, wheel: .68, clear: .6 },
    { key: 'suv', name: 'OUTLAW 4X4', cls: 'Off-road SUV', hp: 1250, speed: 31, accel: 19, turn: 2.45, brake: 34, grip: 10, mass: 1.7, weapon: 1, color: 0xc4761a, L: 4.6, W: 2.25, wheel: .62, clear: .58 },
    { key: 'super', name: 'SPECTRE X', cls: 'Supercar', hp: 720, speed: 47, accel: 31, turn: 2.6, brake: 46, grip: 8.5, mass: .9, weapon: 0, color: 0x6a12b8, L: 4.5, W: 2.15, wheel: .46, clear: .24 }
  ];
  // Side profiles: [z fraction of half length, height]; body top line then glasshouse.
  const SHAPES = {
    muscle: { top: [[1, .55], [.96, .92], [.35, 1.04], [-.55, 1.06], [-.98, 1.1], [-1, .6]], cab: [[.28, 1.02], [-.03, 1.55], [-.45, 1.56], [-.72, 1.05]] },
    sport: { top: [[1, .45], [.86, .72], [.32, .92], [-.6, 1.02], [-.98, .98], [-1, .5]], cab: [[.34, .9], [-.04, 1.38], [-.34, 1.38], [-.76, .98]] },
    tank: { top: [[1, .95], [.84, 1.5], [.45, 1.75], [-.96, 1.8], [-1, .8]], cab: [[.38, 1.72], [.22, 2.2], [-.5, 2.2], [-.62, 1.72]] },
    suv: { top: [[1, .8], [.95, 1.22], [.42, 1.34], [-.97, 1.34], [-1, .7]], cab: [[.4, 1.3], [.2, 2.08], [-.86, 2.08], [-.93, 1.3]] },
    super: { top: [[1, .34], [.62, .68], [.28, .8], [-.55, .98], [-.97, .94], [-1, .45]], cab: [[.38, .76], [-.02, 1.22], [-.22, 1.22], [-.72, .96]] }
  };
  function extrudeSide(shape, width, bevel) {
    const g = new T.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, -(width - bevel * 2) / 2); g.rotateY(-Math.PI / 2); g.computeVertexNormals(); return g;
  }
  function mesh(geo, mat, x = 0, y = 0, z = 0, parent, shadow = true) {
    const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; if (parent) parent.add(m); return m;
  }
  const box = (w, h, d) => new T.BoxGeometry(w, h, d);
  const cyl = (a, b, h, s = 16) => new T.CylinderGeometry(a, b, h, s);

  function wheel(r, width) {
    const g = new T.Group(), spin = new T.Group(); g.add(spin);
    const tire = cyl(r, r, width, 24); tire.rotateZ(Math.PI / 2); mesh(tire, [M.tire, M.rubber, M.rubber], 0, 0, 0, spin);
    for (const s of [-1, 1]) {
      const x = s * width / 2;
      const wall = new T.TorusGeometry(r * .8, r * .17, 8, 24); wall.rotateY(Math.PI / 2); mesh(wall, M.rubber, x * .82, 0, 0, spin);
      const lip = new T.TorusGeometry(r * .62, r * .05, 8, 24); lip.rotateY(Math.PI / 2); mesh(lip, M.chrome, x * 1.02, 0, 0, spin);
      const disc = cyl(r * .6, r * .6, .03, 20); disc.rotateZ(Math.PI / 2); mesh(disc, M.dark, x * 1.01, 0, 0, spin);
      for (let i = 0; i < 6; i++) { const sp = mesh(box(.05, r * 1.18, r * .11), M.chrome, x * 1.05, 0, 0, spin, false); sp.rotation.x = i * Math.PI / 6; }
      const hub = cyl(r * .17, r * .2, .08, 12); hub.rotateZ(Math.PI / 2); mesh(hub, M.chrome, x * 1.1, 0, 0, spin);
    }
    g.userData.spin = spin; return g;
  }

  function makeCar(type, stripe) {
    materials();
    const S = SPECS[type], P = SHAPES[S.key], h = S.L / 2, W = S.W, wr = S.wheel;
    const root = new T.Group(), body = new T.Group(); root.add(body);
    const paint = new T.MeshPhysicalMaterial({ color: S.color, metalness: .82, roughness: .24, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.9 });
    const accent = new T.MeshPhysicalMaterial({ color: stripe || 0xeeeeee, metalness: .5, roughness: .35, clearcoat: 1 });
    const tail = new T.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1608, emissiveIntensity: .45 });

    // lower body with real wheel-arch cut-outs
    const zf = h * .63, zr = -h * .63, arch = wr * 1.18, base = S.clear;
    const sh = new T.Shape();
    sh.moveTo(-h, base);
    for (const z of [zr, zf]) {
      const half = Math.sqrt(Math.max(arch * arch - (base - wr) ** 2, .01)), a = Math.asin((base - wr) / arch);
      sh.lineTo(z - half, base); sh.absarc(z, wr, arch, Math.PI - a, a, true);
    }
    sh.lineTo(h, base);
    for (const [z, y] of P.top) sh.lineTo(z * h, Math.max(y, base + .1));
    sh.closePath();
    const reshape = (g, fn) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * fn(p.getY(i), p.getZ(i))); g.computeVertexNormals(); return g; };
    const boxy = S.key === 'tank' || S.key === 'suv';
    // narrower nose and tail so the body is not a slab
    mesh(reshape(extrudeSide(sh, W, .2), (y, z) => 1 - (boxy ? .05 : .15) * Math.pow(Math.min(1, Math.abs(z) / h), 4)), paint, 0, 0, 0, body);

    // glasshouse, roof and pillars
    const cab = new T.Shape(); P.cab.forEach(([z, y], i) => i ? cab.lineTo(z * h, y) : cab.moveTo(z * h, y)); cab.closePath();
    const [c0, c1, c2, c3] = P.cab, lean = boxy ? .1 : .22; // cabin sides lean inwards towards the roof
    const tuck = y => 1 - lean * Math.max(0, Math.min(1, (y - c0[1]) / (c1[1] - c0[1])));
    mesh(reshape(extrudeSide(cab, W * .82, .1), tuck), M.glass, 0, 0, 0, body);
    mesh(box(W * .82 * (1 - lean) - .02, .09, (c1[0] - c2[0]) * h + .14), paint, 0, c1[1] + .1, (c1[0] + c2[0]) / 2 * h, body);
    const strut = (a, b, x, th) => {
      const dz = (b[0] - a[0]) * h, dy = b[1] - a[1], m = mesh(box(th, Math.hypot(dz, dy) + .06, th * 1.3), paint, x, (a[1] + b[1]) / 2 + .03, (a[0] + b[0]) / 2 * h, body);
      m.rotation.order = 'ZXY'; m.rotation.x = Math.atan2(dz, dy);
      m.position.x = x * (tuck(a[1]) + tuck(b[1])) / 2; m.rotation.z = Math.atan2(x * (tuck(a[1]) - tuck(b[1])), b[1] - a[1]);
    };
    for (const s of [-1, 1]) {
      strut(c0, c1, s * W * .41, .09); strut(c3, c2, s * W * .41, .13);
      const mid = [(c1[0] + c2[0]) / 2, c1[1]]; strut([mid[0], c0[1]], mid, s * W * .413, .08);
      mesh(box(.22, .14, .16), paint, s * (W / 2 + .1), c0[1] + .1, c0[0] * h - .05, body);
      mesh(box(.06, .16, S.L * .5), M.dark, s * (W / 2 + .01), base + .1, 0, body);           // side skirt
      for (const z of [zf, zr]) {
        const f = new T.TorusGeometry(arch + .02, .06, 6, 20, Math.PI); f.rotateY(Math.PI / 2);
        mesh(f, M.dark, s * (W / 2 + .01), wr, z, body);
      }
      mesh(box(.02, .03, S.L * .34), M.dark, s * (W / 2 + .005), P.top[2][1] - .22, -.1, body, false); // panel line
      mesh(box(.06, .05, .22), M.chrome, s * (W / 2 + .02), P.top[2][1] - .12, -.3, body, false);      // handle
    }
    // front and rear detail
    const fy = Math.max(P.top[0][1] - .12, base + .2), ry = Math.max(P.top[P.top.length - 2][1] - .22, base + .3);
    mesh(box(W * .46, .22, .1), M.dark, 0, fy - .08, h + .12, body);
    for (let i = 0; i < 4; i++) mesh(box(W * .44, .018, .02), M.chrome, 0, fy - .15 + i * .05, h + .18, body, false);
    mesh(box(W * .98, .18, .3), M.dark, 0, base + .08, h + .02, body);
    mesh(box(W * .98, .2, .28), M.dark, 0, base + .09, -h - .02, body);
    for (const s of [-1, 1]) {
      mesh(box(.42, .15, .1), M.head, s * W * .33, fy, h + .12, body, false);
      mesh(box(.5, .14, .1), tail, s * W * .31, ry, -h - .14, body, false);
      const ex = cyl(.1, .1, .35, 12); ex.rotateX(Math.PI / 2); mesh(ex, M.chrome, s * W * .27, base + .08, -h - .16, body);
    }
    mesh(box(.55, .16, .03), M.chrome, 0, ry - .2, -h - .17, body, false);
    // racing stripes
    for (const s of [-1, 1]) {
      const a = P.top[1], b = P.top[2], dz = (a[0] - b[0]) * h, dy = a[1] - b[1];
      const st = mesh(box(.16, .02, Math.hypot(dz, dy)), accent, s * .2, (a[1] + b[1]) / 2 + .15, (a[0] + b[0]) / 2 * h, body, false);
      st.rotation.x = -Math.atan2(dy, dz);
      mesh(box(.16, .02, (c1[0] - c2[0]) * h), accent, s * .2, c1[1] + .155, (c1[0] + c2[0]) / 2 * h, body, false);
    }
    // per-class extras
    if (S.key === 'muscle') {
      mesh(box(.7, .2, .9), M.dark, 0, 1.16, h * .55, body); mesh(box(.5, .08, .2), M.chrome, 0, 1.3, h * .7, body);
      mesh(box(W * .96, .08, .4), paint, 0, 1.25, -h * .9, body);
    }
    if (S.key === 'sport' || S.key === 'super') {
      const y = S.key === 'sport' ? 1.4 : 1.3;
      mesh(box(W * 1.02, .07, .42), M.dark, 0, y, -h * .88, body);
      for (const s of [-1, 1]) { mesh(box(.08, .42, .2), M.dark, s * W * .34, y - .2, -h * .86, body); mesh(box(.05, .22, .46), paint, s * W * .52, y, -h * .88, body); }
      mesh(box(W * 1.04, .05, .35), M.dark, 0, base - .02, h - .02, body);
    }
    if (S.key === 'super') for (const s of [-1, 1]) mesh(box(.1, .3, .7), M.dark, s * W * .5, .62, -h * .2, body);
    if (S.key === 'tank') {
      for (const s of [-1, 1]) {
        mesh(box(.14, .6, S.L * .62), M.plate, s * (W / 2 + .1), 1.3, -.2, body);
        for (let i = -4; i <= 3; i++) mesh(new T.SphereGeometry(.05, 6, 4), M.chrome, s * (W / 2 + .18), 1.52, i * .4, body, false);
      }
      const ram = mesh(box(W * 1.1, .5, .22), M.hazard, 0, .9, h + .24, body); ram.rotation.x = -.25;
    }
    if (S.key === 'suv') {
      for (const s of [-1, 1]) { mesh(box(.06, .06, S.L * .5), M.dark, s * W * .34, 2.33, -h * .33, body); mesh(box(.06, .9, .06), M.dark, s * W * .3, .95, h + .24, body); }
      for (let i = 0; i < 4; i++) mesh(box(.3, .16, .14), M.lamp, -W * .27 + i * W * .18, 2.34, h * .18, body, false);
      mesh(box(W * .66, .08, .08), M.dark, 0, 1.38, h + .24, body);
      const spare = wheel(wr * .85, .34); spare.rotation.y = Math.PI / 2; spare.position.set(0, 1.15, -h - .36); body.add(spare);
    }
    const ant = mesh(cyl(.008, .014, 1, 5), M.dark, -W * .36, c2[1] + .4, c2[0] * h - .2, body, false); ant.rotation.x = -.25;

    // roof turret
    const turret = new T.Group(); turret.position.set(0, c1[1] + .2, (c1[0] + c2[0]) / 2 * h); body.add(turret);
    mesh(cyl(.36, .44, .16, 20), M.plate, 0, 0, 0, turret);
    mesh(box(.44, .26, .6), M.dark, 0, .2, 0, turret); mesh(box(.18, .3, .34), M.rust, .34, .18, -.04, turret);
    const barrels = new T.Group(); barrels.position.set(0, .22, .25); turret.add(barrels);
    const gun = new T.Group(), rocket = new T.Group(), energy = new T.Group(); barrels.add(gun, rocket, energy);
    for (const s of [-1, 1]) {
      const b = cyl(.055, .055, 1.2, 10); b.rotateX(Math.PI / 2); mesh(b, M.dark, s * .11, 0, .55, gun);
      const tip = cyl(.085, .085, .18, 10); tip.rotateX(Math.PI / 2); mesh(tip, M.chrome, s * .11, 0, 1.14, gun);
    }
    mesh(box(.58, .42, .72), M.rust, 0, .06, .28, rocket);
    for (const x of [-.14, .14]) for (const y of [-.05, .18]) { const t = cyl(.09, .09, .1, 10); t.rotateX(Math.PI / 2); mesh(t, M.rubber, x, y, .66, rocket); }
    const eb = cyl(.13, .2, 1, 14); eb.rotateX(Math.PI / 2); mesh(eb, M.plate, 0, 0, .5, energy);
    const coil = new T.MeshStandardMaterial({ color: 0x22ddff, emissive: 0x18c8ff, emissiveIntensity: 2 });
    for (let i = 0; i < 4; i++) mesh(new T.TorusGeometry(.2 - i * .015, .03, 8, 20), coil, 0, 0, .25 + i * .22, energy, false);

    const wheels = [];
    for (const [sx, z] of [[1, zf], [-1, zf], [1, zr], [-1, zr]]) {
      const w = wheel(wr, S.key === 'tank' ? .55 : .4); w.position.set(sx * (W / 2 - .06), wr, z); root.add(w); wheels.push(w);
    }
    // headlight beam decal
    const beam = new T.Mesh(new T.PlaneGeometry(W * 2.6, 13), new T.MeshBasicMaterial({ map: beamTex(), transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .3 }));
    beam.rotation.x = -Math.PI / 2; beam.position.set(0, .06, h + 6.6); root.add(beam);
    const shield = new T.Mesh(new T.IcosahedronGeometry(h * 1.3, 2), new T.MeshBasicMaterial({ color: 0x39b8ff, wireframe: true, transparent: true, opacity: .14, blending: T.AdditiveBlending, depthWrite: false }));
    shield.position.y = 1; shield.visible = false; root.add(shield);
    const contact = GFX.contactShadow(W * 1.75, S.L * 1.4); root.add(contact);
    root.userData = { contact, body, wheels, turret, barrels, weapons: [gun, rocket, energy], paint, accent, tail, shield, beam, spec: S };
    return root;
  }
  let _beam, _blob;
  function beamTex() {
    return _beam || (_beam = tex(canvas(128, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, 'rgba(255,230,170,.8)'); gr.addColorStop(1, 'rgba(255,230,170,0)');
      g.filter = 'blur(10px)'; g.fillStyle = gr; g.beginPath(); g.moveTo(44, h); g.lineTo(84, h); g.lineTo(120, 16); g.lineTo(8, 16); g.fill();
    })));
  }
  function softDot() {
    return _blob || (_blob = tex(canvas(128, 128, g => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.4, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    })));
  }
  function dispose(obj) {
    obj.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    const u = obj.userData; if (u.paint) { u.paint.dispose(); u.accent.dispose(); u.tail.dispose(); }
  }

  /* ---------- arena ---------- */
  const HALF = 120;
  function uvScale(geo, w, h, d, unit) { // keep texture density constant on boxes
    const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / unit, uv.getY(i) * dims[f][1] / unit); }
    return geo;
  }
  function buildArena(scene, detail, id = 'foundry') {
    materials(); seed = 99;
    const colliders = [], ramps = [];
    const solid = (x, y, z, w, h, d, mat, unit = 6, collide = true) => {
      const m = mesh(uvScale(box(w, h, d), w, h, d, unit), mat, x, y + h / 2, z, scene);
      if (collide) colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, y0: y, y1: y + h });
      return m;
    };
    const flat = (x, z, w, d, mat, y) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); return m; };
    const ramp = (x, z, w, len, h, dir, mat = M.plate, y0 = 0) => {
      const along = dir[1] === 'x', s = dir[0] === '+' ? 1 : -1;
      const tri = new T.Shape(); tri.moveTo(-len / 2, 0); tri.lineTo(len / 2, 0); tri.lineTo(len / 2, h); tri.closePath();
      const g = new T.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 7, uv.getY(i) / 7);
      const m = mesh(g, mat, x, y0, z, scene); m.rotation.y = along ? (s > 0 ? 0 : Math.PI) : (s > 0 ? -Math.PI / 2 : Math.PI / 2);
      const lip = mesh(box(.5, .12, w), M.hazard, 0, 0, 0, m); lip.position.set(len / 2 - .2, h + .02, 0);
      ramps.push({ x0: x - (along ? len : w) / 2, x1: x + (along ? len : w) / 2, z0: z - (along ? w : len) / 2, z1: z + (along ? w : len) / 2, h, along, s, y0 });
    };
    const wreck = (x, z, a, t) => {
      const w = makeCar(t); const u = w.userData; u.paint.color.set(0x4a2c1c); u.paint.roughness = .9; u.paint.clearcoat = 0; u.accent.color.set(0x222222);
      u.tail.emissiveIntensity = 0; u.beam.visible = false; u.turret.visible = false; u.wheels[0].visible = false; u.body.rotation.z = .09;
      w.position.set(x, -.15, z); w.rotation.y = a; scene.add(w);
      colliders.push({ x0: x - 1.9, x1: x + 1.9, z0: z - 1.9, z1: z + 1.9, y0: 0, y1: 1.5 });
    };
    const build = MAPS.list[id].build;
    if (build) {
      const blocked = (x, z, r) => colliders.some(c => x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r) || ramps.some(c => x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r);
      const out = build({ scene, colliders, ramps, solid, flat, ramp, mesh, wreck, blocked, M, R, rnd, half: HALF });
      return Object.assign({ id, colliders, ramps, half: HALF, spawns: MAPS.SPAWNS, lamps: [], fires: [], vents: [], stacks: [], stars: [], theme: MAPS.list[id].theme }, out);
    }
    flat(0, 0, HALF * 2 + 60, HALF * 2 + 60, M.ground, 0);
    flat(0, 0, 14, HALF * 2, M.road, .015); flat(0, 58, 14, HALF * 2, M.road, .02).rotation.z = Math.PI / 2;
    for (let i = -HALF + 4; i < HALF; i += 8) { flat(0, i, .35, 4, M.paintLine, .04); flat(i, 58, 4, .35, M.paintLine, .045); }
    for (const x of [-6.4, 6.4]) flat(x, 0, .25, HALF * 2, M.paintLine, .035);
    const ring = new T.Mesh(new T.RingGeometry(17, 18, 64), M.paintLine); ring.rotation.x = -Math.PI / 2; ring.position.y = .05; scene.add(ring);

    // perimeter walls and skyline
    for (const s of [-1, 1]) {
      solid(s * (HALF + 1), 0, 0, 2, 7, HALF * 2 + 4, M.concrete, 7); solid(0, 0, s * (HALF + 1), HALF * 2 + 4, 7, 2, M.concrete, 7);
      solid(s * (HALF - .1), 0, 0, .3, 1, HALF * 2, M.hazard, 3, false); solid(0, 0, s * (HALF - .1), HALF * 2, 1, .3, M.hazard, 3, false);
    }
    for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) {
      const h1 = R(16, 34), h2 = R(16, 34);
      solid(i * 24 + R(-4, 4), 0, s * (HALF + 17), R(16, 22), h1, 14, M.brick, 14, false);
      solid(s * (HALF + 17), 0, i * 24 + R(-4, 4), 14, h2, R(16, 22), M.brick, 14, false);
    }
    // container yard (north-east)
    const C = (x, z, rot, y = 0) => { const w = rot ? 2.8 : 12, d = rot ? 12 : 2.8; solid(x, y, z, w, 3, d, M.container[(rnd() * 5) | 0], 9); };
    for (const [x, z, r, n] of [[34, -34, 0, 2], [52, -34, 0, 1], [70, -46, 1, 2], [40, -56, 0, 1], [58, -66, 1, 1], [84, -30, 0, 2], [34, -82, 1, 2], [78, -78, 0, 1], [98, -58, 1, 1], [56, -96, 0, 2]])
      for (let k = 0; k < n; k++) C(x, z, r, k * 3);
    // industrial corridors (south-west)
    for (let i = 0; i < 4; i++) {
      const z = 24 + i * 14 + (i > 2 ? 26 : 0);
      solid(-70 + (i % 2) * 12, 0, z, 30, 4.5, 2, M.rust, 4.5); solid(-31 - (i % 2) * 6, 0, z, 16, 4.5, 2, M.brick, 9);
      for (let k = -2; k <= 2; k++) { const p = cyl(.35, .35, 30, 10); p.rotateZ(Math.PI / 2); if (k === 0) mesh(p, M.rust, -70 + (i % 2) * 12, 5, z, scene); }
    }
    // warehouse (north-west): walls with wide doorways and open steel roof
    const wx = -66, wz = -62;
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        solid(wx + t * 19, 0, wz + s * 22, 18, 9, 1.4, M.container[4], 9);
        solid(wx + s * 28, 0, wz + t * 15, 1.4, 9, 13, M.container[4], 9);
      }
      for (let k = -2; k <= 2; k++) solid(wx + k * 14, 0, wz + s * 21, .7, 11, .7, M.rust, 3);
    }
    for (let k = -2; k <= 2; k++) solid(wx + k * 14, 10.6, wz, .5, .6, 43, M.rust, 3, false);
    for (let k = -1; k <= 1; k++) solid(wx, 11.2, wz + k * 14, 57, .4, .4, M.rust, 3, false);
    for (const [x, z] of [[-10, -6], [10, 8], [0, 0]]) { mesh(cyl(.5, .9, .5, 12), M.dark, wx + x, 10.2, wz + z, scene, false); mesh(new T.SphereGeometry(.4, 8, 6), M.lamp, wx + x, 9.9, wz + z, scene, false); }

    // elevated platform with two ramps (south-east)
    solid(62, 0, 68, 30, 4, 24, M.plate, 8);
    solid(62, 4, 79.6, 30, .9, .5, M.hazard, 2); solid(76.6, 4, 68, .5, .9, 23, M.hazard, 2);
    ramp(38, 68, 10, 18, 4, '+x'); ramp(62, 47, 10, 18, 4, '+z');
    for (const [x, z, d] of [[-22, -22, '+z'], [24, 20, '-x'], [30, -4, '+x'], [-34, 4, '-z'], [96, 20, '+z'], [-96, -10, '+z'], [20, 96, '+x']]) ramp(x, z, 7, 10, 2.6, d);

    // pillars, barriers, crates, machinery
    for (const [x, z] of [[-24, 24], [24, -24], [-24, -40], [40, 24], [-50, 4], [52, 4], [-12, 84], [14, -84]]) {
      solid(x, 0, z, 2.4, 9, 2.4, M.concrete, 4); solid(x, 0, z, 2.5, 1.2, 2.5, M.hazard, 2, false); solid(x, 9, z, 3.2, .6, 3.2, M.concrete, 4, false);
    }
    for (const [x, z, r] of [[-12, 30, 0], [12, -36, 0], [34, 40, 1], [-36, -20, 1], [80, 8, 0], [-80, 14, 0], [10, 78, 1], [-10, -74, 1], [96, 92, 0], [-96, 92, 0]])
      for (let k = -1; k <= 1; k++) solid(x + (r ? 0 : k * 3.3), 0, z + (r ? k * 3.3 : 0), r ? .9 : 3, 1.3, r ? 3 : .9, M.concrete, 3);
    for (const [x, z] of [[-66, -62], [-56, -70], [-80, -52], [46, -48], [90, -96], [18, 40], [-18, -56], [88, 48], [-90, 62], [74, -14]]) {
      solid(x, 0, z, 2.4, 2.4, 2.4, M.crate, 2.4); solid(x + 2.5, 0, z + .4, 2.2, 2.2, 2.2, M.crate, 2.2);
      const m = solid(x + 1, 2.4, z, 1.8, 1.8, 1.8, M.crate, 1.8, false); m.rotation.y = .5;
    }
    for (const [x, z] of [[-48, -100], [100, -10], [-102, 34], [34, 104]]) { // storage tanks
      const t = mesh(cyl(6, 6, 11, 28), M.rust, x, 5.5, z, scene); t.material = M.rust;
      for (const y of [1, 5.5, 10.5]) { const r = new T.TorusGeometry(6.1, .18, 8, 32); r.rotateX(Math.PI / 2); mesh(r, M.dark, x, y, z, scene); }
      mesh(new T.SphereGeometry(6, 24, 8, 0, 6.3, 0, 1.2), M.plate, x, 9, z, scene);
      colliders.push({ x0: x - 5.4, x1: x + 5.4, z0: z - 5.4, z1: z + 5.4, y0: 0, y1: 11 });
      solid(x + 7, 0, z, 1.6, 2.2, 3, M.plate, 2);
    }
    // wrecks
    for (const [x, z, a, t] of [[-40, 90, .6, 0], [70, 30, 2.2, 3], [-20, -96, 4, 1], [104, 66, 1, 0], [-104, -88, 3, 3]]) wreck(x, z, a, t);
    // lamp posts with glow, barrels, debris
    for (const x of [-9, 9]) for (let z = -100; z <= 100; z += 40) {
      solid(x, 0, z, .35, 8, .35, M.dark, 2); solid(x * .86, 7.8, z, 1.4, .2, .4, M.dark, 2, false);
      mesh(box(.7, .15, .35), M.lamp, x * .78, 7.7, z, scene, false);
      const sp = new T.Sprite(new T.SpriteMaterial({ map: softDot(), color: 0xffa648, blending: T.AdditiveBlending, depthWrite: false, opacity: .65 }));
      sp.position.set(x * .78, 7.6, z); sp.scale.set(3.5, 3.5, 1); scene.add(sp);
    }
    const n = detail ? 320 : 110;
    const debris = new T.InstancedMesh(new T.DodecahedronGeometry(.22), M.concrete, n), barrel = new T.InstancedMesh(cyl(.6, .6, 1.5, 14), M.rust, 36), o = new T.Object3D();
    for (let i = 0; i < n; i++) { o.position.set(R(-HALF, HALF), .06, R(-HALF, HALF)); o.rotation.set(R(0, 6), R(0, 6), R(0, 6)); o.scale.set(R(.3, 1.6), R(.2, .7), R(.3, 1.6)); o.updateMatrix(); debris.setMatrixAt(i, o.matrix); }
    scene.add(debris);
    o.scale.set(1, 1, 1);
    for (let i = 0; i < 36; i++) {
      const s = i % 2 ? 1 : -1, x = s * R(HALF - 4, HALF - 1.5), z = R(-HALF + 3, HALF - 3);
      o.position.set(i % 4 < 2 ? x : z, .75, i % 4 < 2 ? z : x); o.rotation.set(0, R(0, 6), 0); o.updateMatrix(); barrel.setMatrixAt(i, o.matrix);
      colliders.push({ x0: o.position.x - .55, x1: o.position.x + .55, z0: o.position.z - .55, z1: o.position.z + .55, y0: 0, y1: 1.5 });
    }
    barrel.castShadow = true; scene.add(barrel);
    const lamps = [];
    for (const x of [-9, 9]) for (let z = -100; z <= 100; z += 40) lamps.push([x * .78, 7.4, z]);
    for (const [x, z] of [[-10, -6], [10, 8], [0, 0]]) lamps.push([-66 + x, 9.2, -62 + z]);
    return { id, colliders, ramps, half: HALF, stars: [], theme: MAPS.list[id].theme, spawns: MAPS.SPAWNS, lamps,
      fires: [[-12, -52], [15, 36], [-44, -6], [43, -20], [-20, 70], [78, 40], [-86, -34], [-58, -48]],
      vents: [[-30, 44], [27, -44], [-66, -30], [58, 30], [8, 70]], stacks: [[-150, -70], [-150, -40], [90, 158], [160, 50]],
      pickups: [[0, 0, 0], [66, 4, 70], [-66, 0, -50], [52, 0, -50], [-52, 0, 45], [96, 0, -36], [0, 0, 58], [0, 0, -58], [-100, 0, 100], [100, 0, 100]] };
  }

  /* ---------- power-ups ---------- */
  const PICKUPS = [
    { name: 'REPAIR', color: 0x3dff7a }, { name: 'SPEED', color: 0xffd23d }, { name: 'SHIELD', color: 0x39b8ff },
    { name: 'DAMAGE UP', color: 0xff4d5e }, { name: 'RAPID FIRE', color: 0xc46bff }
  ];
  function makePickup(type) {
    const P = PICKUPS[type], g = new T.Group(), icon = new T.Group();
    const mat = new T.MeshStandardMaterial({ color: P.color, emissive: P.color, emissiveIntensity: .9, roughness: .3, metalness: .5 });
    const ext = pts => { const s = new T.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); const e = new T.ExtrudeGeometry(s, { depth: .25, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 2 }); e.translate(0, 0, -.12); return e; };
    if (type === 0) { mesh(box(1.3, .42, .42), mat, 0, 0, 0, icon); mesh(box(.42, 1.3, .42), mat, 0, 0, 0, icon); }
    if (type === 1) mesh(ext([[.25, .9], [-.5, -.1], [-.05, -.1], [-.25, -.9], [.5, .15], [.05, .15]]), mat, 0, 0, 0, icon);
    if (type === 2) mesh(ext([[0, .8], [.7, .5], [.55, -.35], [0, -.85], [-.55, -.35], [-.7, .5]]), mat, 0, 0, 0, icon);
    if (type === 3) mesh(ext([[0, .9], [.7, .1], [.28, .1], [.28, -.8], [-.28, -.8], [-.28, .1], [-.7, .1]]), mat, 0, 0, 0, icon);
    if (type === 4) for (const x of [-.45, 0, .45]) { mesh(cyl(.15, .15, .8, 10), mat, x, -.15, 0, icon); mesh(new T.ConeGeometry(.15, .35, 10), mat, x, .43, 0, icon); }
    icon.position.y = 1.7; g.add(icon);
    const ringG = new T.TorusGeometry(1.5, .1, 8, 32); ringG.rotateX(Math.PI / 2); mesh(ringG, mat, 0, .15, 0, g, false);
    const beam = new T.Mesh(new T.CylinderGeometry(1.2, 1.4, 6, 20, 1, true), new T.MeshBasicMaterial({ color: P.color, transparent: true, opacity: .13, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    beam.position.y = 3; g.add(beam);
    const sp = new T.Sprite(new T.SpriteMaterial({ map: softDot(), color: P.color, blending: T.AdditiveBlending, depthWrite: false, opacity: .55 }));
    sp.position.y = 1.7; sp.scale.set(4, 4, 1); g.add(sp);
    g.userData.icon = icon; return g;
  }
  return { materials, sky, environment, SPECS, makeCar, dispose, buildArena, PICKUPS, makePickup, softDot, canvas, tex };
})();
