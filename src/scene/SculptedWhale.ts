import * as THREE from 'three';

const SPLASH_COUNT = 900;
const STARDUST_COUNT = 260;

/**
 * 3.0 Photoreal-Sculpted "Sapphire Spirit" Humpback Whale:
 * - Restores native CC0 UV + diffuse / normal / orm PBR maps from whale-v3.bin (flipY=false!)
 * - Elevates real skin tubercles & ventral pleats into a gemstone sapphire back + pearl-moon belly
 *   + wet SkyEnvRT clearcoat + subtle restrained star-constellation bioluminescent veins
 * - Asymmetric organic flipper propulsion (firm downstroke, gentle delayed feathering upstroke)
 *   + traveling elastic spine wave synced to underwater / soaring / bullet-time speed
 * - Dual translucent wingtip stardust silk ribbons trailing gracefully off pectoral tips
 * - 900 parabolic glistening breach droplets + 260 interactive resonance stardust particles
 * - 1-Bit Stencil mirrored reflection with smooth waterline dissolve
 */
export class SculptedWhale {
  public readonly aboveMesh = new THREE.Group();
  public readonly underMesh = new THREE.Group();
  public readonly reflMesh = new THREE.Group();
  public readonly ribbonGroup = new THREE.Group();
  public readonly splashPoints: THREE.Points;
  public readonly burstPoints: THREE.Points;

  private readonly sharedUniforms: Record<string, THREE.IUniform>;
  private readonly splashUniforms: Record<string, THREE.IUniform>;
  private readonly burstUniforms: Record<string, THREE.IUniform>;
  private readonly ribbonMat: THREE.ShaderMaterial;

  private readonly worldCenter = new THREE.Vector3();
  private currentScale = 26.0;
  private pulseStartTime = -999;
  private loaded = false;

  // Scratch objects (Zero-GC)
  private readonly modelMat = new THREE.Matrix4();
  private readonly qRot = new THREE.Quaternion();
  private readonly vScale = new THREE.Vector3();
  private readonly texLoader = new THREE.TextureLoader();

  constructor(envTex: THREE.Texture, sunDir: THREE.Vector3) {
    this.sharedUniforms = {
      tEnv: { value: envTex },
      tDiffuse: { value: null },
      tNormal: { value: null },
      tOrm: { value: null },
      uHasTex: { value: 0 },
      uSunDir: { value: sunDir },
      uWhaleMatrix: { value: this.modelMat },
      uWhaleScale: { value: 26.0 },
      uTime: { value: 0 },
      uSwimPhase: { value: 0 },
      uWaveAmp: { value: 0.048 },
      uMood: { value: 0 },
      uOpacity: { value: 1 },
      uCamPos: { value: new THREE.Vector3() },
      uSlowMo: { value: 0 },
      uPulseAge: { value: -1 },
    };

    this.splashUniforms = {
      uBurstAge: { value: -1 },
      uOrigin: { value: new THREE.Vector3(-1.4, 0.2, -18.5) },
      uMood: { value: 0 },
      uSlowMo: { value: 0 },
    };
    this.splashPoints = this.buildSplashDroplets();
    this.splashPoints.renderOrder = 44;

    this.burstUniforms = {
      uPulseAge: { value: -1 },
      uOrigin: { value: new THREE.Vector3() },
    };
    this.burstPoints = this.buildResonanceStardust();
    this.burstPoints.renderOrder = 45;

    this.ribbonMat = this.buildWingtipRibbons();
    this.ribbonGroup.renderOrder = 42;
  }

  private loadGlbTexture(url: string, isColor: boolean): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      this.texLoader.load(
        url,
        (tex) => {
          // CRITICAL: glTF UV origin is top-left!
          tex.flipY = false;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject
      );
    });
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    const res = await fetch('./data/whale-v3.bin');
    if (!res.ok) return;
    const buf = await res.arrayBuffer();
    const view = new DataView(buf);
    const vertCount = view.getUint32(4, true);
    const indexCount = view.getUint32(8, true);
    const qScale = view.getFloat32(12, true);

    let off = 16;
    const qPos = new Int16Array(buf, off, vertCount * 3);
    off += vertCount * 6;
    const qNorm = new Int8Array(buf, off, vertCount * 3);
    off += vertCount * 3;
    const maskU8 = new Uint8Array(buf, off, vertCount * 4);
    off += vertCount * 4;
    const qUv = new Uint16Array(buf, off, vertCount * 2);
    off += vertCount * 4;
    const idx = new Uint16Array(buf, off, indexCount).slice();

    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const mask = new Float32Array(vertCount * 4);
    const uv = new Float32Array(vertCount * 2);

    for (let i = 0; i < vertCount * 3; i++) {
      pos[i] = (qPos[i] / 32767) * qScale;
      norm[i] = qNorm[i] / 127;
    }
    for (let i = 0; i < vertCount * 4; i++) {
      mask[i] = maskU8[i] / 255;
    }
    for (let i = 0; i < vertCount * 2; i++) {
      uv[i] = qUv[i] / 65535;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('aWhaleMask', new THREE.BufferAttribute(mask, 4));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));

    // Load native PBR maps concurrently (never blocks geometry creation if a texture fails)
    Promise.all([
      this.loadGlbTexture('./textures/whale-diffuse.jpg', true),
      this.loadGlbTexture('./textures/whale-normal.jpg', false),
      this.loadGlbTexture('./textures/whale-orm.jpg', false),
    ])
      .then(([diffuse, normal, orm]) => {
        this.sharedUniforms.tDiffuse.value = diffuse;
        this.sharedUniforms.tNormal.value = normal;
        this.sharedUniforms.tOrm.value = orm;
        this.sharedUniforms.uHasTex.value = 1;
      })
      .catch(() => {
        this.sharedUniforms.uHasTex.value = 0;
      });

    const makeMaterial = (mode: 'above' | 'under' | 'refl') => {
      const def =
        mode === 'above'
          ? '#define IS_ABOVE 1'
          : mode === 'under'
          ? '#define IS_UNDER 1'
          : '#define IS_REFLECTION 1';

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthTest: mode !== 'refl',
        depthWrite: mode === 'above',
        side: mode === 'refl' ? THREE.BackSide : THREE.FrontSide,
        uniforms: this.sharedUniforms,
        vertexShader: /* glsl */ `
          ${def}
          attribute vec4 aWhaleMask; // x=spineT, y=finSigned(0.5=torso), z=fluke, w=sssRim
          uniform mat4 uWhaleMatrix;
          uniform float uTime;
          uniform float uSwimPhase;
          uniform float uWaveAmp;

          varying vec3 vWorldPos;
          varying vec3 vWorldNorm;
          varying vec3 vLocalPos;
          varying vec2 vUv;
          varying vec4 vMask;
          varying float vOrigY;

          void main() {
            vMask = aWhaleMask;
            vUv = uv;
            vLocalPos = position;
            vec3 p = position;
            vec3 n = normalize(normal);

            // 1. Asymmetric organic pectoral flipper stroke (firm downstroke, gentle feathered recovery)
            float finSigned = aWhaleMask.y * 2.0 - 1.0;
            float finSpan = abs(finSigned);
            if (finSpan > 0.02) {
              float finSide = finSigned >= 0.0 ? 1.0 : -1.0;
              vec3 pivot = vec3(finSide * 0.11, -0.02, 0.14);
              vec3 rel = p - pivot;
              float sp = uSwimPhase * 1.42 - finSpan * 0.92;
              float asym = sin(sp) + 0.22 * sin(sp * 2.0 - 0.55);
              float flap = finSide * asym * 0.31 * smoothstep(0.0, 1.0, finSpan);
              float cf = cos(flap), sf = sin(flap);
              mat2 rz = mat2(cf, -sf, sf, cf);
              rel.xy = rz * rel.xy;
              n.xy = rz * n.xy;
              float twist = cos(sp - 0.35) * 0.14 * finSpan;
              float ct = cos(twist), st = sin(twist);
              mat2 rx = mat2(ct, -st, st, ct);
              rel.yz = rx * rel.yz;
              n.yz = rx * n.yz;
              p = pivot + rel;
            }

            // 2. Traveling elastic spine wave with analytical slope pitch
            float t = aWhaleMask.x; // 0=snout, 1=tail
            float amp = pow(t, 1.78) * uWaveAmp;
            float phase = uSwimPhase * 2.35 - t * 4.8;
            float dy = amp * sin(phase);
            float dAmp = 1.78 * pow(max(t, 1e-4), 0.78) * uWaveAmp;
            float slope = dAmp * sin(phase) - amp * 4.8 * cos(phase);
            float pitch = clamp(atan(slope * 0.36), -0.42, 0.42);
            float cp = cos(pitch), sp2 = sin(pitch);
            n.yz = mat2(cp, -sp2, sp2, cp) * n.yz;
            p.y += dy;

            vec4 wp = uWhaleMatrix * vec4(p, 1.0);
            vec3 wn = normalize(mat3(uWhaleMatrix) * n);

            vOrigY = wp.y;
            #ifdef IS_REFLECTION
              wp.y = -wp.y;
              wn.y = -wn.y;
              float df = smoothstep(0.0, 14.0, vOrigY);
              wp.x += sin(wp.z * 0.42 + uTime * 1.9) * 0.24 * df;
              wp.z += cos(wp.x * 0.36 - uTime * 1.6) * 0.16 * df;
            #endif

            vWorldPos = wp.xyz;
            vWorldNorm = wn;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          ${def}
          uniform sampler2D tEnv;
          uniform sampler2D tDiffuse;
          uniform sampler2D tNormal;
          uniform sampler2D tOrm;
          uniform float uHasTex;
          uniform vec3 uSunDir;
          uniform float uTime;
          uniform float uMood;
          uniform float uOpacity;
          uniform vec3 uCamPos;
          uniform float uSlowMo;
          uniform float uPulseAge;

          varying vec3 vWorldPos;
          varying vec3 vWorldNorm;
          varying vec3 vLocalPos;
          varying vec2 vUv;
          varying vec4 vMask;
          varying float vOrigY;

          vec2 dirToParaboloidUV(vec3 d) {
            float denom = max(0.08, 1.0 + d.y);
            return clamp((d.xz / denom) * 0.46 + 0.5, 0.004, 0.996);
          }

          // Cotangent-frame normal perturbation (requires no vertex tangents!)
          vec3 perturbNormal(vec3 N, vec3 pos, vec2 uv, vec3 mapN, float strength) {
            vec3 dp1 = dFdx(pos);
            vec3 dp2 = dFdy(pos);
            vec2 duv1 = dFdx(uv);
            vec2 duv2 = dFdy(uv);
            vec3 dp2perp = cross(dp2, N);
            vec3 dp1perp = cross(N, dp1);
            vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
            vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
            float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
            vec3 nMap = normalize(vec3(mapN.xy * strength, mapN.z));
            return normalize(mat3(T * invmax, B * invmax, N) * nMap);
          }

          void main() {
            #ifdef IS_ABOVE
              if (vOrigY < -0.05) discard;
            #endif
            #ifdef IS_UNDER
              if (vOrigY > 0.15) discard;
            #endif
            #ifdef IS_REFLECTION
              if (vOrigY < 0.08) discard;
            #endif

            vec3 baseN = normalize(vWorldNorm);
            vec3 V = normalize(uCamPos - vWorldPos);
            vec3 L = normalize(uSunDir);

            // Sample native PBR maps (tubercles, ventral grooves, flippers!)
            float ao = 1.0;
            float rough = 0.28;
            float bellyMask = smoothstep(-0.18, -0.72, baseN.y);
            vec3 N = baseN;

            if (uHasTex > 0.5) {
              vec3 texCol = texture2D(tDiffuse, vUv).rgb;
              vec3 orm = texture2D(tOrm, vUv).rgb;
              vec3 normMap = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
              ao = mix(0.45, 1.0, orm.r);
              rough = clamp(orm.g * 0.62, 0.14, 0.68);
              float texLuma = dot(texCol, vec3(0.299, 0.587, 0.114));
              // Native map gives crisp white belly pleats & flipper undersides!
              bellyMask = smoothstep(0.18, 0.62, texLuma);
              N = perturbNormal(baseN, vWorldPos, vUv, normMap, 1.15);
            }

            float NoV = clamp(dot(N, V), 0.0, 1.0);
            float NdotL = dot(N, L);
            float diff = clamp(NdotL * 0.5 + 0.5, 0.0, 1.0);
            float wrapDiff = clamp((NdotL + 0.35) / 1.35, 0.0, 1.0);
            float fresnel = pow(1.0 - NoV, 3.0);
            float sssMask = vMask.w;

            // Artistic tint purification: Sapphire-Indigo dorsal x Pearl-Moon ventral pleats!
            vec3 dorsal0 = vec3(0.032, 0.072, 0.245); // Sunset sapphire dorsal
            vec3 dorsal1 = vec3(0.015, 0.052, 0.185); // Starlit deep midnight sapphire
            vec3 dorsal2 = vec3(0.028, 0.105, 0.295); // Dawn cerulean-sapphire
            vec3 dorsal = uMood < 1.0 ? mix(dorsal0, dorsal1, uMood) : mix(dorsal1, dorsal2, uMood - 1.0);

            vec3 belly0 = vec3(0.68, 0.58, 0.64); // Warm pearl-lilac belly
            vec3 belly1 = vec3(0.48, 0.64, 0.86); // Moonlit pearl-ice belly
            vec3 belly2 = vec3(0.84, 0.80, 0.76); // Warm ivory-pearl belly
            vec3 belly = uMood < 1.0 ? mix(belly0, belly1, uMood) : mix(belly1, belly2, uMood - 1.0);

            vec3 albedo = mix(dorsal, belly, bellyMask);
            // Warm sunlit key + cool sky bounce illumination
            vec3 keyCol = uMood < 1.0
              ? vec3(1.18, 0.72, 0.44)
              : (uMood < 1.5 ? vec3(0.55, 0.82, 1.18) : vec3(1.22, 0.96, 0.68));
            vec3 skyAmb = mix(vec3(0.14, 0.18, 0.42), vec3(0.18, 0.36, 0.68), smoothstep(0.5, 2.0, uMood));

            vec3 col = albedo * (skyAmb * (0.65 + 0.35 * baseN.y) + keyCol * wrapDiff * 0.95) * ao;

            // Wet water-film Clearcoat & SkyEnvRT reflection (gives glistening living sheen!)
            vec3 R = reflect(-V, N);
            R.y = max(0.02, R.y);
            vec3 envCol = texture2D(tEnv, dirToParaboloidUV(R)).rgb;
            vec3 H = normalize(V + L);
            float coatPower = mix(110.0, 32.0, rough);
            float coatSpec = pow(max(0.0, dot(N, H)), coatPower) * mix(1.35, 0.42, rough);
            col += envCol * (0.12 + 0.34 * fresnel) + keyCol * coatSpec * 0.58;

            // Thin-edge SSS translucency (pectoral wingtips & fluke margins glow delicately!)
            float backLit = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 2.2);
            vec3 sssTint = uMood < 1.0
              ? vec3(1.12, 0.64, 0.38)
              : (uMood < 1.5 ? vec3(0.32, 0.86, 1.24) : vec3(1.16, 0.92, 0.62));
            col += sssTint * sssMask * (0.14 + backLit * 0.36) * (0.75 + uSlowMo * 0.35);

            // Dual-tone subtle Fresnel rim (defines monumental silhouette cleanly)
            vec3 rimCool = vec3(0.36, 0.88, 1.28);
            vec3 rimWarm = uMood < 1.0 ? vec3(1.26, 0.76, 0.42) : vec3(1.28, 1.04, 0.70);
            col += mix(rimCool, rimWarm, smoothstep(0.30, 0.92, diff)) * fresnel * (0.78 + uSlowMo * 0.25);

            // Restrained bioluminescent star-map speckles & fine veins along dorsal & fin edges
            float veinPattern = sin(vLocalPos.z * 34.0 + sin(vLocalPos.x * 24.0) * 1.8) * cos(vLocalPos.y * 28.0 - vLocalPos.z * 12.0);
            float vein = pow(clamp(veinPattern * 0.5 + 0.5, 0.0, 1.0), 6.5);
            float finGlow = smoothstep(0.15, 0.95, abs(vMask.y * 2.0 - 1.0)) * 0.65 + vMask.z * 0.55;
            float starFlow = 0.65 + 0.35 * sin(vMask.x * 16.0 - uTime * 2.6);
            col += vec3(0.45, 0.92, 1.32) * vein * (0.08 + 0.22 * finGlow) * starFlow;

            // Interactive resonance pulse wave sweeping snout -> tail when clicked!
            if (uPulseAge >= 0.0 && uPulseAge < 2.6) {
              float wavePos = uPulseAge * 0.58;
              float ring = exp(-pow((vMask.x - wavePos) / 0.11, 2.0)) * exp(-uPulseAge * 0.95);
              col += mix(vec3(0.45, 0.96, 1.38), vec3(1.32, 1.08, 0.68), 0.35) * ring * 1.15;
            }

            float alpha = uOpacity;

            #ifdef IS_UNDER
              // Deep crystal blue Beer-Lambert absorption + subtle moving caustic shimmer on belly!
              float depth = max(0.0, -vOrigY);
              vec3 absorb = exp(-depth * vec3(0.085, 0.032, 0.014));
              float bellyCaust = pow(clamp(sin(vWorldPos.x * 0.85 + uTime * 1.8) * cos(vWorldPos.z * 0.72 - uTime * 1.4) * 0.5 + 0.5, 0.0, 1.0), 4.0);
              col = col * absorb + vec3(0.28, 0.86, 1.15) * bellyCaust * bellyMask * 0.35;
              // Keep whale grand and legible underwater
              alpha *= exp(-depth * 0.024);
            #endif

            #ifdef IS_REFLECTION
              vec3 Vw = normalize(uCamPos - vec3(vWorldPos.x, 0.0, vWorldPos.z));
              float wf = clamp(0.05 + 0.92 * pow(1.0 - max(Vw.y, 0.0), 2.8), 0.05, 0.92);
              float edgeSoft = smoothstep(0.10, 1.45, vOrigY);
              alpha *= wf * edgeSoft * exp(-vOrigY * 0.022) * 0.78;
              col *= 0.82;
            #endif

            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      if (mode === 'refl') {
        mat.stencilWrite = true;
        mat.stencilRef = 1;
        mat.stencilFunc = THREE.NotEqualStencilFunc;
        mat.stencilZPass = THREE.ReplaceStencilOp;
      }
      return mat;
    };

    const mAbove = new THREE.Mesh(geo, makeMaterial('above'));
    mAbove.frustumCulled = false;
    mAbove.renderOrder = 40;
    this.aboveMesh.add(mAbove);

    const mUnder = new THREE.Mesh(geo, makeMaterial('under'));
    mUnder.frustumCulled = false;
    mUnder.renderOrder = 25;
    this.underMesh.add(mUnder);

    const mRefl = new THREE.Mesh(geo, makeMaterial('refl'));
    mRefl.frustumCulled = false;
    mRefl.renderOrder = 35;
    this.reflMesh.add(mRefl);

    this.loaded = true;
  }

  private buildWingtipRibbons(): THREE.ShaderMaterial {
    // Two delicate translucent stardust silk trails flowing behind pectoral wingtips
    const segs = 26;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uWhaleMatrix: { value: this.modelMat },
        uTime: this.sharedUniforms.uTime,
        uSwimPhase: this.sharedUniforms.uSwimPhase,
        uOpacity: this.sharedUniforms.uOpacity,
        uMood: this.sharedUniforms.uMood,
      },
      vertexShader: /* glsl */ `
        uniform mat4 uWhaleMatrix;
        uniform float uTime;
        uniform float uSwimPhase;
        attribute float aSide;
        varying vec2 vUv;
        void main() {
          vUv = uv; // x=0 at wingtip -> x=1 trailing behind
          float trail = uv.x;
          float sp = uSwimPhase * 1.42 - 0.92;
          float asym = sin(sp) + 0.22 * sin(sp * 2.0 - 0.55);
          float flapY = asym * 0.11;

          vec3 p = position;
          // Graceful trailing whip wave matching swimming rhythm
          p.y += flapY * (1.0 - trail * 0.35) + sin(trail * 7.5 - uTime * 3.8 + aSide) * 0.032 * trail;
          p.x += sin(trail * 5.2 - uTime * 2.6 + aSide * 1.4) * 0.022 * trail;
          // Gently ribbon tapers & breathes
          vec4 wp = uWhaleMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          float along = pow(1.0 - vUv.x, 1.75) * smoothstep(0.0, 0.12, vUv.x);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 5.5);
          vec3 c0 = vec3(1.18, 0.78, 0.52);
          vec3 c1 = vec3(0.38, 0.88, 1.32);
          vec3 c2 = vec3(1.18, 1.02, 0.74);
          vec3 col = uMood < 1.0 ? mix(c0, c1, uMood) : mix(c1, c2, uMood - 1.0);
          float a = along * across * uOpacity * 0.34;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });

    [-1, 1].forEach((side) => {
      const geo = new THREE.PlaneGeometry(1, 1, segs, 1);
      const pos = geo.attributes.position;
      const uvs = geo.attributes.uv;
      const sideArr = new Float32Array(pos.count).fill(side);
      for (let i = 0; i < pos.count; i++) {
        const t = uvs.getX(i); // 0..1 along trail
        const v = uvs.getY(i) - 0.5;
        const w = (0.018 + 0.036 * (1.0 - t * 0.65));
        pos.setXYZ(i, side * (0.35 + t * 0.08), v * w - 0.03, 0.06 - t * 0.78);
      }
      geo.setAttribute('aSide', new THREE.BufferAttribute(sideArr, 1));
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      this.ribbonGroup.add(m);
    });

    return mat;
  }

  private buildSplashDroplets(): THREE.Points {
    const pos = new Float32Array(SPLASH_COUNT * 3);
    const vel = new Float32Array(SPLASH_COUNT * 3);
    const seed = new Float32Array(SPLASH_COUNT * 2);
    let s = 202708;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < SPLASH_COUNT; i++) {
      const ang = rnd() * Math.PI * 2;
      const spdH = 2.0 + Math.pow(rnd(), 0.7) * 11.2;
      const spdY = 6.2 + Math.pow(rnd(), 0.58) * 17.5;
      pos[i * 3] = Math.cos(ang) * (0.7 + rnd() * 3.8);
      pos[i * 3 + 1] = 0.0;
      pos[i * 3 + 2] = Math.sin(ang) * (0.7 + rnd() * 3.8);
      vel[i * 3] = Math.cos(ang) * spdH;
      vel[i * 3 + 1] = spdY;
      vel[i * 3 + 2] = Math.sin(ang) * spdH - 1.4;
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
        uniform float uSlowMo;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          float t = max(0.0, uBurstAge - aSeed.y);
          vec3 p = uOrigin + position + aVel * t;
          p.y -= 0.5 * 9.4 * t * t;
          float alive = step(0.0, uBurstAge - aSeed.y) * smoothstep(-0.2, 0.35, p.y) * exp(-t * 0.32);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float sz = mix(2.4, 7.6, pow(aSeed.x, 1.35)) * (1.0 + uSlowMo * 0.5);
          gl_PointSize = clamp(sz * (46.0 / max(3.0, -mv.z)), 1.5, 28.0);
          vAlpha = alive * (0.58 + 0.42 * aSeed.x);
          vSeed = aSeed.x;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 10.0);
          float halo = exp(-d * 3.4) * 0.36;
          vec3 cCyan = vec3(0.45, 0.92, 1.34);
          vec3 cGold = vec3(1.36, 1.15, 0.80);
          vec3 col = mix(cCyan, cGold, vSeed * 0.58 + smoothstep(1.2, 2.0, uMood) * 0.32);
          float a = (core + halo) * vAlpha;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  private buildResonanceStardust(): THREE.Points {
    const pos = new Float32Array(STARDUST_COUNT * 3);
    const vel = new Float32Array(STARDUST_COUNT * 3);
    const seed = new Float32Array(STARDUST_COUNT);
    let s = 339911;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < STARDUST_COUNT; i++) {
      const th = rnd() * Math.PI * 2;
      const ph = Math.acos(rnd() * 2 - 1);
      const r = 1.5 + rnd() * 5.2;
      pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
      pos[i * 3 + 1] = Math.cos(ph) * r * 0.5;
      pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r * 1.4;
      vel[i * 3] = Math.sin(ph) * Math.cos(th) * (1.8 + rnd() * 3.8);
      vel[i * 3 + 1] = (rnd() - 0.35) * 4.2 - 0.8;
      vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * (1.8 + rnd() * 3.8);
      seed[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.burstUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aVel;
        attribute float aSeed;
        uniform float uPulseAge;
        uniform vec3 uOrigin;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          float t = max(0.0, uPulseAge);
          vec3 p = uOrigin + position + aVel * t;
          p.y -= 0.5 * 1.4 * t * t;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float alive = step(0.0, uPulseAge) * smoothstep(3.6, 0.4, uPulseAge);
          gl_PointSize = clamp((3.0 + aSeed * 5.0) * (42.0 / max(4.0, -mv.z)), 2.0, 22.0);
          vAlpha = alive * (0.45 + 0.55 * sin(t * 6.0 + aSeed * 20.0) * 0.5 + 0.25);
          vSeed = aSeed;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float shape = exp(-d * d * 11.0) + (exp(-abs(p.y) * 22.0) + exp(-abs(p.x) * 22.0)) * exp(-d * 3.0) * 0.35;
          vec3 col = mix(vec3(0.45, 0.92, 1.38), vec3(1.42, 1.18, 0.72), vSeed);
          gl_FragColor = vec4(col * shape * vAlpha, shape * vAlpha);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }

  public triggerResonance(time: number): void {
    this.pulseStartTime = time;
    this.burstUniforms.uOrigin.value.copy(this.worldCenter);
  }

  public getHitCenter(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.worldCenter);
  }

  public getHitRadius(): number {
    return this.currentScale * 0.52;
  }

  public setTransform(
    pos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    rollRad: number,
    scale: number,
    opacity: number,
    time: number,
    swimPhase: number,
    mood: number,
    slowMo: number,
    camera: THREE.PerspectiveCamera,
    burstAge: number
  ): void {
    this.worldCenter.copy(pos);
    this.currentScale = scale;

    const zAxis = _tmpZ.copy(forwardDir).normalize();
    const xAxis = _tmpX.crossVectors(_worldUp, zAxis).normalize();
    const yAxis = _tmpY.crossVectors(zAxis, xAxis).normalize();
    _basisMat.makeBasis(xAxis, yAxis, zAxis);
    this.qRot.setFromRotationMatrix(_basisMat);
    if (Math.abs(rollRad) > 0.0001) {
      _qRoll.setFromAxisAngle(zAxis, rollRad);
      this.qRot.premultiply(_qRoll);
    }
    this.vScale.setScalar(scale);
    this.modelMat.compose(pos, this.qRot, this.vScale);

    const pulseAge = this.pulseStartTime >= 0 ? time - this.pulseStartTime : -1;
    this.sharedUniforms.uTime.value = time;
    this.sharedUniforms.uSwimPhase.value = swimPhase;
    this.sharedUniforms.uMood.value = mood;
    this.sharedUniforms.uOpacity.value = opacity;
    this.sharedUniforms.uWhaleScale.value = scale;
    this.sharedUniforms.uCamPos.value.copy(camera.position);
    this.sharedUniforms.uSlowMo.value = slowMo;
    this.sharedUniforms.uPulseAge.value = pulseAge >= 0 && pulseAge < 3.8 ? pulseAge : -1;

    const vis = opacity > 0.005;
    this.aboveMesh.visible = vis && pos.y > -scale * 0.52;
    this.underMesh.visible = vis && pos.y < scale * 0.52;
    this.reflMesh.visible = vis && pos.y > -scale * 0.25;
    this.ribbonGroup.visible = vis && pos.y > -2.0;

    this.splashUniforms.uBurstAge.value = burstAge;
    this.splashUniforms.uMood.value = mood;
    this.splashUniforms.uSlowMo.value = slowMo;
    this.splashPoints.visible = burstAge >= 0 && burstAge < 5.4;

    this.burstUniforms.uPulseAge.value = pulseAge >= 0 && pulseAge < 3.8 ? pulseAge : -1;
    this.burstPoints.visible = pulseAge >= 0 && pulseAge < 3.8;
  }

  public dispose(): void {
    this.splashPoints.geometry.dispose();
    this.burstPoints.geometry.dispose();
    this.ribbonMat.dispose();
  }
}

const _worldUp = new THREE.Vector3(0, 1, 0);
const _tmpX = new THREE.Vector3();
const _tmpY = new THREE.Vector3();
const _tmpZ = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _qRoll = new THREE.Quaternion();
