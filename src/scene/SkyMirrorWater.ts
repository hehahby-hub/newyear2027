import * as THREE from 'three';

const MAX_RIPPLES = 10;

interface InternalRipple {
  x: number;
  z: number;
  birth: number;
  strength: number;
  hueMix: number;
}

/**
 * Custom Linear HDR Planar Mirror Water ("Sky Mirror").
 * Replaces Three's legacy LDR Reflector so HDR bloom is shared identically between
 * the sky/whale and their water reflection, with Schlick Fresnel, analytical circular
 * ripples, pre-breach underwater caustics, breach dome bulge, and 7-second cyan
 * bioluminescent "blue tears" wake trails.
 */
export class SkyMirrorWater {
  public readonly mesh: THREE.Mesh;
  public readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly textureMatrix = new THREE.Matrix4();
  private readonly ripples: InternalRipple[] = [];
  private readonly rippleVecs: THREE.Vector4[] = [];
  private readonly rippleColors: THREE.Vector2[] = [];
  private readonly mat: THREE.ShaderMaterial;

  // Bioluminescent wake points (breach & re-entry spots)
  private readonly wakeA = new THREE.Vector4(0, 0, -999, 0); // x, z, birth, strength
  private readonly wakeB = new THREE.Vector4(0, 0, -999, 0);

  constructor(width: number, height: number, isMobile: boolean) {
    const scale = isMobile ? 0.5 : 0.6;
    const rtW = Math.max(256, Math.round(width * scale));
    const rtH = Math.max(256, Math.round(height * scale));

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    this.renderTarget.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.renderTarget.texture.generateMipmaps = false;

    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.rippleVecs.push(new THREE.Vector4(0, 0, -999, 0));
      this.rippleColors.push(new THREE.Vector2(0, 0));
    }

    const geo = new THREE.PlaneGeometry(360, 360, 96, 96);
    geo.rotateX(-Math.PI / 2);

    this.mat = new THREE.ShaderMaterial({
      transparent: false,
      uniforms: {
        tReflection: { value: this.renderTarget.texture },
        uTexMatrix: { value: this.textureMatrix },
        uTime: { value: 0 },
        uBass: { value: 0 },
        uCalm: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uRipples: { value: this.rippleVecs },
        uRippleMeta: { value: this.rippleColors },
        uCausticCenter: { value: new THREE.Vector3(0, 0, -14) },
        uCausticStrength: { value: 0 },
        uBulgeCenter: { value: new THREE.Vector2(0, -12) },
        uBulgeAmount: { value: 0 },
        uWakeA: { value: this.wakeA },
        uWakeB: { value: this.wakeB },
        uShadowPos: { value: new THREE.Vector2(0, -16) },
        uShadowStrength: { value: 0 },
        uShadowScale: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uTexMatrix;
        uniform vec2 uBulgeCenter;
        uniform float uBulgeAmount;
        varying vec4 vProjUv;
        varying vec3 vWorldPos;
        varying float vBulge;
        void main() {
          vec3 p = position;
          float dBulge = length(p.xz - uBulgeCenter);
          // Subtle, organic tension water dome swell (never a sharp cone!)
          float dome = exp(-dBulge * dBulge / 48.0) * uBulgeAmount;
          float ring = exp(-pow((dBulge - 5.8) / 2.2, 2.0)) * uBulgeAmount * 0.16;
          p.y += dome * 0.42 - ring * 0.14;
          vBulge = dome + ring;

          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vProjUv = uTexMatrix * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tReflection;
        uniform float uTime;
        uniform float uBass;
        uniform float uCalm;
        uniform vec3 uCamPos;
        uniform vec4 uRipples[${MAX_RIPPLES}];
        uniform vec2 uRippleMeta[${MAX_RIPPLES}];
        uniform vec3 uCausticCenter;
        uniform float uCausticStrength;
        uniform vec4 uWakeA;
        uniform vec4 uWakeB;
        uniform vec2 uShadowPos;
        uniform float uShadowStrength;
        uniform float uShadowScale;

        varying vec4 vProjUv;
        varying vec3 vWorldPos;
        varying float vBulge;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        // Fast dual-layer interference caustics
        float caustics(vec2 p, float t) {
          vec2 q1 = p * 0.62 + vec2(t * 0.35, -t * 0.22);
          vec2 q2 = p * 0.88 + vec2(-t * 0.28, t * 0.31);
          float c1 = sin(q1.x * 2.4 + sin(q1.y * 2.2)) * sin(q1.y * 2.1 + cos(q1.x * 1.9));
          float c2 = sin(q2.x * 2.6 + cos(q2.y * 2.0)) * sin(q2.y * 2.3 + sin(q2.x * 2.2));
          return pow(clamp((c1 + c2) * 0.5 + 0.5, 0.0, 1.0), 3.4);
        }

        void main() {
          vec2 xz = vWorldPos.xz;
          float dist = length(vWorldPos - uCamPos);
          float distFade = exp(-dist * 0.011);

          // Gentle ambient breeze FBM ripples (calms down into glass mirror)
          vec2 wUv1 = xz * 0.14 + vec2(uTime * 0.11, uTime * 0.07);
          vec2 wUv2 = xz * 0.31 + vec2(-uTime * 0.09, uTime * 0.13);
          float n1 = noise(wUv1) - 0.5;
          float n2 = noise(wUv2) - 0.5;
          float n1x = noise(wUv1 + vec2(0.12, 0.0)) - 0.5;
          float n1z = noise(wUv1 + vec2(0.0, 0.12)) - 0.5;
          float microAmp = mix(0.055, 0.019, uCalm) * (0.45 + 0.55 * distFade);
          vec2 grad = vec2((n1x - n1) + (n2 * 0.4), (n1z - n1) + (n2 * 0.35)) * microAmp * 4.2;

          // Analytical circular glowing ripples
          vec3 rippleGlow = vec3(0.0);
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 6.8 && rp.w > 0.001) {
              vec2 dVec = xz - rp.xy;
              float r = length(dVec) + 1e-4;
              float speed = 6.4;
              float radius = age * speed;
              float delta = r - radius;
              float env = exp(-delta * delta * 0.72) * exp(-age * 0.56) * rp.w;
              float wave = sin(delta * 4.6) * env;
              float deriv = cos(delta * 4.6) * 4.6 * env;
              grad += (dVec / r) * deriv * 0.032;

              // Trailing secondary ring for rich optical realism
              float delta2 = r - (radius - 2.1);
              float ring2 = exp(-delta2 * delta2 * 0.95) * exp(-age * 0.65) * rp.w * 0.45;

              float hueMix = uRippleMeta[i].x;
              vec3 rCol = mix(vec3(1.0, 0.95, 0.86), vec3(0.42, 0.84, 1.0), hueMix);
              // HDR glow peak triggers gentle bloom around crest (finer, silkier rings)
              float crest = max(0.0, wave + ring2 * 0.65);
              rippleGlow += rCol * (crest * 0.82 + env * 0.12);
            }
          }

          // Projective planar reflection UV with ripple normal distortion (distance-attenuated)
          vec2 projUv = vProjUv.xy / max(0.0001, vProjUv.w);
          vec2 distort = grad * (0.28 + 0.72 * distFade);
          vec2 rUv = clamp(projUv + distort, vec2(0.002), vec2(0.998));
          vec3 refl = texture2D(tReflection, rUv).rgb;

          // Schlick Fresnel (grazing horizon approaches pure mirror)
          vec3 V = normalize(uCamPos - vWorldPos);
          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
          float NoV = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = 0.06 + 0.92 * pow(1.0 - NoV, 3.6);
          fresnel = clamp(fresnel * (0.78 + uCalm * 0.22), 0.12, 0.96);

          // Deep indigo abyss base under mirror
          vec3 deepCol = vec3(0.012, 0.036, 0.095) + vec3(0.01, 0.025, 0.055) * uBass;

          // Mysterious underwater whale shadow glide before breach
          if (uShadowStrength > 0.005) {
            vec2 sp = (xz - uShadowPos) / vec2(2.6 * uShadowScale, 6.2 * uShadowScale);
            float sh = exp(-dot(sp, sp) * 1.25) * uShadowStrength;
            deepCol = mix(deepCol, vec3(0.006, 0.018, 0.058), sh * 0.85);
            // Soft cyan outline rim peeking underneath surface
            float rim = exp(-pow(length(sp) - 0.88, 2.0) / 0.12) * uShadowStrength;
            deepCol += vec3(0.18, 0.56, 0.82) * rim * 0.65;
          }

          // Pre-breach underwater interference caustics
          if (uCausticStrength > 0.005) {
            float dc = length(xz - uCausticCenter.xz);
            float maskC = exp(-dc * dc / 95.0) * uCausticStrength;
            float cVal = caustics(xz * 0.65, uTime);
            vec3 cCol = mix(vec3(0.28, 0.78, 0.98), vec3(0.95, 0.90, 0.76), cVal * 0.65);
            deepCol += cCol * cVal * maskC * 1.6;
          }

          // Bioluminescent "blue tears" glowing wakes after breach & re-entry (last ~7.5s)
          vec3 wakeGlow = vec3(0.0);
          float ageA = uTime - uWakeA.z;
          if (ageA > 0.0 && ageA < 8.5 && uWakeA.w > 0.01) {
            vec2 wp = xz - uWakeA.xy;
            float d = length(wp);
            float spread = 2.4 + ageA * 1.55;
            float ring = exp(-pow(d - spread, 2.0) / (2.5 + ageA * 1.2));
            float core = exp(-d * d / (10.0 + ageA * 4.0));
            float speck = smoothstep(0.58, 0.88, noise(xz * 1.9 + uTime * 0.25));
            float fade = exp(-ageA * 0.36) * uWakeA.w;
            wakeGlow += vec3(0.24, 0.82, 1.0) * (ring * 0.65 + core * 0.45 * speck) * fade * 1.1;
          }
          float ageB = uTime - uWakeB.z;
          if (ageB > 0.0 && ageB < 8.5 && uWakeB.w > 0.01) {
            vec2 wp = xz - uWakeB.xy;
            float d = length(wp);
            float spread = 2.0 + ageB * 1.35;
            float ring = exp(-pow(d - spread, 2.0) / (2.2 + ageB * 1.1));
            float core = exp(-d * d / (8.5 + ageB * 3.5));
            float speck = smoothstep(0.58, 0.88, noise(xz * 2.1 - uTime * 0.22));
            float fade = exp(-ageB * 0.38) * uWakeB.w;
            wakeGlow += vec3(0.28, 0.84, 1.0) * (ring * 0.6 + core * 0.5 * speck) * fade * 1.0;
          }

          // Combine mirror reflection and deep water + HDR crests
          vec3 col = mix(deepCol, refl * 0.94, fresnel);
          col += rippleGlow * (0.45 + 0.55 * distFade);
          col += wakeGlow;
          col += vec3(0.45, 0.82, 1.0) * clamp(vBulge, 0.0, 1.5) * 0.42;

          // Subtle atmospheric horizon fog blending water seamlessly into dawn sky
          float horizonFog = smoothstep(45.0, 155.0, dist);
          vec3 fogCol = vec3(0.118, 0.265, 0.495);
          col = mix(col, fogCol, horizonFog * 0.86);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.y = 0;
    this.mesh.frustumCulled = false;
  }

  public addRipple(x: number, z: number, time: number, strength = 0.85, hueMix = 0.25): void {
    this.ripples.push({ x, z, birth: time, strength, hueMix });
    if (this.ripples.length > MAX_RIPPLES) {
      this.ripples.shift();
    }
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

  public setSize(width: number, height: number, isMobile: boolean): void {
    const scale = isMobile ? 0.5 : 0.6;
    const rtW = Math.max(256, Math.round(width * scale));
    const rtH = Math.max(256, Math.round(height * scale));
    this.renderTarget.setSize(rtW, rtH);
  }

  /**
   * Renders the scene mirrored across y=0 directly into our Linear HalfFloat FBO.
   * Uses Layer 0 only so heavy foreground bokeh/torrent trails can be cleanly excluded if desired.
   */
  public renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ): void {
    this.mirrorCamera.copy(camera);
    this.mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);

    // Compute mirrored look direction
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    lookDir.y = -lookDir.y;
    const target = this.mirrorCamera.position.clone().add(lookDir);
    this.mirrorCamera.up.set(0, 1, 0);
    this.mirrorCamera.lookAt(target);
    this.mirrorCamera.updateMatrixWorld();
    this.mirrorCamera.updateProjectionMatrix();

    // Build texture projection matrix for projective reflection sampling
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(this.mirrorCamera.projectionMatrix);
    this.textureMatrix.multiply(this.mirrorCamera.matrixWorldInverse);

    // Temporarily hide water plane itself and render reflection pass
    const prevVis = this.mesh.visible;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    this.mesh.visible = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, this.mirrorCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    this.mesh.visible = prevVis;
  }

  public update(
    time: number,
    camera: THREE.PerspectiveCamera,
    bass: number,
    calm: number,
    causticCenter: THREE.Vector3,
    causticStrength: number,
    bulgeX: number,
    bulgeZ: number,
    bulgeAmount: number,
    shadowX: number,
    shadowZ: number,
    shadowStrength: number,
    shadowScale = 1.0
  ): void {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uBass.value = bass;
    this.mat.uniforms.uCalm.value = calm;
    this.mat.uniforms.uCamPos.value.copy(camera.position);
    this.mat.uniforms.uCausticCenter.value.copy(causticCenter);
    this.mat.uniforms.uCausticStrength.value = causticStrength;
    this.mat.uniforms.uBulgeCenter.value.set(bulgeX, bulgeZ);
    this.mat.uniforms.uBulgeAmount.value = bulgeAmount;
    this.mat.uniforms.uShadowPos.value.set(shadowX, shadowZ);
    this.mat.uniforms.uShadowStrength.value = shadowStrength;
    this.mat.uniforms.uShadowScale.value = shadowScale;

    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = this.ripples[i];
      if (r) {
        this.rippleVecs[i].set(r.x, r.z, r.birth, r.strength);
        this.rippleColors[i].set(r.hueMix, 0);
      } else {
        this.rippleVecs[i].set(0, 0, -999, 0);
        this.rippleColors[i].set(0, 0);
      }
    }
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
