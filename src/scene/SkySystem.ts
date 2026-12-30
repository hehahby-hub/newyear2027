import * as THREE from 'three';

/**
 * 3.1 Cinema-Grade Luminous Sky & Smooth Sculptural 3D Volumetric Cloud Engine:
 * - Solid glowing Gaussian sun core (zero hollow-ring tonemap artifacts!)
 * - Soft, restrained silver atmospheric halo (no gaudy thick rainbow band)
 * - Rich saturated twilight-violet / crimson-amber sunset, deep sapphire night, warm amber-cobalt dawn
 * - Smooth 3D Volumetric Raymarched Clouds with 5-tap spatial bilateral soften pass in composite
 *   (completely eliminates dotted stipple noise & flat horizontal bottom band!)
 * - Synced lightweight clouds & silk aurora in SkyEnvRT so water mirrors them seamlessly.
 */
export class SkySystem {
  public readonly skyGroup = new THREE.Group();
  public readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly cloudRT: THREE.WebGLRenderTarget;

  private readonly envScene = new THREE.Scene();
  private readonly cloudScene = new THREE.Scene();
  private readonly orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private readonly envSkyMat: THREE.ShaderMaterial;
  private readonly cloudRayMat: THREE.ShaderMaterial;
  private readonly cloudCompMat: THREE.ShaderMaterial;
  private readonly domeMat: THREE.ShaderMaterial;
  private readonly starMat: THREE.ShaderMaterial;
  private readonly auroraMat: THREE.ShaderMaterial;
  private readonly constellationMat: THREE.ShaderMaterial;

  private readonly sunDir = new THREE.Vector3(0.20, 0.14, -0.97).normalize();
  private envFrameToggle = 0;
  private cloudScale = 0.5;
  private cloudSteps = 28;

  private readonly uTime = { value: 0 };
  private readonly uMood = { value: 0 };
  private readonly uSunDir = { value: this.sunDir };
  private readonly uHighPulse = { value: 0 };
  private readonly uBass = { value: 0 };
  private readonly uCamPos = { value: new THREE.Vector3(0, 19.5, 28) };
  private readonly uInvProj = { value: new THREE.Matrix4() };
  private readonly uCamWorld = { value: new THREE.Matrix4() };
  private readonly uCloudSteps = { value: 28 };
  private readonly uCloudVis = { value: 1 };
  private readonly uTexelSize = { value: new THREE.Vector2(1 / 480, 1 / 270) };

  private readonly tmpSun = new THREE.Vector3();

  private static readonly SKY_PALETTE_GLSL = /* glsl */ `
    void sampleCinemaPalette(
      float mood,
      out vec3 zenith,
      out vec3 mid,
      out vec3 horizon,
      out vec3 sunCol
    ) {
      float pZ = clamp(mood + 0.08, 0.0, 2.0);
      float pM = clamp(mood, 0.0, 2.0);
      float pH = clamp(mood - 0.08, 0.0, 2.0);

      // Rich deep gemstone blues & purples (vivid color, never milky!)
      vec3 z0 = vec3(0.014, 0.052, 0.255); // Deep sunset ultramarine
      vec3 z1 = vec3(0.008, 0.022, 0.125); // Royal twilight indigo
      vec3 z2 = vec3(0.003, 0.011, 0.052); // Deep gemstone starlit midnight
      vec3 z3 = vec3(0.010, 0.055, 0.215); // Pre-dawn sapphire
      vec3 z4 = vec3(0.018, 0.115, 0.395); // Clear cobalt sky

      if (pZ < 0.5) zenith = mix(z0, z1, smoothstep(0.0, 0.5, pZ));
      else if (pZ < 1.0) zenith = mix(z1, z2, smoothstep(0.5, 1.0, pZ));
      else if (pZ < 1.5) zenith = mix(z2, z3, smoothstep(1.0, 1.5, pZ));
      else zenith = mix(z3, z4, smoothstep(1.5, 2.0, pZ));

      vec3 m0 = vec3(0.215, 0.088, 0.395); // Rich wisteria-violet
      vec3 m1 = vec3(0.068, 0.052, 0.265); // Deep iris twilight bridge
      vec3 m2 = vec3(0.010, 0.036, 0.132); // Velvet indigo
      vec3 m3 = vec3(0.038, 0.165, 0.455); // Glacial pre-dawn blue
      vec3 m4 = vec3(0.078, 0.285, 0.635); // Cerulean sky

      if (pM < 0.5) mid = mix(m0, m1, smoothstep(0.0, 0.5, pM));
      else if (pM < 1.0) mid = mix(m1, m2, smoothstep(0.5, 1.0, pM));
      else if (pM < 1.5) mid = mix(m2, m3, smoothstep(1.0, 1.5, pM));
      else mid = mix(m3, m4, smoothstep(1.5, 2.0, pM));

      vec3 h0 = vec3(0.82, 0.235, 0.135);  // Fiery sunset crimson-amber
      vec3 h1 = vec3(0.52, 0.105, 0.275);  // Magenta-rose twilight bridge
      vec3 h2 = vec3(0.026, 0.082, 0.225); // Crisp night sapphire horizon
      vec3 h3 = vec3(0.16, 0.39, 0.58);    // Ice pre-dawn blush
      vec3 h4 = vec3(0.86, 0.525, 0.285);  // Warm silk amber-gold dawn

      if (pH < 0.5) horizon = mix(h0, h1, smoothstep(0.0, 0.5, pH));
      else if (pH < 1.0) horizon = mix(h1, h2, smoothstep(0.5, 1.0, pH));
      else if (pH < 1.5) horizon = mix(h2, h3, smoothstep(1.0, 1.5, pH));
      else horizon = mix(h3, h4, smoothstep(1.5, 2.0, pH));

      vec3 s0 = vec3(1.18, 0.56, 0.22);
      vec3 s2 = vec3(0.36, 0.68, 1.02);
      vec3 s4 = vec3(1.18, 0.82, 0.44);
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

  private static readonly NOISE_GLSL = /* glsl */ `
    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float hash31(vec3 p) {
      p = fract(p * 0.1031);
      p += dot(p, p.zyx + 31.32);
      return fract((p.x + p.y) * p.z);
    }
    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float noise3(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
      float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
      float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
      float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
      float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
      float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
      float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
      float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
      float nx00 = mix(n000, n100, f.x);
      float nx10 = mix(n010, n110, f.x);
      float nx01 = mix(n001, n101, f.x);
      float nx11 = mix(n011, n111, f.x);
      return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
    }
    float fbm2(vec2 p) {
      float v = 0.0; float a = 0.5;
      mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        v += a * noise2(p);
        p = m * p * 2.03;
        a *= 0.5;
      }
      return v;
    }
    float fbm3(vec3 p) {
      float v = 0.0; float a = 0.52;
      for (int i = 0; i < 4; i++) {
        v += a * noise3(p);
        p = p * 2.08 + vec3(13.1, 7.7, 5.3);
        a *= 0.48;
      }
      return v;
    }
    float fbm3Fast(vec3 p) {
      return 0.56 * noise3(p) + 0.30 * noise3(p * 2.07 + vec3(11.3, 5.1, 2.7)) + 0.14 * noise3(p * 4.15 + vec3(3.4, 9.2, 6.1));
    }
    float hgPhase(float cosTheta, float g) {
      float g2 = g * g;
      return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.05, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
    }
  `;

  constructor(renderer: THREE.WebGLRenderer, isMobile: boolean) {
    this.cloudSteps = isMobile ? 18 : 28;
    this.uCloudSteps.value = this.cloudSteps;
    this.cloudScale = isMobile ? 0.45 : 0.52;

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
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        uniform vec3 uSunDir;
        uniform float uBass;
        varying vec2 vUv;
        ${SkySystem.SKY_PALETTE_GLSL}
        ${SkySystem.NOISE_GLSL}
        void main() {
          vec3 d = paraboloidUVToDir(vUv);
          float h = clamp(d.y, 0.0, 1.0);

          vec3 zenith, mid, horizon, sunCol;
          sampleCinemaPalette(uMood, zenith, mid, horizon, sunCol);

          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, h));
          col = mix(col, zenith, smoothstep(0.16, 0.85, h));

          float sunVis = smoothstep(0.58, 0.0, uMood) * 0.90 + smoothstep(1.36, 2.0, uMood) * 0.95;
          float cosTheta = max(0.0, dot(d, normalize(uSunDir)));
          float glow = pow(cosTheta, 6.0) * 0.26 + pow(cosTheta, 28.0) * 0.42;
          col += sunCol * glow * sunVis * 0.58;

          float nightW = smoothstep(0.32, 0.98, uMood) * (1.0 - smoothstep(1.22, 1.82, uMood));
          if (nightW > 0.01) {
            vec3 gAxis = normalize(vec3(0.42, 0.54, -0.72));
            float gBand = exp(-pow(dot(d, gAxis) * 3.6, 2.0));
            vec2 gUv = vec2(atan(d.x, -d.z) * 2.4, d.y * 4.5);
            float dust = fbm2(gUv * 1.9 + vec2(0.0, uTime * 0.004));
            col += mix(vec3(0.10, 0.24, 0.58), vec3(0.28, 0.18, 0.58), dust) * gBand * dust * nightW * (0.68 + 0.16 * uBass);

            // Aurora reflection band in mirror
            float aWave = exp(-pow((d.y - (0.34 + sin(d.x * 3.8 + uTime * 0.18) * 0.07)) / 0.11, 2.0));
            float aCurtain = smoothstep(0.28, 0.78, fbm2(vec2(d.x * 4.2 + sin(d.z * 2.0) * 0.8, uTime * 0.06))) * aWave;
            vec3 aCol = mix(vec3(0.10, 0.78, 0.88), vec3(0.46, 0.24, 0.84), smoothstep(0.28, 0.54, d.y));
            col += aCol * aCurtain * nightW * 0.30;
          }

          // Smooth high-altitude cloud echo in SkyEnvRT so reflections mirror clouds gracefully
          if (d.y > 0.02) {
            vec2 cUv = d.xz / (d.y + 0.22);
            float cn = fbm2(cUv * 0.85 + vec2(uTime * 0.008, 0.2));
            float cMask = smoothstep(0.44, 0.72, cn) * smoothstep(0.02, 0.18, d.y) * smoothstep(0.85, 0.22, d.y);
            vec3 cShadow = mix(mid * 0.62, zenith * 0.9, 0.35);
            vec3 cLit = mix(horizon, sunCol, 0.45);
            vec3 cCol = mix(cShadow, cLit, smoothstep(0.32, 0.78, cn + cosTheta * 0.26));
            col = mix(col, cCol, cMask * 0.65);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const envQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.envSkyMat);
    envQuad.frustumCulled = false;
    this.envScene.add(envQuad);

    const rw = Math.max(240, Math.round(window.innerWidth * this.cloudScale));
    const rh = Math.max(160, Math.round(window.innerHeight * this.cloudScale));
    this.uTexelSize.value.set(1 / rw, 1 / rh);
    this.cloudRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.cloudRayMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: this.uTime,
        uMood: this.uMood,
        uSunDir: this.uSunDir,
        uCamPos: this.uCamPos,
        uInvProj: this.uInvProj,
        uCamWorld: this.uCamWorld,
        uCloudSteps: this.uCloudSteps,
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        uniform vec3 uSunDir;
        uniform vec3 uCamPos;
        uniform mat4 uInvProj;
        uniform mat4 uCamWorld;
        uniform float uCloudSteps;
        varying vec2 vUv;

        ${SkySystem.SKY_PALETTE_GLSL}
        ${SkySystem.NOISE_GLSL}

        float cloudDensity(vec3 p, float distNorm) {
          // Tall dramatic sculptural cloud slab y in [18.0, 56.0] (never cuts straight across mid-frame horizon!)
          float h = clamp((p.y - 18.0) / 38.0, 0.0, 1.0);
          float prof = smoothstep(0.0, 0.28, h) * smoothstep(1.0, 0.36, h);
          if (prof <= 0.002) return 0.0;

          vec3 wind = vec3(uTime * 0.48, 0.0, uTime * 0.16);
          vec3 q = (p + wind) * vec3(0.0135, 0.028, 0.0135);

          // Sculptural puffy cumulus towers using pow-shaped multi-octave FBM
          float base = fbm3(q);
          float detail = fbm3Fast(q * 2.35 + vec3(4.2, uTime * 0.012, -2.1));
          float shape = base - 0.16 * (1.0 - detail);

          // Break up bottom edge horizontally with macro waves so zero flat grey stripe appears!
          float bottomBreak = fbm2((p.xz + wind.xz) * 0.009) * 0.18;
          float cov = mix(0.51, 0.46, distNorm) + (1.0 - smoothstep(0.0, 0.32, h)) * bottomBreak;
          float d = max(0.0, shape - cov) * prof;
          return pow(d * 2.1, 1.18) * 1.85;
        }

        void main() {
          vec2 ndc = vUv * 2.0 - 1.0;
          vec4 viewPos = uInvProj * vec4(ndc, -1.0, 1.0);
          viewPos /= viewPos.w;
          vec3 rayDir = normalize((uCamWorld * vec4(normalize(viewPos.xyz), 0.0)).xyz);
          vec3 ro = uCamPos;

          // Only render clouds gracefully in upper hemisphere & horizon skirt
          if (rayDir.y < 0.012) {
            gl_FragColor = vec4(0.0);
            return;
          }

          float yLow = 18.0;
          float yHigh = 56.0;
          float t1 = (yLow - ro.y) / rayDir.y;
          float t2 = (yHigh - ro.y) / rayDir.y;
          float tMin = max(0.0, min(t1, t2));
          float tMax = min(280.0, max(t1, t2));
          if (tMax <= tMin + 0.5) {
            gl_FragColor = vec4(0.0);
            return;
          }

          // Subtle soft jitter (eliminates hard banding without coarse checkerboard stipple!)
          vec2 px = gl_FragCoord.xy;
          float jitter = hash21(px) * 0.38;

          float span = min(tMax - tMin, 210.0);
          int steps = int(clamp(uCloudSteps, 12.0, 32.0));
          float dt = span / float(steps);

          vec3 zenith, mid, horizon, sunCol;
          sampleCinemaPalette(uMood, zenith, mid, horizon, sunCol);

          vec3 L = normalize(uSunDir);
          float cosTheta = dot(rayDir, L);
          float phase = mix(hgPhase(cosTheta, -0.22), hgPhase(cosTheta, 0.68), 0.72) * 3.4 + 0.35;
          float sunVis = smoothstep(0.62, 0.0, uMood) * 0.96 + smoothstep(1.32, 2.0, uMood) * 0.96;

          // Sculptural Shinkai cloud colors: deep rich violet/cobalt shadow vs warm glowing sunlit crowns!
          vec3 shadow0 = vec3(0.145, 0.078, 0.305);
          vec3 lit0    = vec3(0.96, 0.44, 0.28);
          vec3 rim0    = vec3(1.26, 0.78, 0.42);

          vec3 shadow1 = vec3(0.008, 0.024, 0.088);
          vec3 lit1    = vec3(0.048, 0.132, 0.315);
          vec3 rim1    = vec3(0.26, 0.58, 0.92);

          vec3 shadow2 = vec3(0.125, 0.235, 0.485);
          vec3 lit2    = vec3(0.96, 0.86, 0.76);
          vec3 rim2    = vec3(1.26, 0.98, 0.64);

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

          float trans = 1.0;
          vec3 acc = vec3(0.0);

          for (int i = 0; i < 32; i++) {
            if (i >= steps) break;
            float t = tMin + (float(i) + jitter) * dt;
            vec3 p = ro + rayDir * t;
            float distNorm = clamp(t / 240.0, 0.0, 1.0);
            float dens = cloudDensity(p, distNorm);
            if (dens > 0.004) {
              float dL1 = cloudDensity(p + L * 6.0, distNorm);
              float dL2 = cloudDensity(p + L * 14.0, distNorm);
              float od = (dL1 * 5.0 + dL2 * 8.0) * 0.32;

              float beer = exp(-od * 1.15);
              float powder = 1.0 - exp(-od * 2.2);
              float dl = mix(beer, beer * powder * 1.5, 0.42);
              float hNorm = clamp((p.y - yLow) / (yHigh - yLow), 0.0, 1.0);
              float stepAlpha = 1.0 - exp(-dens * dt * 0.14);

              vec3 baseTint = mix(shadowCol, litCol, clamp(dl * 0.72 + hNorm * 0.42, 0.0, 1.0));
              vec3 silverRim = rimCol * max(0.0, dl * phase) * (0.30 + 0.62 * sunVis);
              vec3 cCol = baseTint + silverRim * (0.65 + 0.35 * hNorm);

              float fog = smoothstep(90.0, 265.0, t);
              cCol = mix(cCol, mix(horizon, mid, clamp(rayDir.y * 2.2, 0.0, 1.0)), fog * 0.68);

              acc += trans * cCol * stepAlpha;
              trans *= (1.0 - stepAlpha);
              if (trans < 0.03) break;
            }
          }

          float alpha = clamp(1.0 - trans, 0.0, 1.0);
          float nightSoft = mix(0.94, 0.52, smoothstep(0.45, 1.0, uMood) * (1.0 - smoothstep(1.18, 1.75, uMood)));
          // Smooth aerial fade right above distant horizon so clouds merge seamlessly with sky!
          float elevFade = smoothstep(0.012, 0.11, rayDir.y);
          alpha *= nightSoft * elevFade;
          gl_FragColor = vec4(acc * nightSoft * elevFade, alpha);
        }
      `,
    });
    const cloudQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.cloudRayMat);
    cloudQuad.frustumCulled = false;
    this.cloudScene.add(cloudQuad);

    // Background SkyDome (renderOrder = -100)
    const domeGeo = new THREE.SphereGeometry(1, 40, 26);
    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uMood: this.uMood,
        uSunDir: this.uSunDir,
        uTime: this.uTime,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          mat4 viewRot = mat4(mat3(viewMatrix));
          gl_Position = projectionMatrix * viewRot * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        uniform vec3 uSunDir;
        uniform float uTime;
        varying vec3 vDir;
        ${SkySystem.SKY_PALETTE_GLSL}
        ${SkySystem.NOISE_GLSL}

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);

          vec3 zenith, mid, horizon, sunCol;
          sampleCinemaPalette(uMood, zenith, mid, horizon, sunCol);

          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, h));
          col = mix(col, zenith, smoothstep(0.16, 0.85, h));
          if (d.y < 0.0) {
            col = mix(horizon, horizon * 0.90, clamp(-d.y * 3.0, 0.0, 1.0));
          }

          vec3 sunD = normalize(uSunDir);
          float cosT = max(0.0, dot(d, sunD));
          float angleDeg = degrees(acos(clamp(dot(d, sunD), -1.0, 1.0)));

          // Velvet Milky Way diagonal ribbon
          float nightW = smoothstep(0.32, 0.98, uMood) * (1.0 - smoothstep(1.22, 1.82, uMood));
          if (nightW > 0.01 && d.y > -0.04) {
            vec3 gAxis = normalize(vec3(0.42, 0.54, -0.72));
            float gBand = exp(-pow(dot(d, gAxis) * 3.8, 2.0));
            vec2 gUv = vec2(atan(d.x, -d.z) * 2.6, d.y * 4.8);
            float dust = fbm2(gUv * 1.9 + vec2(0.0, uTime * 0.003));
            float lane = smoothstep(0.35, 0.66, fbm2(gUv * 4.2 + vec2(3.1, 1.2)));
            vec3 mw = mix(vec3(0.09, 0.24, 0.62), vec3(0.28, 0.16, 0.56), lane);
            col += mw * gBand * dust * nightW * 0.72;
            col += vec3(0.40, 0.66, 1.02) * pow(gBand * dust, 2.4) * nightW * 0.45;
          }

          // Delicate high-altitude feathered cirrus wisps
          if (d.y > 0.03) {
            vec2 wUv = d.xz / (d.y + 0.22);
            float w = fbm2(wUv * 1.35 + vec2(uTime * 0.008, 0.5));
            float wFine = fbm2(wUv * 3.2 + vec2(uTime * 0.013, -1.7));
            float cirrus = smoothstep(0.50, 0.85, w * 0.72 + wFine * 0.34) * smoothstep(0.03, 0.18, d.y) * smoothstep(0.95, 0.32, d.y);
            vec3 cTint = uMood < 1.0
              ? mix(vec3(0.92, 0.42, 0.34), vec3(0.38, 0.22, 0.54), smoothstep(0.0, 1.0, uMood))
              : mix(vec3(0.16, 0.30, 0.56), vec3(0.96, 0.72, 0.52), smoothstep(1.0, 2.0, uMood));
            col = mix(col, mix(col, cTint, 0.76), cirrus * (0.28 + 0.24 * cosT));
          }

          // Solid luminous Gaussian sun sphere (smooth peak core, zero donut-ring artifact!)
          float sunVis = smoothstep(0.60, 0.0, uMood) * 0.92 + smoothstep(1.36, 2.0, uMood) * 0.96;
          if (sunVis > 0.01 && d.y > -0.02) {
            float core = exp(-pow(angleDeg / 2.2, 2.0));
            float innerGlow = exp(-pow(angleDeg / 5.8, 1.8)) * 0.45;
            float outerGlow = exp(-angleDeg * 0.088) * 0.22;
            vec3 sunCoreCol = uMood < 1.0 ? vec3(1.28, 0.96, 0.62) : vec3(1.32, 1.08, 0.76);
            vec3 sunHaloCol = uMood < 1.0 ? vec3(1.08, 0.52, 0.26) : vec3(1.08, 0.76, 0.46);
            col += (sunCoreCol * core * 0.92 + sunHaloCol * (innerGlow + outerGlow)) * sunVis;

            // Whisper-delicate silver atmospheric 22° halo (never a gaudy rainbow stripe!)
            float halo22 = exp(-pow((angleDeg - 22.0) / 1.5, 2.0));
            col += mix(vec3(0.95, 0.88, 0.82), vec3(0.82, 0.92, 1.05), smoothstep(1.0, 2.0, uMood))
              * halo22 * 0.032 * sunVis * smoothstep(0.02, 0.14, d.y);
          }

          // Razor-thin silver crescent moon in Starlit Night
          if (nightW > 0.01) {
            vec3 moonDir = normalize(vec3(-0.34, 0.42, -0.84));
            vec3 up = normalize(cross(moonDir, vec3(1.0, 0.0, 0.0)));
            vec3 right = normalize(cross(up, moonDir));
            float mx = dot(d - moonDir, right) * 32.0;
            float my = dot(d - moonDir, up) * 32.0;
            float r1 = length(vec2(mx, my));
            float r2 = length(vec2(mx - 0.35, my - 0.15));
            float moonMask = smoothstep(1.02, 0.90, r1) * smoothstep(0.84, 0.96, r2);
            float moonGlow = exp(-r1 * 1.45) * 0.24;
            col += vec3(1.32, 1.38, 1.56) * moonMask * nightW * 1.35;
            col += vec3(0.32, 0.58, 0.98) * moonGlow * nightW;
          }

          float strip = exp(-abs(d.y) / 0.052);
          col += mix(horizon, sunCol, 0.25) * strip * (0.14 + 0.10 * sunVis);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const domeMesh = new THREE.Mesh(domeGeo, this.domeMat);
    domeMesh.renderOrder = -100;
    domeMesh.frustumCulled = false;
    this.skyGroup.add(domeMesh);

    this.starMat = this.buildStarfield();
    this.constellationMat = this.buildConstellations();
    this.auroraMat = this.buildSilkAurora();

    // 5-tap softened composite pass erases any remaining half-res cloud stipple smoothly!
    this.cloudCompMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tClouds: { value: this.cloudRT.texture },
        uCloudVis: this.uCloudVis,
        uTexelSize: this.uTexelSize,
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tClouds;
        uniform float uCloudVis;
        uniform vec2 uTexelSize;
        varying vec2 vUv;
        void main() {
          vec2 t = uTexelSize * 0.85;
          vec4 c = texture2D(tClouds, vUv) * 0.36;
          c += texture2D(tClouds, vUv + vec2(t.x, 0.0)) * 0.16;
          c += texture2D(tClouds, vUv - vec2(t.x, 0.0)) * 0.16;
          c += texture2D(tClouds, vUv + vec2(0.0, t.y)) * 0.16;
          c += texture2D(tClouds, vUv - vec2(0.0, t.y)) * 0.16;
          gl_FragColor = vec4(c.rgb * uCloudVis, c.a * uCloudVis);
        }
      `,
    });
    const compQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.cloudCompMat);
    compQuad.renderOrder = -85;
    compQuad.frustumCulled = false;
    this.skyGroup.add(compQuad);

    this.refreshEnv(renderer);
  }

  private buildStarfield(): THREE.ShaderMaterial {
    const count = 3200;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const meta = new Float32Array(count * 3);
    const palette = [
      new THREE.Color('#fff4df'),
      new THREE.Color('#dceeff'),
      new THREE.Color('#9ad6ff'),
      new THREE.Color('#ffdfc0'),
    ];
    let s = 202703;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      const az = rnd() * Math.PI * 2;
      const el = Math.asin(Math.pow(rnd(), 0.72) * 0.96 + 0.04);
      const r = 180;
      pos[i * 3] = Math.cos(el) * Math.sin(az) * r;
      pos[i * 3 + 1] = Math.sin(el) * r;
      pos[i * 3 + 2] = Math.cos(el) * Math.cos(az) * r;
      const c = palette[Math.floor(rnd() * palette.length)];
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      const isHero = rnd() < 0.036 ? 1 : 0;
      meta[i * 3] = isHero ? 5.0 + rnd() * 4.2 : 1.0 + Math.pow(rnd(), 2.5) * 2.8;
      meta[i * 3 + 1] = rnd();
      meta[i * 3 + 2] = isHero;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood, uHighPulse: this.uHighPulse },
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
          vColor = aColor; vCross = aMeta.z;
          mat4 viewRot = mat4(mat3(viewMatrix));
          gl_Position = projectionMatrix * viewRot * vec4(position, 1.0);
          float nightVis = smoothstep(0.20, 0.85, uMood) * (1.0 - smoothstep(1.38, 1.90, uMood) * 0.78);
          float hFade = smoothstep(8.0, 44.0, position.y);
          float tw = 0.72 + 0.28 * sin(uTime * (1.1 + aMeta.y * 2.3) + aMeta.y * 62.83);
          float spark = step(0.92, fract(aMeta.y * 23.1 + floor(uTime * 0.78) * 0.31)) * uHighPulse;
          gl_PointSize = clamp(aMeta.x * (1.0 + spark * 0.45), 1.0, 13.0);
          vAlpha = nightVis * hFade * tw * (0.55 + spark * 0.85);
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
          float core = exp(-d * d * 14.0);
          float halo = exp(-d * 4.2) * 0.30;
          float crossRay = vCross > 0.5
            ? (exp(-abs(p.y) * 28.0) + exp(-abs(p.x) * 28.0)) * exp(-d * 2.5) * 0.48
            : 0.0;
          float shape = core + halo + crossRay;
          gl_FragColor = vec4(vColor * 1.95 * shape * vAlpha, shape * vAlpha);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = -95;
    pts.frustumCulled = false;
    this.skyGroup.add(pts);
    return mat;
  }

  private buildConstellations(): THREE.ShaderMaterial {
    const spherical = (azDeg: number, elDeg: number, r = 175) => {
      const az = THREE.MathUtils.degToRad(azDeg);
      const el = THREE.MathUtils.degToRad(elDeg);
      return [Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r, -Math.cos(el) * Math.cos(az) * r];
    };
    const segs: number[] = [];
    const nodePts: number[] = [];
    const pushChain = (pts: [number, number][]) => {
      pts.forEach(([az, el]) => nodePts.push(...spherical(az, el)));
      for (let i = 0; i < pts.length - 1; i++) {
        segs.push(...spherical(pts[i][0], pts[i][1]), ...spherical(pts[i + 1][0], pts[i + 1][1]));
      }
    };
    pushChain([[-32, 34], [-28, 35], [-24, 36]]);
    pushChain([[-36, 46], [-21, 44], [-24, 36], [-20, 24], [-35, 25], [-32, 34], [-36, 46]]);
    pushChain([[14, 52], [22, 42], [29, 31]]);
    pushChain([[10, 38], [22, 42], [35, 45]]);
    pushChain([[46, 36], [51, 30], [56, 35], [61, 29], [66, 34]]);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood, uBass: this.uBass },
      vertexShader: `void main(){ mat4 vr = mat4(mat3(viewMatrix)); gl_Position = projectionMatrix * vr * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uMood; uniform float uBass;
        void main() {
          float nightW = smoothstep(0.45, 1.0, uMood) * (1.0 - smoothstep(1.22, 1.72, uMood));
          float breath = 0.72 + 0.28 * sin(uTime * 0.85) + uBass * 0.25;
          float a = nightW * 0.24 * breath;
          if (a < 0.005) discard;
          gl_FragColor = vec4(vec3(0.55, 0.82, 1.18) * a, a);
        }
      `,
    });
    const lines = new THREE.LineSegments(lineGeo, mat);
    lines.renderOrder = -94;
    lines.frustumCulled = false;
    this.skyGroup.add(lines);

    const nGeo = new THREE.BufferGeometry();
    nGeo.setAttribute('position', new THREE.Float32BufferAttribute(nodePts, 3));
    const nMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: `void main(){ mat4 vr = mat4(mat3(viewMatrix)); gl_Position = projectionMatrix * vr * vec4(position, 1.0); gl_PointSize = 7.5; }`,
      fragmentShader: /* glsl */ `
        uniform float uMood; uniform float uTime;
        void main() {
          vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0; if (d > 1.0) discard;
          float star = exp(-d * d * 12.0) + (exp(-abs(p.y) * 24.0) + exp(-abs(p.x) * 24.0)) * exp(-d * 2.8) * 0.35;
          float nightW = smoothstep(0.45, 1.0, uMood) * (1.0 - smoothstep(1.22, 1.72, uMood));
          gl_FragColor = vec4(vec3(0.86, 0.96, 1.25) * star * nightW * 0.72, star * nightW * 0.72);
        }
      `,
    });
    const nodes = new THREE.Points(nGeo, nMat);
    nodes.renderOrder = -94;
    nodes.frustumCulled = false;
    this.skyGroup.add(nodes);
    return mat;
  }

  private buildSilkAurora(): THREE.ShaderMaterial {
    const geo = new THREE.PlaneGeometry(240, 56, 72, 18);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const t = (x + 120) / 240;
      pos.setZ(i, -132 + Math.sin(t * Math.PI * 1.65) * 26);
      pos.setY(i, pos.getY(i) + 46 + Math.sin(t * Math.PI) * 14 + Math.cos(t * Math.PI * 2.3) * 6);
    }
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood, uBass: this.uBass },
      vertexShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv;
        void main() {
          vUv = uv; vec3 p = position;
          p.z += sin(p.x * 0.045 + uTime * 0.22) * 8.0 + cos(p.x * 0.08 - uTime * 0.14) * 3.5;
          p.y += sin(p.x * 0.032 + uTime * 0.18) * 3.2;
          mat4 vr = mat4(mat3(viewMatrix));
          gl_Position = projectionMatrix * vr * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uMood; uniform float uBass; varying vec2 vUv;
        ${SkySystem.NOISE_GLSL}
        void main() {
          float nightW = smoothstep(0.38, 0.96, uMood) * (1.0 - smoothstep(1.22, 1.75, uMood));
          if (nightW < 0.01) discard;
          float xFade = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float yFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.28, vUv.y);
          float ray = fbm2(vec2(vUv.x * 9.5 + sin(uTime * 0.12) * 0.6, uTime * 0.055));
          float folds = sin(vUv.x * 18.0 + uTime * 0.35 + ray * 4.5) * 0.5 + 0.5;
          float intensity = xFade * yFade * pow(ray, 1.2) * (0.45 + 0.55 * folds);
          vec3 cLo = vec3(0.10, 0.84, 0.88);
          vec3 cMid = vec3(0.24, 0.58, 0.98);
          vec3 cHi = vec3(0.58, 0.24, 0.88);
          vec3 col = vUv.y < 0.45 ? mix(cLo, cMid, vUv.y / 0.45) : mix(cMid, cHi, (vUv.y - 0.45) / 0.55);
          float a = intensity * nightW * (0.30 + 0.12 * uBass);
          gl_FragColor = vec4(col * a * 1.15, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -92;
    mesh.frustumCulled = false;
    this.skyGroup.add(mesh);
    return mat;
  }

  public getSunDirection(): THREE.Vector3 { return this.sunDir; }

  public setQuality(steps: number, scale: number): void {
    const clampedSteps = Math.max(12, Math.min(32, Math.round(steps)));
    const clampedScale = Math.max(0.35, Math.min(0.65, scale));
    if (clampedSteps !== this.cloudSteps) {
      this.cloudSteps = clampedSteps;
      this.uCloudSteps.value = clampedSteps;
    }
    if (Math.abs(clampedScale - this.cloudScale) > 0.02) {
      this.cloudScale = clampedScale;
      this.resize(window.innerWidth, window.innerHeight);
    }
  }

  public resize(width: number, height: number): void {
    const rw = Math.max(220, Math.round(width * this.cloudScale));
    const rh = Math.max(160, Math.round(height * this.cloudScale));
    this.cloudRT.setSize(rw, rh);
    this.uTexelSize.value.set(1 / rw, 1 / rh);
  }

  public refreshEnv(renderer: THREE.WebGLRenderer): void {
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.envRenderTarget);
    renderer.render(this.envScene, this.orthoCam);
    renderer.setRenderTarget(prev);
  }

  public update(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, time: number, mood: number, bass: number, highPulse: number): void {
    this.uTime.value = time;
    this.uMood.value = mood;
    this.uBass.value = bass;
    this.uHighPulse.value = highPulse;
    this.uCamPos.value.copy(camera.position);
    this.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.uCamWorld.value.copy(camera.matrixWorld);

    this.uCloudVis.value = THREE.MathUtils.smoothstep(camera.position.y, -0.35, 0.35);

    if (mood < 1.0) {
      const t = mood;
      this.tmpSun.set(THREE.MathUtils.lerp(0.24, 0.06, t), THREE.MathUtils.lerp(0.14, 0.04, t), -0.96).normalize();
    } else {
      const t = mood - 1.0;
      this.tmpSun.set(THREE.MathUtils.lerp(-0.22, 0.28, t), THREE.MathUtils.lerp(0.04, 0.14, t), -0.95).normalize();
    }
    this.sunDir.copy(this.tmpSun);

    this.envFrameToggle = (this.envFrameToggle + 1) & 1;
    if (this.envFrameToggle === 0) this.refreshEnv(renderer);

    if (this.uCloudVis.value > 0.01) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(this.cloudRT);
      renderer.render(this.cloudScene, this.orthoCam);
      renderer.setRenderTarget(prev);
    }
  }

  public dispose(): void {
    this.envRenderTarget.dispose();
    this.cloudRT.dispose();
    this.envSkyMat.dispose();
    this.cloudRayMat.dispose();
    this.cloudCompMat.dispose();
    this.domeMat.dispose();
    this.starMat.dispose();
    this.auroraMat.dispose();
    this.constellationMat.dispose();
  }
}
