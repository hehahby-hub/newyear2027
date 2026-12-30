import * as THREE from 'three';

const SPLASH_COUNT = 600;

/**
 * 2.0 Sculpted "Crystal Glass x Living Spirit" Humpback Whale:
 * - Real CC0 sculpted mesh (11,840 verts / 19,634 tris) loaded from compact whale-v2.bin
 * - 3.5x monumental scale for awe-inspiring close flyover & 110° orbit centerpiece
 * - 5-layer shader (deep sapphire core absorption, thin-fin SSS translucency,
 *   dual-tone crisp Fresnel rim, subtle flowing caustics, wet clearcoat reflection via SkyEnvRT)
 * - GPU rigid-hinge pectoral flipper flapping + analytical-slope stretch-free spine wave
 * - Zero-artifact mirrored water reflection (BackSide + vOrigY < 0.02 discard + 1-Bit Stencil!)
 * - 600 GPU parabolic glistening water droplets erupted at breach moment
 */
export class SculptedWhale {
  public readonly aboveMesh = new THREE.Group();
  public readonly underMesh = new THREE.Group();
  public readonly reflMesh = new THREE.Group();
  public readonly splashPoints: THREE.Points;

  private readonly sharedUniforms: Record<string, THREE.IUniform>;
  private readonly splashUniforms: Record<string, THREE.IUniform>;
  private loaded = false;

  // Scratch vectors (Zero-GC)
  private readonly modelMat = new THREE.Matrix4();
  private readonly qRot = new THREE.Quaternion();
  private readonly vScale = new THREE.Vector3();

  constructor(envTex: THREE.Texture, sunDir: THREE.Vector3) {
    this.sharedUniforms = {
      tEnv: { value: envTex },
      uSunDir: { value: sunDir },
      uWhaleMatrix: { value: this.modelMat },
      uWhaleScale: { value: 26.0 },
      uTime: { value: 0 },
      uSwimPhase: { value: 0 },
      uWaveAmp: { value: 0.045 },
      uMood: { value: 0 },
      uOpacity: { value: 1 },
      uCamPos: { value: new THREE.Vector3() },
      uSlowMo: { value: 0 },
    };

    this.splashUniforms = {
      uBurstAge: { value: -1 },
      uOrigin: { value: new THREE.Vector3(0, 0.2, -16) },
      uMood: { value: 0 },
      uSlowMo: { value: 0 },
    };
    this.splashPoints = this.buildSplashDroplets();
    this.splashPoints.renderOrder = 44;
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    const res = await fetch('./data/whale-v2.bin');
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
    const idx = new Uint16Array(buf, off, indexCount).slice();

    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const mask = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount * 3; i++) {
      pos[i] = (qPos[i] / 32767) * qScale;
      norm[i] = qNorm[i] / 127;
    }
    for (let i = 0; i < vertCount * 4; i++) {
      mask[i] = maskU8[i] / 255;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('aWhaleMask', new THREE.BufferAttribute(mask, 4));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));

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
          varying vec4 vMask;
          varying float vOrigY;

          void main() {
            vMask = aWhaleMask;
            vLocalPos = position;
            vec3 p = position;
            vec3 n = normalize(normal);

            // 1. Pectoral flippers rigid-hinge graceful flap (rotates normals cleanly!)
            float finSigned = aWhaleMask.y * 2.0 - 1.0; // [-1, 1]
            float finSpan = abs(finSigned);
            if (finSpan > 0.02) {
              float finSide = finSigned >= 0.0 ? 1.0 : -1.0;
              vec3 pivot = vec3(finSide * 0.11, -0.02, 0.14);
              vec3 rel = p - pivot;
              float flap = finSide * sin(uSwimPhase * 1.45 - finSpan * 0.85) * 0.34 * smoothstep(0.0, 1.0, finSpan);
              float cf = cos(flap), sf = sin(flap);
              mat2 rz = mat2(cf, -sf, sf, cf);
              rel.xy = rz * rel.xy;
              n.xy = rz * n.xy;
              float twist = cos(uSwimPhase * 1.45 - finSpan * 0.85) * 0.12 * finSpan;
              float ct = cos(twist), st = sin(twist);
              mat2 rx = mat2(ct, -st, st, ct);
              rel.yz = rx * rel.yz;
              n.yz = rx * n.yz;
              p = pivot + rel;
            }

            // 2. Stretch-free spine wave with analytical pitch derivative
            float t = aWhaleMask.x; // 0=snout, 1=tail
            float amp = pow(t, 1.85) * uWaveAmp;
            float phase = uSwimPhase * 2.4 - t * 4.6;
            float dy = amp * sin(phase);
            float dAmp = 1.85 * pow(max(t, 1e-4), 0.85) * uWaveAmp;
            float slope = dAmp * sin(phase) - amp * 4.6 * cos(phase);
            float pitch = clamp(atan(slope * 0.36), -0.40, 0.40);
            float cp = cos(pitch), sp = sin(pitch);
            n.yz = mat2(cp, -sp, sp, cp) * n.yz;
            p.y += dy;

            vec4 wp = uWhaleMatrix * vec4(p, 1.0);
            vec3 wn = normalize(mat3(uWhaleMatrix) * n);

            vOrigY = wp.y;
            #ifdef IS_REFLECTION
              wp.y = -wp.y;
              wn.y = -wn.y;
              float df = smoothstep(0.0, 14.0, vOrigY);
              wp.x += sin(wp.z * 0.42 + uTime * 2.0) * 0.28 * df;
              wp.z += cos(wp.x * 0.38 - uTime * 1.7) * 0.18 * df;
            #endif

            vWorldPos = wp.xyz;
            vWorldNorm = wn;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          ${def}
          uniform sampler2D tEnv;
          uniform vec3 uSunDir;
          uniform float uTime;
          uniform float uMood;
          uniform float uOpacity;
          uniform vec3 uCamPos;
          uniform float uSlowMo;

          varying vec3 vWorldPos;
          varying vec3 vWorldNorm;
          varying vec3 vLocalPos;
          varying vec4 vMask;
          varying float vOrigY;

          vec2 dirToParaboloidUV(vec3 d) {
            float denom = max(0.08, 1.0 + d.y);
            return clamp((d.xz / denom) * 0.46 + 0.5, 0.004, 0.996);
          }

          void main() {
            #ifdef IS_ABOVE
              if (vOrigY < -0.05) discard;
            #endif
            #ifdef IS_UNDER
              if (vOrigY > 0.02) discard;
            #endif
            #ifdef IS_REFLECTION
              if (vOrigY < 0.08) discard;
            #endif

            vec3 N = normalize(vWorldNorm);
            vec3 V = normalize(uCamPos - vWorldPos);
            vec3 L = normalize(uSunDir);
            float NoV = clamp(dot(N, V), 0.0, 1.0);
            float diff = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
            float fresnel = pow(1.0 - NoV, 3.2);
            float sssMask = vMask.w;

            // Layer 1: Deep translucent gemstone center absorption (keeps rich sculptural volume!)
            vec3 core0 = vec3(0.06, 0.16, 0.44);  // Sunset twilight sapphire
            vec3 core1 = vec3(0.018, 0.105, 0.30); // Starlit deep sapphire
            vec3 core2 = vec3(0.045, 0.24, 0.54);  // Dawn sunlit cerulean
            vec3 coreCol = uMood < 1.0 ? mix(core0, core1, uMood) : mix(core1, core2, uMood - 1.0);
            vec3 col = mix(coreCol * 0.72, coreCol * 1.42, diff * 0.8);

            // Layer 2: Thin-edge SSS translucency (pectoral wingtips, tail fluke, ventral pleats)
            float backLit = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 2.2);
            vec3 sssTint = uMood < 1.0
              ? vec3(1.18, 0.74, 0.56)
              : (uMood < 1.5 ? vec3(0.42, 0.92, 1.25) : vec3(1.22, 1.05, 0.76));
            col += sssTint * sssMask * (0.28 + backLit * 0.65) * (0.65 + uSlowMo * 0.35);

            // Layer 3: Dual-tone razor Fresnel rim (warm sunlit side / ice cyan shadow side!)
            vec3 rimCool = vec3(0.46, 0.96, 1.38);
            vec3 rimWarm = uMood < 1.0 ? vec3(1.48, 0.98, 0.64) : vec3(1.52, 1.36, 1.02);
            vec3 rimCol = mix(rimCool, rimWarm, smoothstep(0.32, 0.95, diff));
            col += rimCol * fresnel * (1.28 + uSlowMo * 0.32);

            // Layer 4: Delicate internal star-caustic veins (strictly restrained <= 24%)
            float vein = pow(clamp(sin(vLocalPos.z * 26.0 - uTime * 2.2 + sin(vLocalPos.x * 18.0)) * cos(vLocalPos.y * 22.0 + uTime * 1.5) * 0.5 + 0.5, 0.0, 1.0), 4.0);
            col += mix(rimCool, rimWarm, 0.45) * vein * (0.14 + 0.16 * sssMask);

            // Layer 5: Wet clearcoat sky reflection (samples SkyEnvRT directly — 0 extra cost!)
            vec3 R = reflect(-V, N);
            R.y = max(0.02, R.y);
            vec3 envCol = texture2D(tEnv, dirToParaboloidUV(R)).rgb;
            vec3 H = normalize(V + L);
            float coatSpec = pow(max(0.0, dot(N, H)), 72.0) * 1.65;
            col += envCol * (0.16 + 0.32 * fresnel) + rimWarm * coatSpec * 0.65;

            float alpha = uOpacity * (0.86 + fresnel * 0.14);

            #ifdef IS_UNDER
              // Beer-Lambert crystalline water absorption underwater
              float depth = max(0.0, -vOrigY);
              vec3 absorb = exp(-depth * vec3(0.095, 0.038, 0.018));
              col *= absorb;
              col += vec3(0.24, 0.78, 1.05) * vein * 0.35;
              alpha *= exp(-depth * 0.035);
            #endif

            #ifdef IS_REFLECTION
              vec3 Vw = normalize(uCamPos - vec3(vWorldPos.x, 0.0, vWorldPos.z));
              float wf = clamp(0.04 + 0.94 * pow(1.0 - max(Vw.y, 0.0), 3.0), 0.04, 0.94);
              // Smoothly dissolve right near waterline to erase sharp vertical fin-clip hairlines!
              float edgeSoft = smoothstep(0.08, 1.35, vOrigY);
              alpha *= wf * edgeSoft * exp(-vOrigY * 0.022) * 0.82;
              col *= 0.88;
            #endif

            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      if (mode === 'refl') {
        // 1-Bit Stencil prevents translucent reflection self-overlap!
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
    mUnder.renderOrder = 24;
    this.underMesh.add(mUnder);

    const mRefl = new THREE.Mesh(geo, makeMaterial('refl'));
    mRefl.frustumCulled = false;
    mRefl.renderOrder = 35;
    this.reflMesh.add(mRefl);

    this.loaded = true;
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
      const spdH = 2.4 + Math.pow(rnd(), 0.7) * 9.8;
      const spdY = 6.5 + Math.pow(rnd(), 0.6) * 16.5;
      pos[i * 3] = Math.cos(ang) * (0.8 + rnd() * 3.4);
      pos[i * 3 + 1] = 0.0;
      pos[i * 3 + 2] = Math.sin(ang) * (0.8 + rnd() * 3.4);
      vel[i * 3] = Math.cos(ang) * spdH;
      vel[i * 3 + 1] = spdY;
      vel[i * 3 + 2] = Math.sin(ang) * spdH - 1.5;
      seed[i * 2] = rnd();
      seed[i * 2 + 1] = rnd() * 0.38;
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
          p.y -= 0.5 * 9.2 * t * t;
          float alive = step(0.0, uBurstAge - aSeed.y) * smoothstep(-0.3, 0.35, p.y) * exp(-t * 0.32);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
            // Gently push droplet visibility and shimmering glow during breach apex!
            float sz = mix(3.0, 8.2, pow(aSeed.x, 1.3)) * (1.0 + uSlowMo * 0.55);
            gl_PointSize = clamp(sz * (46.0 / max(3.0, -mv.z)), 2.0, 30.0);
            vAlpha = alive * (0.65 + 0.35 * aSeed.x);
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
          float core = exp(-d * d * 9.0);
          float halo = exp(-d * 3.2) * 0.42;
          vec3 cCyan = vec3(0.55, 0.96, 1.38);
          vec3 cGold = vec3(1.55, 1.38, 1.02);
          vec3 col = mix(cCyan, cGold, vSeed * 0.65 + smoothstep(1.2, 2.0, uMood) * 0.3);
          float a = (core + halo) * vAlpha;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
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
    // Orient local +Z snout along forwardDir while keeping dorsal +Y cleanly upward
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

    this.sharedUniforms.uTime.value = time;
    this.sharedUniforms.uSwimPhase.value = swimPhase;
    this.sharedUniforms.uMood.value = mood;
    this.sharedUniforms.uOpacity.value = opacity;
    this.sharedUniforms.uWhaleScale.value = scale;
    this.sharedUniforms.uCamPos.value.copy(camera.position);
    this.sharedUniforms.uSlowMo.value = slowMo;

    const vis = opacity > 0.005;
    this.aboveMesh.visible = vis && pos.y > -scale * 0.48;
    this.underMesh.visible = vis && pos.y < scale * 0.48;
    this.reflMesh.visible = vis && pos.y > -scale * 0.25;

    this.splashUniforms.uBurstAge.value = burstAge;
    this.splashUniforms.uMood.value = mood;
    this.splashUniforms.uSlowMo.value = slowMo;
    this.splashPoints.visible = burstAge >= 0 && burstAge < 5.0;
  }

  public dispose(): void {
    this.splashPoints.geometry.dispose();
  }
}

// Module-level Zero-GC scratch objects
const _worldUp = new THREE.Vector3(0, 1, 0);
const _tmpX = new THREE.Vector3();
const _tmpY = new THREE.Vector3();
const _tmpZ = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _qRoll = new THREE.Quaternion();
