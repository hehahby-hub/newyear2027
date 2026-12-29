import * as THREE from 'three';

const TRAIL_FRAMES = 420;
const SPLASH_COUNT = 420;

interface FrameSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  binormal: THREE.Vector3;
  arcLen: number;
}

/**
 * Dual-layer symbiotic starlight humpback whale:
 * 1) Translucent deep-indigo refractive volume core (depthWrite=true) with crisp cyan Fresnel rim
 *    and flowing surface caustics — prevents flat white particle blobbing.
 * 2) 7,600 curvature-weighted premultiplied-alpha starlight particles hugging ridges, tubercles,
 *    long wing-like pectoral flippers, and broad notched tail flukes.
 * 3) 3 trailing translucent aurora silk ribbons streaming from flipper tips and fluke notch.
 * 4) 420 GPU parabolic high-gloss water droplets burst at breach moment (zero CPU loop).
 */
export class StarWhale {
  public readonly group = new THREE.Group();
  private readonly splashGroup = new THREE.Group();
  private meshObj?: THREE.Mesh;
  private pointsObj?: THREE.Points;
  private ribbonObjs: THREE.Mesh[] = [];
  private splashObj: THREE.Points;

  private readonly whaleMatUniforms: Record<string, THREE.IUniform>;
  private readonly splashUniforms: Record<string, THREE.IUniform>;
  private readonly pathSamples: FrameSample[] = [];
  private readonly totalArcLen: number;

  // Spine sampling texture (stores Parallel Transport Frames along leap curve for GPU bending)
  private readonly frameTex: THREE.DataTexture;
  private readonly frameData = new Float32Array(TRAIL_FRAMES * 4 * 4); // 4 rows: pos, tan, nor, bin
  private loaded = false;

  constructor(private readonly isMobile: boolean) {
    // 1. Build graceful diagonal-depth S-curve leap path framed right in the golden sweet spot
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, -8.5, -6.0),   // deep approach under mirror
      new THREE.Vector3(-2.8, -3.5, -11.0),  // gliding shallow shadow
      new THREE.Vector3(-1.8, 0.6, -15.2),   // dramatic breach point near lower-center
      new THREE.Vector3(-0.6, 7.6, -18.8),   // soaring steep S-curve climb revealing full flippers
      new THREE.Vector3(1.6, 11.4, -22.5),   // apex aligned with comet crossing in golden third
      new THREE.Vector3(4.6, 8.8, -28.0),    // graceful sweeping arc turn across sky
      new THREE.Vector3(6.8, 1.4, -34.5),    // diving serenely toward mirror surface
      new THREE.Vector3(8.0, -6.5, -42.0),   // gentle re-entry beneath sky mirror
      new THREE.Vector3(9.0, -12.0, -52.0),  // dissolves into deep horizon
    ]);

    // Precompute Parallel Transport Frames along curve (never flips at vertical apex!)
    const pts = curve.getPoints(TRAIL_FRAMES - 1);
    let arc = 0;
    const tangents = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      return b.clone().sub(a).normalize();
    });

    // Initial dorsal-up frame
    let prevT = tangents[0].clone();
    let prevB = new THREE.Vector3(1, 0, 0).cross(prevT).normalize();
    if (prevB.lengthSq() < 0.01) prevB.set(0, 1, 0);
    let prevN = new THREE.Vector3().crossVectors(prevT, prevB).normalize();
    if (prevN.y < 0) {
      prevN.negate();
      prevB.negate();
    }

    for (let i = 0; i < TRAIL_FRAMES; i++) {
      if (i > 0) arc += pts[i].distanceTo(pts[i - 1]);
      const t = tangents[i];
      if (i > 0) {
        const axis = new THREE.Vector3().crossVectors(prevT, t);
        const sinA = axis.length();
        const cosA = THREE.MathUtils.clamp(prevT.dot(t), -1, 1);
        if (sinA > 1e-5) {
          axis.divideScalar(sinA);
          const q = new THREE.Quaternion().setFromAxisAngle(axis, Math.atan2(sinA, cosA));
          prevN.applyQuaternion(q).normalize();
        }
        prevB.crossVectors(prevN, t).normalize();
        prevN.crossVectors(t, prevB).normalize();
        prevT = t.clone();
      }
      this.pathSamples.push({
        pos: pts[i].clone(),
        tangent: t.clone(),
        normal: prevN.clone(),
        binormal: prevB.clone(),
        arcLen: arc,
      });
    }
    this.totalArcLen = arc;

    // Pack into Float DataTexture (width=TRAIL_FRAMES, height=4)
    for (let i = 0; i < TRAIL_FRAMES; i++) {
      const f = this.pathSamples[i];
      const setRow = (row: number, v: THREE.Vector3, w = 0) => {
        const idx = (row * TRAIL_FRAMES + i) * 4;
        this.frameData[idx] = v.x;
        this.frameData[idx + 1] = v.y;
        this.frameData[idx + 2] = v.z;
        this.frameData[idx + 3] = w;
      };
      setRow(0, f.pos, f.arcLen / this.totalArcLen);
      setRow(1, f.tangent, 0);
      setRow(2, f.normal, 0);
      setRow(3, f.binormal, 0);
    }
    this.frameTex = new THREE.DataTexture(
      this.frameData,
      TRAIL_FRAMES,
      4,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    this.frameTex.minFilter = THREE.LinearFilter;
    this.frameTex.magFilter = THREE.LinearFilter;
    this.frameTex.wrapS = THREE.ClampToEdgeWrapping;
    this.frameTex.wrapT = THREE.ClampToEdgeWrapping;
    this.frameTex.needsUpdate = true;

    this.whaleMatUniforms = {
      tPath: { value: this.frameTex },
      uTotalLen: { value: this.totalArcLen },
      uWhaleScale: { value: 1.0 },
      uPathSpreadX: { value: 1.0 },
      uHeadProgress: { value: 0.0 },
      uTime: { value: 0.0 },
      uSwimPhase: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uBass: { value: 0.0 },
      uMid: { value: 0.0 },
      uShimmer: { value: 0.0 },
      uCamPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0.35, 0.72, -0.58).normalize() },
      uBulletTime: { value: 0.0 },
    };

    // GPU parabolic breach splash droplets
    this.splashUniforms = {
      uTime: { value: 0 },
      uBurstAge: { value: -1 },
      uOrigin: { value: new THREE.Vector3(-1.3, 0.1, -14.8) },
      uSlowAmount: { value: 0 },
      uOpacity: { value: 0 },
    };
    this.splashObj = this.buildSplashParticles();
    this.splashGroup.add(this.splashObj);
  }

  public getSplashGroup(): THREE.Group {
    return this.splashGroup;
  }

  public samplePathAt(progress: number, spreadX = 1.0): THREE.Vector3 {
    const idx = THREE.MathUtils.clamp(progress, 0, 1) * (TRAIL_FRAMES - 1);
    const i0 = Math.floor(idx);
    const i1 = Math.min(TRAIL_FRAMES - 1, i0 + 1);
    const f = idx - i0;
    const p = this.pathSamples[i0].pos.clone().lerp(this.pathSamples[i1].pos, f);
    p.x *= spreadX;
    return p;
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    const [meshRes, ptsRes] = await Promise.all([
      fetch('./data/whale-mesh.bin'),
      fetch('./data/whale-points.bin'),
    ]);
    const [meshBuf, ptsBuf] = await Promise.all([meshRes.arrayBuffer(), ptsRes.arrayBuffer()]);

    this.buildCoreMesh(meshBuf);
    this.buildParticleLayer(ptsBuf);
    this.buildSilkRibbons();
    this.loaded = true;
  }

  private static readonly SPINE_GLSL = /* glsl */ `
    uniform sampler2D tPath;
    uniform float uTotalLen;
    uniform float uWhaleScale;
    uniform float uPathSpreadX;
    uniform float uHeadProgress;
    uniform float uSwimPhase;

    void applyWhaleDeform(
      vec3 rawPos,
      vec3 rawNorm,
      float spineT,
      float partMask,
      out vec3 outWorldPos,
      out vec3 outWorldNorm
    ) {
      // Sample curved spine position behind head along arc length
      float bodyLenWorld = 11.4 * uWhaleScale;
      float prog = clamp(uHeadProgress - (spineT * bodyLenWorld) / uTotalLen, 0.002, 0.998);

      vec3 sPos = texture2D(tPath, vec2(prog, 0.125)).xyz;
      sPos.x *= uPathSpreadX;
      vec3 sTan = texture2D(tPath, vec2(prog, 0.375)).xyz;
      sTan.x *= uPathSpreadX; sTan = normalize(sTan);
      vec3 sNor = texture2D(tPath, vec2(prog, 0.625)).xyz;
      vec3 sBin = normalize(cross(sNor, sTan));
      sNor = normalize(cross(sTan, sBin));

      // Gentle graceful roll during apex turn
      float roll = sin(uHeadProgress * 3.14159) * 0.42 - 0.16;
      float cr = cos(roll); float sr = sin(roll);
      vec3 rNor = sNor * cr + sBin * sr;
      vec3 rBin = -sNor * sr + sBin * cr;

      // Cross-section local offset (rawPos.x = right, rawPos.y = dorsal)
      float lx = rawPos.x * uWhaleScale;
      float ly = rawPos.y * uWhaleScale;

      // Traveling spine wave: restrained head, exponential tail fluke power
      float tailAmp = pow(spineT, 2.2) * 0.72 * uWhaleScale;
      float wave = sin(uSwimPhase * 3.2 - spineT * 5.2);
      ly += wave * tailAmp;

      // Wing-like pectoral flippers gently glide/flap with phase lag
      if (partMask > 0.5 && partMask < 2.5) {
        float side = partMask < 1.5 ? -1.0 : 1.0;
        float span = clamp((abs(rawPos.x) - 1.0) / 4.2, 0.0, 1.0);
        float flap = sin(uSwimPhase * 1.9 - span * 1.1) * 0.48 * span * uWhaleScale;
        ly += flap;
        // Slight sweeping arc
        lx += side * sin(uSwimPhase * 1.9) * 0.08 * span * uWhaleScale;
      }

      // Fluke trailing flex
      if (partMask > 2.5 && partMask < 3.5) {
        float tip = clamp(abs(rawPos.x) / 2.6, 0.0, 1.0);
        ly += sin(uSwimPhase * 3.2 - 5.4 - tip * 0.4) * 0.24 * tip * uWhaleScale;
      }

      outWorldPos = sPos + rBin * lx + rNor * ly;
      outWorldNorm = normalize(rBin * rawNorm.x + rNor * rawNorm.y + sTan * rawNorm.z);
    }
  `;

  private buildCoreMesh(buf: ArrayBuffer): void {
    const view = new DataView(buf);
    const vertCount = view.getUint32(4, true);
    const indexCount = view.getUint32(8, true);

    let off = 12;
    const pos = new Float32Array(buf, off, vertCount * 3).slice();
    off += vertCount * 12;
    const norm = new Float32Array(buf, off, vertCount * 3).slice();
    off += vertCount * 12;
    const spine = new Float32Array(buf, off, vertCount).slice();
    off += vertCount * 4;
    const idx = new Uint32Array(buf, off, indexCount).slice();
    off += indexCount * 4;
    const maskU8 = new Uint8Array(buf, off, vertCount);
    const maskF = new Float32Array(vertCount);
    for (let i = 0; i < vertCount; i++) maskF[i] = maskU8[i];

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('aSpineT', new THREE.BufferAttribute(spine, 1));
    geo.setAttribute('aPartMask', new THREE.BufferAttribute(maskF, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
      uniforms: this.whaleMatUniforms,
      vertexShader: /* glsl */ `
        attribute float aSpineT;
        attribute float aPartMask;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vSpineT;
        varying float vPartMask;
        varying vec3 vRawPos;
        ${StarWhale.SPINE_GLSL}
        void main() {
          vec3 wp, wn;
          applyWhaleDeform(position, normal, aSpineT, aPartMask, wp, wn);
          vWorldPos = wp;
          vWorldNorm = wn;
          vSpineT = aSpineT;
          vPartMask = aPartMask;
          vRawPos = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform float uBass;
        uniform float uMid;
        uniform float uShimmer;
        uniform float uBulletTime;
        uniform vec3 uCamPos;
        uniform vec3 uLightDir;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vSpineT;
        varying float vPartMask;
        varying vec3 vRawPos;

        void main() {
          vec3 N = normalize(vWorldNorm);
          vec3 V = normalize(uCamPos - vWorldPos);
          float NoV = clamp(dot(N, V), 0.0, 1.0);

          // Crisp Makoto Shinkai dark-indigo mass + razor ice-cyan/warm-white rim backlight
          float fresnel = pow(1.0 - NoV, 2.35);
          float rimTight = pow(1.0 - NoV, 4.6);
          float diff = clamp(dot(N, uLightDir) * 0.5 + 0.5, 0.0, 1.0);

          // Flowing bioluminescent caustics along flanks
          float cWave = sin(vRawPos.z * 1.45 - uTime * 2.1 + sin(vRawPos.x * 2.6)) *
                        sin(vRawPos.y * 2.8 + uTime * 1.4);
          float caustic = pow(clamp(cWave * 0.5 + 0.5, 0.0, 1.0), 3.2);

          // Soft ventral pleat bioluminescence (subtle warm star white glow on belly grooves)
          float bellyGlow = (vPartMask > 3.5 ? 1.0 : 0.0) * 0.65;
          float finEdge = (vPartMask > 0.5 && vPartMask < 3.5 ? 1.0 : 0.0) * fresnel;

          // Luminous translucent sapphire interior (never opaque black shark look)
          vec3 bodyDeep = mix(vec3(0.036, 0.118, 0.31), vec3(0.11, 0.32, 0.62), diff * 0.78);
          vec3 rimCyan = vec3(0.42, 0.88, 1.0);
          vec3 rimWarm = vec3(1.0, 0.95, 0.86);
          vec3 rimCol = mix(rimCyan, rimWarm, smoothstep(0.42, 1.0, diff) * 0.68 + uBulletTime * 0.3);

          vec3 col = bodyDeep;
          col += rimCol * fresnel * (1.55 + uBass * 0.28 + uShimmer * 0.35);
          col += rimWarm * rimTight * (1.75 + uBulletTime * 0.55);
          col += vec3(0.34, 0.82, 1.0) * caustic * (0.26 + 0.28 * uMid) * (0.35 + 0.65 * fresnel);
          col += rimWarm * bellyGlow * (0.42 + 0.22 * sin(uTime * 2.4 - vSpineT * 6.0));
          col += vec3(0.65, 0.92, 1.0) * finEdge * 0.72;

          // Fade gracefully right at underwater birth / horizon exit
          float tailSoft = smoothstep(0.0, 0.08, 1.0 - vSpineT) * 0.15 + 0.85;
          float alpha = uOpacity * (0.62 + fresnel * 0.36) * tailSoft;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.meshObj = new THREE.Mesh(geo, mat);
    this.meshObj.frustumCulled = false;
    this.group.add(this.meshObj);
  }

  private buildParticleLayer(buf: ArrayBuffer): void {
    const view = new DataView(buf);
    const ptCount = view.getUint32(4, true);
    const scale = view.getFloat32(8, true);

    let off = 12;
    const qPos = new Int16Array(buf, off, ptCount * 3);
    off += ptCount * 6;
    const qNorm = new Int8Array(buf, off, ptCount * 3);
    off += ptCount * 3;
    const meta = new Uint8Array(buf, off, ptCount * 4);

    // Optional trim for lighter mobile GPUs while keeping ultra-crisp silhouette
    const useCount = this.isMobile ? Math.min(ptCount, 5800) : ptCount;
    const pos = new Float32Array(useCount * 3);
    const norm = new Float32Array(useCount * 3);
    const spine = new Float32Array(useCount);
    const mask = new Float32Array(useCount);
    const seed = new Float32Array(useCount);
    const aura = new Float32Array(useCount);

    for (let i = 0; i < useCount; i++) {
      const si = i * 3;
      pos[si] = (qPos[si] / 32767) * scale;
      pos[si + 1] = (qPos[si + 1] / 32767) * scale;
      pos[si + 2] = (qPos[si + 2] / 32767) * scale;
      norm[si] = qNorm[si] / 127;
      norm[si + 1] = qNorm[si + 1] / 127;
      norm[si + 2] = qNorm[si + 2] / 127;
      spine[i] = meta[i * 4] / 255;
      mask[i] = meta[i * 4 + 1];
      seed[i] = meta[i * 4 + 2] / 255;
      aura[i] = meta[i * 4 + 3] / 255;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('aSpineT', new THREE.BufferAttribute(spine, 1));
    geo.setAttribute('aPartMask', new THREE.BufferAttribute(mask, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aAura', new THREE.BufferAttribute(aura, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Premultiplied additive-like glow without blowing out silhouette to flat white
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: this.whaleMatUniforms,
      vertexShader: /* glsl */ `
        attribute float aSpineT;
        attribute float aPartMask;
        attribute float aSeed;
        attribute float aAura;
        uniform float uTime;
        uniform float uOpacity;
        uniform float uShimmer;
        uniform float uBulletTime;
        varying float vAlpha;
        varying float vHue;
        varying float vIsRim;
        ${StarWhale.SPINE_GLSL}

        void main() {
          vec3 wp, wn;
          applyWhaleDeform(position, normal, aSpineT, aPartMask, wp, wn);

          // Aura stardust drifts softly behind & upward
          if (aAura > 0.01) {
            float drift = fract(uTime * 0.14 + aSeed);
            wp += wn * drift * 0.55 * aAura;
            wp.y += drift * 0.42 * aAura;
          }

          vec4 mv = modelViewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mv;
          float viewDist = max(2.2, -mv.z);

          float finBoost = (aPartMask > 0.5 && aPartMask < 3.5) ? 1.45 : 1.0;
          float baseSz = mix(2.2, 4.8, pow(aSeed, 1.65)) * finBoost * (1.0 + uBulletTime * 0.28);
          // Clamp strictly to avoid hardware 64px point-size clipping
          gl_PointSize = clamp(baseSz * (40.0 / viewDist), 1.4, 38.0);

          float tw = 0.65 + 0.35 * sin(uTime * (1.8 + aSeed * 3.2) + aSeed * 62.83);
          float nearFade = smoothstep(2.2, 5.2, -mv.z);
          vAlpha = uOpacity * nearFade * tw * mix(0.46, 0.24, aAura) * (1.0 + uShimmer * 0.35);
          vHue = clamp(aSeed * 0.65 + (aPartMask > 3.5 ? 0.35 : 0.0) - (aAura * 0.35), 0.0, 1.0);
          vIsRim = finBoost > 1.1 ? 1.0 : 0.0;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vHue;
        varying float vIsRim;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 7.2);
          float soft = exp(-d * 3.0) * 0.35;
          float shape = core + soft;

          vec3 colCyan = vec3(0.45, 0.86, 1.0);
          vec3 colWarm = vec3(1.0, 0.96, 0.88);
          vec3 col = mix(colCyan, colWarm, vHue) * (1.2 + vIsRim * 0.45);
          float a = shape * vAlpha;
          gl_FragColor = vec4(col * a, a * 0.48);
        }
      `,
    });

    this.pointsObj = new THREE.Points(geo, mat);
    this.pointsObj.frustumCulled = false;
    this.group.add(this.pointsObj);
  }

  private buildSilkRibbons(): void {
    // 3 ethereal translucent aurora silk streams flowing behind pectoral wingtips & tail notch
    const configs = [
      { sideOffset: -4.2, yOff: -0.35, width: 0.72, len: 0.20, phase: 0.0 },
      { sideOffset: 4.2, yOff: -0.35, width: 0.72, len: 0.20, phase: 1.8 },
      { sideOffset: 0.0, yOff: 0.08, width: 1.15, len: 0.28, phase: 3.6 },
    ];

    for (const cfg of configs) {
      const segs = 38;
      const geo = new THREE.PlaneGeometry(1, 1, segs, 1);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          ...this.whaleMatUniforms,
          uSide: { value: cfg.sideOffset },
          uYOff: { value: cfg.yOff },
          uRibWidth: { value: cfg.width },
          uRibLen: { value: cfg.len },
          uRibPhase: { value: cfg.phase },
        },
        vertexShader: /* glsl */ `
          uniform sampler2D tPath;
          uniform float uWhaleScale;
          uniform float uPathSpreadX;
          uniform float uHeadProgress;
          uniform float uTime;
          uniform float uSide;
          uniform float uYOff;
          uniform float uRibWidth;
          uniform float uRibLen;
          uniform float uRibPhase;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            float back = uv.x * uRibLen;
            float prog = clamp(uHeadProgress - 0.075 - back, 0.002, 0.998);
            vec3 sp = texture2D(tPath, vec2(prog, 0.125)).xyz;
            sp.x *= uPathSpreadX;
            vec3 st = texture2D(tPath, vec2(prog, 0.375)).xyz;
            st.x *= uPathSpreadX; st = normalize(st);
            vec3 sn = texture2D(tPath, vec2(prog, 0.625)).xyz;
            vec3 sb = normalize(cross(sn, st));
            sn = normalize(cross(st, sb));

            float roll = sin(uHeadProgress * 3.14159) * 0.42 - 0.16;
            vec3 rBin = -sn * sin(roll) + sb * cos(roll);
            vec3 rNor = sn * cos(roll) + sb * sin(roll);

            float waveX = sin(uTime * 2.2 - uv.x * 7.5 + uRibPhase) * (0.28 + uv.x * 0.95);
            float waveY = cos(uTime * 1.8 - uv.x * 6.2 + uRibPhase) * (0.18 + uv.x * 0.55);
            float halfW = uRibWidth * (1.0 - uv.x * 0.78) * 0.5 * uWhaleScale;
            vec3 wp = sp + rBin * ((uSide + waveX) * uWhaleScale) + rNor * ((uYOff + waveY) * uWhaleScale + (uv.y - 0.5) * halfW * 2.0);
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform float uBulletTime;
          varying vec2 vUv;
          void main() {
            float across = sin(vUv.y * 3.14159);
            float along = smoothstep(0.0, 0.12, vUv.x) * pow(1.0 - vUv.x, 1.75);
            vec3 col = mix(vec3(0.95, 0.94, 0.86), vec3(0.36, 0.82, 1.0), vUv.x * 0.85);
            float a = across * along * uOpacity * (0.28 + uBulletTime * 0.18);
            gl_FragColor = vec4(col * a * 1.15, a);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.ribbonObjs.push(mesh);
      this.group.add(mesh);
    }
  }

  private buildSplashParticles(): THREE.Points {
    const pos = new Float32Array(SPLASH_COUNT * 3);
    const vel = new Float32Array(SPLASH_COUNT * 3);
    const seed = new Float32Array(SPLASH_COUNT * 2); // [size, delay]

    let s = 7772027;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < SPLASH_COUNT; i++) {
      const ang = rnd() * Math.PI * 2;
      const spdH = 1.4 + Math.pow(rnd(), 0.75) * 6.8;
      const spdY = 4.5 + Math.pow(rnd(), 0.65) * 11.5;
      pos[i * 3] = Math.cos(ang) * (0.5 + rnd() * 2.2);
      pos[i * 3 + 1] = 0.0;
      pos[i * 3 + 2] = Math.sin(ang) * (0.5 + rnd() * 2.2);
      vel[i * 3] = Math.cos(ang) * spdH;
      vel[i * 3 + 1] = spdY;
      vel[i * 3 + 2] = Math.sin(ang) * spdH - 1.2;
      seed[i * 2] = rnd();
      seed[i * 2 + 1] = rnd() * 0.42;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.splashUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aVel;
        attribute vec2 aSeed;
        uniform float uBurstAge;
        uniform vec3 uOrigin;
        uniform float uSlowAmount;
        varying float vAlpha;
        varying float vWarm;
        void main() {
          float t = max(0.0, uBurstAge - aSeed.y);
          vec3 p = uOrigin + position + aVel * t;
          p.y -= 0.5 * 8.4 * t * t;
          // Fade cleanly once touching mirror water again
          float alive = step(0.0, uBurstAge - aSeed.y) * smoothstep(-0.35, 0.25, p.y) * exp(-t * 0.35);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float viewDist = max(2.0, -mv.z);
          float sz = mix(2.4, 7.2, pow(aSeed.x, 1.5)) * (1.0 + uSlowAmount * 0.55);
          gl_PointSize = clamp(sz * (28.0 / viewDist), 1.4, 28.0);
          vAlpha = alive * (0.48 + 0.52 * aSeed.x);
          vWarm = aSeed.x;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vWarm;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 8.5);
          float ring = exp(-pow((d - 0.65) / 0.16, 2.0)) * 0.48;
          vec3 col = mix(vec3(0.55, 0.88, 1.0), vec3(1.0, 0.96, 0.88), vWarm * 0.72) * 1.65;
          float a = (core + ring) * vAlpha;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  public update(
    time: number,
    headProgress: number,
    swimPhase: number,
    opacity: number,
    whaleScale: number,
    spreadX: number,
    bass: number,
    mid: number,
    shimmer: number,
    bulletTime: number,
    camera: THREE.PerspectiveCamera,
    burstAge: number
  ): void {
    this.whaleMatUniforms.uTime.value = time;
    this.whaleMatUniforms.uHeadProgress.value = headProgress;
    this.whaleMatUniforms.uSwimPhase.value = swimPhase;
    this.whaleMatUniforms.uOpacity.value = opacity;
    this.whaleMatUniforms.uWhaleScale.value = whaleScale;
    this.whaleMatUniforms.uPathSpreadX.value = spreadX;
    this.whaleMatUniforms.uBass.value = bass;
    this.whaleMatUniforms.uMid.value = mid;
    this.whaleMatUniforms.uShimmer.value = shimmer;
    this.whaleMatUniforms.uBulletTime.value = bulletTime;
    this.whaleMatUniforms.uCamPos.value.copy(camera.position);

    this.group.visible = opacity > 0.005;

    this.splashUniforms.uTime.value = time;
    this.splashUniforms.uBurstAge.value = burstAge;
    this.splashUniforms.uSlowAmount.value = bulletTime;
    this.splashGroup.visible = burstAge >= 0 && burstAge < 4.8;
  }

  public dispose(): void {
    this.frameTex.dispose();
    this.meshObj?.geometry.dispose();
    this.pointsObj?.geometry.dispose();
    this.splashObj.geometry.dispose();
    this.ribbonObjs.forEach((r) => r.geometry.dispose());
  }
}
