import * as THREE from 'three';

interface UserMeteor {
  start: THREE.Vector3;
  dir: THREE.Vector3;
  birth: number;
  duration: number;
  length: number;
}

/**
 * Deep-space dual-tail comet (straight ice-cyan ion tail + curved warm dust tail),
 * anamorphic lens flare streak, 0.8s bullet-time foreground macro bokeh water droplets,
 * cascading starlight rain hitting the mirror, and Act 4 user-drawn shooting stars.
 */
export class CometAndCascade {
  public readonly group = new THREE.Group();
  private readonly cometGroup = new THREE.Group();
  private readonly cometHeadMat: THREE.ShaderMaterial;
  private readonly ionTailMat: THREE.ShaderMaterial;
  private readonly dustTailMat: THREE.ShaderMaterial;
  private readonly flareMat: THREE.ShaderMaterial;
  private readonly cascadeMat: THREE.ShaderMaterial;
  private readonly bokehMat: THREE.ShaderMaterial;

  private readonly userMeteors: UserMeteor[] = [];
  private readonly meteorGroup = new THREE.Group();
  private readonly meteorMeshes: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = [];

  private readonly cascadePos: Float32Array;
  private readonly cascadeSeed: Float32Array;
  private lastDropCheck = 0;

  constructor(private readonly isMobile: boolean) {
    // 1. Dual-tail Comet (positioned far in deep sky for parallax alignment with whale apex!)
    const headGeo = new THREE.PlaneGeometry(14, 14);
    this.cometHeadMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = length(p);
          float core = exp(-d * d * 26.0);
          float halo = exp(-d * 4.2) * 0.65;
          float spike = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 2.8) * 0.72
                      + exp(-abs(p.x) * 28.0) * exp(-abs(p.y) * 5.0) * 0.25;
          vec3 col = mix(vec3(0.55, 0.86, 1.0), vec3(1.0, 0.96, 0.88), core) * 2.2;
          float a = (core + halo + spike) * uOpacity;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const headMesh = new THREE.Mesh(headGeo, this.cometHeadMat);
    this.cometGroup.add(headMesh);

    // Straight ice-blue ion tail
    const ionGeo = new THREE.PlaneGeometry(52, 4.2, 16, 1);
    ionGeo.translate(-26, 0, 0);
    this.ionTailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float along = pow(vUv.x, 1.9);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * (5.5 + (1.0 - vUv.x) * 6.0));
          float wisps = 0.82 + 0.18 * sin(vUv.x * 24.0 - uTime * 3.2);
          vec3 col = mix(vec3(0.28, 0.68, 1.0), vec3(0.86, 0.95, 1.0), vUv.x) * 1.45;
          float a = along * across * wisps * uOpacity * 0.78;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const ionMesh = new THREE.Mesh(ionGeo, this.ionTailMat);
    ionMesh.rotation.z = -0.24;
    this.cometGroup.add(ionMesh);

    // Curved warm-white dust tail
    const dustGeo = new THREE.PlaneGeometry(46, 7.6, 28, 1);
    dustGeo.translate(-23, 0, 0);
    const dp = dustGeo.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      const x = dp.getX(i);
      const t = Math.abs(x) / 46;
      dp.setY(i, dp.getY(i) * (0.4 + t * 1.1) + t * t * 6.8);
    }
    this.dustTailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float along = pow(vUv.x, 1.55);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 3.8);
          float grain = 0.85 + 0.15 * sin(vUv.x * 36.0 + vUv.y * 12.0 - uTime * 2.4);
          vec3 col = mix(vec3(0.76, 0.72, 0.88), vec3(1.0, 0.94, 0.82), vUv.x) * 1.25;
          float a = along * across * grain * uOpacity * 0.55;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const dustMesh = new THREE.Mesh(dustGeo, this.dustTailMat);
    dustMesh.rotation.z = -0.24;
    this.cometGroup.add(dustMesh);

    this.group.add(this.cometGroup);

    // 2. Horizontal cinematic anamorphic lens flare (subtle ice-cyan streak at crossing)
    const flareGeo = new THREE.PlaneGeometry(110, 4.5);
    this.flareMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uIntensity: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float dx = abs(vUv.x - 0.5) * 2.0;
          float dy = abs(vUv.y - 0.5) * 2.0;
          float streak = exp(-dy * dy * 18.0) * exp(-dx * 2.35);
          float center = exp(-dx * dx * 28.0) * exp(-dy * dy * 10.0);
          vec3 col = mix(vec3(0.45, 0.82, 1.0), vec3(1.0, 0.95, 0.86), center) * 1.7;
          float a = (streak * 0.65 + center * 0.55) * uIntensity;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const flareMesh = new THREE.Mesh(flareGeo, this.flareMat);
    flareMesh.position.set(2.0, 14.5, -24.0);
    this.group.add(flareMesh);

    // 3. Starlight cascade rain (3,200 mobile / 4,600 desktop) falling gently into Sky Mirror
    const count = isMobile ? 3200 : 4600;
    this.cascadePos = new Float32Array(count * 3);
    this.cascadeSeed = new Float32Array(count * 4); // [size, delay, fallSpeed, hue]

    let s = 202711;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const ang = rnd() * Math.PI * 2;
      const rad = Math.pow(rnd(), 0.72) * 26.0;
      this.cascadePos[i * 3] = Math.cos(ang) * rad * 1.1 + 1.8;
      this.cascadePos[i * 3 + 1] = 10.5 + (rnd() - 0.35) * 13.5;
      this.cascadePos[i * 3 + 2] = -24.0 + Math.sin(ang) * rad * 0.72;

      this.cascadeSeed[i * 4] = rnd();                     // size seed
      this.cascadeSeed[i * 4 + 1] = rnd() * 2.2;           // stagger delay
      this.cascadeSeed[i * 4 + 2] = 2.6 + rnd() * 3.8;     // gentle terminal fall speed
      this.cascadeSeed[i * 4 + 3] = rnd();                 // warm white / ice blue / faint violet prism edge
    }

    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute('position', new THREE.BufferAttribute(this.cascadePos, 3));
    cGeo.setAttribute('aSeed', new THREE.BufferAttribute(this.cascadeSeed, 4));
    this.cascadeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAge: { value: -1 },
        uSlowFactor: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uAge;
        uniform float uSlowFactor;
        uniform float uTime;
        varying float vAlpha;
        varying float vHue;
        varying float vBokeh;
        void main() {
          float localT = max(0.0, uAge - aSeed.y * 0.45);
          // Outward gentle drift then serene gravity fall
          float driftX = sin(aSeed.x * 42.0 + uTime * 0.7) * localT * 0.72;
          float fall = aSeed.z * localT * (1.0 - 0.72 * uSlowFactor) + 0.45 * localT * localT * (1.0 - 0.9 * uSlowFactor);
          vec3 p = position + vec3(driftX, -fall, cos(aSeed.w * 31.0) * localT * 0.42);

          float isAlive = step(0.0, uAge) * smoothstep(-0.2, 0.9, p.y) * smoothstep(0.0, 0.28, uAge);
          float tailFade = 1.0 - smoothstep(4.6, 8.8, localT);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(2.2, -mv.z);
          float isBokeh = step(0.92, aSeed.x);
          float sz = mix(1.8, 4.8, pow(aSeed.x, 1.35)) * (1.0 + isBokeh * 1.45 + uSlowFactor * 0.5);
          gl_PointSize = clamp(sz * (38.0 / dist), 1.3, 28.0);

          float tw = 0.72 + 0.28 * sin(uTime * 3.4 + aSeed.x * 62.8);
          vAlpha = isAlive * tailFade * tw * mix(0.78, 0.44, isBokeh);
          vHue = aSeed.w;
          vBokeh = isBokeh;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying float vHue;
        varying float vBokeh;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float shape = vBokeh > 0.5
            ? smoothstep(1.0, 0.15, d) * 0.45 + exp(-d * d * 5.0) * 0.55
            : exp(-d * d * 8.5) + exp(-d * 3.4) * 0.35;

          vec3 colWarm = vec3(1.0, 0.96, 0.88);
          vec3 colCyan = vec3(0.52, 0.86, 1.0);
          vec3 colPrism = vec3(0.76, 0.78, 1.0);
          vec3 col = vHue < 0.72 ? colWarm : (vHue < 0.94 ? colCyan : colPrism);
          float a = shape * vAlpha;
          gl_FragColor = vec4(col * 1.45 * a, a);
        }
      `,
    });
    const cascadePts = new THREE.Points(cGeo, this.cascadeMat);
    cascadePts.frustumCulled = false;
    this.group.add(cascadePts);

    // 4. Foreground macro bokeh water droplets suspended close to lens during 0.8s bullet-time
    const bCount = isMobile ? 28 : 42;
    const bPos = new Float32Array(bCount * 3);
    const bSeed = new Float32Array(bCount * 2);
    for (let i = 0; i < bCount; i++) {
      bPos[i * 3] = (rnd() - 0.5) * 14.0;
      bPos[i * 3 + 1] = (rnd() - 0.5) * 12.0;
      bPos[i * 3 + 2] = -3.8 - rnd() * 7.5;
      bSeed[i * 2] = 0.55 + rnd() * 1.35;
      bSeed[i * 2 + 1] = rnd();
    }
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bGeo.setAttribute('aSeed', new THREE.BufferAttribute(bSeed, 2));
    this.bokehMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uFingerNdc: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        uniform vec2 uFingerNdc;
        varying float vOpacitySeed;
        varying float vHue;
        varying float vNearFinger;
        void main() {
          vec3 p = position;
          p.y += sin(uTime * 0.8 + aSeed.y * 12.0) * 0.18;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          vec2 ndc = gl_Position.xy / max(0.001, gl_Position.w);
          float df = length(ndc - uFingerNdc);
          vNearFinger = exp(-df * df * 10.0);
          float sz = mix(18.0, 56.0, aSeed.x * 0.72) * (1.0 + vNearFinger * 0.25);
          gl_PointSize = clamp(sz, 12.0, 62.0);
          vOpacitySeed = 0.25 + 0.55 * aSeed.y;
          vHue = aSeed.y;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vOpacitySeed;
        varying float vHue;
        varying float vNearFinger;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          // Ultra-soft translucent water droplet lens sheen (never hard sticker circles)
          float rim = exp(-pow((d - 0.78) / 0.22, 2.0)) * 0.34;
          float fill = smoothstep(1.0, 0.0, d) * 0.22;
          float glint = exp(-length(p - vec2(-0.18, -0.20)) * 6.5) * 0.58;
          vec3 col = mix(vec3(0.58, 0.86, 1.0), vec3(1.0, 0.96, 0.88), vHue * 0.78);
          float a = (rim + fill + glint) * uOpacity * (vOpacitySeed * 0.75 + vNearFinger * 0.35);
          gl_FragColor = vec4(col * (1.2 + vNearFinger * 0.5) * a, a);
        }
      `,
    });
    const bokehPts = new THREE.Points(bGeo, this.bokehMat);
    bokehPts.frustumCulled = false;
    this.group.add(bokehPts);

    // 5. Pool of interactive Act 4 shooting stars
    this.group.add(this.meteorGroup);
    const mGeo = new THREE.PlaneGeometry(1, 0.26);
    mGeo.translate(-0.5, 0, 0);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float along = pow(vUv.x, 2.4);
            float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 8.5);
            vec3 col = mix(vec3(0.52, 0.86, 1.0), vec3(1.0, 0.97, 0.90), vUv.x) * 2.0;
            float a = along * across * uOpacity;
            gl_FragColor = vec4(col * a, a);
          }
        `,
      });
      const mesh = new THREE.Mesh(mGeo, mat);
      mesh.visible = false;
      this.meteorGroup.add(mesh);
      this.meteorMeshes.push({ mesh, mat });
    }
  }

  public spawnUserMeteor(worldStart: THREE.Vector3, worldEnd: THREE.Vector3, time: number): void {
    const dir = worldEnd.clone().sub(worldStart);
    const dist = Math.max(4, Math.min(28, dir.length()));
    dir.normalize();
    this.userMeteors.push({
      start: worldStart.clone(),
      dir,
      birth: time,
      duration: 1.35,
      length: Math.max(8, dist * 0.88),
    });
    if (this.userMeteors.length > 6) this.userMeteors.shift();
  }

  public update(
    time: number,
    cometProgress: number, // 0..1 across deep sky
    cometOpacity: number,
    flareIntensity: number,
    cascadeAge: number,
    slowFactor: number,
    bokehOpacity: number,
    aspect: number,
    camera: THREE.PerspectiveCamera,
    fingerNdc: THREE.Vector2,
    onCascadeRipple?: (x: number, z: number, hueMix: number) => void
  ): void {
    // Comet sweep path adapted cleanly to portrait vs wide desktop aspect
    const spanX = aspect < 1 ? 36 : 74;
    const cx = THREE.MathUtils.lerp(-spanX * 0.52, spanX * 0.52, cometProgress);
    const cy = THREE.MathUtils.lerp(28, 12.5, cometProgress) + Math.sin(cometProgress * Math.PI) * 3.0;
    const cz = -58;
    this.cometGroup.position.set(cx, cy, cz);
    this.cometGroup.visible = cometOpacity > 0.005;
    this.cometHeadMat.uniforms.uOpacity.value = cometOpacity;
    this.ionTailMat.uniforms.uOpacity.value = cometOpacity;
    this.ionTailMat.uniforms.uTime.value = time;
    this.dustTailMat.uniforms.uOpacity.value = cometOpacity;
    this.dustTailMat.uniforms.uTime.value = time;

    this.flareMat.uniforms.uIntensity.value = flareIntensity;
    this.flareMat.uniforms.uIntensity.value = flareIntensity;

    // Cascade rain
    this.cascadeMat.uniforms.uAge.value = cascadeAge;
    this.cascadeMat.uniforms.uSlowFactor.value = slowFactor;
    this.cascadeMat.uniforms.uTime.value = time;

    // Spawn gentle shimmering ripples while cascade rain hits mirror
    if (onCascadeRipple && cascadeAge > 1.2 && cascadeAge < 6.2 && time - this.lastDropCheck > (this.isMobile ? 0.34 : 0.24)) {
      this.lastDropCheck = time;
      const rx = (Math.random() - 0.5) * 34;
      const rz = -10 - Math.random() * 28;
      onCascadeRipple(rx, rz, Math.random() * 0.65);
    }

    // Attach macro bokeh plane in camera space for crisp shallow-DOF droplets
    this.bokehMat.uniforms.uOpacity.value = bokehOpacity;
    this.bokehMat.uniforms.uTime.value = time;
    this.bokehMat.uniforms.uFingerNdc.value.copy(fingerNdc);
    const bokehObj = this.group.children.find((c) => c instanceof THREE.Points && (c as THREE.Points).material === this.bokehMat);
    if (bokehObj) {
      bokehObj.visible = bokehOpacity > 0.01;
      bokehObj.position.copy(camera.position);
      bokehObj.quaternion.copy(camera.quaternion);
    }

    // Update user-drawn shooting stars
    for (let i = 0; i < this.meteorMeshes.length; i++) {
      const slot = this.meteorMeshes[i];
      const m = this.userMeteors[i];
      if (!m) {
        slot.mesh.visible = false;
        continue;
      }
      const age = time - m.birth;
      if (age < 0 || age > m.duration) {
        slot.mesh.visible = false;
        continue;
      }
      const t = age / m.duration;
      const eased = 1 - Math.pow(1 - t, 2.2);
      const travel = m.length * 1.45 * eased;
      const pos = m.start.clone().addScaledVector(m.dir, travel);
      slot.mesh.position.copy(pos);
      slot.mesh.lookAt(pos.clone().add(m.dir));
      slot.mesh.rotateY(Math.PI / 2);
      slot.mesh.rotateZ(Math.atan2(m.dir.y, m.dir.x));
      // Orient plane cleanly toward camera around axis
      slot.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), m.dir);
      slot.mesh.scale.set(m.length * (0.45 + 0.55 * (1 - t * 0.45)), 1.0, 1.0);
      slot.mat.uniforms.uOpacity.value = Math.sin(t * Math.PI) * 1.15;
      slot.mesh.visible = true;
    }
  }

  public dispose(): void {
    this.cometHeadMat.dispose();
    this.ionTailMat.dispose();
    this.dustTailMat.dispose();
    this.flareMat.dispose();
    this.cascadeMat.dispose();
    this.bokehMat.dispose();
    this.meteorMeshes.forEach((m) => m.mat.dispose());
  }
}
