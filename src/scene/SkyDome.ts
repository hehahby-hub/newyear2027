import * as THREE from 'three';

export interface SkyDomeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: { value: number };
  uBass: { value: number };
  uMid: { value: number };
  uHighPulse: { value: number };
  uDawnBoost: { value: number };
  uCalm: { value: number }; // 0 during torrent, 1 after settled
  uEventPos: { value: THREE.Vector3 };
  uEventGlow: { value: number };
  uAspect: { value: number };
}

/**
 * Makoto Shinkai blue-hour twilight sky dome, 2.5D forward-scattered silver-lined clouds,
 * 3 vertical aurora Tyndall curtains, 3,500 spectral stars with 8% optical Bokeh stars,
 * and distant human-scale silhouettes (sea utility poles & faint warm pinprick harbor lights).
 */
export class SkyDome {
  public readonly group = new THREE.Group();
  public readonly uniforms: SkyDomeUniforms;
  private readonly cloudGroup = new THREE.Group();
  private readonly lanternLights: { x: number; z: number; phase: number }[] = [];
  private readonly poleMat: THREE.MeshBasicMaterial;
  private readonly lampMat: THREE.ShaderMaterial;

  // Reflection exclusion layer = 1 (we keep full sky/aurora/lamps in reflection; trim stars slightly)
  constructor() {
    this.uniforms = {
      uTime: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uHighPulse: { value: 0 },
      uDawnBoost: { value: 0 },
      uCalm: { value: 0 },
      uEventPos: { value: new THREE.Vector3(0, 12, -26) },
      uEventGlow: { value: 0 },
      uAspect: { value: 1 },
    };

    // 1. Sky Dome Shader (4-stop Shinkai twilight blue with subtle horizon dawn blush)
    const skyGeo = new THREE.SphereGeometry(220, 48, 32);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uBass;
        uniform float uMid;
        uniform float uDawnBoost;
        uniform float uCalm;
        uniform vec3 uEventPos;
        uniform float uEventGlow;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = m * p * 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, -0.15, 1.0);

          // Exact v6 restrained Shinkai blue palette (no muddy black, no sugary pink)
          vec3 colZenith  = vec3(0.015, 0.042, 0.118); // #061126 in linear
          vec3 colMid     = vec3(0.048, 0.132, 0.318); // #122F5E
          vec3 colHorizon = vec3(0.118, 0.270, 0.505); // #245388
          vec3 colDawn    = vec3(0.875, 0.725, 0.555); // #EEDBC4 warm horizon blush

          float t1 = smoothstep(0.0, 0.36, max(h, 0.0));
          float t2 = smoothstep(0.24, 0.92, max(h, 0.0));
          vec3 col = mix(colHorizon, colMid, t1);
          col = mix(col, colZenith, t2);

          // Ultra-restrained warm dawn strip hugging the front horizon
          float frontBias = pow(max(0.0, dot(normalize(vec2(d.x, d.z)), vec2(0.0, -1.0))), 2.2);
          float bandH = exp(-pow(abs(d.y - 0.012) / (0.088 + uDawnBoost * 0.04), 1.65));
          float dawnAmt = bandH * (0.28 + 0.58 * frontBias) * (0.42 + uBass * 0.14 + uDawnBoost * 0.42);
          col = mix(col, colDawn * 0.85, clamp(dawnAmt * 0.62, 0.0, 0.68));
          col += vec3(0.95, 0.80, 0.62) * exp(-abs(d.y) / 0.018) * frontBias * (0.24 + uDawnBoost * 0.32);

          // Subtle Milky Way diagonal arch (only fully clear once calm)
          vec3 galAxis = normalize(vec3(0.42, 0.52, -0.74));
          float galBand = exp(-pow(dot(d, galAxis) * 3.1, 2.0));
          vec2 gUv = vec2(atan(d.x, -d.z) * 2.2, d.y * 5.2);
          float dust = fbm(gUv * 2.1 + vec2(0.0, uTime * 0.004));
          float rift = smoothstep(0.32, 0.72, fbm(gUv * 4.5 + 3.1));
          float mw = galBand * smoothstep(-0.02, 0.16, h) * (0.35 + 0.65 * dust) * (0.55 + 0.45 * rift);
          col += vec3(0.18, 0.34, 0.62) * mw * (0.32 + uCalm * 0.28 + uMid * 0.08);
          col += vec3(0.42, 0.40, 0.46) * pow(mw, 2.4) * (0.20 + uCalm * 0.18);

          // Soft atmospheric scatter around active breach / comet crossing
          vec3 evDir = normalize(uEventPos);
          float evDot = max(0.0, dot(d, evDir));
          float scatter = pow(evDot, 9.0) * 0.55 + pow(evDot, 42.0) * 0.9;
          col += vec3(0.38, 0.72, 0.98) * scatter * uEventGlow * 0.48;
          col += vec3(1.0, 0.93, 0.80) * pow(evDot, 90.0) * uEventGlow * 0.55;

          // Below horizon softly darken to mirror floor tone
          if (d.y < 0.0) {
            col = mix(col, vec3(0.015, 0.04, 0.10), smoothstep(0.0, -0.14, d.y));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.frustumCulled = false;
    this.group.add(skyMesh);

    // 2. Spectral Starfield (3,500 stars + 8% optical Bokeh ring stars + audio high-transient twinkle)
    this.buildStars();

    // 3. 3 vertical aurora Tyndall light curtains
    this.buildAuroraCurtains();

    // 4. 24-layer 2.5D forward-scattered silver-lined dusk clouds
    this.buildClouds();

    // 5. Distant human-scale silhouettes (sea utility poles + pinprick warm harbor lamps)
    this.poleMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#040c1c'),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.lampMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        varying float vPhase;
        void main() {
          vPhase = aPhase;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * (220.0 / max(1.0, -mv.z)), 4.0, 22.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uCalm;
        varying float vPhase;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          float core = exp(-d * d * 10.0);
          float halo = exp(-d * 3.4) * 0.42;
          float flick = 0.88 + 0.12 * sin(uTime * 1.4 + vPhase * 6.283);
          float a = (core + halo) * flick * (0.72 + uCalm * 0.28);
          vec3 col = mix(vec3(1.0, 0.72, 0.36), vec3(1.0, 0.96, 0.86), core) * 2.15;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    this.buildDistantAnchors();
  }

  private buildStars(): void {
    const count = 4800;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const seed = new Float32Array(count);
    const isBokeh = new Float32Array(count);

    const palette = [
      new THREE.Color('#fff9ec'),
      new THREE.Color('#e8f2ff'),
      new THREE.Color('#bfe4ff'),
      new THREE.Color('#ffecd0'),
      new THREE.Color('#d2dcff'),
    ];

    // Deterministic seeded stars
    let s = 2027;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      // Concentrate ~35% near Milky Way diagonal band for poetic density
      let x = 0, y = 0, z = 0;
      if (i < count * 0.36) {
        const u = (rnd() - 0.5) * Math.PI * 1.65;
        const spread = (rnd() + rnd() - 1.0) * 0.32;
        const az = u - 0.35;
        const el = 0.08 + rnd() * 1.05 + spread * 0.25;
        const r = 165 + rnd() * 35;
        const horiz = Math.cos(Math.min(el, 1.48));
        x = Math.sin(az) * horiz * r + spread * 55;
        y = Math.max(2.5, Math.sin(Math.min(el, 1.48)) * r);
        z = -Math.cos(az) * horiz * r;
      } else {
        const az = rnd() * Math.PI * 2;
        const u = rnd();
        const el = Math.asin(Math.pow(u, 0.72) * 0.96 + 0.025);
        const r = 168 + rnd() * 32;
        x = Math.cos(el) * Math.sin(az) * r;
        y = Math.sin(el) * r;
        z = Math.cos(el) * Math.cos(az) * r;
      }

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      const c = palette[Math.floor(rnd() * palette.length)];
      const mag = Math.pow(rnd(), 2.8);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;

      const bokeh = rnd() < 0.032 ? 1.0 : 0.0;
      isBokeh[i] = bokeh;
      size[i] = bokeh > 0.5 ? 4.2 + rnd() * 3.8 : 1.0 + mag * 3.8;
      seed[i] = rnd();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aBokeh', new THREE.BufferAttribute(isBokeh, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aSeed;
        attribute float aBokeh;
        uniform float uTime;
        uniform float uHighPulse;
        uniform float uCalm;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vBokeh;
        void main() {
          vColor = aColor;
          vBokeh = aBokeh;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.72 + 0.28 * sin(uTime * (0.9 + aSeed * 2.1) + aSeed * 62.83);
          // Audio high-transient gently sparkles ~6% subset of stars
          float sparkBucket = step(0.93, fract(aSeed * 19.73 + floor(uTime * 0.65) * 0.37));
          float pulse = uHighPulse * sparkBucket * 1.15;
          float hFade = smoothstep(1.5, 16.0, position.y);
          float sizeBoost = 1.0 + pulse * 0.45;
          gl_PointSize = clamp(aSize * sizeBoost * (0.75 + 0.35 * uCalm), 1.0, 18.0);
          vAlpha = hFade * tw * (0.38 + 0.48 * uCalm + pulse * 0.62);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vBokeh;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float intensity;
          if (vBokeh > 0.5) {
            // Luminous crystalline star halo with delicate diffraction cross (no soap-bubble rings!)
            float core = exp(-d * d * 14.0);
            float halo = exp(-d * 3.6) * 0.42;
            float crossSpike = (exp(-abs(p.y) * 26.0) + exp(-abs(p.x) * 26.0)) * exp(-d * 2.8) * 0.45;
            intensity = core + halo + crossSpike;
          } else {
            float core = exp(-d * d * 9.5);
            float halo = exp(-d * 3.8) * 0.38;
            intensity = core + halo;
          }
          // HDR peak for selective bloom on brightest stars
          vec3 col = vColor * (intensity > 0.6 ? 1.75 : 1.18);
          float a = intensity * vAlpha;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });

    const stars = new THREE.Points(geo, mat);
    stars.frustumCulled = false;
    this.group.add(stars);
  }

  private buildAuroraCurtains(): void {
    const configs = [
      { z: -98, y: 30, w: 170, h: 46, phase: 0.0, rotY: 0.08, opacity: 0.14 },
      { z: -116, y: 36, w: 200, h: 52, phase: 2.1, rotY: -0.14, opacity: 0.11 },
      { z: -135, y: 40, w: 230, h: 58, phase: 4.4, rotY: 0.05, opacity: 0.085 },
    ];

    for (const cfg of configs) {
      const geo = new THREE.PlaneGeometry(cfg.w, cfg.h, 48, 4);
      const posAttr = geo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const curveZ = Math.sin((x / cfg.w) * Math.PI * 1.8 + cfg.phase) * 14.0;
        posAttr.setZ(i, curveZ);
      }
      geo.computeVertexNormals();

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          ...this.uniforms,
          uPhase: { value: cfg.phase },
          uOpacity: { value: cfg.opacity },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform float uPhase;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(p.x * 0.045 + uTime * 0.18 + uPhase) * 4.5;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uBass;
          uniform float uCalm;
          uniform float uEventGlow;
          uniform float uPhase;
          uniform float uOpacity;
          varying vec2 vUv;

          float h1(float n) { return fract(sin(n) * 43758.5453); }
          float n1(float x) {
            float i = floor(x);
            float f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            return mix(h1(i), h1(i + 1.0), f);
          }

          void main() {
            float horizEdge = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
            float vert = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.42, vUv.y);
            float s1 = n1(vUv.x * 18.0 + uTime * 0.09 + uPhase);
            float s2 = n1(vUv.x * 38.0 - uTime * 0.06 + uPhase * 2.1);
            float rays = pow(mix(s1, s2, 0.42), 1.65);

            vec3 colBot = vec3(0.32, 0.76, 0.96);
            vec3 colTop = vec3(0.24, 0.34, 0.74);
            vec3 col = mix(colBot, colTop, vUv.y);
            col = mix(col, vec3(0.95, 0.90, 0.80), pow(rays, 3.0) * 0.22);

            float breathe = 0.78 + 0.22 * uBass + uEventGlow * 0.45;
            float a = horizEdge * vert * rays * uOpacity * breathe * (0.35 + uCalm * 0.65);
            gl_FragColor = vec4(col * a * 1.15, a);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, cfg.y, cfg.z);
      mesh.rotation.y = cfg.rotY;
      this.group.add(mesh);
    }
  }

  private buildClouds(): void {
    // 24 curved 2.5D silver-lined twilight cloud billboards hugging the low horizon
    let s = 90125;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    const sharedGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 24; i++) {
      const spreadX = (i / 23 - 0.5) * 190 + (rnd() - 0.5) * 24;
      const distZ = -78 - rnd() * 58;
      const heightY = 4.2 + rnd() * 14.5;
      const scaleX = 28 + rnd() * 36;
      const scaleY = 6.5 + rnd() * 9.5;
      const seed = rnd() * 100.0;

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          ...this.uniforms,
          uSeed: { value: seed },
          uTint: { value: rnd() },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uMid;
          uniform float uDawnBoost;
          uniform float uEventGlow;
          uniform vec3 uEventPos;
          uniform float uSeed;
          uniform float uTint;
          varying vec2 vUv;
          varying vec3 vWorldPos;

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
          float fbm(vec2 p) {
            float v = 0.0; float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * noise(p);
              p *= 2.04; a *= 0.5;
            }
            return v;
          }

          void main() {
            vec2 p = (vUv - 0.5) * vec2(2.4, 2.0);
            float mask = exp(-dot(p * vec2(0.82, 1.15), p * vec2(0.82, 1.15)) * 1.45);
            float n = fbm(vUv * vec2(3.8, 2.4) + vec2(uSeed + uTime * 0.008, uSeed * 0.5));
            float density = smoothstep(0.28, 0.72, n * mask * 1.75);
            if (density < 0.01) discard;

            // Silver lining from horizon bottom & top light scatter
            float evDist = length(vWorldPos.xy - uEventPos.xy) * 0.025;
            float evLit = exp(-evDist * evDist) * uEventGlow;

            vec3 shadowCol = vec3(0.036, 0.095, 0.235);
            vec3 rimCol = mix(vec3(0.42, 0.68, 0.94), vec3(0.98, 0.86, 0.70), 0.48 + 0.35 * uTint);
            float edge = (1.0 - smoothstep(0.28, 0.88, vUv.y)) * (0.78 + uDawnBoost * 0.55)
                       + smoothstep(0.58, 0.95, vUv.y) * (0.28 + evLit * 0.95);
            float rim = clamp(edge * (1.0 - density * 0.45) + evLit * 0.6, 0.0, 1.0);

            vec3 col = mix(shadowCol, rimCol, rim * (0.68 + uMid * 0.22));
            float alpha = density * (0.20 + 0.12 * (1.0 - uTint)) * smoothstep(0.0, 0.18, vUv.y);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const cloud = new THREE.Mesh(sharedGeo, mat);
      cloud.position.set(spreadX, heightY, distZ);
      cloud.scale.set(scaleX, scaleY, 1);
      cloud.userData.baseX = spreadX;
      cloud.userData.drift = 0.08 + rnd() * 0.14;
      this.cloudGroup.add(cloud);
    }
    this.group.add(this.cloudGroup);
  }

  private buildDistantAnchors(): void {
    // Ultra-delicate human-scale reference silhouettes along the far right/left horizon
    // Inspired by Makoto Shinkai sea utility poles — tiny scale makes the breaching whale feel colossal!
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.06, 3.1, 6);
    const armGeo = new THREE.BoxGeometry(1.15, 0.055, 0.055);
    const wirePts: THREE.Vector3[] = [];

    const poleCoords = [
      { x: -42, z: -72, h: 1.0 },
      { x: -33.5, z: -74, h: 0.94 },
      { x: -25.5, z: -76, h: 0.88 },
      { x: -18.0, z: -78, h: 0.82 },
      { x: -11.5, z: -80, h: 0.76 },
      { x: 31, z: -78, h: 0.84 },
      { x: 39, z: -75, h: 0.92 },
      { x: 47, z: -72, h: 0.98 },
    ];

    for (let i = 0; i < poleCoords.length; i++) {
      const p = poleCoords[i];
      const holder = new THREE.Group();
      const post = new THREE.Mesh(poleGeo, this.poleMat);
      post.scale.y = p.h;
      post.position.y = 1.55 * p.h - 0.15;
      holder.add(post);

      const arm = new THREE.Mesh(armGeo, this.poleMat);
      arm.scale.x = p.h;
      arm.position.y = 2.68 * p.h - 0.15;
      holder.add(arm);

      holder.position.set(p.x, 0, p.z);
      this.group.add(holder);

      // Connect wires within the same cluster
      if (i < 4) {
        const q = poleCoords[i + 1];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          const sag = Math.sin(t * Math.PI) * 0.28;
          wirePts.push(
            new THREE.Vector3(
              THREE.MathUtils.lerp(p.x, q.x, t),
              THREE.MathUtils.lerp(2.68 * p.h, 2.68 * q.h, t) - 0.15 - sag,
              THREE.MathUtils.lerp(p.z, q.z, t)
            )
          );
        }
      }
      if (i >= 5 && i < 7) {
        const q = poleCoords[i + 1];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          const sag = Math.sin(t * Math.PI) * 0.26;
          wirePts.push(
            new THREE.Vector3(
              THREE.MathUtils.lerp(p.x, q.x, t),
              THREE.MathUtils.lerp(2.68 * p.h, 2.68 * q.h, t) - 0.15 - sag,
              THREE.MathUtils.lerp(p.z, q.z, t)
            )
          );
        }
      }
    }

    // Break wires between two clusters via LineSegments
    const segPts: number[] = [];
    for (let i = 0; i < wirePts.length - 1; i++) {
      if (wirePts[i].distanceTo(wirePts[i + 1]) < 4.5) {
        segPts.push(
          wirePts[i].x, wirePts[i].y, wirePts[i].z,
          wirePts[i + 1].x, wirePts[i + 1].y, wirePts[i + 1].z
        );
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(segPts, 3));
    const wireMat = new THREE.LineBasicMaterial({
      color: '#08152d',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.group.add(new THREE.LineSegments(wireGeo, wireMat));

    // Tiny pinprick warm harbor lamps whose thin reflections shimmer on the water
    const lamps = [
      { x: -18.0, y: 2.38, z: -78, phase: 0.1, size: 2.15 },
      { x: -11.5, y: 2.18, z: -80, phase: 0.45, size: 1.85 },
      { x: 31.0, y: 2.40, z: -78, phase: 0.72, size: 2.05 },
      { x: 47.0, y: 2.75, z: -72, phase: 0.9, size: 1.75 },
    ];
    const lp = new Float32Array(lamps.length * 3);
    const lph = new Float32Array(lamps.length);
    const ls = new Float32Array(lamps.length);
    lamps.forEach((l, i) => {
      lp[i * 3] = l.x;
      lp[i * 3 + 1] = l.y;
      lp[i * 3 + 2] = l.z;
      lph[i] = l.phase;
      ls[i] = l.size;
      this.lanternLights.push({ x: l.x, z: l.z, phase: l.phase });
    });
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lGeo.setAttribute('aPhase', new THREE.BufferAttribute(lph, 1));
    lGeo.setAttribute('aSize', new THREE.BufferAttribute(ls, 1));
    this.group.add(new THREE.Points(lGeo, this.lampMat));
  }

  public getLanternPositions(): { x: number; z: number; phase: number }[] {
    return this.lanternLights;
  }

  public update(time: number, bass: number, mid: number, highPulse: number, calm: number, dawnBoost: number, eventPos: THREE.Vector3, eventGlow: number, aspect: number): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uBass.value = bass;
    this.uniforms.uMid.value = mid;
    this.uniforms.uHighPulse.value = highPulse;
    this.uniforms.uCalm.value = calm;
    this.uniforms.uDawnBoost.value = dawnBoost;
    this.uniforms.uEventPos.value.copy(eventPos);
    this.uniforms.uEventGlow.value = eventGlow;
    this.uniforms.uAspect.value = aspect;

    // Gentle cloud drift
    for (const c of this.cloudGroup.children) {
      const bx = c.userData.baseX as number;
      const dr = c.userData.drift as number;
      c.position.x = bx + Math.sin(time * 0.018 + dr * 12.0) * 3.8;
    }
  }
}
