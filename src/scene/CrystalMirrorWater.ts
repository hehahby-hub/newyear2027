import * as THREE from 'three';

const MAX_RIPPLES = 12;

/**
 * Shared seabed height function so UnderwaterWorld corals & seagrass root accurately onto ridges.
 */
export function sampleSeabedY(x: number, z: number): number {
  const mound =
    Math.sin(x * 0.085) * Math.cos(z * 0.075) * 1.45 +
    Math.sin(x * 0.19 + z * 0.14) * 0.68 +
    Math.cos(x * 0.045 - z * 0.06) * 0.95;
  return -13.2 + mound;
}

/**
 * 3.0 Dual-State Cinema Water Engine:
 * - Pre-bakes two seamless 512x512 tileable GPU textures at startup (~3ms, 0KB network):
 *     1. normalRT: Periodic multi-frequency tangent-space ocean normal map
 *     2. causticRT: Seamless dual-octave organic Voronoi cellular caustics (zero grid artifacts!)
 * - Double-sided physical water surface (96x96 with gentle Gerstner swells):
 *     * Above water (gl_FrontFacing): 4-layer scrolled normal blending + SkyEnvRT cloud/aurora mirror
 *       + discrete GGX diamond star glitter + 12-slot ripple pool + double-tap "blue tears" wave
 *     * Below water (!gl_FrontFacing): Physical Snell's Window refracting starlight sky above
 *       surrounded by deep sapphire total internal reflection!
 * - Sculpted undulating seabed floor with RGB chromatic-dispersion Voronoi caustics.
 */
export class CrystalMirrorWater {
  public readonly floorMesh: THREE.Mesh;
  public readonly surfaceMesh: THREE.Mesh;
  private readonly normalRT: THREE.WebGLRenderTarget;
  private readonly causticRT: THREE.WebGLRenderTarget;
  private readonly floorMat: THREE.ShaderMaterial;
  private readonly surfaceMat: THREE.ShaderMaterial;

  // Zero-GC ripple ring buffer
  private readonly rippleVecs: THREE.Vector4[] = [];
  private readonly rippleMeta: THREE.Vector2[] = [];
  private rippleHead = 0;

  private readonly wakeA = new THREE.Vector4(0, 0, -999, 0);
  private readonly wakeB = new THREE.Vector4(0, 0, -999, 0);
  private readonly blueTear = new THREE.Vector4(0, 0, -999, 0);

  constructor(renderer: THREE.WebGLRenderer, envTex: THREE.Texture, sunDir: THREE.Vector3) {
    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.rippleVecs.push(new THREE.Vector4(0, 0, -999, 0));
      this.rippleMeta.push(new THREE.Vector2(0, 0));
    }

    // 1. Pre-bake seamless 512x512 Ocean Normal Map
    this.normalRT = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.bakeSeamlessNormal(renderer);

    // 2. Pre-bake seamless 512x512 Organic Voronoi Caustics Map
    this.causticRT = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.bakeSeamlessCaustics(renderer);

    // 3. Sculpted Undulating Seabed Floor (renderOrder = 10)
    const floorGeo = new THREE.PlaneGeometry(520, 520, 96, 96);
    floorGeo.rotateX(-Math.PI / 2);
    const fPos = floorGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const x = fPos.getX(i);
      const z = fPos.getZ(i);
      const r = Math.hypot(x, z);
      const rimLift = Math.max(0, (r - 58) / 110);
      fPos.setY(i, Math.min(-2.2, sampleSeabedY(x, z) + Math.min(9.5, rimLift * rimLift * 10.0)));
    }
    floorGeo.computeVertexNormals();

    this.floorMat = new THREE.ShaderMaterial({
      uniforms: {
        tCaustic: { value: this.causticRT.texture },
        uTime: { value: 0 },
        uMood: { value: 0 },
        uCausticBoost: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tCaustic;
        uniform float uTime;
        uniform float uMood;
        uniform float uCausticBoost;
        uniform vec3 uCamPos;
        varying vec3 vWorldPos;
        varying vec3 vNormal;

        void main() {
          float dist = length(vWorldPos.xz - uCamPos.xz);
          float fade = exp(-dist * 0.017);

          // Rich deep ocean floor colors (never flat black!)
          vec3 base0 = vec3(0.016, 0.048, 0.145);
          vec3 base1 = vec3(0.008, 0.036, 0.118);
          vec3 base2 = vec3(0.016, 0.095, 0.215);
          vec3 base = uMood < 1.0 ? mix(base0, base1, uMood) : mix(base1, base2, uMood - 1.0);

          // Slope shading gives sand ridges real sculptural depth
          float ridgeLight = 0.65 + 0.55 * clamp(dot(normalize(vNormal), normalize(vec3(0.28, 0.90, -0.32))), 0.0, 1.0);
          base *= ridgeLight;

          // Subtle organic seabed sand variation
          vec2 uv1 = vWorldPos.xz * 0.048 + vec2(uTime * 0.014, -uTime * 0.011);
          vec2 uv2 = vWorldPos.xz * 0.072 + vec2(-uTime * 0.012, uTime * 0.016);

          // RGB chromatic dispersion Voronoi caustics!
          float cR = texture2D(tCaustic, uv1 + vec2(0.003, 0.0)).r * 0.65 + texture2D(tCaustic, uv2 + vec2(0.0, 0.003)).r * 0.55;
          float cG = texture2D(tCaustic, uv1).r * 0.65 + texture2D(tCaustic, uv2).r * 0.55;
          float cB = texture2D(tCaustic, uv1 - vec2(0.003, 0.0)).r * 0.65 + texture2D(tCaustic, uv2 - vec2(0.0, 0.003)).r * 0.55;
          vec3 caustic = pow(clamp(vec3(cR, cG, cB), 0.0, 1.5), vec3(1.8)) * fade;

          vec3 tint = mix(vec3(0.24, 0.78, 1.05), vec3(0.95, 0.88, 0.68), smoothstep(1.2, 2.0, uMood) * 0.55);
          base += caustic * tint * (0.14 + uCausticBoost * 0.62);

          // Distance underwater mist blend
          vec3 fogCol = mix(vec3(0.006, 0.028, 0.095), vec3(0.014, 0.068, 0.165), smoothstep(1.0, 2.0, uMood));
          float fog = smoothstep(26.0, 130.0, dist);
          base = mix(base, fogCol, fog * 0.88);

          gl_FragColor = vec4(base, 1.0);
        }
      `,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    this.floorMesh.renderOrder = 10;
    this.floorMesh.frustumCulled = false;

    // 4. Double-Sided Physical Water Surface (wide horizon plane, zero distant cutoff edge!)
    const surfGeo = new THREE.PlaneGeometry(1200, 1200, 96, 96);
    surfGeo.rotateX(-Math.PI / 2);

    this.surfaceMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tEnv: { value: envTex },
        tNormal: { value: this.normalRT.texture },
        tCaustic: { value: this.causticRT.texture },
        uSunDir: { value: sunDir },
        uTime: { value: 0 },
        uMood: { value: 0 },
        uMirrorBoost: { value: 0.25 },
        uCamPos: { value: new THREE.Vector3() },
        uRipples: { value: this.rippleVecs },
        uRippleMeta: { value: this.rippleMeta },
        uWakeA: { value: this.wakeA },
        uWakeB: { value: this.wakeB },
        uBlueTear: { value: this.blueTear },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uCamPos;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;

        // Soft multi-directional Gerstner swell (amplitude tapers gently near distant horizon)
        void addGerstner(vec2 p, vec2 dir, float freq, float amp, float speed, inout vec3 disp, inout vec2 slope) {
          float ph = dot(p, dir) * freq + uTime * speed;
          float s = sin(ph);
          float c = cos(ph);
          disp.y += s * amp;
          disp.xz += dir * c * amp * 0.42;
          slope += dir * c * freq * amp;
        }

        void main() {
          vec4 baseWp = modelMatrix * vec4(position, 1.0);
          float dist = length(baseWp.xz - uCamPos.xz);
          float att = exp(-dist * 0.012);

          vec3 disp = vec3(0.0);
          vec2 slope = vec2(0.0);
          addGerstner(baseWp.xz, normalize(vec2(0.86, 0.51)), 0.14, 0.14 * att, 0.92, disp, slope);
          addGerstner(baseWp.xz, normalize(vec2(-0.42, 0.91)), 0.23, 0.08 * att, 1.24, disp, slope);
          addGerstner(baseWp.xz, normalize(vec2(0.32, -0.95)), 0.37, 0.04 * att, 1.56, disp, slope);

          vec4 wp = baseWp + vec4(disp, 0.0);
          vWorldPos = wp.xyz;
          vWaveSlope = slope;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tEnv;
        uniform sampler2D tNormal;
        uniform sampler2D tCaustic;
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform float uMood;
        uniform float uMirrorBoost;
        uniform vec3 uCamPos;
        uniform vec4 uRipples[${MAX_RIPPLES}];
        uniform vec2 uRippleMeta[${MAX_RIPPLES}];
        uniform vec4 uWakeA;
        uniform vec4 uWakeB;
        uniform vec4 uBlueTear;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;

        vec2 dirToParaboloidUV(vec3 d) {
          float denom = max(0.08, 1.0 + d.y);
          return clamp((d.xz / denom) * 0.46 + 0.5, 0.004, 0.996);
        }

        // 4-layer rotated organic normal sampling (zero orthogonal grid/washboard lines!)
        vec3 sampleOceanNormal(vec2 xz, float distFade) {
          mat2 r1 = mat2(0.84, -0.54, 0.54, 0.84);
          mat2 r2 = mat2(0.36, 0.93, -0.93, 0.36);
          mat2 r3 = mat2(-0.72, 0.69, -0.69, -0.72);
          vec2 n1 = texture2D(tNormal, xz * 0.022 + vec2(uTime * 0.014, uTime * 0.009)).xy * 2.0 - 1.0;
          vec2 n2 = texture2D(tNormal, (r1 * xz) * 0.043 + vec2(-uTime * 0.019, uTime * 0.012)).xy * 2.0 - 1.0;
          vec2 n3 = texture2D(tNormal, (r2 * xz) * 0.088 + vec2(uTime * 0.024, -uTime * 0.016)).xy * 2.0 - 1.0;
          vec2 n4 = texture2D(tNormal, (r3 * xz) * 0.165 + vec2(-uTime * 0.020, -uTime * 0.026)).xy * 2.0 - 1.0;
          vec2 grad = (n1 * 0.38 + n2 * 0.28 + n3 * 0.20 + n4 * 0.14) * (0.026 + 0.044 * distFade);
          grad += vWaveSlope * 0.20;
          return normalize(vec3(-grad.x, 1.0, -grad.y));
        }

        void main() {
          vec2 xz = vWorldPos.xz;
          float dist = length(vWorldPos - uCamPos);
          float distFade = exp(-dist * 0.0095);
          vec3 N = sampleOceanNormal(xz, distFade);

          // =========================================================================
          // UNDERWATER SIDE: Physical Snell's Window looking UP at the sky & stars!
          // =========================================================================
          if (!gl_FrontFacing) {
            vec3 V = normalize(uCamPos - vWorldPos); // pointing down toward submerged camera
            vec3 Nd = -N; // normal pointing downward into water
            float cosI = clamp(dot(Nd, V), 0.0, 1.0);

            // Critical angle for water (n=1.333) -> air (n=1.0): sin(theta_c) = 0.75 -> cos(theta_c) = 0.661
            vec3 refrDir = refract(-V, Nd, 1.0 / 1.333);
            bool totalInternal = length(refrDir) < 0.001;
            float snellMask = smoothstep(0.56, 0.76, cosI) * (totalInternal ? 0.0 : 1.0);

            vec3 skyThrough = vec3(0.0);
            if (snellMask > 0.005) {
              vec3 upDir = normalize(vec3(refrDir.x * 1.15, max(0.05, abs(refrDir.y)), refrDir.z * 1.15));
              skyThrough = texture2D(tEnv, dirToParaboloidUV(upDir)).rgb;
              // Crisp sun/moon sparkle right inside Snell's window
              vec3 sDir = normalize(uSunDir);
              float sGlow = pow(max(0.0, dot(upDir, sDir)), 18.0);
              skyThrough += vec3(1.15, 0.96, 0.78) * sGlow * 0.65;
            }

            // Rippling caustic shimmer ringing the Snell's Window edge
            float cTex = texture2D(tCaustic, xz * 0.068 + vec2(uTime * 0.032, -uTime * 0.024)).r;
            vec3 tirBase = mix(vec3(0.012, 0.088, 0.215), vec3(0.032, 0.165, 0.345), smoothstep(0.8, 2.0, uMood));
            vec3 tirCol = tirBase + vec3(0.24, 0.80, 1.08) * pow(cTex, 1.6) * 0.42;

            // Bright aquamarine Fresnel ring right along the critical boundary!
            float ring = exp(-pow((cosI - 0.66) / 0.085, 2.0));
            vec3 col = mix(tirCol, skyThrough * 1.12, snellMask) + vec3(0.42, 0.92, 1.25) * ring * 0.28;

            float fog = smoothstep(26.0, 118.0, dist);
            col = mix(col, vec3(0.008, 0.038, 0.115), fog * 0.88);
            float alpha = mix(0.84, 0.96, snellMask * 0.5 + fog * 0.5);
            gl_FragColor = vec4(col * alpha, alpha);
            return;
          }

          // =========================================================================
          // ABOVE WATER SIDE: Silky Gemstone Sky Mirror + Ripples + Blue Tears
          // =========================================================================
          vec2 extraGrad = vec2(0.0);
          vec3 rippleGlow = vec3(0.0);
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 6.8 && rp.w > 0.001) {
              vec2 dVec = xz - rp.xy;
              float r = length(dVec) + 1e-4;
              float delta = r - age * 6.5;
              float env = exp(-delta * delta * 0.68) * exp(-age * 0.56) * rp.w;
              float crest = max(0.0, sin(delta * 4.4)) * env;
              float deriv = cos(delta * 4.4) * 4.4 * env;
              extraGrad += (dVec / r) * deriv * 0.032;

              vec3 rCol = mix(vec3(1.12, 0.86, 0.56), vec3(0.32, 0.88, 1.28), uRippleMeta[i].x);
              rippleGlow += rCol * crest * 1.05;
            }
          }

          // Double-tap expansive luminous "Blue Tears" tidal ring
          vec3 tearGlow = vec3(0.0);
          float tearAge = uTime - uBlueTear.z;
          if (tearAge > 0.0 && tearAge < 7.5 && uBlueTear.w > 0.01) {
            vec2 td = xz - uBlueTear.xy;
            float tr = length(td);
            float w1 = exp(-pow(tr - tearAge * 8.2, 2.0) / 14.0);
            float w2 = exp(-pow(tr - (tearAge * 6.4 - 4.2), 2.0) / 18.0);
            float sparkle = texture2D(tCaustic, xz * 0.14 + vec2(uTime * 0.04, -uTime * 0.03)).r;
            tearGlow = vec3(0.18, 0.86, 1.38) * (w1 + w2 * 0.68) * (0.55 + 0.95 * sparkle) * exp(-tearAge * 0.34) * uBlueTear.w;
          }

          N = normalize(vec3(N.x - extraGrad.x, N.y, N.z - extraGrad.y));
          vec3 V = normalize(uCamPos - vWorldPos);
          float NoV = clamp(dot(N, V), 0.0, 1.0);

          float fPhys = 0.06 + 0.92 * pow(1.0 - NoV, 3.0);
          float fresnel = clamp(mix(fPhys, 0.22 + 0.76 * pow(1.0 - NoV, 2.1), uMirrorBoost), 0.08, 0.96);

          // SkyEnvRT lookup reflects volumetric clouds, Milky Way & silk aurora!
          vec3 R = reflect(-V, N);
          R.y = max(0.002, R.y);
          vec3 skyRefl = texture2D(tEnv, dirToParaboloidUV(R)).rgb;

          // Deep jewel-toned water body tint seen through low-Fresnel grazing angles
          vec3 body0 = vec3(0.025, 0.038, 0.115);
          vec3 body1 = vec3(0.008, 0.028, 0.088);
          vec3 body2 = vec3(0.018, 0.088, 0.185);
          vec3 bodyCol = uMood < 1.0 ? mix(body0, body1, uMood) : mix(body1, body2, uMood - 1.0);

          // Fine diamond pinpoint star/sun glitter glints (GGX-like dual sharp lobes)
          vec2 gN = texture2D(tNormal, xz * 0.42 + vec2(uTime * 0.045, -uTime * 0.038)).xy * 2.0 - 1.0;
          vec3 Nglint = normalize(vec3(-gN.x * 0.22 + N.x, 1.0, -gN.y * 0.22 + N.z));
          vec3 H = normalize(V + normalize(uSunDir));
          float NoH = max(0.0, dot(Nglint, H));
          float specSharp = pow(NoH, 260.0) * 4.2 + pow(NoH, 52.0) * 0.34;
          float sunVis = smoothstep(0.62, 0.0, uMood) * 0.95 + smoothstep(1.30, 2.0, uMood) * 1.05;
          vec3 glintCol = uMood < 1.0 ? vec3(1.24, 0.68, 0.34) : vec3(1.28, 1.02, 0.68);
          vec3 sunGlitter = glintCol * specSharp * sunVis * (0.28 + 0.72 * distFade);

          // Breach wake ("blue tears" halo ring)
          vec3 wakeGlow = vec3(0.0);
          float ageA = uTime - uWakeA.z;
          if (ageA > 0.0 && ageA < 6.0 && uWakeA.w > 0.01) {
            float d = length(xz - uWakeA.xy);
            float ring = exp(-pow(d - (2.6 + ageA * 2.4), 2.0) / 3.8);
            wakeGlow += vec3(0.28, 0.92, 1.32) * ring * exp(-ageA * 0.54) * uWakeA.w;
          }
          float ageB = uTime - uWakeB.z;
          if (ageB > 0.0 && ageB < 6.0 && uWakeB.w > 0.01) {
            float d = length(xz - uWakeB.xy);
            float ring = exp(-pow(d - (2.2 + ageB * 2.0), 2.0) / 3.4);
            wakeGlow += vec3(0.32, 0.90, 1.30) * ring * exp(-ageB * 0.58) * uWakeB.w;
          }

          float fogAmt = smoothstep(72.0, 185.0, dist);
          vec3 horizCol = texture2D(tEnv, dirToParaboloidUV(normalize(vec3(vWorldPos.x, 0.02, vWorldPos.z)))).rgb;

          vec3 col = mix(bodyCol * 0.55, skyRefl, fresnel) + sunGlitter + rippleGlow * (0.45 + 0.55 * distFade) + wakeGlow + tearGlow;
          col = mix(col, horizCol, fogAmt * 0.88);
          float alpha = mix(clamp(fresnel + 0.16, 0.18, 0.97), 1.0, fogAmt * 0.88);

          // Premultiplied alpha output
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
    });

    this.surfaceMesh = new THREE.Mesh(surfGeo, this.surfaceMat);
    this.surfaceMesh.position.y = 0;
    this.surfaceMesh.renderOrder = 30;
    this.surfaceMesh.frustumCulled = false;
  }

  private bakeSeamlessNormal(renderer: THREE.WebGLRenderer): void {
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }
        // Strictly periodic tileable smooth value noise (ZERO orthogonal grid lines!)
        float periodicNoise(vec2 uv, float period) {
          vec2 p = uv * period;
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 i00 = mod(i, period);
          vec2 i10 = mod(i + vec2(1.0, 0.0), period);
          vec2 i01 = mod(i + vec2(0.0, 1.0), period);
          vec2 i11 = mod(i + vec2(1.0, 1.0), period);
          return mix(
            mix(hash21(i00), hash21(i10), u.x),
            mix(hash21(i01), hash21(i11), u.x),
            u.y
          );
        }
        float waveH(vec2 uv) {
          float h = 0.0;
          h += periodicNoise(uv + vec2(0.11, 0.27), 4.0) * 0.42;
          h += periodicNoise(uv + vec2(0.63, 0.14), 8.0) * 0.26;
          h += periodicNoise(uv + vec2(0.29, 0.71), 16.0) * 0.15;
          h += periodicNoise(uv + vec2(0.84, 0.42), 32.0) * 0.08;
          return h;
        }
        void main() {
          float eps = 1.0 / 512.0;
          float hx = waveH(vUv + vec2(eps, 0.0)) - waveH(vUv - vec2(eps, 0.0));
          float hy = waveH(vUv + vec2(0.0, eps)) - waveH(vUv - vec2(0.0, eps));
          vec3 n = normalize(vec3(-hx * 26.0, -hy * 26.0, 1.0));
          gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
        }
      `,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    scene.add(q);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.normalRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    q.geometry.dispose();
    mat.dispose();
  }

  private bakeSeamlessCaustics(renderer: THREE.WebGLRenderer): void {
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        vec2 hash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453);
        }
        // Seamless tileable Voronoi edge-distance caustics
        float voronoiEdge(vec2 uv, float period) {
          vec2 p = uv * period;
          vec2 ip = floor(p);
          vec2 fp = fract(p);
          float f1 = 8.0;
          float f2 = 8.0;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec2 nb = vec2(float(x), float(y));
              vec2 cell = mod(ip + nb, period);
              vec2 pt = nb + 0.14 + 0.72 * hash22(cell);
              float d = length(pt - fp);
              if (d < f1) { f2 = f1; f1 = d; }
              else if (d < f2) { f2 = d; }
            }
          }
          // Thin luminous water-lens ridge where cells meet (organic caustics!)
          return exp(-(f2 - f1) * 7.8);
        }
        void main() {
          float c1 = voronoiEdge(vUv, 7.0);
          float c2 = voronoiEdge(vUv + vec2(0.37, 0.61), 13.0) * 0.55;
          float c = clamp(c1 * 0.78 + c2 * 0.62, 0.0, 1.0);
          gl_FragColor = vec4(c, c, c, 1.0);
        }
      `,
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    scene.add(q);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.causticRT);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    q.geometry.dispose();
    mat.dispose();
  }

  public addRipple(x: number, z: number, time: number, strength = 0.9, hueMix = 0.3): void {
    this.rippleVecs[this.rippleHead].set(x, z, time, strength);
    this.rippleMeta[this.rippleHead].set(hueMix, 0);
    this.rippleHead = (this.rippleHead + 1) % MAX_RIPPLES;
  }

  public triggerBlueTear(x: number, z: number, time: number, strength = 1.2): void {
    this.blueTear.set(x, z, time, strength);
  }

  public setWakeA(x: number, z: number, time: number, strength = 1.0): void {
    this.wakeA.set(x, z, time, strength);
  }

  public setWakeB(x: number, z: number, time: number, strength = 1.0): void {
    this.wakeB.set(x, z, time, strength);
  }

  public clearWakes(): void {
    this.wakeA.set(0, 0, -999, 0);
    this.wakeB.set(0, 0, -999, 0);
    this.blueTear.set(0, 0, -999, 0);
  }

  public update(time: number, mood: number, mirrorBoost: number, causticBoost: number, camera: THREE.PerspectiveCamera): void {
    this.floorMat.uniforms.uTime.value = time;
    this.floorMat.uniforms.uMood.value = mood;
    this.floorMat.uniforms.uCausticBoost.value = causticBoost;
    this.floorMat.uniforms.uCamPos.value.copy(camera.position);

    this.surfaceMat.uniforms.uTime.value = time;
    this.surfaceMat.uniforms.uMood.value = mood;
    this.surfaceMat.uniforms.uMirrorBoost.value = mirrorBoost;
    this.surfaceMat.uniforms.uCamPos.value.copy(camera.position);
  }

  public dispose(): void {
    this.normalRT.dispose();
    this.causticRT.dispose();
    this.floorMesh.geometry.dispose();
    this.floorMat.dispose();
    this.surfaceMesh.geometry.dispose();
    this.surfaceMat.dispose();
  }
}
