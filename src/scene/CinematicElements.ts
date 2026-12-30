import * as THREE from 'three';

/**
 * 2.0 All-GPU-Driven Theatrical Elements (Zero per-frame matrix uploads, Zero-GC!):
 *
 * Act 1 (Magical Sunset):
 *   - Soft atmospheric distant island silhouettes
 *   - Warm defocused shore lamps + elongated water reflection glints
 *   - Iconic miniature glowing Sea Train gliding along the sunset horizon!
 *   - 5 backlit white sea-birds soaring in golden breeze
 *
 * Act 2 (Gemstone Starlit Night):
 *   - 75 glowing silver fish vortex swirling under crystal Fresnel water (ro=20)
 *   - 7 translucent crystal glass jellyfish pulsing beneath the surface (ro=22)
 *   - 1 epic ice-cyan/soft-blush dual-tail main comet + 4 delicate hairline meteors
 *
 * Act 3 (2027 Radiant Dawn):
 *   - 4 slanted 35° soft-edge Tyndall God Rays piercing through clouds
 *   - 7 sunlit gliding white birds
 *   - 22 airy translucent warm-white sunlight butterflies rising with the breeze
 *   - Unified prevailing-wind transparent breeze ribbons & sunlit dust/dandelion motes
 *
 * Act 4 Interactive:
 *   - User-drawn delicate shooting star pool (6 slots, Zero-GC ring buffer)
 */
export class CinematicElements {
  public readonly underGroup = new THREE.Group();
  public readonly overGroup = new THREE.Group();

  private readonly uTime = { value: 0 };
  private readonly uMood = { value: 0 };
  private readonly uSunsetW = { value: 1 };
  private readonly uNightW = { value: 0 };
  private readonly uDawnW = { value: 0 };
  private readonly uUnderVis = { value: 0 };
  private readonly uCometProg = { value: 0 };
  private readonly uCometOp = { value: 0 };
  private readonly uSunDir = { value: new THREE.Vector3(0.2, 0.14, -0.97).normalize() };
  private readonly uRayVis = { value: 0 };
  private readonly uButterflyVis = { value: 0 };
  private readonly uTrainPos = { value: 0 };
  private readonly uFlowOpacity = { value: 1 };
  private readonly uFlowSpeed = { value: 1 };
  private readonly uLensFlare = { value: 0 };
  private readonly uLensFlarePos = { value: new THREE.Vector2(0.5, 0.5) };

  // Interactive shooting star pool
  private readonly meteorPool: { start: THREE.Vector3; dir: THREE.Vector3; birth: number; len: number; mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = [];
  private meteorHead = 0;

  // Dynamic visibility refs
  private readonly fishMesh: THREE.InstancedMesh;
  private readonly jellyMesh: THREE.InstancedMesh;
  private readonly cometGroup: THREE.Group;
  private readonly trainGroup: THREE.Group;
  private readonly godRayMesh: THREE.InstancedMesh;
  private readonly butterflyMesh: THREE.InstancedMesh;

  constructor(isMobile: boolean) {
    // --- Distant layered blue-violet island ridges (replaces bleak utility poles!) ---
    this.buildIslandsAndLamps();

    // --- Magical Sunset Sea Train gliding silently across the horizon ---
    this.trainGroup = this.buildSeaTrain();
    this.overGroup.add(this.trainGroup);

    // --- Underwater 75 Silver Fish Vortex (ro=20) ---
    this.fishMesh = this.buildSilverFish();
    this.underGroup.add(this.fishMesh);

    // --- Underwater 7 Crystal Glass Jellyfish (ro=22) ---
    this.jellyMesh = this.buildCrystalJellyfish();
    this.underGroup.add(this.jellyMesh);

    // --- Backlit White Birds / Morning Swallows (Instanced, wing-flapping in GPU) ---
    this.overGroup.add(this.buildWhiteBirds(isMobile ? 6 : 8));

    // --- Epic Dual-Tail Main Comet + 4 delicate ambient meteors ---
    this.cometGroup = this.buildMainComet();
    this.overGroup.add(this.cometGroup);
    this.overGroup.add(this.buildAmbientMeteors());

    // --- 4 Slanted 35° Soft-Edge Tyndall God Rays (Dawn bloom) ---
    this.godRayMesh = this.buildGodRays();
    this.overGroup.add(this.godRayMesh);

    // --- 22 Airy Translucent Warm-White Sunlight Butterflies ---
    this.butterflyMesh = this.buildLightButterflies(22);
    this.overGroup.add(this.butterflyMesh);

    // --- Unified Prevailing-Wind Breeze Ribbons & Sunlit Dust / Dandelion Motes ---
    this.overGroup.add(this.buildBreezeRibbons(isMobile ? 28 : 42));
    this.overGroup.add(this.buildSunlitMotes(isMobile ? 160 : 240));

    // --- Subtle Hexagonal Anime Lens Flare (screen-space quad, only 15% opacity during sun crossing) ---
    this.overGroup.add(this.buildLensFlare());

    // --- Interactive Act 4 Shooting Star Pool ---
    this.initUserMeteorPool();
  }

  private buildIslandsAndLamps(): void {
    // Soft distant island silhouettes wrapping the far horizon for atmospheric scale
    const islandGeo = new THREE.PlaneGeometry(180, 14, 48, 2);
    const ip = islandGeo.attributes.position;
    for (let i = 0; i < ip.count; i++) {
      const x = ip.getX(i);
      const y = ip.getY(i);
      if (y > 0) {
        const ridge =
          Math.exp(-Math.pow((x + 54) / 28, 2)) * 8.2 +
          Math.exp(-Math.pow((x + 28) / 14, 2)) * 4.5 +
          Math.exp(-Math.pow((x - 58) / 26, 2)) * 7.4 +
          Math.exp(-Math.pow((x - 36) / 15, 2)) * 3.8 +
          Math.sin(x * 0.19) * 0.8;
        ip.setY(i, ridge - 3.5);
      } else {
        ip.setY(i, -4.0);
      }
    }
    const islandMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMood: this.uMood },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          vec3 c0 = vec3(0.20, 0.20, 0.48); // Sunset lilac island silhouette
          vec3 c1 = vec3(0.02, 0.06, 0.18); // Night sapphire island
          vec3 c2 = vec3(0.22, 0.44, 0.72); // Dawn misty blue island
          vec3 col = uMood < 1.0 ? mix(c0, c1, uMood) : mix(c1, c2, uMood - 1.0);
          float a = smoothstep(0.0, 0.35, vUv.y) * 0.62 * smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const islandMesh = new THREE.Mesh(islandGeo, islandMat);
    islandMesh.position.set(0, 3.2, -138);
    islandMesh.renderOrder = 52;
    this.overGroup.add(islandMesh);

    // 7 warm defocused distant shore lamps + elongated water reflections (echoes v7 "wet street lamps")
    const lampPositions = [
      [-62, 1.4, -134], [-54, 1.1, -133], [-47, 1.5, -134], [-38, 1.0, -132],
      [42, 1.2, -133], [52, 1.4, -134], [61, 1.0, -133],
    ];
    const lp = new Float32Array(lampPositions.length * 3);
    const lrp = new Float32Array(lampPositions.length * 3);
    lampPositions.forEach((p, i) => {
      lp[i * 3] = p[0]; lp[i * 3 + 1] = p[1]; lp[i * 3 + 2] = p[2];
      lrp[i * 3] = p[0]; lrp[i * 3 + 1] = -p[1] * 1.4; lrp[i * 3 + 2] = p[2];
    });
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    const lMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: /* glsl */ `
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = 11.0;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          float glow = exp(-d * d * 5.0) * 0.72 + exp(-d * 2.5) * 0.3;
          float vis = mix(1.0, 0.25, smoothstep(1.3, 2.0, uMood));
          gl_FragColor = vec4(vec3(1.55, 1.08, 0.56) * glow * vis, glow * vis);
        }
      `,
    });
    const lampPts = new THREE.Points(lGeo, lMat);
    lampPts.renderOrder = 53;
    this.overGroup.add(lampPts);

    // Subtle elongated vertical warm reflections beneath lamps on mirror horizon
    const rGeo = new THREE.PlaneGeometry(1.1, 10.0);
    const rMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          float vert = smoothstep(0.0, 0.9, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
          float horiz = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 5.5);
          float shim = 0.72 + 0.28 * sin(vUv.y * 36.0 + uTime * 3.5);
          float vis = mix(0.65, 0.14, smoothstep(1.3, 2.0, uMood));
          gl_FragColor = vec4(vec3(1.4, 0.95, 0.52) * vert * horiz * shim * vis, vert * horiz * vis);
        }
      `,
    });
    lampPositions.forEach((p) => {
      const m = new THREE.Mesh(rGeo, rMat);
      m.position.set(p[0], -2.8, p[2] + 6);
      m.rotation.x = -Math.PI * 0.42;
      m.renderOrder = 31;
      this.overGroup.add(m);
    });
  }

  private buildSeaTrain(): THREE.Group {
    // Iconic Shinkai / Ghibli silhouette Sea Train with warm amber carriage windows gliding on sunset horizon
    const grp = new THREE.Group();
    const carGeo = new THREE.BoxGeometry(5.6, 1.1, 0.5);
    const carMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSunsetW: this.uSunsetW, uTime: this.uTime },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        varying vec2 vUv;
        void main() {
          // 5 glowing amber carriage windows
          float wx = fract(vUv.x * 5.0);
          float win = step(0.18, wx) * step(wx, 0.82) * step(0.38, vUv.y) * step(vUv.y, 0.78);
          vec3 body = vec3(0.08, 0.12, 0.28);
          vec3 lit = vec3(1.85, 1.25, 0.62);
          vec3 col = mix(body, lit, win);
          float a = (0.72 + win * 0.28) * uSunsetW;
          if (a < 0.02) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const reflMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uSunsetW: this.uSunsetW, uTime: this.uTime },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float wx = fract(vUv.x * 5.0);
          float win = smoothstep(0.1, 0.3, wx) * smoothstep(0.9, 0.7, wx);
          float shim = 0.65 + 0.35 * sin(vUv.y * 28.0 + uTime * 4.2);
          float fade = smoothstep(0.0, 0.88, vUv.y);
          float a = win * fade * shim * uSunsetW * 0.52;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(1.65, 1.08, 0.55) * a, a);
        }
      `,
    });
    const reflGeo = new THREE.PlaneGeometry(5.4, 3.6);
    for (let i = 0; i < 4; i++) {
      const car = new THREE.Mesh(carGeo, carMat);
      car.position.set(i * 6.2 - 9.3, 0.75, -108);
      car.renderOrder = 46;
      grp.add(car);

      const rf = new THREE.Mesh(reflGeo, reflMat);
      rf.position.set(i * 6.2 - 9.3, -1.2, -106);
      rf.renderOrder = 32;
      grp.add(rf);
    }
    return grp;
  }

  private buildSilverFish(): THREE.InstancedMesh {
    const count = 75;
    // Sleek diamond fish silhouette (zero heavy geometry)
    const geo = new THREE.ConeGeometry(0.16, 1.05, 4);
    geo.rotateX(Math.PI / 2);

    const aParam = new Float32Array(count * 4); // [orbitRadius, angleOffset, depthY, speed]
    let s = 112233;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aParam[i * 4] = 4.2 + rnd() * 14.5;
      aParam[i * 4 + 1] = rnd() * Math.PI * 2;
      aParam[i * 4 + 2] = -2.0 - rnd() * 8.2;
      aParam[i * 4 + 3] = 0.42 + rnd() * 0.35;
    }
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        uniform float uTime;
        varying float vDepth;
        varying float vTail;
        void main() {
          vec3 p = position;
          // Graceful swimming tail wag
          float wag = sin(uTime * 8.5 + aParam.y * 5.0) * 0.14 * clamp(-p.z + 0.5, 0.0, 1.0);
          p.x += wag;
          vTail = clamp(-p.z + 0.5, 0.0, 1.0);

          float ang = aParam.y + uTime * aParam.w;
          float r = aParam.x + sin(uTime * 0.8 + aParam.y) * 1.4;
          vec3 center = vec3(cos(ang) * r, aParam.z + sin(uTime * 1.1 + aParam.y * 3.0) * 0.55, sin(ang) * r - 18.0);
          vec3 fwd = normalize(vec3(-sin(ang), 0.0, cos(ang)));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
          vec3 wp = center + right * p.x + vec3(0.0, p.y, 0.0) + fwd * p.z;
          vDepth = max(0.0, -wp.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying float vDepth;
        varying float vTail;
        void main() {
          vec3 absorb = exp(-vDepth * vec3(0.08, 0.03, 0.015));
          vec3 col = mix(vec3(1.1, 1.32, 1.65), vec3(0.45, 0.92, 1.35), vTail) * absorb;
          float a = uUnderVis * (0.48 + 0.42 * (1.0 - vTail));
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildCrystalJellyfish(): THREE.InstancedMesh {
    const count = 7;
    const geo = new THREE.SphereGeometry(0.95, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const aParam = new Float32Array(count * 4); // [x, y, z, phase]
    const coords = [
      [-9, -3.6, -13, 0.0], [7.5, -4.8, -16, 1.3], [-4.2, -6.2, -21, 2.6],
      [11.0, -3.8, -22, 3.8], [2.2, -5.0, -11, 4.9], [-12.5, -5.2, -19, 5.7], [5.5, -6.8, -26, 0.8],
    ];
    coords.forEach((c, i) => {
      aParam[i * 4] = c[0]; aParam[i * 4 + 1] = c[1]; aParam[i * 4 + 2] = c[2]; aParam[i * 4 + 3] = c[3];
    });
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vRim;
        void main() {
          float pulse = sin(uTime * 1.45 + aParam.w);
          vec3 p = position;
          float skirt = smoothstep(0.0, 1.0, 1.0 - p.y);
          float expand = 1.0 + pulse * 0.16 * skirt;
          p.x *= expand;
          p.z *= expand;
          p.y *= 1.0 - pulse * 0.10;
          vec3 wp = p + vec3(aParam.x + sin(uTime * 0.25 + aParam.w) * 1.2, aParam.y + sin(uTime * 0.55 + aParam.w) * 0.65, aParam.z);
          vNormal = normalize(normal);
          vViewDir = normalize(cameraPosition - wp);
          vRim = skirt;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vRim;
        void main() {
          // Ultra-pure glass crystal jellyfish: virtually invisible center, razor ice-cyan rim!
          float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.6);
          vec3 col = mix(vec3(0.45, 0.88, 1.25), vec3(0.95, 0.98, 1.25), vRim * 0.5);
          float a = uUnderVis * (fres * 0.58 + vRim * 0.16);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a * 1.25, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 22;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildWhiteBirds(count: number): THREE.InstancedMesh {
    // Minimalist graceful V-wing gliding seagull/swallow mesh
    const verts = new Float32Array([
      0, 0, 0.35, -0.9, 0.15, -0.25, 0, 0, -0.25,
      0, 0, 0.35, 0, 0, -0.25, 0.9, 0.15, -0.25,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const aData = new Float32Array(count * 4); // [xOff, yOff, zOff, phase]
    for (let i = 0; i < count; i++) {
      aData[i * 4] = -36 + i * 7.5 + (i % 2) * 3.0;
      aData[i * 4 + 1] = 15 + Math.sin(i * 1.7) * 5.0;
      aData[i * 4 + 2] = -46 - (i % 3) * 10;
      aData[i * 4 + 3] = i * 1.15;
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uSunsetW: this.uSunsetW, uDawnW: this.uDawnW },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying float vWing;
        void main() {
          vec3 p = position;
          float span = abs(p.x);
          vWing = span;
          float flap = sin(uTime * 4.4 + aData.w) * 0.42 * span;
          p.y += flap;
          float xMove = mod(aData.x + uTime * 3.2 + 52.0, 104.0) - 52.0;
          float yFloat = aData.y + sin(uTime * 0.65 + aData.w) * 1.4;
          vec3 wp = p * 1.45 + vec3(xMove, yFloat, aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        uniform float uDawnW;
        varying float vWing;
        void main() {
          float vis = clamp(uSunsetW * 0.92 + uDawnW * 1.0, 0.0, 1.0);
          if (vis < 0.02) discard;
          // Backlit dark silhouette core + sunlit golden wingtips!
          vec3 core = mix(vec3(0.18, 0.16, 0.36), vec3(0.55, 0.72, 0.94), uDawnW);
          vec3 edge = mix(vec3(1.55, 1.12, 0.74), vec3(1.65, 1.52, 1.22), uDawnW);
          vec3 col = mix(core, edge, smoothstep(0.35, 0.9, vWing));
          gl_FragColor = vec4(col, vis * 0.92);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 47;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildMainComet(): THREE.Group {
    const grp = new THREE.Group();
    const headGeo = new THREE.PlaneGeometry(16, 16);
    const headMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uCometOp: this.uCometOp },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uCometOp;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = length(p);
          float core = exp(-d * d * 24.0);
          float halo = exp(-d * 3.8) * 0.55;
          float spike = exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 2.6) * 0.85;
          vec3 col = mix(vec3(0.46, 0.88, 1.35), vec3(1.55, 1.44, 1.22), core);
          float a = (core * 1.4 + halo + spike) * uCometOp;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    grp.add(new THREE.Mesh(headGeo, headMat));

    const tailGeo = new THREE.PlaneGeometry(68, 4.4, 24, 1);
    tailGeo.translate(-34, 0, 0);
    const tp = tailGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const t = Math.abs(tp.getX(i)) / 68;
      tp.setY(i, tp.getY(i) * (0.3 + t * 0.85) + t * t * 3.8);
    }
    const tailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uCometOp: this.uCometOp, uTime: this.uTime },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uCometOp;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float along = pow(vUv.x, 1.9);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * (6.2 + (1.0 - vUv.x) * 4.5));
          // Signature Your Name dual cyan + soft rose blush shimmer!
          vec3 c1 = vec3(0.42, 0.86, 1.35);
          vec3 c2 = vec3(1.18, 0.72, 0.96);
          vec3 col = mix(mix(c2, c1, smoothstep(0.2, 0.7, vUv.y)), vec3(1.45, 1.4, 1.25), pow(vUv.x, 2.6));
          float a = along * across * uCometOp * 0.78;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const tail = new THREE.Mesh(tailGeo, tailMat);
    tail.rotation.z = -0.26;
    grp.add(tail);
    grp.renderOrder = 58;
    return grp;
  }

  private buildAmbientMeteors(): THREE.InstancedMesh {
    const count = 4;
    const geo = new THREE.PlaneGeometry(16, 0.28);
    const aData = new Float32Array(count * 4); // [x, y, z, phase]
    const list = [
      [-28, 36, -85, 0.0], [18, 42, -92, 0.34], [-8, 32, -88, 0.62], [36, 38, -96, 0.86],
    ];
    list.forEach((m, i) => { aData[i * 4] = m[0]; aData[i * 4 + 1] = m[1]; aData[i * 4 + 2] = m[2]; aData[i * 4 + 3] = m[3]; });
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uNightW: this.uNightW },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vLife;
        void main() {
          vUv = uv;
          float cycle = fract(uTime * 0.14 + aData.w);
          vLife = smoothstep(0.0, 0.03, cycle) * (1.0 - smoothstep(0.11, 0.18, cycle));
          float travel = cycle * 120.0;
          vec3 p = position;
          float c = cos(-0.42), s = sin(-0.42);
          p.xy = mat2(c, -s, s, c) * p.xy;
          vec3 wp = p + vec3(aData.x + travel * 0.9, aData.y - travel * 0.42, aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uNightW;
        varying vec2 vUv;
        varying float vLife;
        void main() {
          float along = pow(vUv.x, 2.5);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 9.0);
          float a = along * across * vLife * uNightW * 0.95;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(1.15, 1.38, 1.65) * a, a);
        }
      `,
    });
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.renderOrder = 57;
    m.frustumCulled = false;
    return m;
  }

  private buildGodRays(): THREE.InstancedMesh {
    // 4 slanted 35° soft-edge Tyndall shafts ("morning sun slanting across the desk corner")
    const count = 4;
    const geo = new THREE.PlaneGeometry(18, 128);
    const aData = new Float32Array(count * 3); // [xOffset, widthScale, seed]
    const rays = [[-18, 1.15, 0.1], [-2, 0.85, 0.4], [14, 1.25, 0.72], [30, 0.78, 0.9]];
    rays.forEach((r, i) => { aData[i * 3] = r[0]; aData[i * 3 + 1] = r[1]; aData[i * 3 + 2] = r[2]; });
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uRayVis: this.uRayVis, uMood: this.uMood },
      vertexShader: /* glsl */ `
        attribute vec3 aData;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aData.z;
          vec3 p = vec3(position.x * aData.y, position.y, position.z);
          // Slant sharply at ~35° matching sunlit morning diagonal
          float ang = -0.58;
          p.xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xy;
          vec3 wp = p + vec3(aData.x + 8.0, 22.0, -72.0 - aData.z * 22.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRayVis;
        uniform float uMood;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float horiz = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 3.8);
          float vert = smoothstep(0.0, 0.42, vUv.y) * smoothstep(1.0, 0.48, vUv.y);
          float shimmer = 0.78 + 0.22 * sin(uTime * 0.42 + vSeed * 18.0);
          vec3 col = mix(vec3(1.25, 0.88, 0.55), vec3(1.38, 1.24, 0.92), smoothstep(1.0, 2.0, uMood));
          float a = horiz * vert * shimmer * uRayVis * 0.16;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 60;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildLightButterflies(count: number): THREE.InstancedMesh {
    // Airy translucent warm-white sunlight butterflies rising with the morning breeze
    const verts = new Float32Array([
      0, 0, 0.14, -0.32, 0.05, 0.22, -0.26, 0.02, -0.18,
      0, 0, 0.14, 0.26, 0.02, -0.18, 0.32, 0.05, 0.22,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    const aData = new Float32Array(count * 4);
    let s = 882027;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aData[i * 4] = (rnd() - 0.5) * 32.0;
      aData[i * 4 + 1] = 2.5 + rnd() * 16.0;
      aData[i * 4 + 2] = -8.0 - rnd() * 28.0;
      aData[i * 4 + 3] = rnd() * 6.283;
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uButterflyVis: this.uButterflyVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying float vWing;
        varying float vSeed;
        void main() {
          vec3 p = position;
          vWing = abs(p.x) / 0.32;
          vSeed = aData.w;
          float flap = sin(uTime * 11.0 + aData.w * 4.0) * 1.05;
          float s = p.x >= 0.0 ? 1.0 : -1.0;
          float ang = flap * s;
          p.xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xy;

          // Gentle upward diagonal breeze drift ("fair wind")
          float driftX = mod(aData.x + uTime * 1.35 + 18.0, 36.0) - 18.0;
          float driftY = aData.y + sin(uTime * 0.9 + aData.w) * 1.8 + mod(uTime * 0.65 + aData.w * 2.0, 10.0) * 0.45;
          vec3 wp = p * 1.15 + vec3(driftX, driftY, aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uButterflyVis;
        varying float vWing;
        void main() {
          vec3 col = mix(vec3(1.25, 1.18, 0.96), vec3(1.55, 1.48, 1.24), vWing);
          float a = uButterflyVis * (0.28 + 0.56 * vWing);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 61;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildBreezeRibbons(count: number): THREE.InstancedMesh {
    // Opening flowing wind streaks + persistent gentle diagonal "fair wind" wisps
    const geo = new THREE.PlaneGeometry(1, 1);
    const aData = new Float32Array(count * 4); // [x, y, z, seed]
    let s = 334455;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aData[i * 4] = (rnd() - 0.5) * 64;
      aData[i * 4 + 1] = 0.8 + rnd() * 18;
      aData[i * 4 + 2] = -6 - rnd() * 42;
      aData[i * 4 + 3] = rnd();
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.uTime,
        uFlowOpacity: this.uFlowOpacity,
        uFlowSpeed: this.uFlowSpeed,
        uMood: this.uMood,
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        uniform float uFlowSpeed;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv; vSeed = aData.w;
          float len = mix(4.0, 12.5, aData.w);
          float thick = mix(0.06, 0.24, aData.w);
          float cx = mod(aData.x + uTime * (6.5 + 10.0 * aData.w) * uFlowSpeed + 34.0, 68.0) - 34.0;
          vec3 wp = vec3(cx + position.x * len, aData.y + position.y * thick + sin(cx * 0.14 + aData.w * 6.0) * 0.45, aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFlowOpacity;
        uniform float uMood;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float dx = abs(vUv.x - 0.5) * 2.0;
          float dy = abs(vUv.y - 0.5) * 2.0;
          float shape = exp(-dx * dx * 3.0) * exp(-dy * dy * 4.5);
          vec3 c0 = mix(vec3(1.25, 0.88, 0.62), vec3(0.85, 0.72, 1.25), vSeed);
          vec3 c2 = mix(vec3(0.75, 1.15, 1.45), vec3(1.42, 1.32, 1.08), vSeed);
          vec3 col = mix(c0, c2, smoothstep(0.3, 1.8, uMood));
          float a = shape * uFlowOpacity * (0.20 + 0.26 * vSeed);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.renderOrder = 62;
    m.frustumCulled = false;
    return m;
  }

  private buildSunlitMotes(count: number): THREE.Points {
    // Unified prevailing-wind sunlit dust & soft dandelion fluff (glows when crossing sunbeams!)
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    let s = 909027;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rnd() - 0.5) * 44;
      pos[i * 3 + 1] = 1.0 + rnd() * 22;
      pos[i * 3 + 2] = -4 - rnd() * 34;
      seed[i * 2] = rnd();
      seed[i * 2 + 1] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vSeed = aSeed.x;
          vec3 p = position;
          p.x = mod(p.x + uTime * (0.6 + aSeed.x * 1.1) + 22.0, 44.0) - 22.0;
          p.y = mod(p.y + uTime * (0.28 + aSeed.y * 0.45), 22.0) + 0.8;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float isFluff = step(0.86, aSeed.y);
          gl_PointSize = clamp((mix(1.8, 4.2, aSeed.x) + isFluff * 3.8) * (24.0 / max(4.0, -mv.z)), 1.5, 16.0);
          float breath = 0.5 + 0.5 * sin(uTime * 1.6 + aSeed.x * 40.0);
          vAlpha = breath * mix(0.32, 0.58, isFluff);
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
          float shape = exp(-d * d * 4.5);
          vec3 col = uMood < 1.0
            ? vec3(1.45, 1.05, 0.72)
            : (uMood < 1.4 ? vec3(0.75, 1.15, 1.45) : vec3(1.48, 1.38, 1.08));
          float a = shape * vAlpha;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 63;
    pts.frustumCulled = false;
    return pts;
  }

  private buildLensFlare(): THREE.Mesh {
    // Subtle restrained hexagonal anime lens flare (only 14% opacity sweeping across sun axis)
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uIntensity: this.uLensFlare, uPos: this.uLensFlarePos },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uIntensity;
        uniform vec2 uPos;
        varying vec2 vUv;
        float hex(vec2 p, float r) {
          p = abs(p);
          return max(dot(p, normalize(vec2(1.0, 1.732))), p.x) - r;
        }
        void main() {
          if (uIntensity < 0.01) discard;
          vec2 toCenter = vec2(0.5) - uPos;
          float acc = 0.0;
          vec3 col = vec3(0.0);
          float h1 = smoothstep(0.01, -0.02, hex(vUv - (uPos + toCenter * 0.55), 0.045));
          float h2 = smoothstep(0.01, -0.02, hex(vUv - (uPos + toCenter * 1.15), 0.075));
          float h3 = smoothstep(0.01, -0.02, hex(vUv - (uPos + toCenter * 1.65), 0.032));
          col += vec3(1.1, 0.92, 0.72) * h1 * 0.14;
          col += vec3(0.65, 0.98, 1.25) * h2 * 0.10;
          col += vec3(1.2, 0.82, 0.95) * h3 * 0.12;
          acc = (h1 + h2 + h3) * uIntensity;
          gl_FragColor = vec4(col * uIntensity, acc * 0.16);
        }
      `,
    });
    const q = new THREE.Mesh(geo, mat);
    q.renderOrder = 65;
    q.frustumCulled = false;
    return q;
  }

  private initUserMeteorPool(): void {
    const geo = new THREE.PlaneGeometry(1, 0.30);
    geo.translate(-0.5, 0, 0);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uOpacity: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float along = pow(vUv.x, 2.3);
            float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 8.0);
            vec3 col = mix(vec3(0.55, 0.94, 1.38), vec3(1.55, 1.48, 1.28), vUv.x);
            float a = along * across * uOpacity;
            gl_FragColor = vec4(col * a, a);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 64;
      this.overGroup.add(mesh);
      this.meteorPool.push({
        start: new THREE.Vector3(),
        dir: new THREE.Vector3(1, 0, 0),
        birth: -999,
        len: 12,
        mesh,
        mat,
      });
    }
  }

  public spawnUserMeteor(start: THREE.Vector3, end: THREE.Vector3, time: number): void {
    const slot = this.meteorPool[this.meteorHead];
    this.meteorHead = (this.meteorHead + 1) % this.meteorPool.length;
    slot.start.copy(start);
    slot.dir.copy(end).sub(start);
    slot.len = Math.max(8, Math.min(26, slot.dir.length() * 0.9));
    slot.dir.normalize();
    slot.birth = time;
  }

  public update(
    time: number,
    mood: number,
    sunsetW: number,
    nightW: number,
    dawnW: number,
    underVis: number,
    cometProg: number,
    cometOp: number,
    rayVis: number,
    butterflyVis: number,
    flowOp: number,
    flowSpeed: number,
    lensFlare: number,
    sunDir: THREE.Vector3,
    aspect: number
  ): void {
    this.uTime.value = time;
    this.uMood.value = mood;
    this.uSunsetW.value = sunsetW;
    this.uNightW.value = nightW;
    this.uDawnW.value = dawnW;
    this.uUnderVis.value = underVis;
    this.uCometProg.value = cometProg;
    this.uCometOp.value = cometOp;
    this.uSunDir.value.copy(sunDir);
    this.uRayVis.value = rayVis;
    this.uButterflyVis.value = butterflyVis;
    this.uFlowOpacity.value = flowOp;
    this.uFlowSpeed.value = flowSpeed;
    this.uLensFlare.value = lensFlare;
    this.uTrainPos.value = ((time * 2.2) % 150) - 75;
    this.trainGroup.position.x = this.uTrainPos.value;
    this.trainGroup.visible = sunsetW > 0.04;

    this.fishMesh.visible = underVis > 0.02;
    this.jellyMesh.visible = underVis > 0.02;
    this.godRayMesh.visible = rayVis > 0.01;
    this.butterflyMesh.visible = butterflyVis > 0.01;

    // Position epic main comet sweeping gracefully across deep sky
    const spanX = aspect < 1 ? 48 : 96;
    this.cometGroup.position.set(
      THREE.MathUtils.lerp(-spanX * 0.52, spanX * 0.52, cometProg),
      THREE.MathUtils.lerp(34, 15, cometProg) + Math.sin(cometProg * Math.PI) * 3.5,
      -82
    );
    this.cometGroup.visible = cometOp > 0.01;

    // Update Zero-GC user meteor ring pool
    for (let i = 0; i < this.meteorPool.length; i++) {
      const m = this.meteorPool[i];
      const age = time - m.birth;
      if (age < 0 || age > 1.35) {
        m.mesh.visible = false;
        continue;
      }
      const t = age / 1.35;
      const travel = m.len * 1.45 * (1 - Math.pow(1 - t, 2.2));
      m.mesh.position.copy(m.start).addScaledVector(m.dir, travel);
      m.mesh.quaternion.setFromUnitVectors(_unitX, m.dir);
      m.mesh.scale.set(m.len * (0.45 + 0.55 * (1 - t * 0.45)), 1, 1);
      m.mat.uniforms.uOpacity.value = Math.sin(t * Math.PI) * 1.25;
      m.mesh.visible = true;
    }
  }
}

const _unitX = new THREE.Vector3(1, 0, 0);
