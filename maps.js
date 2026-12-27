/* maps.js: map list, themes, and the builders for every map except the Industrial Zone (assets.js). */
'use strict';
const MAPS = (() => {
  const SPAWNS = [[0, -100, 0], [0, 100, Math.PI], [-100, 58, Math.PI / 2], [100, 58, -Math.PI / 2], [96, -100, -.7], [-100, -100, .7]];
  const textured = (k, draw, rx, ry, o) => new THREE.MeshStandardMaterial(Object.assign({ map: A.tex(A.canvas(256, 256, draw), rx, ry), roughness: .92 }, o));
  const speckle = (base, dots, blot) => (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const x = Math.random() * w, y = Math.random() * h, r = 8 + Math.random() * 40, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, blot); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    for (let i = 0; i < 2600; i++) { g.fillStyle = dots[i % dots.length]; g.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6); }
  };
  const strata = (g, w, h) => {
    for (let y = 0; y < h;) { const t = 6 + Math.random() * 22; g.fillStyle = `hsl(${14 + Math.random() * 14},${40 + Math.random() * 20}%,${28 + Math.random() * 20}%)`; g.fillRect(0, y, w, t); y += t; }
    for (let i = 0; i < 1800; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,.25)' : 'rgba(255,220,180,.18)'; g.fillRect(Math.random() * w, Math.random() * h, 2, 2 + Math.random() * 5); }
  };
  const windows = (wall, lit) => (g, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    for (let y = 10; y < h; y += 32) for (let x = 8; x < w; x += 32) { g.fillStyle = Math.random() < .33 ? lit[(Math.random() * lit.length) | 0] : '#05070b'; g.fillRect(x, y, 18, 20); }
  };
  let M = null;
  function mats() {
    if (M) return M;
    const facade = lit => { const c = A.canvas(256, 256, windows('#000000', lit)); return new THREE.MeshStandardMaterial({ map: A.tex(A.canvas(256, 256, windows('#2b2f3a', ['#8a7a5a'])), 1, 1), emissive: 0xffffff, emissiveMap: A.tex(c, 1, 1), emissiveIntensity: 1.1, roughness: .35, metalness: .5 }); };
    M = {
      sand: textured(0, speckle('#b98a55', ['#d9ad74', '#8e6437', '#c99a62'], 'rgba(120,80,40,.3)'), 30, 30),
      rock: textured(0, strata, 1, 1),
      cactus: new THREE.MeshStandardMaterial({ color: 0x3f6b36, roughness: .85 }),
      snow: textured(0, speckle('#dfe8f2', ['#ffffff', '#b9c8da'], 'rgba(130,160,200,.28)'), 30, 30, { roughness: .7 }),
      ice: new THREE.MeshStandardMaterial({ color: 0x9fd0ee, roughness: .08, metalness: .55, transparent: true, opacity: .8 }),
      pine: new THREE.MeshStandardMaterial({ color: 0x1f4434, roughness: .9 }),
      bark: new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 }),
      towers: [facade(['#ffd28a', '#fff0c8']), facade(['#59d8ff', '#bfeaff']), facade(['#ff6ac1', '#ffd28a'])],
      neon: [0x18e0ff, 0xff2bd0, 0xb6ff2e].map(c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2 })),
      pad: [0x1f8fff, 0xff8a1f, 0x8a4dff, 0x17b978].map(c => textured(0, speckle('#d0d3da', ['#ffffff', '#9aa0ab'], 'rgba(0,0,0,.12)'), 1, 1, { color: c, roughness: .55, metalness: .25 })),
      park: textured(0, (g, w, h) => { g.fillStyle = '#4a5061'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8b93a8'; g.lineWidth = 3; g.strokeRect(0, 0, w, h); g.fillStyle = '#545b6e'; g.fillRect(8, 8, 112, 112); g.fillRect(136, 136, 112, 112); }, 24, 24, { roughness: .6 })
    };
    return M;
  }

  // Irregular rock column with a box collider slightly inside its outline.
  function rock(k, x, z, r, h) {
    const g = new THREE.CylinderGeometry(r * .72, r * 1.08, h, 11, 4), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const px = p.getX(i), pz = p.getZ(i); if (Math.hypot(px, pz) < .1) continue; const n = 1 + .17 * Math.sin(px * 1.7 + p.getY(i) * .9) + .12 * Math.cos(pz * 2.3); p.setX(i, px * n); p.setZ(i, pz * n); }
    g.computeVertexNormals(); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * h / 8);
    k.mesh(g, mats().rock, x, h / 2, z, k.scene);
    k.colliders.push({ x0: x - r * .82, x1: x + r * .82, z0: z - r * .82, z1: z + r * .82, y0: 0, y1: h });
  }
  function ground(k, mat) { k.flat(0, 0, k.half * 2 + 60, k.half * 2 + 60, mat, 0); }
  function walls(k, mat, h, unit) { for (const s of [-1, 1]) { k.solid(s * (k.half + 1), 0, 0, 2, h, k.half * 2 + 4, mat, unit); k.solid(0, 0, s * (k.half + 1), k.half * 2 + 4, h, 2, mat, unit); } }
  function cluster(k, x, z, mat) { k.solid(x, 0, z, 2.4, 2.4, 2.4, mat, 2.4); k.solid(x + 2.5, 0, z + .4, 2.2, 2.2, 2.2, mat, 2.2); k.solid(x + 1, 2.4, z, 1.8, 1.8, 1.8, mat, 1.8, false); }

  function desert(k) {
    const m = mats();
    ground(k, m.sand); walls(k, m.rock, 9, 9);
    for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) { rock(k, i * 25, s * 136, 12, 18 + k.R(0, 22)); rock(k, s * 136, i * 25, 12, 18 + k.R(0, 22)); }
    for (const [x, z, r, h] of [[-52, -44, 9, 15], [48, -56, 7, 12], [62, 28, 11, 18], [-58, 34, 8, 13], [-24, 74, 6, 10], [28, 82, 5, 9], [86, -20, 6, 16], [-92, -18, 7, 11], [22, -26, 4, 7], [-30, 14, 4, 8]]) rock(k, x, z, r, h);
    for (const [x, z] of [[0, 30], [0, -38]]) { // rock arches to drive through
      rock(k, x - 11, z, 3, 8); rock(k, x + 11, z, 3, 8);
      k.solid(x, 7.6, z, 25, 2.4, 4.2, m.rock, 8, false);
    }
    for (const [x, z, d, w, l, h] of [[-20, -16, '+z', 10, 18, 4], [24, 8, '-x', 12, 22, 5], [-70, -66, '+x', 14, 26, 7], [70, 72, '-z', 14, 24, 6], [20, -86, '+x', 9, 14, 3], [-80, 80, '-z', 10, 16, 4], [92, 30, '+z', 10, 20, 5]]) k.ramp(x, z, w, l, h, d, m.sand);
    for (let i = 0; i < 46; i++) {
      const x = k.R(-112, 112), z = k.R(-112, 112); if (Math.abs(x) < 24 || k.blocked(x, z, 5) || SPAWNS.some(s => Math.hypot(x - s[0], z - s[1]) < 12)) continue;
      const h = k.R(2.4, 4.4); k.mesh(new THREE.CylinderGeometry(.35, .42, h, 8), m.cactus, x, h / 2, z, k.scene);
      for (const s of [-1, 1]) { k.mesh(new THREE.CylinderGeometry(.2, .2, .9, 6), m.cactus, x + s * .5, h * .55, z, k.scene).rotation.z = Math.PI / 2; k.mesh(new THREE.CylinderGeometry(.2, .22, 1.2, 6), m.cactus, x + s * .9, h * .55 + .55, z, k.scene); }
      k.colliders.push({ x0: x - .4, x1: x + .4, z0: z - .4, z1: z + .4, y0: 0, y1: h });
    }
    for (const [x, z] of [[-14, 52], [40, -12], [-44, -94], [76, -80]]) cluster(k, x, z, k.M.crate);
    for (const [x, z, a, t] of [[-40, 56, .6, 3], [44, 46, 2.2, 0], [14, -62, 4, 2], [-84, 26, 1, 1]]) k.wreck(x, z, a, t);
    return { pickups: [[0, 0, 0], [0, 0, 30], [0, 0, -38], [44, 0, -30], [-44, 0, 4], [78, 0, 62], [-70, 0, -88], [40, 0, 100], [-100, 0, 100], [100, 0, -50]], fires: [[-12, 62], [46, 14]] };
  }

  function city(k) {
    const m = mats();
    ground(k, k.M.road); walls(k, k.M.concrete, 7, 7);
    const lamps = [], streets = [-75, -25, 25, 75];
    for (const x of streets) for (let z = -112; z < 112; z += 9) { k.flat(x, z, .3, 4, k.M.paintLine, .03); k.flat(z, x, 4, .3, k.M.paintLine, .035); }
    for (const x of [-50, 0, 50]) for (const z of [-50, 0, 50]) {
      if (!x && !z) continue; // central plaza
      const h = k.R(10, 30), w = 24;
      k.flat(x, z, 34, 34, k.M.concrete, .045);
      k.solid(x, 0, z, w, h, w, m.towers[(k.rnd() * 3) | 0], 16);
      const neon = m.neon[(k.rnd() * 3) | 0];
      for (const s of [-1, 1]) { k.solid(x, 4.2, z + s * (w / 2 + .08), w, .28, .12, neon, 4, false); k.solid(x + s * (w / 2 + .08), 4.2, z, .12, .28, w, neon, 4, false); }
    }
    for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) { k.solid(i * 24, 0, s * 134, 20, k.R(24, 52), 14, m.towers[Math.abs(i) % 3], 16, false); k.solid(s * 134, 0, i * 24, 14, k.R(24, 52), 20, m.towers[(Math.abs(i) + 1) % 3], 16, false); }
    for (const x of streets) for (const z of [-100, -50, 0, 50, 100]) {
      const px = x + 7.5; k.solid(px, 0, z, .3, 7, .3, k.M.dark, 2); k.mesh(new THREE.BoxGeometry(.8, .16, .4), k.M.lamp, px - .5, 7, z, k.scene, false); lamps.push([px - .7, 6.8, z]);
    }
    // plaza with a monument and four stunt ramps
    k.solid(0, 0, 0, 5, 1.2, 5, k.M.hazard, 2); k.solid(0, 1.2, 0, 1.4, 12, 1.4, m.neon[0], 4, false);
    k.ramp(-13, 0, 8, 12, 3, '+x', k.M.plate); k.ramp(13, 0, 8, 12, 3, '-x', k.M.plate);
    k.ramp(75, -10, 10, 18, 4, '+z', k.M.plate); k.ramp(-75, 12, 10, 18, 4, '-z', k.M.plate); k.ramp(12, 75, 9, 14, 3, '+x', k.M.plate); k.ramp(-12, -75, 9, 14, 3, '-x', k.M.plate);
    for (const [x, z, a, t] of [[-20, 34, .1, 1], [30, -34, 1.6, 3], [80, 34, 3.1, 0], [-70, -34, 0, 4]]) k.wreck(x, z, a, t);
    for (const [x, z] of [[-30, -90], [66, 92], [-92, 20]]) cluster(k, x, z, k.M.crate);
    return { pickups: [[0, 0, 14], [0, 0, -14], [25, 0, 25], [-25, 0, -25], [75, 0, -75], [-75, 0, 75], [25, 0, -60], [-25, 0, 60], [100, 0, 0], [-100, 0, 0]], lamps, vents: [[-25, 8], [25, -8], [75, 46], [-75, -46]] };
  }

  function frost(k) {
    const m = mats();
    ground(k, m.snow); walls(k, k.M.plate, 6, 6);
    const pine = (x, z, s, solidTrunk) => {
      k.mesh(new THREE.CylinderGeometry(.35 * s, .5 * s, 2 * s, 7), m.bark, x, s, z, k.scene);
      for (let i = 0; i < 3; i++) { k.mesh(new THREE.ConeGeometry((2.6 - i * .6) * s, 2.6 * s, 9), m.pine, x, (2.6 + i * 1.5) * s, z, k.scene); k.mesh(new THREE.ConeGeometry((1.5 - i * .35) * s, .9 * s, 9), m.snow, x, (3.5 + i * 1.5) * s, z, k.scene, false); }
      if (solidTrunk) k.colliders.push({ x0: x - .55 * s, x1: x + .55 * s, z0: z - .55 * s, z1: z + .55 * s, y0: 0, y1: 4 * s });
    };
    for (let i = -10; i <= 10; i++) for (const s of [-1, 1]) { pine(i * 13 + k.R(-3, 3), s * (128 + k.R(0, 12)), k.R(1.4, 2.6)); pine(s * (128 + k.R(0, 12)), i * 13 + k.R(-3, 3), k.R(1.4, 2.6)); }
    for (let i = 0; i < 40; i++) { const x = k.R(-108, 108), z = k.R(-108, 108); if (Math.abs(x) > 26 && !k.blocked(x, z, 8) && !SPAWNS.some(s => Math.hypot(x - s[0], z - s[1]) < 14)) pine(x, z, k.R(1, 1.6), true); }
    for (const [x, z, w, d] of [[0, 4, 26, 34], [-62, -36, 30, 20], [58, 40, 22, 30]]) k.flat(x, z, w, d, m.ice, .03);
    for (const [x, z] of [[-60, 52], [62, -48]]) { // open hangars
      for (const s of [-1, 1]) k.solid(x + s * 13, 0, z, 1.4, 8, 24, k.M.container[1], 9);
      k.solid(x, 8, z, 28, .8, 25, k.M.plate, 8, false);
    }
    for (const [x, z, rot] of [[-34, -70, 0], [-34, -86, 0], [36, 72, 0], [30, -8, 1], [-30, 26, 1], [80, 4, 0], [-84, -10, 0]]) k.solid(x, 0, z, rot ? 2.8 : 12, 3, rot ? 12 : 2.8, k.M.container[(k.rnd() * 5) | 0], 9);
    for (const [x, z, d, w, l, h] of [[-18, -40, '+z', 9, 14, 3], [18, 40, '-z', 9, 14, 3], [44, -14, '+x', 10, 18, 4], [-48, 8, '-x', 10, 18, 4], [20, -84, '+x', 8, 12, 2.6], [-80, -74, '+z', 12, 22, 5]]) k.ramp(x, z, w, l, h, d, m.snow);
    for (const [x, z] of [[14, -54], [-16, 64], [84, -86]]) cluster(k, x, z, k.M.crate);
    return { pickups: [[0, 0, 0], [-60, 0, 52], [62, 0, -48], [0, 0, 60], [0, 0, -62], [100, 0, 0], [-100, 0, 0], [52, 0, 96], [-52, 0, -100], [30, 0, 22]], fires: [[-52, 40], [52, -36], [12, 88]] };
  }

  function parkour(k) {
    const m = mats();
    ground(k, m.park); walls(k, k.M.concrete, 4, 4);
    for (let i = -5; i <= 5; i++) for (const s of [-1, 1]) { k.solid(i * 24, 0, s * 134, 16, 14 + Math.abs(i * 3), 12, m.towers[Math.abs(i) % 3], 16, false); k.solid(s * 134, 0, i * 24, 12, 14 + Math.abs(i * 2), 16, m.towers[(Math.abs(i) + 1) % 3], 16, false); }
    // raised platform with its top at `top`, on four legs
    const deck = (x, z, w, d, top, c) => {
      k.solid(x, top - .8, z, w, .8, d, m.pad[c], 6);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.solid(x + sx * (w / 2 - .6), 0, z + sz * (d / 2 - .6), .7, top - .8, .7, k.M.dark, 3);
      for (const s of [-1, 1]) k.solid(x, top - .3, z + s * (d / 2 + .06), w, .22, .12, m.neon[c % 3], 3, false);
    };
    const stars = [];
    const star = (x, y, z) => stars.push([x, y, z]);
    // high route: two climbs, a bridge, two gap jumps and a long way down
    k.ramp(40, -70, 14, 30, 6, '+z', m.pad[0]); deck(40, -40, 14, 30, 6, 0); star(40, 6, -40);
    k.ramp(40, -10, 14, 30, 6, '+z', m.pad[1], 6); deck(40, 15, 14, 20, 12, 1); star(40, 12, 15);
    deck(14, 15, 38, 9, 12, 2); star(14, 12, 15);
    deck(-12, 15, 14, 18, 12, 1);
    deck(-37, 15, 20, 14, 10.2, 3); star(-37, 10.2, 15);       // 8 m gap
    deck(-66, 15, 18, 14, 8.4, 0); star(-66, 8.4, 15);         // 10 m gap
    k.ramp(-66, 42, 12, 40, 8.4, '-z', m.pad[0]);
    // summit
    k.ramp(40, 40, 12, 30, 6, '+z', m.pad[2], 12); deck(40, 65, 18, 20, 18, 2); star(40, 18, 65);
    // ground level stunts
    k.ramp(0, -55, 12, 14, 4, '+z', m.pad[3]); star(0, 6, -40);             // grab it mid air
    k.ramp(-62, -40, 12, 16, 4.5, '+x', m.pad[1]); k.ramp(-24, -40, 12, 16, 4.5, '-x', m.pad[1]);
    for (let i = 0; i < 3; i++) k.solid(-47 + i * 4, 0, -40, 3, 2.6, 11, k.M.container[i], 9);
    star(-43, 7, -40);
    for (let i = 0; i < 7; i++) k.solid(-85 + (i % 2) * 14, 0, -88 + i * 9 - 4, 2, 5, 2, m.neon[i % 3], 4);   // slalom
    star(-78, 0, -60);
    for (const [x, z, d, h] of [[70, 0, '+z', 3], [78, 28, '-z', 3], [-20, 66, '+x', 4], [14, 66, '-x', 4], [-70, 90, '+x', 3], [80, -80, '-x', 5]]) k.ramp(x, z, 10, 14, h, d, m.pad[(Math.abs(x) % 4) | 0]);
    k.ramp(76, 70, 18, 12, 2, '+z', m.pad[3]); k.ramp(76, 82, 18, 12, 2, '-z', m.pad[3]);             // hump
    star(-3, 6.5, 66); star(76, 2, 76); star(-12, 0, 15);                   // last one hides under the bridge deck
    return { pickups: [], stars, peaceful: true, spawns: [[0, -100, 0], [8, -100, 0], [-8, -100, 0], [16, -100, 0], [-16, -100, 0], [24, -100, 0]] };
  }

  const theme = o => Object.assign({ fog: 0x8d7265, density: .0048, sun: 0xffc48a, sunI: 2.7, hemi: 0x9db6e8, hemiGround: 0x54402e, hemiI: .42, exposure: .95, sky: [1, 1, 1], wet: 0, dust: 0xffcf9a, snow: false }, o);
  return {
    SPAWNS, mats,
    list: {
      foundry: { name: 'Industrial Zone', note: 'Containers, warehouse, wet concrete', theme: theme({ wet: 1 }) },
      desert: { name: 'Dust Canyon', note: 'Rock arches and big dune jumps', build: desert, theme: theme({ fog: 0xc99b70, density: .004, sun: 0xffe0b0, sunI: 2.9, hemiGround: 0x9a6a3c, hemiI: .5, exposure: .88, sky: [1.25, 1.08, .92], dust: 0xffd9a0 }) },
      city: { name: 'Downtown Night', note: 'Neon streets and tight corners', build: city, theme: theme({ fog: 0x252a45, density: .006, sun: 0x8fa8ff, sunI: 1.1, hemi: 0x6a7cc8, hemiGround: 0x2a2030, hemiI: .55, exposure: 1.1, sky: [.28, .33, .62], wet: 1, dust: 0x9fc4ff }) },
      frost: { name: 'Frostbite Base', note: 'Snow, ice and pine forest', build: frost, theme: theme({ fog: 0xb6c8dc, density: .0062, sun: 0xfff2e0, sunI: 1.9, hemi: 0xbcd4ff, hemiGround: 0x8796ab, hemiI: .55, exposure: .82, sky: [.8, 1, 1.35], dust: 0xffffff, snow: true }) },
      parkour: { name: 'Sky Park (parkour)', note: 'No weapons. Jumps, decks and 12 stars', build: parkour, theme: theme({ fog: 0xa9bfe0, density: .0028, sun: 0xfff0d8, sunI: 2.4, hemiGround: 0x6a6a80, hemiI: .6, exposure: .92, sky: [.95, 1.12, 1.4], dust: 0xffffff }) }
    }
  };
})();
