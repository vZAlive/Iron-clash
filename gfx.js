/* gfx.js: sky, HDR post-processing (ambient occlusion, wet-ground screen-space reflections, bloom,
 * light shafts, FXAA) and world atmosphere. Rasterised techniques only: this is not ray tracing. */
'use strict';
const GFX = (() => {
  const T = THREE, V3 = T.Vector3;
  const SUN = new V3(48, 36, -38).normalize();

  // Puddle pattern, shared by the ground materials and the reflection pass so they line up.
  const WET = `
float wHash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float wNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wHash(i),wHash(i+vec2(1,0)),f.x),mix(wHash(i+vec2(0,1)),wHash(i+vec2(1,1)),f.x),f.y);}
float wetAt(vec2 w){return smoothstep(.56,.70,wNoise(w*.07)*.68+wNoise(w*.23)*.32);}`;

  function wetten(material) {
    material.onBeforeCompile = s => {
      s.vertexShader = 'varying vec2 vWetPos;\n' + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWetPos=(modelMatrix*vec4(transformed,1.)).xz;');
      s.fragmentShader = 'varying vec2 vWetPos;\n' + WET + '\n' + s.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float wet=wetAt(vWetPos);
float macro=wNoise(vWetPos*.035+11.)*.6+wNoise(vWetPos*.4)*.4;
diffuseColor.rgb*=(.72+.56*macro)*(1.-wet*.5);
roughnessFactor=mix(roughnessFactor,.05,wet);`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(mix(normal,geometryNormal,wet*.94));');
    };
    material.needsUpdate = true;
  }

  /* ---------- procedural sky (also the source of all environment reflections) ---------- */
  function sky(sunPower = 14) {
    const mat = new T.ShaderMaterial({
      uniforms: { sunDir: { value: SUN }, sunPower: { value: sunPower } },
      vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 d;uniform vec3 sunDir;uniform float sunPower;${WET}
float fbm(vec2 p){float a=.5,v=0.;for(int i=0;i<5;i++){v+=a*wNoise(p);p*=2.03;a*=.5;}return v;}
void main(){
  vec3 r=normalize(d);float h=max(r.y,0.),s=max(dot(r,sunDir),0.);
  vec3 col=mix(vec3(.62,.40,.27),vec3(.20,.27,.42),smoothstep(0.,.22,h));
  col=mix(col,vec3(.045,.085,.19),smoothstep(.18,.8,h));
  col+=vec3(1.,.50,.18)*(pow(s,6.)*.45+pow(s,60.)*.8);
  vec2 uv=r.xz/(r.y+.16);
  float c=smoothstep(.48,.82,fbm(uv*1.15+3.))*smoothstep(.015,.2,r.y);
  float lit=clamp(fbm(uv*1.15+3.+sunDir.xz*.18)-fbm(uv*1.15+3.)+.5,0.,1.);
  vec3 cloud=mix(vec3(.95,.55,.34),vec3(.14,.13,.19),lit)+vec3(1.,.55,.2)*pow(s,8.)*.7;
  col=mix(col,cloud,c*.85);
  col+=vec3(1.,.78,.46)*smoothstep(.9994,.99975,s)*sunPower*(1.-c*.7);
  if(r.y<0.) col=mix(vec3(.30,.21,.16),vec3(.05,.045,.045),min(1.,-r.y*5.));
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`,
      side: T.BackSide, depthWrite: false
    });
    const m = new T.Mesh(new T.SphereGeometry(430, 32, 20), mat); m.renderOrder = -1; return m;
  }

  /* ---------- post-processing ---------- */
  const VERT = 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
  const pass = (frag, uniforms, defines) => new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'precision highp float;varying vec2 vUv;\n' + frag, uniforms, defines: defines || {}, depthTest: false, depthWrite: false, toneMapped: false });
  const u = v => ({ value: v });
  const VIEWPOS = 'uniform sampler2D tDepth;uniform mat4 invProj;vec3 viewPos(vec2 uv){vec4 p=invProj*vec4(uv*2.-1.,texture2D(tDepth,uv).x*2.-1.,1.);return p.xyz/p.w;}';

  const AO_FRAG = VIEWPOS + `uniform vec2 texel;uniform float projY;
void main(){
  if(texture2D(tDepth,vUv).x>.99999){gl_FragColor=vec4(1.);return;}
  vec3 P=viewPos(vUv);
  vec3 l=viewPos(vUv-vec2(texel.x,0)),r=viewPos(vUv+vec2(texel.x,0)),dn=viewPos(vUv-vec2(0,texel.y)),up=viewPos(vUv+vec2(0,texel.y));
  vec3 dx=abs(r.z-P.z)<abs(P.z-l.z)?r-P:P-l, dy=abs(up.z-P.z)<abs(P.z-dn.z)?up-P:P-dn;
  vec3 n=normalize(cross(dx,dy));
  float radius=1.5, rs=min(radius*projY*.5/-P.z,.12), ang=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2831, occ=0.;
  float aspect=texel.y/texel.x;
  for(int i=0;i<SAMPLES;i++){
    float k=(float(i)+.5)/float(SAMPLES), a=ang+float(i)*2.39996;
    vec3 v=viewPos(vUv+vec2(cos(a)/aspect,sin(a))*rs*sqrt(k))-P;
    float d2=dot(v,v);
    occ+=max(0.,dot(n,v)-.04-.002*-P.z)/(d2+.15)*max(0.,1.-d2/(radius*radius*4.));
  }
  gl_FragColor=vec4(vec3(clamp(1.-occ*2.2/float(SAMPLES),0.,1.)),1.);
}`;

  const BLUR_FRAG = VIEWPOS + `uniform sampler2D tMap;uniform vec2 dir;
void main(){
  float z=viewPos(vUv).z,sum=0.,w=0.;
  for(int i=-4;i<=4;i++){
    vec2 uv=vUv+dir*float(i);
    float k=exp(-float(i*i)/10.)*max(0.,1.-abs(viewPos(uv).z-z)*1.4);
    sum+=texture2D(tMap,uv).r*k;w+=k;
  }
  gl_FragColor=vec4(vec3(w>0.?sum/w:texture2D(tMap,vUv).r),1.);
}`;

  const BRIGHT_FRAG = `uniform sampler2D tMap;uniform vec2 texel;uniform float threshold;
void main(){
  vec3 c=vec3(0.);
  for(int i=0;i<4;i++){vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.)*texel;c+=min(texture2D(tMap,vUv+o).rgb,vec3(24.));}
  c*=.25;
  float l=max(c.r,max(c.g,c.b)),soft=clamp(l-threshold+.5,0.,1.);
  c*=max(l-threshold,soft*soft*.25)/max(l,1e-4);
  gl_FragColor=vec4(c,1.);
}`;
  const DOWN_FRAG = `uniform sampler2D tMap;uniform vec2 texel;
void main(){
  vec3 c=texture2D(tMap,vUv).rgb*.5;
  for(int i=0;i<4;i++){vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.)*texel;c+=texture2D(tMap,vUv+o).rgb*.125;}
  gl_FragColor=vec4(c,1.);
}`;
  const UP_FRAG = `uniform sampler2D tMap,tPrev;uniform vec2 texel;
void main(){
  vec3 c=vec3(0.);
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++) c+=texture2D(tPrev,vUv+vec2(x,y)*texel).rgb*(x==0?2.:1.)*(y==0?2.:1.);
  gl_FragColor=vec4(texture2D(tMap,vUv).rgb+c/16.,1.);
}`;

  const RAYS_FRAG = `uniform sampler2D tMap,tDepth;uniform vec2 sun;
void main(){
  vec2 uv=vUv,step=(sun-vUv)/32.;vec3 c=vec3(0.);float decay=1.;
  uv+=step*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  for(int i=0;i<32;i++){
    if(texture2D(tDepth,uv).x>.99999) c+=min(texture2D(tMap,uv).rgb,vec3(4.))*decay;
    uv+=step;decay*=.94;
  }
  gl_FragColor=vec4(c/18.,1.);
}`;

  const COMPOSE_FRAG = VIEWPOS + WET + `
uniform sampler2D tScene,tAO,tBloom,tRays;
uniform mat4 proj,camWorld;uniform vec3 sunDir,upView;
uniform float aoK,bloomK,raysK,ssrK,mode,exposure,time;
vec3 aces(vec3 v){v*=exposure/.6;
  v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.);}
void main(){
  vec3 col=texture2D(tScene,vUv).rgb;
  float depth=texture2D(tDepth,vUv).x;
  vec3 P=viewPos(vUv);
  vec3 world=(camWorld*vec4(P,1.)).xyz;
  vec3 dir=normalize(world-camWorld[3].xyz);
  float dist=length(P);
  if(depth<.99999){
    #ifdef AO
      col*=mix(1.,texture2D(tAO,vUv).r,aoK*exp(-dist*.006));
    #endif
    #ifdef SSR
      bool floorPx = mode<.5 ? abs(world.y)<.09 : (world.y>-.05&&world.y<.40);
      float wet = floorPx ? (mode<.5 ? wetAt(world.xz) : .55) : 0.;
      if(wet>.02 && dir.y<-.005){
        vec3 R=reflect(normalize(P),upView);
        vec3 pos=P+upView*.04;float stepLen=.35;vec3 prev=pos;bool found=false;vec2 huv=vec2(0.);
        for(int i=0;i<STEPS;i++){
          prev=pos;pos+=R*stepLen;stepLen*=1.13;
          vec4 q=proj*vec4(pos,1.);if(q.w<=0.)break;
          vec2 uv=q.xy/q.w*.5+.5;if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)break;
          float sz=viewPos(uv).z;
          if(pos.z<sz && sz-pos.z<stepLen*1.6+.5 && texture2D(tDepth,uv).x<.99999){
            vec3 a=prev,b=pos;
            for(int j=0;j<5;j++){vec3 m=(a+b)*.5;vec4 mq=proj*vec4(m,1.);vec2 muv=mq.xy/mq.w*.5+.5;if(m.z<viewPos(muv).z)b=m;else a=m;huv=muv;}
            found=true;break;
          }
        }
        float fres=.10+.90*pow(1.-clamp(-dir.y,0.,1.),3.);
        if(found){
          vec2 e=smoothstep(vec2(0.),vec2(.08),huv)*(1.-smoothstep(vec2(.92),vec2(1.),huv));
          col=mix(col,min(texture2D(tScene,huv).rgb,vec3(8.)),clamp(wet*fres*ssrK*e.x*e.y,0.,.9));
        }
      }
    #endif
  }
  if(mode<.5){ // warm in-scattering towards the low sun
    float s=pow(max(dot(dir,sunDir),0.),7.);
    col+=vec3(.34,.17,.07)*s*(depth<.99999?1.-exp(-dist*.008):.2);
  }
  #ifdef BLOOM
    col+=texture2D(tBloom,vUv).rgb*bloomK;
  #endif
  #ifdef RAYS
    col+=texture2D(tRays,vUv).rgb*raysK*vec3(1.,.72,.45);
  #endif
  col=aces(col);
  float lum=dot(col,vec3(.2126,.7152,.0722));
  col=mix(vec3(lum),col,1.07);
  col=mix(col*vec3(.96,.99,1.05),col*vec3(1.04,1.,.95),smoothstep(.05,.7,lum)); // cool shadows, warm highlights
  vec2 v=vUv-.5;col*=1.-dot(v,v)*.34;
  col=mix(col*12.92,1.055*pow(max(col,0.),vec3(1./2.4))-.055,step(.0031308,col));
  col+=(fract(sin(dot(gl_FragCoord.xy+time,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

  const FXAA_FRAG = `uniform sampler2D tMap;uniform vec2 texel;
float lm(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  vec3 M=texture2D(tMap,vUv).rgb;
  float a=lm(texture2D(tMap,vUv+texel*vec2(-1,-1)).rgb),b=lm(texture2D(tMap,vUv+texel*vec2(1,-1)).rgb),
        c=lm(texture2D(tMap,vUv+texel*vec2(-1,1)).rgb),d=lm(texture2D(tMap,vUv+texel*vec2(1,1)).rgb),m=lm(M);
  float lo=min(m,min(min(a,b),min(c,d))),hi=max(m,max(max(a,b),max(c,d)));
  if(hi-lo<max(.03,hi*.12)){gl_FragColor=vec4(M,1.);return;}
  vec2 dir=vec2(-((a+b)-(c+d)),(a+c)-(b+d));
  dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+max((a+b+c+d)*.03125,.0078)),-8.,8.)*texel;
  vec3 A=.5*(texture2D(tMap,vUv-dir/6.).rgb+texture2D(tMap,vUv+dir/6.).rgb);
  vec3 B=A*.5+.25*(texture2D(tMap,vUv-dir*.5).rgb+texture2D(tMap,vUv+dir*.5).rgb);
  float l=lm(B);
  gl_FragColor=vec4((l<lo||l>hi)?A:B,1.);
}`;

  class Pipeline {
    constructor(renderer) {
      this.r = renderer; this.level = 0; this.w = this.h = 0; this.targets = [];
      const ext = renderer.extensions;
      this.supported = renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      this.quad = new T.Mesh(g); this.quad.frustumCulled = false; this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.sunV = new V3();
    }
    get active() { return this.supported && this.level > 0; }
    _rt(w, h, hdr) {
      const t = new T.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { minFilter: T.LinearFilter, magFilter: T.LinearFilter, type: hdr ? T.HalfFloatType : T.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
      this.targets.push(t); return t;
    }
    dispose() {
      this.targets.forEach(t => { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }); this.targets = [];
      for (const k of ['mAO', 'mBlur', 'mBright', 'mDown', 'mUp', 'mRays', 'mComp', 'mFxaa']) if (this[k]) this[k].dispose();
    }
    setup(level, w, h) {
      level = this.supported ? level : 0;
      if (level === this.level && w === this.w && h === this.h) return;
      this.dispose(); this.level = level; this.w = w; this.h = h;
      if (!level) return;
      const ao = level >= 2, ssr = level >= 2, rays = level >= 2;
      this.hdr = this._rt(w, h, true); this.hdr.depthBuffer = true;
      this.hdr.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType);
      this.ldr = this._rt(w, h, false);
      this.aoA = ao ? this._rt(w / 2, h / 2) : null; this.aoB = ao ? this._rt(w / 2, h / 2) : null;
      this.rays = rays ? this._rt(w / 4, h / 4, true) : null;
      const mips = level >= 2 ? 6 : 4;
      this.down = []; this.up = [];
      for (let i = 0; i < mips; i++) { this.down.push(this._rt(w >> (i + 1), h >> (i + 1), true)); if (i < mips - 1) this.up.push(this._rt(w >> (i + 1), h >> (i + 1), true)); }
      const depth = this.hdr.depthTexture, inv = u(new T.Matrix4());
      this.inv = inv;
      this.mAO = pass(AO_FRAG, { tDepth: u(depth), invProj: inv, texel: u(new T.Vector2(2 / w, 2 / h)), projY: u(1) }, { SAMPLES: level >= 3 ? 18 : 10 });
      this.mBlur = pass(BLUR_FRAG, { tDepth: u(depth), invProj: inv, tMap: u(null), dir: u(new T.Vector2()) });
      this.mBright = pass(BRIGHT_FRAG, { tMap: u(this.hdr.texture), texel: u(new T.Vector2(1 / w, 1 / h)), threshold: u(1.3) });
      this.mDown = pass(DOWN_FRAG, { tMap: u(null), texel: u(new T.Vector2()) });
      this.mUp = pass(UP_FRAG, { tMap: u(null), tPrev: u(null), texel: u(new T.Vector2()) });
      this.mRays = pass(RAYS_FRAG, { tMap: u(this.hdr.texture), tDepth: u(depth), sun: u(new T.Vector2()) });
      const defs = { BLOOM: '' };
      if (ao) defs.AO = ''; if (ssr) { defs.SSR = ''; defs.STEPS = level >= 3 ? 40 : 24; } if (rays) defs.RAYS = '';
      this.mComp = pass(COMPOSE_FRAG, {
        tScene: u(this.hdr.texture), tDepth: u(depth), tAO: u(ao ? this.aoA.texture : null), tBloom: u(this.up[0].texture), tRays: u(rays ? this.rays.texture : null),
        invProj: inv, proj: u(new T.Matrix4()), camWorld: u(new T.Matrix4()), sunDir: u(SUN), upView: u(new V3()),
        aoK: u(.9), bloomK: u(.13), raysK: u(0), ssrK: u(1.15), mode: u(0), exposure: u(1), time: u(0)
      }, defs);
      this.mFxaa = pass(FXAA_FRAG, { tMap: u(this.ldr.texture), texel: u(new T.Vector2(1 / w, 1 / h)) });
    }
    _draw(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.quad, this.cam); }
    render(scene, camera, o) {
      const r = this.r;
      if (!this.active) { r.setRenderTarget(null); r.render(scene, camera); return; }
      r.setRenderTarget(this.hdr); r.render(scene, camera);
      camera.updateMatrixWorld();
      this.inv.value.copy(camera.projectionMatrixInverse);
      const c = this.mComp.uniforms;
      c.proj.value.copy(camera.projectionMatrix); c.camWorld.value.copy(camera.matrixWorld);
      c.upView.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      c.mode.value = o.mode; c.exposure.value = o.exposure; c.time.value = (performance.now() % 1000) / 100;
      if (this.aoA) {
        this.mAO.uniforms.projY.value = camera.projectionMatrix.elements[5];
        this._draw(this.mAO, this.aoA);
        const b = this.mBlur.uniforms;
        b.tMap.value = this.aoA.texture; b.dir.value.set(2 / this.w, 0); this._draw(this.mBlur, this.aoB);
        b.tMap.value = this.aoB.texture; b.dir.value.set(0, 2 / this.h); this._draw(this.mBlur, this.aoA);
      }
      this._draw(this.mBright, this.down[0]);
      for (let i = 1; i < this.down.length; i++) { const s = this.down[i - 1]; this.mDown.uniforms.tMap.value = s.texture; this.mDown.uniforms.texel.value.set(1 / s.width, 1 / s.height); this._draw(this.mDown, this.down[i]); }
      let prev = this.down[this.down.length - 1];
      for (let i = this.up.length - 1; i >= 0; i--) { const m = this.mUp.uniforms; m.tMap.value = this.down[i].texture; m.tPrev.value = prev.texture; m.texel.value.set(1 / prev.width, 1 / prev.height); this._draw(this.mUp, this.up[i]); prev = this.up[i]; }
      if (this.rays) {
        const s = this.sunV.copy(SUN).multiplyScalar(400).add(camera.position).project(camera);
        const facing = -(camera.matrixWorld.elements[8] * SUN.x + camera.matrixWorld.elements[9] * SUN.y + camera.matrixWorld.elements[10] * SUN.z);
        const k = o.mode === 0 ? Math.max(0, Math.min(1, facing * 1.8 - .5)) : 0;
        c.raysK.value = k * .2;
        if (k > 0) { this.mRays.uniforms.sun.value.set(s.x * .5 + .5, s.y * .5 + .5); this._draw(this.mRays, this.rays); }
      }
      this._draw(this.mComp, this.ldr);
      this._draw(this.mFxaa, null);
    }
  }

  /* ---------- world atmosphere: grounding shadows, light pools, fires, steam, dust, birds ---------- */
  function decal(tex, color, opacity, additive) {
    return new T.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  let _contact;
  const contactTex = () => _contact || (_contact = new T.CanvasTexture(A.canvas(128, 128, g => {
    g.shadowColor = '#fff'; g.shadowBlur = 22; g.shadowOffsetX = 200; g.fillStyle = '#fff'; g.fillRect(-176, 24, 80, 80);
  })));
  function contactShadow(w, l) {
    const geo = new T.PlaneGeometry(w, l); geo.rotateX(-Math.PI / 2);
    const m = new T.Mesh(geo, decal(contactTex(), 0x000000, .72)); m.position.y = .03; m.renderOrder = 1; return m;
  }

  function atmosphere(scene, world, level) {
    const flat = new T.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
    const o = new T.Object3D();
    const instanced = (mat, list) => { const m = new T.InstancedMesh(flat, mat, list.length); list.forEach(([x, y, z, w, l], i) => { o.position.set(x, y, z); o.scale.set(w, 1, l); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.frustumCulled = false; m.renderOrder = 1; scene.add(m); return m; };
    // baked-style contact shadows where walls, crates and pillars meet the ground (works on every quality level)
    instanced(decal(contactTex(), 0x000000, .55), world.colliders.filter(c => c.y0 === 0).map(c => [(c.x0 + c.x1) / 2, .028, (c.z0 + c.z1) / 2, (c.x1 - c.x0 + .9) * 1.55, (c.z1 - c.z0 + .9) * 1.55]));
    // warm pools of light under the lamps
    const lamps = [];
    for (const x of [-9, 9]) for (let z = -100; z <= 100; z += 40) lamps.push([x * .78, 7.4, z]);
    for (const [x, z] of [[-10, -6], [10, 8], [0, 0]]) lamps.push([-66 + x, 9.2, -62 + z]);
    instanced(decal(A.softDot(), 0xff9a3c, .34, true), lamps.map(([x, , z]) => [x, .07, z, 13, 13]));
    // real point lights follow the nearest lamps (fixed count so shaders never recompile mid-game)
    const lights = Array.from({ length: 6 }, () => { const l = new T.PointLight(0xffa04a, 1.5, 26, 2); scene.add(l); return l; });
    const headlight = new T.SpotLight(0xfff0d0, 1.6, 48, .52, .7, 1.4); headlight.castShadow = false; scene.add(headlight, headlight.target);

    // burning oil drums
    const M = A.materials(), drumGeo = new T.CylinderGeometry(.6, .55, 1.2, 14, 1, true);
    const fires = [[-12, -52], [15, 36], [-44, -6], [43, -20], [-20, 70], [78, 40], [-86, -34], [-58, -48]];
    const glow = fires.map(([x, z]) => {
      const d = new T.Mesh(drumGeo, M.rust); d.position.set(x, .6, z); d.castShadow = true; scene.add(d);
      world.colliders.push({ x0: x - .6, x1: x + .6, z0: z - .6, z1: z + .6, y0: 0, y1: 1.2 });
      const s = new T.Sprite(new T.SpriteMaterial({ map: A.softDot(), color: 0xff7a1e, blending: T.AdditiveBlending, depthWrite: false, opacity: .5 }));
      s.position.set(x, 1.6, z); s.scale.set(3, 3, 1); scene.add(s); return s;
    });
    instanced(decal(A.softDot(), 0xff6a18, .45, true), fires.map(([x, z]) => [x, .075, z, 8, 8]));
    const fireLights = [0, 1].map(() => { const l = new T.PointLight(0xff6a1a, 2, 18, 2); scene.add(l); return l; });
    const vents = [[-30, 44], [27, -44], [-66, -30], [58, 30], [8, 70]];
    for (const [x, z] of vents) { const v = new T.Mesh(new T.BoxGeometry(2, .12, 2), M.plate); v.position.set(x, .06, z); v.receiveShadow = true; scene.add(v); }
    // smokestacks beyond the wall
    const stacks = [[-150, -70], [-150, -40], [90, 158], [160, 50]];
    for (const [x, z] of stacks) { const s = new T.Mesh(new T.CylinderGeometry(3, 4.2, 58, 14), M.brick); s.position.set(x, 29, z); scene.add(s); }
    const beacons = [...stacks.map(([x, z]) => [x, 59, z]), [-48, 14.5, -100], [100, 14.5, -10]].map(([x, y, z]) => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: A.softDot(), color: 0xff2a18, blending: T.AdditiveBlending, depthWrite: false }));
      s.position.set(x, y, z); s.scale.set(3.4, 3.4, 1); scene.add(s); return s;
    });
    // birds circling
    const wing = new T.BufferGeometry(); wing.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, .35, 1.3, 0, -.1, 0, 0, -.3]), 3));
    const birdMat = new T.MeshBasicMaterial({ color: 0x14100e, side: T.DoubleSide });
    const birds = Array.from({ length: 14 }, (_, i) => { const g = new T.Group(), a = new T.Mesh(wing, birdMat), b = new T.Mesh(wing, birdMat); b.scale.x = -1; g.add(a, b); scene.add(g); return { g, a, b, r: 40 + (i % 5) * 7, h: 34 + (i % 4) * 4, p: i * .5 + (i > 6 ? 3 : 0) }; });
    // drifting dust motes around the camera
    const N = 260, pos = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) pos[i] = Math.random() * 40 - 20;
    const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(pos, 3));
    const dust = new T.Points(dg, new T.PointsMaterial({ map: A.softDot(), color: 0xffcf9a, size: .14, transparent: true, opacity: .5, depthWrite: false, blending: T.AdditiveBlending }));
    dust.frustumCulled = false; scene.add(dust);

    let lv = level, acc = 0;
    const near = new V3(), fwd = new V3();
    const api = {
      setLevel(v) { lv = v; const n = [0, 0, 4, 6][v]; lights.forEach((l, i) => l.visible = i < n); fireLights.forEach(l => l.visible = v >= 2); headlight.visible = v >= 2; dust.visible = v >= 1; birds.forEach(b => b.g.visible = v >= 1); },
      update(dt, t, fx, camera, car, yaw) {
        acc += dt;
        near.copy(car);
        if (lv >= 2) {
          const order = lamps.slice().sort((a, b) => (a[0] - near.x) ** 2 + (a[2] - near.z) ** 2 - ((b[0] - near.x) ** 2 + (b[2] - near.z) ** 2));
          lights.forEach((l, i) => l.visible && l.position.set(...order[i]));
          const f = fires.slice().sort((a, b) => Math.hypot(a[0] - near.x, a[1] - near.z) - Math.hypot(b[0] - near.x, b[1] - near.z));
          fireLights.forEach((l, i) => { l.position.set(f[i][0], 2.2, f[i][1]); l.intensity = 1.8 + Math.sin(t * 13 + i * 4) * .35 + Math.random() * .3; });
          fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
          headlight.position.copy(car).addScaledVector(fwd, 2.3); headlight.position.y += 1;
          headlight.target.position.copy(car).addScaledVector(fwd, 18);
        }
        if (acc > .05) {
          acc = 0;
          fires.forEach(([x, z]) => {
            if (Math.hypot(x - camera.position.x, z - camera.position.z) > 90) return;
            fx.fire.emit(x + Math.random() * .6 - .3, 1.15, z + Math.random() * .6 - .3, Math.random() - .5, 1.6 + Math.random(), Math.random() - .5, .45, 1, .15, Math.random() < .5 ? 0xff6a12 : 0xffb030, .85);
            if (Math.random() < .2) fx.smoke.emit(x, 2, z, .6, 2, .2, 2.6, .6, 3.4, 0x2b2522, .35);
            if (Math.random() < .12) fx.fire.emit(x, 1.6, z, Math.random() * 2 - 1, 3, Math.random() * 2 - 1, 1.1, .14, .05, 0xffa040, 1, -.5);
          });
          for (const [x, z] of vents) if (Math.random() < .5 && Math.hypot(x - camera.position.x, z - camera.position.z) < 80) fx.smoke.emit(x, .3, z, .5, 2.2, .3, 2.4, .7, 3.8, 0xbfb6ac, .2);
          for (const [x, z] of stacks) if (Math.random() < .3) fx.smoke.emit(x, 59, z, 5, 3, 2, 9, 6, 26, 0x4a4240, .42, 0, .1);
        }
        glow.forEach((s, i) => s.material.opacity = .42 + Math.sin(t * 11 + i) * .08);
        beacons.forEach((s, i) => s.visible = (t * .8 + i * .3) % 1 < .5);
        for (const b of birds) { const a = t * .12 + b.p; b.g.position.set(Math.cos(a) * b.r + 10, b.h + Math.sin(a * 3) * 2, Math.sin(a) * b.r - 10); b.g.rotation.y = -a; const f = Math.sin(t * 6 + b.p * 7) * .6; b.a.rotation.z = f; b.b.rotation.z = -f; }
        if (dust.visible) {
          const p = dg.attributes.position, c = camera.position, wrapAxis = (v, m) => m + ((v - m + 20) % 40 + 40) % 40 - 20;
          for (let i = 0; i < N; i++) p.setXYZ(i, wrapAxis(p.getX(i) + dt * .7, c.x), Math.abs(wrapAxis(p.getY(i) + Math.sin(t + i) * dt * .2, c.y)), wrapAxis(p.getZ(i) + dt * .3, c.z));
          p.needsUpdate = true;
        }
      }
    };
    api.setLevel(level);
    return api;
  }

  return { SUN, sky, wetten, Pipeline, atmosphere, contactShadow };
})();
