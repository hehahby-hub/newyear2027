import * as THREE from 'three';

const MAX_RIPPLES = 10;

/**
 * 2.0 Crystal Sky Mirror Water:
 * - ZERO duplicate full-scene render! Samples SkyEnvRT paraboloid in 1 texture lookup.
 * - Underwater caustic floor bed (ro=10) + Premultiplied-Alpha Fresnel water (ro=30):
 *     * Looking down at 35° (Shot 2): ~90% crystal transparent -> reveals glowing silver fish & glass jellyfish!
 *     * Grazing/low view (Shot 1/3/5): ~92% spotless Sky Mirror reflecting sunset, stars & dawn!
 * - Discrete diamond pinpoint sun glitter glints (dual-layer steep GGX specular).
 * - Fixed zero-GC ripple ring buffer + temporary ice-cyan bioluminescent "blue tears" wake.
 */
export class CrystalMirrorWater {
  public readonly floorMesh: THREE.Mesh;
  public readonly surfaceMesh: THREE.Mesh;
  private readonly floorMat: THREE.ShaderMaterial;
  private readonly surfaceMat: THREE.ShaderMaterial;

  // Fixed-size Zero-GC ring buffer of ripples
  private readonly rippleVecs: THREE.Vector4[] = [];
  private readonly rippleColors: THREE.Vector2[] = [];
  private rippleHead = 0;

  private readonly wakeA = new THREE.Vector4(0, 0, -999, 0);
  private readonly wakeB = new THREE.Vector4(0, 0, -999, 0);

  constructor(envTex: THREE.Texture, sunDir: THREE.Vector3) {
    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.rippleVecs.push(new THREE.Vector4(0, 0, -999, 0));
      this.rippleColors.push(new THREE.Vector2(0, 0));
    }

    // 1. Deep Luminous Underwater Caustic Floor (renderOrder=10)
    const floorGeo = new THREE.PlaneGeometry(620, 620, 2, 2);
    floorGeo.rotateX(-Math.PI / 2);
    this.floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMood: { value: 0 },
        uCausticBoost: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        uniform float uCausticBoost;
        uniform vec3 uCamPos;
        varying vec3 vWorldPos;

        float causticNet(vec2 p, float t) {
          vec2 q1 = p * 0.24 + vec2(t * 0.14, -t * 0.09);
          vec2 q2 = p * 0.36 + vec2(-t * 0.11, t * 0.13);
          float c1 = abs(sin(q1.x * 3.1 + sin(q1.y * 2.7)) * cos(q1.y * 2.8 + sin(q1.x * 2.5)));
          float c2 = abs(sin(q2.x * 3.4 + cos(q2.y * 2.6)) * sin(q2.y * 3.0 + cos(q2.x * 2.4)));
          return pow(clamp(1.0 - min(c1, c2), 0.0, 1.0), 4.2);
        }

        void main() {
          float d = length(vWorldPos.xz - uCamPos.xz);
          float fade = exp(-d * 0.015);
          vec3 col0 = vec3(0.025, 0.065, 0.165); // Sunset deep indigo water
          vec3 col1 = vec3(0.008, 0.036, 0.105); // Starlit sapphire abyss
          vec3 col2 = vec3(0.018, 0.105, 0.235); // Dawn crystalline aqua
          vec3 base = uMood < 1.0 ? mix(col0, col1, uMood) : mix(col1, col2, uMood - 1.0);

          float c = causticNet(vWorldPos.xz, uTime) * fade;
          vec3 cCol = mix(vec3(0.32, 0.85, 1.0), vec3(1.0, 0.94, 0.78), smoothstep(1.2, 2.0, uMood) * 0.6);
          base += cCol * c * (0.08 + uCausticBoost * 0.42);

          gl_FragColor = vec4(base, 1.0);
        }
      `,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    this.floorMesh.position.y = -13.5;
    this.floorMesh.renderOrder = 10;
    this.floorMesh.frustumCulled = false;

    // 2. Crystal Mirror Surface (renderOrder=30, Premultiplied Alpha Fresnel!)
    const surfGeo = new THREE.PlaneGeometry(640, 640, 64, 64);
    surfGeo.rotateX(-Math.PI / 2);

    this.surfaceMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tEnv: { value: envTex },
        uSunDir: { value: sunDir },
        uTime: { value: 0 },
        uMood: { value: 0 },
        uMirrorBoost: { value: 0.22 },
        uCamPos: { value: new THREE.Vector3() },
        uRipples: { value: this.rippleVecs },
        uRippleMeta: { value: this.rippleColors },
        uWakeA: { value: this.wakeA },
        uWakeB: { value: this.wakeB },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tEnv;
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform float uMood;
        uniform float uMirrorBoost;
        uniform vec3 uCamPos;
        uniform vec4 uRipples[${MAX_RIPPLES}];
        uniform vec2 uRippleMeta[${MAX_RIPPLES}];
        uniform vec4 uWakeA;
        uniform vec4 uWakeB;
        varying vec3 vWorldPos;

        vec2 dirToParaboloidUV(vec3 d) {
          float denom = max(0.08, 1.0 + d.y);
          return clamp((d.xz / denom) * 0.46 + 0.5, 0.004, 0.996);
        }

        // Fast dual-layer analytic sine micro-ripples (much faster & sharper than FBM!)
        vec2 waveGrad(vec2 p, float t) {
          float wx = cos(p.x * 0.62 + t * 0.85) * 0.42
                   + cos(p.x * 1.45 - p.y * 0.72 + t * 1.25) * 0.26
                   + cos(p.y * 2.15 + p.x * 0.95 - t * 1.65) * 0.14;
          float wz = sin(p.y * 0.58 - t * 0.78) * 0.42
                   + sin(p.y * 1.38 + p.x * 0.64 - t * 1.18) * 0.26
                   + sin(p.x * 2.08 - p.y * 0.88 + t * 1.52) * 0.14;
          return vec2(wx, wz);
        }

        void main() {
          vec2 xz = vWorldPos.xz;
          float dist = length(vWorldPos - uCamPos);
          float distFade = exp(-dist * 0.0085);

          // Ultra-delicate mirror ripple gradient (aligned with prevailing breeze)
          vec2 grad = waveGrad(xz * 0.75, uTime) * 0.022 * (0.35 + 0.65 * distFade);
          vec2 glintGrad = waveGrad(xz * 2.85, uTime * 1.65) * 0.11;

          // Circular expanding luminous ripples
          vec3 rippleGlow = vec3(0.0);
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 6.5 && rp.w > 0.001) {
              vec2 dVec = xz - rp.xy;
              float r = length(dVec) + 1e-4;
              float delta = r - age * 6.8;
              float env = exp(-delta * delta * 0.78) * exp(-age * 0.58) * rp.w;
              float crest = max(0.0, sin(delta * 4.8)) * env;
              float deriv = cos(delta * 4.8) * 4.8 * env;
              grad += (dVec / r) * deriv * 0.028;

              vec3 rCol = mix(vec3(1.15, 0.96, 0.76), vec3(0.45, 0.92, 1.25), uRippleMeta[i].x);
              rippleGlow += rCol * crest * 1.18;
            }
          }

          vec3 V = normalize(uCamPos - vWorldPos);
          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
          float NoV = clamp(dot(N, V), 0.0, 1.0);

          // Slightly widen & deepen mirror reflections so horizon sky stays clean and expansive
          float fPhys = 0.06 + 0.92 * pow(1.0 - NoV, 3.2);
          float fresnel = clamp(mix(fPhys, 0.18 + 0.80 * pow(1.0 - NoV, 2.0), uMirrorBoost), 0.06, 0.97);

          // Single texture lookup reflects entire triple-stage sky, Milky Way & painted clouds!
          vec3 R = reflect(-V, N);
          R.y = max(0.002, R.y);
          vec3 skyRefl = texture2D(tEnv, dirToParaboloidUV(R)).rgb;

          // Discrete diamond pinpoint Sun / Star Glitter Glints (Shinkai signature magic!)
          vec3 Nglint = normalize(vec3(-glintGrad.x, 1.0, -glintGrad.y));
          vec3 H = normalize(V + normalize(uSunDir));
          float NoH = max(0.0, dot(Nglint, H));
          float specSharp = pow(NoH, 240.0) * 5.8 + pow(NoH, 42.0) * 0.45;
          float sunVis = smoothstep(0.65, 0.0, uMood) * 1.0 + smoothstep(1.32, 2.0, uMood) * 1.15;
          vec3 glintCol = uMood < 1.0 ? vec3(1.35, 0.88, 0.56) : vec3(1.42, 1.28, 0.94);
          vec3 sunGlitter = glintCol * specSharp * sunVis * (0.35 + 0.65 * distFade);

          // Brief cyan "blue tears" wake right after breach / re-entry (~4.5s)
          vec3 wakeGlow = vec3(0.0);
          float ageA = uTime - uWakeA.z;
          if (ageA > 0.0 && ageA < 5.5 && uWakeA.w > 0.01) {
            float d = length(xz - uWakeA.xy);
            float ring = exp(-pow(d - (2.4 + ageA * 2.1), 2.0) / 3.2);
            wakeGlow += vec3(0.32, 0.95, 1.32) * ring * exp(-ageA * 0.58) * uWakeA.w;
          }
          float ageB = uTime - uWakeB.z;
          if (ageB > 0.0 && ageB < 5.5 && uWakeB.w > 0.01) {
            float d = length(xz - uWakeB.xy);
            float ring = exp(-pow(d - (2.0 + ageB * 1.8), 2.0) / 3.0);
            wakeGlow += vec3(0.35, 0.95, 1.32) * ring * exp(-ageB * 0.62) * uWakeB.w;
          }

          // Distant smooth atmospheric fog blends water seamlessly into horizon glow
          float fogAmt = smoothstep(62.0, 168.0, dist);
          vec3 horizCol = texture2D(tEnv, dirToParaboloidUV(normalize(vec3(vWorldPos.x, 0.02, vWorldPos.z)))).rgb;

          vec3 premulRgb = skyRefl * fresnel + sunGlitter + rippleGlow * (0.45 + 0.55 * distFade) + wakeGlow;
          premulRgb = mix(premulRgb, horizCol, fogAmt * 0.85);
          float alpha = mix(fresnel, 1.0, fogAmt * 0.85);

          gl_FragColor = vec4(premulRgb, alpha);
        }
      `,
    });

    this.surfaceMesh = new THREE.Mesh(surfGeo, this.surfaceMat);
    this.surfaceMesh.position.y = 0;
    this.surfaceMesh.renderOrder = 30;
    this.surfaceMesh.frustumCulled = false;
  }

  public addRipple(x: number, z: number, time: number, strength = 0.9, hueMix = 0.3): void {
    this.rippleVecs[this.rippleHead].set(x, z, time, strength);
    this.rippleColors[this.rippleHead].set(hueMix, 0);
    this.rippleHead = (this.rippleHead + 1) % MAX_RIPPLES;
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
    this.floorMesh.geometry.dispose();
    this.floorMat.dispose();
    this.surfaceMesh.geometry.dispose();
    this.surfaceMat.dispose();
  }
}
