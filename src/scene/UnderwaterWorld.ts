import * as THREE from 'three';
import { sampleSeabedY } from './CrystalMirrorWater';

/**
 * 3.0 Underwater Star Palace (100% GPU-Driven Instancing, Zero-GC):
 * - 160 sculpted streamlined silver fish (multi-segment fusiform body + forked crescent tail + pectoral fins)
 *   swimming in organic 3D spiral Curl-Noise currents with S-wave tail wag, banking & fingertip attraction!
 * - 14 ornate jellyfish (scalloped pleated bell + glowing inner 4-petal gonad core + 8 trailing lace tentacles)
 *   with asymmetric jet-propulsion pulse (swift contract, slow drift) & fluid drag lag!
 * - 2 graceful deep-sea manta rays with continuous anterior-to-posterior undulating wingbeat waves!
 * - 24 bioluminescent coral reef clusters & 180 swaying glowing seagrass ribbons rooted to sampleSeabedY()!
 * - 320 rising refractive pearl bubble columns + 260 "blue tears" suspended bioluminescent plankton!
 * - 6 slanted underwater volumetric Tyndall light shafts descending from Snell's Window!
 */
export class UnderwaterWorld {
  public readonly group = new THREE.Group();

  private readonly uTime = { value: 0 };
  private readonly uMood = { value: 1 };
  private readonly uUnderVis = { value: 0 };
  private readonly uSubmerged = { value: 0 };
  private readonly uAttractPos = { value: new THREE.Vector3(0, -5, -16) };
  private readonly uAttractStrength = { value: 0 };

  private readonly fishMesh: THREE.InstancedMesh;
  private readonly jellyMesh: THREE.InstancedMesh;
  private readonly jellyTentacleMesh: THREE.InstancedMesh;
  private readonly jellyCoreMesh: THREE.InstancedMesh;
  private readonly mantaMesh: THREE.InstancedMesh;
  private readonly coralMesh: THREE.InstancedMesh;
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly bubblePts: THREE.Points;
  private readonly planktonPts: THREE.Points;
  private readonly shaftMesh: THREE.InstancedMesh;

  constructor(isMobile: boolean) {
    this.fishMesh = this.buildSilverFish(isMobile ? 120 : 160);
    this.group.add(this.fishMesh);

    const jellyPack = this.buildOrnateJellyfish(isMobile ? 10 : 14);
    this.jellyMesh = jellyPack.bells;
    this.jellyCoreMesh = jellyPack.cores;
    this.jellyTentacleMesh = jellyPack.tentacles;
    this.group.add(this.jellyCoreMesh, this.jellyTentacleMesh, this.jellyMesh);

    this.mantaMesh = this.buildMantaRays();
    this.group.add(this.mantaMesh);

    this.coralMesh = this.buildCoralReefs(isMobile ? 18 : 24);
    this.group.add(this.coralMesh);

    this.grassMesh = this.buildSeagrass(isMobile ? 130 : 180);
    this.group.add(this.grassMesh);

    this.bubblePts = this.buildBubbleColumns(isMobile ? 220 : 320);
    this.group.add(this.bubblePts);

    this.planktonPts = this.buildPlankton(isMobile ? 180 : 260);
    this.group.add(this.planktonPts);

    this.shaftMesh = this.buildUnderwaterShafts();
    this.group.add(this.shaftMesh);
  }

  private buildSilverFish(count: number): THREE.InstancedMesh {
    // Sculpted fusiform fish body (+Z snout -> -Z forked crescent tail + dainty side pectoral fins)
    const positions: number[] = [];
    const normals: number[] = [];
    const tAttr: number[] = []; // 0=snout .. 1=tail tip

    const segZ = 7;
    const radial = 6;
    const len = 1.18;

    const profileRadius = (t: number): [number, number] => {
      // [halfWidth, halfHeight] -> sleek teardrop with graceful slender peduncle
      const h = Math.sin(Math.pow(t, 0.62) * Math.PI) * 0.145 * (1.0 - 0.15 * t);
      const w = h * 0.56;
      return [Math.max(0.008, w), Math.max(0.010, h)];
    };

    const pushTri = (
      a: [number, number, number], b: [number, number, number], c: [number, number, number],
      ta: number, tb: number, tc: number
    ) => {
      positions.push(...a, ...b, ...c);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      tAttr.push(ta, tb, tc);
    };

    for (let i = 0; i < segZ; i++) {
      const t0 = i / segZ;
      const t1 = (i + 1) / segZ;
      const z0 = (0.5 - t0) * len;
      const z1 = (0.5 - t1) * len;
      const [w0, h0] = profileRadius(t0);
      const [w1, h1] = profileRadius(t1);
      for (let j = 0; j < radial; j++) {
        const a0 = (j / radial) * Math.PI * 2;
        const a1 = ((j + 1) / radial) * Math.PI * 2;
        const p00: [number, number, number] = [Math.cos(a0) * w0, Math.sin(a0) * h0, z0];
        const p10: [number, number, number] = [Math.cos(a0) * w1, Math.sin(a0) * h1, z1];
        const p11: [number, number, number] = [Math.cos(a1) * w1, Math.sin(a1) * h1, z1];
        const p01: [number, number, number] = [Math.cos(a1) * w0, Math.sin(a1) * h0, z0];
        pushTri(p00, p10, p11, t0, t1, t1);
        pushTri(p00, p11, p01, t0, t1, t0);
      }
    }

    // Flowing forked crescent tail fin (upper & lower swept lobes)
    const tz = -0.5 * len;
    pushTri([0, 0, tz + 0.08], [0, 0.24, tz - 0.36], [0, 0.02, tz - 0.16], 0.85, 1.0, 0.96);
    pushTri([0, 0, tz + 0.08], [0, -0.02, tz - 0.16], [0, -0.22, tz - 0.34], 0.85, 0.96, 1.0);
    // Dainty dorsal fin
    pushTri([0, 0.10, 0.08], [0, 0.24, -0.14], [0, 0.06, -0.22], 0.38, 0.56, 0.64);
    // Swept translucent pectoral fins
    pushTri([0.05, -0.02, 0.22], [0.24, -0.05, 0.02], [0.04, -0.02, -0.02], 0.24, 0.44, 0.42);
    pushTri([-0.05, -0.02, 0.22], [-0.04, -0.02, -0.02], [-0.24, -0.05, 0.02], 0.24, 0.42, 0.44);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aBodyT', new THREE.Float32BufferAttribute(tAttr, 1));

    const aParam = new Float32Array(count * 4); // [orbitR, angleOffset, depthY, speed]
    const aSeed = new Float32Array(count * 2); // [scale, phase]
    let s = 202711;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      // Three layered natural school rings around underwater camera & whale path
      const schoolBand = i % 3;
      aParam[i * 4] = (schoolBand === 0 ? 4.5 : schoolBand === 1 ? 8.5 : 13.0) + rnd() * 4.5;
      aParam[i * 4 + 1] = rnd() * Math.PI * 2;
      aParam[i * 4 + 2] = -2.0 - rnd() * 7.8;
      aParam[i * 4 + 3] = 0.26 + rnd() * 0.22;
      aSeed[i * 2] = 0.72 + rnd() * 0.65;
      aSeed[i * 2 + 1] = rnd() * 6.283;
    }
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 2));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.uTime,
        uUnderVis: this.uUnderVis,
        uAttractPos: this.uAttractPos,
        uAttractStrength: this.uAttractStrength,
      },
      vertexShader: /* glsl */ `
        attribute float aBodyT;
        attribute vec4 aParam;
        attribute vec2 aSeed;
        uniform float uTime;
        uniform vec3 uAttractPos;
        uniform float uAttractStrength;
        varying vec3 vNormal;
        varying float vBodyT;
        varying float vDepth;
        varying float vSheen;

        vec3 fishCenter(float t) {
          float ang = aParam.y + t * aParam.w;
          float r = aParam.x + sin(t * 0.65 + aSeed.y) * 2.1 + cos(t * 0.35 + aParam.y * 2.0) * 1.4;
          float y = aParam.z + sin(t * 0.88 + aSeed.y * 1.7) * 0.95 + cos(t * 0.42 + aParam.y) * 0.65;
          vec3 c = vec3(cos(ang) * r, y, sin(ang) * r - 17.5);
          // Smooth fingertip elastic attraction when user swipes underwater!
          if (uAttractStrength > 0.005) {
            float d = length(c - uAttractPos);
            float pull = smoothstep(22.0, 2.5, d) * uAttractStrength * 0.58;
            vec3 swirl = vec3(sin(t * 2.2 + aSeed.y), cos(t * 1.8 + aSeed.y) * 0.4, cos(t * 2.1 + aSeed.y)) * 1.8;
            c = mix(c, uAttractPos + swirl, pull);
          }
          return c;
        }

        void main() {
          vec3 p = position * aSeed.x;
          vec3 n = normal;

          // Traveling S-wave swim undulation from steady head -> whip tail!
          float tailAmp = pow(aBodyT, 1.55) * 0.16 * aSeed.x;
          float swimFreq = 8.2 + aParam.w * 8.0;
          float wave = sin(uTime * swimFreq - aBodyT * 5.2 + aSeed.y * 3.0);
          p.x += wave * tailAmp;

          vec3 c0 = fishCenter(uTime);
          vec3 c1 = fishCenter(uTime + 0.06);
          vec3 cPrev = fishCenter(uTime - 0.06);
          vec3 fwd = normalize(c1 - c0 + vec3(0.0, 0.0, 0.001));
          vec3 accel = (c1 - 2.0 * c0 + cPrev);
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
          vec3 up = normalize(cross(fwd, right));

          // Natural subtle banking into turns
          float bank = clamp(dot(accel, right) * 28.0, -0.45, 0.45);
          float cb = cos(bank), sb = sin(bank);
          vec3 rB = right * cb + up * sb;
          vec3 uB = -right * sb + up * cb;

          vec3 wp = c0 + rB * p.x + uB * p.y + fwd * p.z;
          vNormal = normalize(rB * n.x + uB * n.y + fwd * n.z);
          vBodyT = aBodyT;
          vDepth = max(0.0, -wp.y);
          vSheen = 0.5 + 0.5 * sin(uTime * 3.2 + aSeed.y * 5.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying vec3 vNormal;
        varying float vBodyT;
        varying float vDepth;
        varying float vSheen;
        void main() {
          vec3 N = normalize(vNormal);
          float lit = 0.42 + 0.58 * clamp(N.y * 0.65 + 0.45, 0.0, 1.0);
          float rim = pow(1.0 - abs(N.z), 2.0);
          // Mother-of-pearl silver-cyan shimmer along sleek scales -> translucent tail edge
          vec3 pearl = mix(vec3(0.72, 0.96, 1.24), vec3(1.18, 1.24, 1.38), vSheen * 0.45);
          vec3 tailTint = vec3(0.28, 0.80, 1.22);
          vec3 absorb = exp(-vDepth * vec3(0.055, 0.022, 0.010));
          vec3 col = mix(pearl, tailTint, smoothstep(0.65, 1.0, vBodyT)) * lit * absorb;
          col += vec3(0.45, 0.92, 1.32) * rim * 0.35 * absorb;
          float a = uUnderVis * mix(0.92, 0.58, smoothstep(0.75, 1.0, vBodyT));
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 21;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildOrnateJellyfish(count: number): {
    bells: THREE.InstancedMesh;
    cores: THREE.InstancedMesh;
    tentacles: THREE.InstancedMesh;
  } {
    const aParam = new Float32Array(count * 4); // [x, y, z, phase]
    const aScale = new Float32Array(count);
    let s = 445566;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
      const rad = 3.8 + rnd() * 14.5;
      aParam[i * 4] = Math.cos(ang) * rad;
      aParam[i * 4 + 1] = -2.4 - rnd() * 6.8;
      aParam[i * 4 + 2] = Math.sin(ang) * rad - 16.5;
      aParam[i * 4 + 3] = rnd() * 6.283;
      aScale[i] = 0.68 + rnd() * 0.62;
    }

    // 1. Pleated scalloped translucent bell
    const bellGeo = new THREE.SphereGeometry(0.92, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const bp = bellGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i);
      const r = Math.hypot(x, z);
      const ang = Math.atan2(z, x);
      const skirt = 1.0 - THREE.MathUtils.smoothstep(y, -0.35, 0.45);
      // Graceful scalloped 10-petal edge ruffle
      const ruffle = 1.0 + Math.sin(ang * 10.0) * 0.095 * skirt;
      bp.setXYZ(i, x * ruffle, y - Math.cos(ang * 10.0) * 0.04 * skirt, z * ruffle);
      if (r < 0.001) continue;
    }
    bellGeo.computeVertexNormals();
    bellGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));
    bellGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 1));

    const sharedPulseGLSL = /* glsl */ `
      float jellyPulse(float t, float ph) {
        float c = fract((t * 0.34) + ph * 0.159);
        // Swift contraction (0..0.28), slow graceful drift recovery (0.28..1.0)!
        float contract = smoothstep(0.0, 0.18, c) * (1.0 - smoothstep(0.22, 0.72, c));
        return pow(contract, 1.35);
      }
      vec3 jellyAnchor(vec4 prm, float t, float ph) {
        float pulse = jellyPulse(t, ph);
        float rise = pulse * 0.48 + sin(t * 0.38 + ph) * 0.55;
        return vec3(prm.x + sin(t * 0.18 + ph) * 1.15, prm.y + rise, prm.z + cos(t * 0.16 + ph) * 0.9);
      }
    `;

    const bellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        attribute float aScale;
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vSkirt;
        varying float vSeed;
        ${sharedPulseGLSL}
        void main() {
          float pVal = jellyPulse(uTime, aParam.w);
          vec3 p = position * aScale;
          float skirt = smoothstep(0.65 * aScale, -0.32 * aScale, p.y);
          float squeeze = mix(1.06, 0.78, pVal * skirt);
          p.x *= squeeze;
          p.z *= squeeze;
          p.y *= mix(0.95, 1.18, pVal);
          vec3 wp = jellyAnchor(aParam, uTime, aParam.w) + p;
          vNormal = normalize(normal);
          vViewDir = normalize(cameraPosition - wp);
          vSkirt = skirt;
          vSeed = aParam.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vSkirt;
        varying float vSeed;
        void main() {
          float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.15);
          vec3 cIce = vec3(0.32, 0.88, 1.32);
          vec3 cLav = vec3(0.76, 0.56, 1.28);
          vec3 col = mix(cIce, cLav, 0.25 + 0.45 * sin(vSeed));
          col = mix(col, vec3(0.92, 0.98, 1.26), vSkirt * 0.45);
          float a = uUnderVis * (fres * 0.55 + vSkirt * 0.22 + 0.08);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a * 1.15, a);
        }
      `,
    });
    const bells = new THREE.InstancedMesh(bellGeo, bellMat, count);
    bells.renderOrder = 23;
    bells.frustumCulled = false;

    // 2. Inner glowing 4-petal gonad core
    const coreGeo = new THREE.SphereGeometry(0.32, 12, 10);
    coreGeo.scale(1.0, 0.72, 1.0);
    coreGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));
    coreGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 1));
    const coreMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        attribute float aScale;
        uniform float uTime;
        varying float vSeed;
        varying float vPulse;
        ${sharedPulseGLSL}
        void main() {
          float pv = jellyPulse(uTime, aParam.w);
          vec3 p = position * aScale * (0.88 + pv * 0.24);
          vec3 wp = jellyAnchor(aParam, uTime, aParam.w) + p + vec3(0.0, 0.14 * aScale, 0.0);
          vSeed = aParam.w;
          vPulse = pv;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying float vSeed;
        varying float vPulse;
        void main() {
          vec3 col = mix(vec3(0.62, 0.96, 1.38), vec3(1.18, 0.68, 1.06), 0.38 + 0.3 * sin(vSeed));
          float a = uUnderVis * (0.42 + vPulse * 0.38);
          gl_FragColor = vec4(col * a * 1.1, a);
        }
      `,
    });
    const cores = new THREE.InstancedMesh(coreGeo, coreMat, count);
    cores.renderOrder = 22;
    cores.frustumCulled = false;

    // 3. 8 flowing lace tentacles per jellyfish (merged into ONE BufferGeometry -> 1 draw call!)
    const tPos: number[] = [];
    const tUv: number[] = [];
    const tIdx: number[] = [];
    let vOff = 0;
    const tentacleCount = 8;
    const segY = 12;
    for (let k = 0; k < tentacleCount; k++) {
      const ang = (k / tentacleCount) * Math.PI * 2;
      const isOralArm = k % 2 === 0;
      const rad = isOralArm ? 0.24 : 0.62;
      const len = isOralArm ? 2.55 : 3.25;
      const width = isOralArm ? 0.09 : 0.038;
      const bx = Math.cos(ang) * rad;
      const bz = Math.sin(ang) * rad;
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);

      for (let i = 0; i <= segY; i++) {
        const v = i / segY; // 0=top attached to bell -> 1=trailing tip
        const w = width * (1.0 - v * 0.72);
        const y = -0.18 - v * len;
        tPos.push(bx - nx * w, y, bz - nz * w);
        tPos.push(bx + nx * w, y, bz + nz * w);
        tUv.push(0, v, 1, v);
      }
      for (let i = 0; i < segY; i++) {
        const a = vOff + i * 2;
        tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      vOff += (segY + 1) * 2;
    }

    const tentGeo = new THREE.BufferGeometry();
    tentGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    tentGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUv, 2));
    tentGeo.setIndex(tIdx);
    tentGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));
    tentGeo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 1));

    const tentMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        attribute float aScale;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        ${sharedPulseGLSL}
        void main() {
          vUv = uv;
          vSeed = aParam.w;
          float drag = pow(uv.y, 1.35);
          // Delayed fluid sway trailing down from bell edge!
          float pVal = jellyPulse(uTime - uv.y * 0.42, aParam.w);
          vec3 p = position * aScale;
          p.x += sin(uTime * 1.9 - uv.y * 4.8 + aParam.w + p.z * 2.0) * 0.42 * drag * aScale;
          p.z += cos(uTime * 1.6 - uv.y * 4.2 + aParam.w * 1.3) * 0.36 * drag * aScale;
          p.xz *= mix(1.04, 0.84, pVal * (1.0 - uv.y * 0.6));
          vec3 wp = jellyAnchor(aParam, uTime, aParam.w) + p;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float fade = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 1.15);
          float across = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 2.6);
          vec3 col = mix(vec3(0.36, 0.88, 1.32), vec3(0.84, 0.62, 1.28), vUv.y * 0.6 + 0.2 * sin(vSeed));
          float a = uUnderVis * fade * across * 0.62;
          if (a < 0.008) discard;
          gl_FragColor = vec4(col * a * 1.15, a);
        }
      `,
    });
    const tentacles = new THREE.InstancedMesh(tentGeo, tentMat, count);
    tentacles.renderOrder = 22;
    tentacles.frustumCulled = false;

    return { bells, cores, tentacles };
  }

  private buildMantaRays(): THREE.InstancedMesh {
    // Sculpted sweeping manta ray (diamond wing disc + graceful cephalic lobes + slender whip tail)
    const segX = 16;
    const segZ = 10;
    const geo = new THREE.PlaneGeometry(5.8, 3.6, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i); // [-2.9, 2.9]
      const z = pos.getZ(i); // [-1.8, 1.8]
      const nx = Math.abs(x) / 2.9; // 0=spine, 1=wingtip
      const nz = (z + 1.8) / 3.6;   // 0=tail, 1=front
      // Graceful curved manta wingspan silhouette
      const wingSweep = Math.pow(nx, 1.15) * 1.15;
      const chord = Math.max(0.08, (1.0 - nx * 0.84) * 1.9);
      const zNew = (nz - 0.5) * chord - wingSweep + 0.35;
      // Subtle sculpted dorsal hump
      const bodyThick = Math.exp(-nx * nx * 7.5) * Math.sin(nz * Math.PI) * 0.34;
      pos.setXYZ(i, x, bodyThick, zNew);
    }
    geo.computeVertexNormals();

    const aParam = new Float32Array(2 * 4); // [orbitR, yOffset, zCenter, phase]
    aParam.set([10.5, -5.2, -16.5, 0.0, 14.5, -7.4, -19.5, Math.PI * 0.92]);
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(aParam, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aParam;
        uniform float uTime;
        varying float vSpan;
        varying float vDepth;
        varying vec3 vNormal;
        void main() {
          vec3 p = position;
          float span = abs(p.x) / 2.9;
          vSpan = span;
          // Continuous anterior-to-posterior undulating wingbeat wave (true manta grace!)
          float wave = sin(uTime * 1.95 + aParam.w - span * 2.6 + p.z * 0.95);
          p.y += wave * 0.92 * smoothstep(0.08, 1.0, span);

          float ang = uTime * 0.16 + aParam.w;
          vec3 center = vec3(cos(ang) * aParam.x, aParam.y + sin(uTime * 0.45 + aParam.w) * 0.7, sin(ang) * aParam.x * 0.72 + aParam.z);
          vec3 fwd = normalize(vec3(-sin(ang) * aParam.x, 0.0, cos(ang) * aParam.x * 0.72));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
          vec3 wp = center + right * p.x + vec3(0.0, p.y, 0.0) + fwd * p.z;
          vDepth = max(0.0, -wp.y);
          vNormal = normalize(mat3(1.0) * normal);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying float vSpan;
        varying float vDepth;
        varying vec3 vNormal;
        void main() {
          vec3 dorsal = vec3(0.06, 0.22, 0.48);
          vec3 rim = vec3(0.38, 0.90, 1.28);
          float lit = 0.48 + 0.52 * clamp(vNormal.y * 0.7 + 0.3, 0.0, 1.0);
          vec3 col = mix(dorsal, rim, pow(vSpan, 1.8) * 0.75) * lit;
          col *= exp(-vDepth * vec3(0.055, 0.022, 0.01));
          float a = uUnderVis * 0.88;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, 2);
    mesh.renderOrder = 22;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildCoralReefs(count: number): THREE.InstancedMesh {
    // Organic sculpted branching reef dome silhouette
    const geo = new THREE.IcosahedronGeometry(1.15, 2);
    const gp = geo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
      const ridge = 1.0 + Math.sin(x * 4.2 + z * 3.1) * 0.22 + Math.cos(y * 5.0) * 0.16;
      gp.setXYZ(i, x * ridge, Math.max(-0.2, y * 0.78 * ridge), z * ridge);
    }
    geo.computeVertexNormals();

    const aData = new Float32Array(count * 4); // [x, y, z, scale]
    const aHue = new Float32Array(count);
    let s = 556677;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      const x = (rnd() - 0.5) * 44;
      const z = -6 - rnd() * 34;
      const y = sampleSeabedY(x, z);
      aData[i * 4] = x;
      aData[i * 4 + 1] = y;
      aData[i * 4 + 2] = z;
      aData[i * 4 + 3] = 0.85 + rnd() * 1.45;
      aHue[i] = rnd();
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    geo.setAttribute('aHue', new THREE.InstancedBufferAttribute(aHue, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute float aHue;
        varying vec3 vNormal;
        varying float vHue;
        varying float vHeight;
        void main() {
          vec3 p = position * aData.w;
          vec3 wp = p + aData.xyz;
          vNormal = normalize(normal);
          vHue = aHue;
          vHeight = clamp(position.y, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uUnderVis;
        varying vec3 vNormal;
        varying float vHue;
        varying float vHeight;
        void main() {
          float glow = 0.65 + 0.35 * sin(uTime * 1.2 + vHue * 12.0);
          vec3 rock = vec3(0.018, 0.055, 0.145);
          vec3 c1 = vec3(0.16, 0.72, 0.96);
          vec3 c2 = vec3(0.58, 0.34, 0.86);
          vec3 tip = mix(c1, c2, vHue);
          float lit = 0.45 + 0.55 * clamp(vNormal.y, 0.0, 1.0);
          vec3 col = mix(rock, tip * glow * 0.85, smoothstep(0.28, 0.95, vHeight) * 0.72) * lit;
          float a = uUnderVis * 0.95;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 14;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildSeagrass(count: number): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(0.32, 3.6, 1, 7);
    geo.translate(0, 1.8, 0);
    const aData = new Float32Array(count * 4); // [x, y, z, seed]
    let s = 778899;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      const x = (rnd() - 0.5) * 42;
      const z = -5 - rnd() * 32;
      const y = sampleSeabedY(x, z) - 0.1;
      aData[i * 4] = x;
      aData[i * 4 + 1] = y;
      aData[i * 4 + 2] = z;
      aData[i * 4 + 3] = rnd();
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aData.w;
          float h = mix(0.65, 1.38, aData.w);
          vec3 p = vec3(position.x * (1.0 - uv.y * 0.72), position.y * h, position.z);
          float ang = aData.w * 6.283;
          p.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xz;
          // Unified gentle deep ocean current sway
          float sway = pow(uv.y, 1.45);
          p.x += sin(uTime * 1.15 + aData.w * 12.0 + aData.x * 0.12 - uv.y * 2.2) * 0.85 * sway;
          p.z += cos(uTime * 0.85 + aData.w * 9.0 - uv.y * 1.8) * 0.45 * sway;
          vec3 wp = p + aData.xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vec3 root = vec3(0.02, 0.12, 0.24);
          vec3 tip = mix(vec3(0.18, 0.78, 0.88), vec3(0.32, 0.62, 1.05), vSeed);
          vec3 col = mix(root, tip, pow(vUv.y, 1.15));
          float a = uUnderVis * smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.75, vUv.y) * 0.78;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 15;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildBubbleColumns(count: number): THREE.Points {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 3); // [speed, phase, size]
    let s = 123789;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      // Cluster mostly into 6 rising columns near reefs & fish vortex
      const colIdx = i % 6;
      const cx = [-13, -6, 0, 7, 13, -3][colIdx];
      const cz = [-12, -18, -14, -17, -23, -25][colIdx];
      pos[i * 3] = cx + (rnd() - 0.5) * 4.5;
      pos[i * 3 + 1] = -12.5 + rnd() * 12.0;
      pos[i * 3 + 2] = cz + (rnd() - 0.5) * 4.5;
      seed[i * 3] = 0.85 + rnd() * 1.1;
      seed[i * 3 + 1] = rnd();
      seed[i * 3 + 2] = 0.5 + Math.pow(rnd(), 1.6) * 2.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uUnderVis: this.uUnderVis },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          float y = -12.5 + mod(position.y + 12.5 + uTime * aSeed.x, 12.3);
          float x = position.x + sin(uTime * 1.8 + aSeed.y * 24.0 + y * 0.7) * 0.42;
          float z = position.z + cos(uTime * 1.5 + aSeed.y * 19.0 + y * 0.6) * 0.35;
          vec4 mv = modelViewMatrix * vec4(x, y, z, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSeed.z * (46.0 / max(2.5, -mv.z)), 2.0, 16.0);
          vAlpha = smoothstep(-12.5, -10.5, y) * smoothstep(-0.1, -1.2, y);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uUnderVis;
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          // Crisp glossy glass bubble ring + pinpoint specular catchlight!
          float ring = smoothstep(0.60, 0.88, d) * (1.0 - smoothstep(0.88, 1.0, d));
          float glint = exp(-dot(p - vec2(-0.18, -0.18), p - vec2(-0.18, -0.18)) * 42.0);
          float a = (ring * 0.65 + glint * 0.85) * vAlpha * uUnderVis;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.75, 0.96, 1.28) * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 26;
    pts.frustumCulled = false;
    return pts;
  }

  private buildPlankton(count: number): THREE.Points {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    let s = 998811;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rnd() - 0.5) * 42;
      pos[i * 3 + 1] = -1.2 - rnd() * 11.2;
      pos[i * 3 + 2] = -2 - rnd() * 34;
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
      uniforms: { uTime: this.uTime, uSubmerged: this.uSubmerged },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        varying float vTw;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.45 + aSeed.x * 20.0) * 1.1;
          p.y += cos(uTime * 0.38 + aSeed.y * 18.0) * 0.65;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((1.6 + aSeed.y * 3.0) * (32.0 / max(2.5, -mv.z)), 1.5, 9.0);
          vTw = 0.35 + 0.65 * sin(uTime * (1.2 + aSeed.x * 2.4) + aSeed.y * 31.4);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSubmerged;
        varying float vTw;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float glow = exp(-d * d * 8.0);
          float a = glow * vTw * uSubmerged * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.32, 0.92, 1.32) * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 26;
    pts.frustumCulled = false;
    return pts;
  }

  private buildUnderwaterShafts(): THREE.InstancedMesh {
    const count = 6;
    const geo = new THREE.PlaneGeometry(5.6, 22.0);
    const aData = new Float32Array(count * 3); // [x, z, seed]
    const coords = [
      [-11, -14, 0.1], [-4, -18, 0.28], [2, -13, 0.45],
      [7, -21, 0.64], [-8, -24, 0.80], [11, -16, 0.94],
    ];
    coords.forEach((c, i) => { aData[i * 3] = c[0]; aData[i * 3 + 1] = c[1]; aData[i * 3 + 2] = c[2]; });
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 3));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uSubmerged: this.uSubmerged },
      vertexShader: /* glsl */ `
        attribute vec3 aData;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aData.z;
          vec3 p = position;
          // Slant gracefully matching Snell's Window sun/moon rays
          float ang = -0.34;
          p.xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xy;
          vec3 wp = p + vec3(aData.x, -6.5, aData.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSubmerged;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float h = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 4.5);
          float v = smoothstep(0.0, 0.55, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float shim = 0.70 + 0.30 * sin(uTime * 1.1 + vSeed * 18.0 + vUv.x * 8.0);
          float a = h * v * shim * uSubmerged * 0.24;
          if (a < 0.005) discard;
          gl_FragColor = vec4(vec3(0.35, 0.88, 1.24) * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 27;
    mesh.frustumCulled = false;
    return mesh;
  }

  public setFishAttract(pos: THREE.Vector3, strength: number): void {
    this.uAttractPos.value.copy(pos);
    this.uAttractStrength.value = strength;
  }

  public update(time: number, mood: number, underVis: number, submerged: number): void {
    this.uTime.value = time;
    this.uMood.value = mood;
    this.uUnderVis.value = underVis;
    this.uSubmerged.value = submerged;
    const anyVis = underVis > 0.01 || submerged > 0.01;
    this.group.visible = anyVis;
  }

  public dispose(): void {
    this.fishMesh.geometry.dispose();
    this.jellyMesh.geometry.dispose();
    this.jellyTentacleMesh.geometry.dispose();
    this.jellyCoreMesh.geometry.dispose();
    this.mantaMesh.geometry.dispose();
    this.coralMesh.geometry.dispose();
    this.grassMesh.geometry.dispose();
    this.bubblePts.geometry.dispose();
    this.planktonPts.geometry.dispose();
    this.shaftMesh.geometry.dispose();
  }
}
