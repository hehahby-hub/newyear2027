import * as THREE from 'three';

/**
 * 2.0 Shinkai Luminous Sky Engine:
 * - Single-hemisphere Paraboloid SkyEnvRT (384x384 HalfFloat, refreshed every 2nd frame, ~0.2ms)
 *   eliminates duplicate FBM cost on water & gives whale glass refraction real environment IBL.
 * - Three-stage mood choreography with anti-muddy Gemstone Color Bridges:
 *     Sunset -> Violet/Cherry Twilight Bridge -> Gemstone Starlit Night -> Ice-Cyan Dawn Bridge -> Radiant 2027 Dawn
 *   with staggered vertical phase lag (zenith leads, horizon lingers!).
 * - Offscreen-baked 512x512 SDF Cloud Atlas + 1-DrawCall InstancedMesh hard-edged cumulus sea
 *   with crisp silver linings and cool cobalt/lavender cloud shadows (zero muddy grey).
 * - Early-Z SkyDome (pos.xyww, LessEqualDepth) + analytical sun disk + 22° transparent Ice Halo
 *   + delicate crescent moon + luminous Milky Way arch + 3,200 sparkling spectral stars.
 */
export class SkySystem {
  public readonly skyGroup = new THREE.Group();
  public readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly envScene = new THREE.Scene();
  private readonly envCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly envSkyMat: THREE.ShaderMaterial;
  private readonly cloudAtlasRT: THREE.WebGLRenderTarget;
  private readonly cloudInst: THREE.InstancedMesh;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly sunDir = new THREE.Vector3(0.18, 0.14, -0.97).normalize();
  private envFrameToggle = 0;

  // Reusable uniforms object synced across sky / env / clouds
  private readonly uTime = { value: 0 };
  private readonly uMood = { value: 0 }; // 0=sunset, 1=night, 2=dawn
  private readonly uSunDir = { value: this.sunDir };
  private readonly uHighPulse = { value: 0 };
  private readonly uBass = { value: 0 };

  // Scratch vectors (Zero-GC)
  private readonly tmpSun = new THREE.Vector3();

  // Shared GLSL palette function using gemstone color bridges + staggered vertical lag
  private static readonly SKY_PALETTE_GLSL = /* glsl */ `
    // Returns (zenith, mid, horizon, sunColor) at staggered phase uMood in [0, 2]
    void sampleShinkaiPalette(
      float mood,
      out vec3 zenith,
      out vec3 mid,
      out vec3 horizon,
      out vec3 sunCol
    ) {
      // Staggered phase: zenith enters night/dawn earlier than horizon!
      float pZ = clamp(mood + 0.10, 0.0, 2.0);
      float pM = clamp(mood, 0.0, 2.0);
      float pH = clamp(mood - 0.10, 0.0, 2.0);

      // ---- ZENITH (0=Sunset Cobalt -> 0.5=Twilight Indigo -> 1=Starlit Sapphire -> 1.5=Dawn Azure -> 2=Clear Cobalt) ----
      vec3 z0 = vec3(0.032, 0.145, 0.480); // #2A65B8 vivid sky blue
      vec3 z1 = vec3(0.014, 0.042, 0.195); // #162C6E twilight indigo bridge
      vec3 z2 = vec3(0.004, 0.016, 0.072); // #040D26 gemstone night blue (never black!)
      vec3 z3 = vec3(0.014, 0.088, 0.285); // #16468F pre-dawn azure
      vec3 z4 = vec3(0.032, 0.205, 0.620); // #2A78D4 radiant youth cobalt

      if (pZ < 0.5) zenith = mix(z0, z1, smoothstep(0.0, 0.5, pZ));
      else if (pZ < 1.0) zenith = mix(z1, z2, smoothstep(0.5, 1.0, pZ));
      else if (pZ < 1.5) zenith = mix(z2, z3, smoothstep(1.0, 1.5, pZ));
      else zenith = mix(z3, z4, smoothstep(1.5, 2.0, pZ));

      // ---- MID SKY (0=Lavender Lilac -> 0.5=Cornflower Violet Bridge -> 1=Gemstone Blue -> 1.5=Ice Sky Bridge -> 2=Youth Cyan) ----
      vec3 m0 = vec3(0.46, 0.34, 0.72);    // #BFA2DF airy lilac
      vec3 m1 = vec3(0.14, 0.12, 0.48);    // #5B57B8 vivid violet bridge (prevents muddy brown!)
      vec3 m2 = vec3(0.010, 0.038, 0.155); // #0D275E deep sapphire
      vec3 m3 = vec3(0.065, 0.275, 0.660); // #3A8FD6 ice lake blue bridge
      vec3 m4 = vec3(0.165, 0.475, 0.880); // #68B8F5 luminous sky blue

      if (pM < 0.5) mid = mix(m0, m1, smoothstep(0.0, 0.5, pM));
      else if (pM < 1.0) mid = mix(m1, m2, smoothstep(0.5, 1.0, pM));
      else if (pM < 1.5) mid = mix(m2, m3, smoothstep(1.0, 1.5, pM));
      else mid = mix(m3, m4, smoothstep(1.5, 2.0, pM));

      // ---- HORIZON (0=Peach Gold -> 0.5=Cherry Rose Bridge -> 1=Atmospheric Blue -> 1.5=Cyan-White Blush -> 2=Champagne Sunlit Gold) ----
      vec3 h0 = vec3(1.02, 0.42, 0.16);    // #FFA86B glowing peach amber
      vec3 h1 = vec3(0.86, 0.18, 0.38);    // #F06E9C cherry-rose Kataware-doki bridge
      vec3 h2 = vec3(0.032, 0.098, 0.275); // #1C4B8C crisp night horizon air perspective
      vec3 h3 = vec3(0.24, 0.58, 0.78);    // #72C4DE crystalline ice-white dawn bridge
      vec3 h4 = vec3(1.08, 0.86, 0.58);    // #FFE9C2 champagne morning gold-white

      if (pH < 0.5) horizon = mix(h0, h1, smoothstep(0.0, 0.5, pH));
      else if (pH < 1.0) horizon = mix(h1, h2, smoothstep(0.5, 1.0, pH));
      else if (pH < 1.5) horizon = mix(h2, h3, smoothstep(1.0, 1.5, pH));
      else horizon = mix(h3, h4, smoothstep(1.5, 2.0, pH));

      // Sun / glow core tint
      vec3 s0 = vec3(1.35, 0.82, 0.42);
      vec3 s2 = vec3(0.45, 0.78, 1.15);
      vec3 s4 = vec3(1.42, 1.18, 0.82);
      if (mood < 1.0) sunCol = mix(s0, s2, smoothstep(0.0, 1.0, mood));
      else sunCol = mix(s2, s4, smoothstep(1.0, 2.0, mood));
    }

    vec2 dirToParaboloidUV(vec3 d) {
      float denom = max(0.08, 1.0 + d.y);
      return clamp((d.xz / denom) * 0.46 + 0.5, 0.004, 0.996);
    }
    vec3 paraboloidUVToDir(vec2 uv) {
      vec2 p = (uv - 0.5) / 0.46;
      float r2 = dot(p, p);
      return normalize(vec3(2.0 * p.x, 1.0 - r2, 2.0 * p.y) / (1.0 + r2));
    }
  `;

  constructor(renderer: THREE.WebGLRenderer) {
    // 1. Pre-bake crisp 512x512 Anime Cumulus SDF Cloud Atlas once at startup (~2ms, 0KB network!)
    this.cloudAtlasRT = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.bakeCloudAtlas(renderer);

    // 2. Half-hemisphere Paraboloid Environment RenderTarget (384x384 HalfFloat, refreshed every 2 frames)
    this.envRenderTarget = new THREE.WebGLRenderTarget(384, 384, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.envSkyMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: this.uTime,
        uMood: this.uMood,
        uSunDir: this.uSunDir,
        uBass: this.uBass,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        uniform vec3 uSunDir;
        uniform float uBass;
        varying vec2 vUv;
        ${SkySystem.SKY_PALETTE_GLSL}

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0; float a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 3; i++) {
            v += a * noise(p);
            p = m * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = paraboloidUVToDir(vUv);
          float h = clamp(d.y, 0.0, 1.0);

          vec3 zenith, mid, horizon, sunCol;
          sampleShinkaiPalette(uMood, zenith, mid, horizon, sunCol);

          // Crisp anime three-stop atmospheric sky gradient
          float t1 = smoothstep(0.0, 0.28, h);
          float t2 = smoothstep(0.18, 0.85, h);
          vec3 col = mix(horizon, mid, t1);
          col = mix(col, zenith, t2);

          // Broad luminous Mie scattering glow around sun/moon direction (keeps blue pure!)
          float sunVis = smoothstep(0.55, 0.0, uMood) * 0.92 + smoothstep(1.38, 2.0, uMood) * 1.0;
          float cosTheta = max(0.0, dot(d, normalize(uSunDir)));
          float wideGlow = pow(cosTheta, 5.0) * 0.45 + pow(cosTheta, 24.0) * 0.72;
          col += sunCol * wideGlow * sunVis * 0.55;

          // Subtle luminous horizon strip (Makoto Shinkai horizon glow)
          float strip = exp(-abs(d.y) / 0.065);
          col += mix(horizon, vec3(1.05, 0.96, 0.85), 0.35) * strip * (0.28 + 0.16 * sunVis);

          // Luminous Milky Way diagonal ribbon (prominent in Starlit Night)
          float nightW = smoothstep(0.35, 1.0, uMood) * (1.0 - smoothstep(1.25, 1.85, uMood));
          if (nightW > 0.01) {
            vec3 gAxis = normalize(vec3(0.45, 0.55, -0.70));
            float gBand = exp(-pow(dot(d, gAxis) * 3.4, 2.0));
            vec2 gUv = vec2(atan(d.x, -d.z) * 2.2, d.y * 4.2);
            float dust = fbm(gUv * 1.8 + vec2(0.0, uTime * 0.004));
            col += vec3(0.14, 0.36, 0.72) * gBand * dust * nightW * (0.75 + 0.18 * uBass);
            col += vec3(0.36, 0.58, 0.96) * pow(gBand * dust, 2.2) * nightW * 0.65;
          }

          // Distant soft painted cloud wisps inside SkyEnvRT so reflections always feel rich & alive
          vec2 cUv = d.xz / (max(0.12, d.y) + 0.22);
          float cMask = smoothstep(0.01, 0.14, d.y) * smoothstep(0.75, 0.16, d.y);
          if (cMask > 0.01) {
            float cn = fbm(cUv * 0.9 + vec2(uTime * 0.012, 0.3));
            float hardC = smoothstep(0.46, 0.62, cn);
            vec3 cShadow = mix(mid * 0.85, vec3(0.28, 0.32, 0.68), 0.35);
            vec3 cRim = mix(vec3(1.0, 0.96, 0.90), sunCol, 0.42);
            float litSide = smoothstep(0.3, 0.9, cosTheta) * 0.7 + smoothstep(0.48, 0.78, cn) * 0.4;
            vec3 cCol = mix(cShadow, cRim, clamp(litSide, 0.0, 1.0));
            col = mix(col, cCol, hardC * cMask * 0.45);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.envSkyMat);
    envQuad.frustumCulled = false;
    this.envScene.add(envQuad);

    // 3. Early-Z SkyDome (renders AFTER opaque water & whale so covered pixels cost ZERO ALU!)
    const domeGeo = new THREE.SphereGeometry(1, 32, 20);
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      uniforms: {
        tEnv: { value: this.envRenderTarget.texture },
        uMood: this.uMood,
        uSunDir: this.uSunDir,
        uTime: this.uTime,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          // Drop translation so sky dome stays strictly at infinity with NDC z = 1.0 for Early-Z
          mat4 viewRot = mat4(mat3(viewMatrix));
          vec4 p = projectionMatrix * viewRot * vec4(position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tEnv;
        uniform float uMood;
        uniform vec3 uSunDir;
        uniform float uTime;
        varying vec3 vDir;
        ${SkySystem.SKY_PALETTE_GLSL}

        void main() {
          vec3 d = normalize(vDir);
          vec3 col = texture2D(tEnv, dirToParaboloidUV(d)).rgb;

          vec3 sunD = normalize(uSunDir);
          float cosT = max(0.0, dot(d, sunD));
          float angleDeg = degrees(acos(clamp(dot(d, sunD), -1.0, 1.0)));

          // Analytical radiant sun core (Sunset & Dawn)
          float sunVis = smoothstep(0.62, 0.0, uMood) * 0.95 + smoothstep(1.36, 2.0, uMood) * 1.0;
          if (sunVis > 0.01 && d.y > -0.02) {
            float disk = smoothstep(2.6, 1.4, angleDeg);
            float corona = exp(-angleDeg * 0.24) * 1.25;
            vec3 sunTint = uMood < 1.0 ? vec3(1.5, 0.96, 0.56) : vec3(1.55, 1.38, 1.04);
            col += sunTint * (disk * 2.8 + corona * 0.85) * sunVis;

            // Delicate 22° transparent atmospheric Ice Halo (sacred Shinkai optical wonder!)
            float halo22 = exp(-pow((angleDeg - 21.8) / 1.35, 2.0));
            // Tiny spectral prism rim (red inner, pale ice-cyan outer)
            float hR = exp(-pow((angleDeg - 20.9) / 0.9, 2.0));
            float hB = exp(-pow((angleDeg - 22.8) / 1.1, 2.0));
            vec3 haloCol = vec3(hR * 0.95, halo22 * 0.92, hB * 1.05);
            float dawnBoost = smoothstep(1.35, 2.0, uMood) * 0.65 + smoothstep(0.6, 0.0, uMood) * 0.35;
            col += haloCol * 0.14 * dawnBoost * smoothstep(-0.02, 0.08, d.y);
          }

          // Delicate razor-thin silver crescent moon in Starlit Night!
          float nightW = smoothstep(0.45, 0.98, uMood) * (1.0 - smoothstep(1.18, 1.65, uMood));
          if (nightW > 0.01) {
            vec3 moonDir = normalize(vec3(-0.34, 0.42, -0.84));
            vec3 up = normalize(cross(moonDir, vec3(1.0, 0.0, 0.0)));
            vec3 right = normalize(cross(up, moonDir));
            float mx = dot(d - moonDir, right) * 32.0;
            float my = dot(d - moonDir, up) * 32.0;
            float r1 = length(vec2(mx, my));
            float r2 = length(vec2(mx - 0.34, my - 0.14));
            float moonMask = smoothstep(1.02, 0.90, r1) * smoothstep(0.84, 0.96, r2);
            float moonGlow = exp(-r1 * 1.35) * 0.28;
            col += vec3(1.45, 1.48, 1.62) * moonMask * nightW * 1.5;
            col += vec3(0.45, 0.72, 1.05) * moonGlow * nightW;
          }

          // Subtle luminous horizon mist veil
          col += vec3(0.16, 0.28, 0.46) * (1.0 - smoothstep(-0.04, 0.08, d.y)) * 0.12 * cosT;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const domeMesh = new THREE.Mesh(domeGeo, this.domeMat);
    domeMesh.renderOrder = 50;
    domeMesh.frustumCulled = false;
    this.skyGroup.add(domeMesh);

    // 4. Sparkling Spectral Starfield (3,200 crisp stars with delicate cross-glint on brightest)
    this.starMat = this.buildStarfield();

    // 5. 1-DrawCall Hard-Edged Anime Cumulus Cloud Sea (22 curved instanced billboards!)
    const { mesh: cloudInst, mat: cloudMat } = this.buildCloudSea();
    this.cloudInst = cloudInst;
    this.cloudMat = cloudMat;
    this.skyGroup.add(this.cloudInst);

    // Prime SkyEnvRT once immediately so frame 0 is crystal clear!
    this.refreshEnv(renderer);
  }

  private bakeCloudAtlas(renderer: THREE.WebGLRenderer): void {
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0; float a = 0.52;
          for (int i = 0; i < 5; i++) {
            v += a * noise(p); p *= 2.08; a *= 0.5;
          }
          return v;
        }
        float puff(vec2 p, vec2 c, float r) {
          return length(p - c) - r;
        }
        float smin(float a, float b, float k) {
          float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
          return mix(b, a, h) - k * h * (1.0 - h);
        }
        void main() {
          // 2x2 atlas of distinct dramatic anime cumulus cloud towers
          vec2 cell = floor(vUv * 2.0);
          vec2 uv = fract(vUv * 2.0) * 2.0 - 1.0; // [-1, 1]
          float idx = cell.x + cell.y * 2.0;

          // Build sculpted bulbous silhouette using smooth-union circles
          float d = puff(uv, vec2(0.0, -0.18), 0.38);
          if (idx < 0.5) {
            // Tower cumulus
            d = smin(d, puff(uv, vec2(-0.36, -0.26), 0.30), 0.16);
            d = smin(d, puff(uv, vec2(0.38, -0.24), 0.31), 0.16);
            d = smin(d, puff(uv, vec2(-0.14, 0.12), 0.30), 0.18);
            d = smin(d, puff(uv, vec2(0.16, 0.24), 0.28), 0.18);
            d = smin(d, puff(uv, vec2(0.02, 0.44), 0.21), 0.16);
          } else if (idx < 1.5) {
            // Sweeping horizontal cloud bank
            d = smin(d, puff(uv, vec2(-0.48, -0.20), 0.32), 0.20);
            d = smin(d, puff(uv, vec2(0.46, -0.18), 0.34), 0.20);
            d = smin(d, puff(uv, vec2(-0.18, 0.06), 0.26), 0.16);
            d = smin(d, puff(uv, vec2(0.24, 0.08), 0.28), 0.16);
            d = smin(d, puff(uv, vec2(0.58, -0.02), 0.20), 0.14);
          } else if (idx < 2.5) {
            // Tall anvil sunlit cumulus
            d = smin(d, puff(uv, vec2(-0.30, -0.22), 0.30), 0.15);
            d = smin(d, puff(uv, vec2(0.32, -0.24), 0.28), 0.15);
            d = smin(d, puff(uv, vec2(-0.08, 0.18), 0.32), 0.16);
            d = smin(d, puff(uv, vec2(0.22, 0.32), 0.26), 0.16);
            d = smin(d, puff(uv, vec2(-0.28, 0.28), 0.22), 0.14);
          } else {
            // Wide airy stratocumulus veil
            d = smin(d, puff(uv, vec2(-0.52, -0.10), 0.28), 0.20);
            d = smin(d, puff(uv, vec2(0.50, -0.08), 0.26), 0.20);
            d = smin(d, puff(uv, vec2(-0.22, 0.10), 0.24), 0.18);
            d = smin(d, puff(uv, vec2(0.18, 0.06), 0.22), 0.18);
          }

          // Flat sunlit cloud base cutoff (iconic anime cumulus!)
          d = max(d, -(uv.y + 0.44));

          // Sculpt painterly bumpy edges via multi-octave FBM displacement
          float n = fbm(uv * 3.4 + cell * 7.3);
          float nFine = fbm(uv * 8.2 + cell * 3.1);
          float sdf = clamp(0.5 - (d + (n - 0.5) * 0.28 + (nFine - 0.5) * 0.08), 0.0, 1.0);

          float crown = clamp((uv.y + 0.42) * 0.92 + (n - 0.45) * 0.48, 0.0, 1.0);
          float billowAO = clamp(smoothstep(0.45, 0.92, sdf) * 0.6 + n * 0.45, 0.0, 1.0);
          gl_FragColor = vec4(sdf, crown, billowAO, nFine);
        }
      `,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    scene.add(q);
    const prevT = renderer.getRenderTarget();
    renderer.setRenderTarget(this.cloudAtlasRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevT);
    q.geometry.dispose();
    mat.dispose();
  }

  private buildStarfield(): THREE.ShaderMaterial {
    const count = 3200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const meta = new Float32Array(count * 3); // [size, seed, crossFlag]
    const palette = [
      new THREE.Color('#fff9ec'),
      new THREE.Color('#dff0ff'),
      new THREE.Color('#b6e0ff'),
      new THREE.Color('#ffe7c7'),
    ];
    let s = 202702;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const az = rnd() * Math.PI * 2;
      const el = Math.asin(Math.pow(rnd(), 0.7) * 0.96 + 0.04);
      const r = 180;
      pos[i * 3] = Math.cos(el) * Math.sin(az) * r;
      pos[i * 3 + 1] = Math.sin(el) * r;
      pos[i * 3 + 2] = Math.cos(el) * Math.cos(az) * r;

      const c = palette[Math.floor(rnd() * palette.length)];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;

      const isHero = rnd() < 0.036 ? 1 : 0;
      meta[i * 3] = isHero ? 5.2 + rnd() * 4.5 : 1.0 + Math.pow(rnd(), 2.6) * 3.0;
      meta[i * 3 + 1] = rnd();
      meta[i * 3 + 2] = isHero;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.uTime,
        uMood: this.uMood,
        uHighPulse: this.uHighPulse,
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec3 aMeta;
        uniform float uTime;
        uniform float uMood;
        uniform float uHighPulse;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vCross;
        void main() {
          vColor = aColor;
          vCross = aMeta.z;
          // Follow camera rotation at infinity
          mat4 viewRot = mat4(mat3(viewMatrix));
          vec4 p = projectionMatrix * viewRot * vec4(position, 1.0);
          gl_Position = p.xyww;

          float nightVis = smoothstep(0.22, 0.88, uMood) * (1.0 - smoothstep(1.42, 1.92, uMood) * 0.72);
          float hFade = smoothstep(10.0, 48.0, position.y);
          float tw = 0.72 + 0.28 * sin(uTime * (1.1 + aMeta.y * 2.2) + aMeta.y * 62.83);
          float spark = step(0.92, fract(aMeta.y * 23.1 + floor(uTime * 0.75) * 0.31)) * uHighPulse;

          gl_PointSize = clamp(aMeta.x * (1.0 + spark * 0.5), 1.0, 14.0);
          vAlpha = nightVis * hFade * tw * (0.48 + spark * 0.9);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vCross;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float core = exp(-d * d * 13.0);
          float halo = exp(-d * 4.0) * 0.32;
          float crossRay = vCross > 0.5
            ? (exp(-abs(p.y) * 28.0) + exp(-abs(p.x) * 28.0)) * exp(-d * 2.5) * 0.52
            : 0.0;
          float shape = core + halo + crossRay;
          vec3 col = vColor * 2.15; // Triggers crisp selective bloom on stars!
          gl_FragColor = vec4(col * shape * vAlpha, shape * vAlpha);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 51;
    pts.frustumCulled = false;
    this.skyGroup.add(pts);
    return mat;
  }

  private buildCloudSea(): { mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial } {
    const count = 22;
    const baseGeo = new THREE.PlaneGeometry(1, 1, 2, 1);

    const aData = new Float32Array(count * 4); // [angle, radius, y, scale]
    const aMisc = new Float32Array(count * 3); // [cellIdx 0..3, aspect, seed]

    let s = 552027;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      // Spread richly across the entire forward & side 280° horizon ring for 110° orbit parallax!
      const angle = ((i / count) - 0.5) * Math.PI * 1.78 - Math.PI * 0.5 + (rnd() - 0.5) * 0.14;
      const radius = 112 + rnd() * 58;
      const y = 7.5 + rnd() * 13.5;
      const scale = 28 + rnd() * 26;
      aData[i * 4] = angle;
      aData[i * 4 + 1] = radius;
      aData[i * 4 + 2] = y;
      aData[i * 4 + 3] = scale;

      aMisc[i * 3] = Math.floor(rnd() * 4);
      aMisc[i * 3 + 1] = 1.65 + rnd() * 0.95; // wide dramatic horizon cumulus proportion
      aMisc[i * 3 + 2] = rnd();
    }

    baseGeo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    baseGeo.setAttribute('aMisc', new THREE.InstancedBufferAttribute(aMisc, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        tAtlas: { value: this.cloudAtlasRT.texture },
        uTime: this.uTime,
        uMood: this.uMood,
        uSunDir: this.uSunDir,
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute vec3 aMisc;
        uniform float uTime;
        varying vec2 vAtlasUv;
        varying vec2 vLocalUv;
        varying vec3 vWorldPos;
        varying float vSeed;

        void main() {
          vLocalUv = uv;
          vSeed = aMisc.z;
          // Sub-tile in 2x2 SDF cloud atlas
          float cellIdx = aMisc.x;
          vec2 cell = vec2(mod(cellIdx, 2.0), floor(cellIdx * 0.5));
          vAtlasUv = (cell + uv) * 0.5;

          float ang = aData.x + sin(uTime * 0.009 + aMisc.z * 12.0) * 0.025;
          vec3 center = vec3(cos(ang) * aData.y, aData.y * 0.0 + aData.z, sin(ang) * aData.y);

          // Billboard facing inward toward origin with gentle wrap curvature
          vec3 toCenter = normalize(vec3(-center.x, 0.0, -center.z));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCenter));
          vec3 wp = center + right * (position.x * aData.w * aMisc.y) + vec3(0.0, position.y * aData.w * 0.68, 0.0);

          vWorldPos = wp;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tAtlas;
        uniform float uMood;
        uniform vec3 uSunDir;
        varying vec2 vAtlasUv;
        varying vec2 vLocalUv;
        varying vec3 vWorldPos;
        varying float vSeed;

        void main() {
          vec4 tex = texture2D(tAtlas, vAtlasUv);
          float sdf = tex.r;
          float crown = tex.g;
          float ao = tex.b;

          // Razor-sharp anime painted cloud contour (zero blurry grey!)
          float aa = max(0.015, fwidth(sdf));
          float alpha = smoothstep(0.49 - aa, 0.51 + aa, sdf);
          if (alpha < 0.01) discard;

          vec3 dir = normalize(vWorldPos);
          float sunDot = max(0.0, dot(dir, normalize(uSunDir)));

          // Exact Shinkai cloud palette: cool saturated shadow belly + radiant white-gold lit top!
          vec3 shadow0 = vec3(0.18, 0.16, 0.44); // Sunset lilac-indigo belly
          vec3 lit0    = vec3(1.12, 0.66, 0.46); // Sunset peach-gold crown
          vec3 rim0    = vec3(1.52, 1.15, 0.78); // Blinding sunset silver lining

          vec3 shadow1 = vec3(0.014, 0.042, 0.135); // Starlit night sapphire belly
          vec3 lit1    = vec3(0.085, 0.215, 0.440); // Cool moonlight rim
          vec3 rim1    = vec3(0.42, 0.72, 1.08);

          vec3 shadow2 = vec3(0.19, 0.36, 0.66); // Dawn ice-lake cobalt belly
          vec3 lit2    = vec3(1.06, 1.02, 0.96); // Radiant sunlit white top
          vec3 rim2    = vec3(1.62, 1.44, 1.10); // Pure champagne sunrise rim

          vec3 shadowCol, litCol, rimCol;
          if (uMood < 1.0) {
            float k = smoothstep(0.0, 1.0, uMood);
            shadowCol = mix(shadow0, shadow1, k);
            litCol = mix(lit0, lit1, k);
            rimCol = mix(rim0, rim1, k);
          } else {
            float k = smoothstep(1.0, 2.0, uMood);
            shadowCol = mix(shadow1, shadow2, k);
            litCol = mix(lit1, lit2, k);
            rimCol = mix(rim1, rim2, k);
          }

          // Three-band anime cel shading + crisp silver lining edge!
          float litMask = smoothstep(0.28, 0.72, crown * 0.85 + sunDot * 0.42 + ao * 0.18);
          float silverLine = (1.0 - smoothstep(0.50, 0.64, sdf)) * (0.45 + 0.75 * pow(sunDot, 2.0) + crown * 0.35);

          vec3 col = mix(shadowCol, litCol, litMask);
          col = mix(col, rimCol, clamp(silverLine * 1.15, 0.0, 1.0));

          // Gently soften very bottom flat base into horizon mist
          float baseFade = smoothstep(0.04, 0.18, vLocalUv.y);
          float nightAlpha = mix(0.92, 0.48, smoothstep(0.4, 1.0, uMood) * (1.0 - smoothstep(1.2, 1.85, uMood)));
          gl_FragColor = vec4(col, alpha * baseFade * nightAlpha);
        }
      `,
    });

    const mesh = new THREE.InstancedMesh(baseGeo, mat, count);
    mesh.renderOrder = 55;
    mesh.frustumCulled = false;
    return { mesh, mat };
  }

  public getSunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  public refreshEnv(renderer: THREE.WebGLRenderer): void {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.envRenderTarget);
    renderer.render(this.envScene, this.envCam);
    renderer.setRenderTarget(prev);
  }

  public update(renderer: THREE.WebGLRenderer, time: number, mood: number, bass: number, highPulse: number): void {
    this.uTime.value = time;
    this.uMood.value = mood;
    this.uBass.value = bass;
    this.uHighPulse.value = highPulse;

    // Choreograph sun/light arc smoothly across sunset -> night -> dawn
    if (mood < 1.0) {
      const t = mood;
      this.tmpSun.set(THREE.MathUtils.lerp(0.24, 0.08, t), THREE.MathUtils.lerp(0.11, 0.02, t), -0.96).normalize();
    } else {
      const t = mood - 1.0;
      this.tmpSun.set(THREE.MathUtils.lerp(-0.22, 0.28, t), THREE.MathUtils.lerp(0.02, 0.14, t), -0.95).normalize();
    }
    this.sunDir.copy(this.tmpSun);

    // Refresh SkyEnvRT every 2nd frame (~30Hz, visually indistinguishable & cuts GPU cost in half!)
    this.envFrameToggle = (this.envFrameToggle + 1) & 1;
    if (this.envFrameToggle === 0) {
      this.refreshEnv(renderer);
    }
  }

  public dispose(): void {
    this.envRenderTarget.dispose();
    this.cloudAtlasRT.dispose();
    this.envSkyMat.dispose();
    this.domeMat.dispose();
    this.cloudMat.dispose();
    this.starMat.dispose();
  }
}
