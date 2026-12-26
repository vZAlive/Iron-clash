/* fx.js: pooled particles, sparks, explosions, flashes, scorch marks and tyre skid marks. */
'use strict';
class Points {
  constructor(scene, max, additive) {
    const T = THREE; this.max = max; this.next = 0;
    this.p = Array.from({ length: max }, () => ({ t: 0, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, r: 1, g: 1, b: 1, a: 1, grav: 0, drag: 0 }));
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    const g = this.geo = new T.BufferGeometry(), attr = (n, a, k) => g.setAttribute(n, new T.BufferAttribute(a, k).setUsage(T.DynamicDrawUsage));
    attr('position', this.pos, 3); attr('tint', this.col, 4); attr('psize', this.size, 1);
    this.mat = new T.ShaderMaterial({
      uniforms: { map: { value: A.softDot() }, scale: { value: 500 }, lin: { value: 1 } },
      vertexShader: 'attribute vec4 tint;attribute float psize;uniform float scale;varying vec4 c;void main(){c=tint;vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=min(psize*scale/max(.1,-m.z),480.);gl_Position=projectionMatrix*m;}',
      fragmentShader: 'uniform sampler2D map;uniform float lin;varying vec4 c;void main(){float a=texture2D(map,gl_PointCoord).a*c.a;if(a<.01)discard;gl_FragColor=vec4(pow(c.rgb,vec3(lin)),a);}',
      transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending
    });
    const m = new T.Points(g, this.mat); m.frustumCulled = false; m.renderOrder = additive ? 3 : 2; scene.add(m);
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, color, a, grav = 0, drag = 1) {
    const p = this.p[this.next]; this.next = (this.next + 1) % this.max;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.t = p.life = life; p.s0 = s0; p.s1 = s1;
    p.r = (color >> 16 & 255) / 255; p.g = (color >> 8 & 255) / 255; p.b = (color & 255) / 255; p.a = a; p.grav = grav; p.drag = drag;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i];
      if (p.t <= 0) { this.size[i] = 0; this.col[i * 4 + 3] = 0; continue; }
      p.t -= dt; const k = 1 - Math.max(0, p.t) / p.life, d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.grav * dt; p.x += p.vx * dt; p.y = Math.max(.05, p.y + p.vy * dt); p.z += p.vz * dt;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.size[i] = p.s0 + (p.s1 - p.s0) * k;
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.g; this.col[i * 4 + 2] = p.b; this.col[i * 4 + 3] = p.a * (1 - k) * Math.min(1, k * 12 + .3);
    }
    for (const n in this.geo.attributes) this.geo.attributes[n].needsUpdate = true;
  }
}

class FX {
  constructor(scene, quality) {
    const T = THREE; this.scene = scene; this.q = [0.4, 0.75, 1][quality];
    this.smoke = new Points(scene, [220, 500, 900][quality], false);
    this.fire = new Points(scene, [220, 450, 800][quality], true);
    // spark streaks
    this.nS = [80, 180, 300][quality]; this.iS = 0;
    this.sparksD = Array.from({ length: this.nS }, () => ({ t: 0, p: new T.Vector3(), v: new T.Vector3() }));
    this.sPos = new Float32Array(this.nS * 6);
    const sg = this.sGeo = new T.BufferGeometry(); sg.setAttribute('position', new T.BufferAttribute(this.sPos, 3).setUsage(T.DynamicDrawUsage));
    const lines = new T.LineSegments(sg, new T.LineBasicMaterial({ color: 0xffc45a, transparent: true, blending: T.AdditiveBlending, depthWrite: false })); lines.frustumCulled = false; scene.add(lines);
    // fixed light pool (adding lights at runtime would recompile shaders)
    this.lights = Array.from({ length: quality ? 3 : 1 }, () => { const l = new T.PointLight(0xff9030, 0, 30, 2); scene.add(l); return { l, t: 0, d: 1, i: 0 }; }); this.iL = 0;
    const ringG = new T.RingGeometry(.7, 1, 40); ringG.rotateX(-Math.PI / 2);
    this.rings = Array.from({ length: 6 }, () => { const m = new T.Mesh(ringG, new T.MeshBasicMaterial({ color: 0xffb060, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); m.visible = false; scene.add(m); return { m, t: 0, r: 1 }; }); this.iR = 0;
    const scG = new T.PlaneGeometry(1, 1); scG.rotateX(-Math.PI / 2);
    const scM = new T.MeshBasicMaterial({ map: A.softDot(), color: 0x050403, transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    this.scorches = Array.from({ length: 24 }, () => { const m = new T.Mesh(scG, scM); m.visible = false; scene.add(m); return m; }); this.iC = 0;
    const debG = new T.TetrahedronGeometry(.3), debM = new T.MeshStandardMaterial({ color: 0x222222, metalness: .7, roughness: .5 });
    this.debris = Array.from({ length: 40 }, () => { const m = new T.Mesh(debG, debM); m.visible = false; scene.add(m); return { m, v: new T.Vector3(), t: 0 }; }); this.iD = 0;
    // skid marks: ring buffer of quads
    this.nK = [300, 700, 1200][quality]; this.iK = 0;
    this.kPos = new Float32Array(this.nK * 12);
    const kg = this.kGeo = new T.BufferGeometry(); kg.setAttribute('position', new T.BufferAttribute(this.kPos, 3).setUsage(T.DynamicDrawUsage));
    const idx = []; for (let i = 0; i < this.nK; i++) { const b = i * 4; idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); } kg.setIndex(idx);
    const skid = new T.Mesh(kg, new T.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: .62, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 })); skid.frustumCulled = false; scene.add(skid);
  }
  skid(a, b, width = .36) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l < .05 || l > 4) return;
    const nx = -dz / l * width / 2, nz = dx / l * width / 2, o = this.iK * 12, k = this.kPos;
    k[o] = a.x + nx; k[o + 1] = a.y; k[o + 2] = a.z + nz; k[o + 3] = a.x - nx; k[o + 4] = a.y; k[o + 5] = a.z - nz;
    k[o + 6] = b.x + nx; k[o + 7] = b.y; k[o + 8] = b.z + nz; k[o + 9] = b.x - nx; k[o + 10] = b.y; k[o + 11] = b.z - nz;
    this.iK = (this.iK + 1) % this.nK; this.kGeo.attributes.position.needsUpdate = true;
  }
  clearMarks() { this.kPos.fill(0); this.kGeo.attributes.position.needsUpdate = true; this.scorches.forEach(s => s.visible = false); }
  flash(x, y, z, color, intensity, dur) {
    const s = this.lights[this.iL++ % this.lights.length]; s.l.position.set(x, y, z); s.l.color.set(color); s.i = intensity; s.t = s.d = dur;
  }
  sparks(x, y, z, n, power = 14) {
    for (let i = 0; i < n * this.q; i++) {
      const s = this.sparksD[this.iS++ % this.nS]; s.p.set(x, y, z);
      s.v.set((Math.random() - .5) * power, Math.random() * power * .7, (Math.random() - .5) * power); s.t = .2 + Math.random() * .4;
    }
    this.fire.emit(x, y, z, 0, 0, 0, .1, 2.2, .4, 0xffd27a, 1);
  }
  muzzle(p, d, color) {
    for (let i = 0; i < 4; i++) { const k = i * .28; this.fire.emit(p.x + d.x * k, p.y + d.y * k, p.z + d.z * k, d.x * 5, 1, d.z * 5, .07, 1.2 - i * .2, .2, color, 1); }
    if (Math.random() < .5) this.smoke.emit(p.x, p.y, p.z, d.x * 3, 1, d.z * 3, .7, .4, 1.8, 0x88837c, .3);
    this.flash(p.x, p.y, p.z, color, 1.6, .07);
  }
  explode(x, y, z, s = 1) {
    const r = () => Math.random() - .5, n = Math.round(34 * this.q * s);
    this.fire.emit(x, y + 1, z, 0, 0, 0, .18, 8 * s, 14 * s, 0xfff0c0, 1);
    for (let i = 0; i < n; i++) this.fire.emit(x + r() * 2, y + .5 + Math.random() * 1.5, z + r() * 2, r() * 18 * s, Math.random() * 12 * s, r() * 18 * s, .3 + Math.random() * .5, 2.6 * s, 4.5 * s, [0xffdf80, 0xff8a20, 0xd93a08][i % 3], .95, -2, 4);
    // thick lingering pollution cloud
    for (let i = 0; i < n * 1.2; i++) this.smoke.emit(x + r() * 3 * s, y + Math.random() * 2, z + r() * 3 * s, r() * 9, 1 + Math.random() * 5, r() * 9, 1.8 + Math.random() * 2.6, 2 * s, 8 * s, [0x1c1a19, 0x3a3531, 0x57504a][i % 3], .7, -.5, 1.6);
    this.sparks(x, y + 1, z, 46 * s, 30);
    for (let i = 0; i < 10 * this.q; i++) { const d = this.debris[this.iD++ % this.debris.length]; d.m.position.set(x, y + 1, z); d.v.set(r() * 22, 6 + Math.random() * 12, r() * 22); d.t = 2; d.m.visible = true; }
    const g = this.rings[this.iR++ % this.rings.length]; g.m.position.set(x, y + .3, z); g.t = .45; g.r = 11 * s; g.m.visible = true;
    if (y < 1.5) { const c = this.scorches[this.iC++ % this.scorches.length]; c.position.set(x, .06 + Math.random() * .02, z); c.scale.set(8 * s, 1, 8 * s); c.visible = true; }
    this.flash(x, y + 2, z, 0xff8b28, 6 * s, .5);
  }
  update(dt, camera, viewH) {
    const scale = viewH / (2 * Math.tan(camera.fov * Math.PI / 360));
    this.smoke.mat.uniforms.scale.value = this.fire.mat.uniforms.scale.value = scale;
    this.smoke.update(dt); this.fire.update(dt);
    for (let i = 0; i < this.nS; i++) {
      const s = this.sparksD[i], o = i * 6;
      if (s.t <= 0) { this.sPos.fill(0, o, o + 6); continue; }
      s.t -= dt; s.v.y -= 30 * dt; s.p.addScaledVector(s.v, dt); if (s.p.y < .05) { s.p.y = .05; s.v.y *= -.45; }
      this.sPos.set([s.p.x, s.p.y, s.p.z, s.p.x - s.v.x * .045, s.p.y - s.v.y * .045, s.p.z - s.v.z * .045], o);
    }
    this.sGeo.attributes.position.needsUpdate = true;
    for (const s of this.lights) { s.t = Math.max(0, s.t - dt); s.l.intensity = s.i * (s.t / s.d); }
    for (const g of this.rings) if (g.m.visible) { g.t -= dt; const k = 1 - g.t / .45; g.m.scale.setScalar(.5 + k * g.r); g.m.material.opacity = Math.max(0, 1 - k); if (g.t <= 0) g.m.visible = false; }
    for (const d of this.debris) if (d.m.visible) {
      d.t -= dt; d.v.y -= 26 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += dt * 9; d.m.rotation.z += dt * 7;
      if (d.m.position.y < .15) { d.m.position.y = .15; d.v.multiplyScalar(.5); d.v.y = Math.abs(d.v.y); }
      else if (Math.random() < .25) this.smoke.emit(d.m.position.x, d.m.position.y, d.m.position.z, 0, .5, 0, .8, .5, 1.6, 0x2a2624, .5);
      if (d.t <= 0) d.m.visible = false;
    }
  }
}
