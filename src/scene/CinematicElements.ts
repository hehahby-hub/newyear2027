import * as THREE from 'three';

interface LanternSlot {
  group: THREE.Group;
  bodyMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  reflMat: THREE.ShaderMaterial;
  birth: number;
  startX: number;
  startZ: number;
  seed: number;
  inUse: boolean;
}

/**
 * 3.0 All-GPU-Driven Theatrical Elements (Human Warmth Horizon + Delicate Living Fauna + Wishing Lanterns):
 * - Distant coastal island silhouettes + 120 twinkling coastal town lights
 * - Rotating golden-beam Lighthouse on left headland
 * - Minimalist Sea-Gate Archway & lantern pier (gives monumental scale to the whale!)
 * - Iconic glowing Sea Train gliding along sunset horizon + reflection
 * - Distant Moonlit Sailboat with tiny bow lantern & silver wake
 * - 28 floating glass Lotus Water Lanterns with warm reflections
 * - 12-slot interactive 3D Wishing Sky Lantern pool (releaseWishingLantern!)
 * - 36 ornate veined Swallowtail/Morpho Butterflies (256x256 procedural wing texture + slender body + burst-glide flight!)
 * - 12 two-segment articulated gliding Seabirds/Cranes (inner wing leads, wingtip lags!)
 * - 160 sunlit translucent Petals & Dandelion fluff
 * - 4-layer Cloud-Piercing Mist Wisps + 14 foreground Cinema Bokeh orbs
 * - Epic dual-tail ice-cyan/rose Comet + 4 ambient meteors + 6 user-drawn shooting stars
 * - 4 slanted 35° Dawn Tyndall God Rays + subtle hex Lens Flare
 */
export class CinematicElements {
  public readonly overGroup = new THREE.Group();

  private readonly uTime = { value: 0 };
  private readonly uMood = { value: 0 };
  private readonly uSunsetW = { value: 1 };
  private readonly uNightW = { value: 0 };
  private readonly uDawnW = { value: 0 };
  private readonly uCometOp = { value: 0 };
  private readonly uRayVis = { value: 0 };
  private readonly uButterflyVis = { value: 0 };
  private readonly uPetalVis = { value: 0 };
  private readonly uCloudMistVis = { value: 0 };
  private readonly uBokehVis = { value: 0 };
  private readonly uLanternWaterVis = { value: 1 };
  private readonly uFlowOpacity = { value: 1 };
  private readonly uFlowSpeed = { value: 1 };
  private readonly uLensFlare = { value: 0 };
  private readonly uLensFlarePos = { value: new THREE.Vector2(0.5, 0.5) };

  private readonly butterflyTex: THREE.CanvasTexture;
  private readonly cometGroup: THREE.Group;
  private readonly trainGroup: THREE.Group;
  private readonly lighthouseBeam: THREE.Mesh;
  private readonly sailboatGroup: THREE.Group;
  private readonly godRayMesh: THREE.InstancedMesh;
  private readonly butterflyMesh: THREE.InstancedMesh;
  private readonly petalMesh: THREE.InstancedMesh;
  private readonly cloudMistMesh: THREE.InstancedMesh;
  private readonly bokehPts: THREE.Points;

  // Interactive Wishing Sky Lantern pool (12 slots)
  private readonly lanternPool: LanternSlot[] = [];
  private lanternHead = 0;

  // Interactive Shooting Star pool (6 slots)
  private readonly meteorPool: { start: THREE.Vector3; dir: THREE.Vector3; birth: number; len: number; mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = [];
  private meteorHead = 0;

  constructor(isMobile: boolean) {
    this.butterflyTex = this.paintButterflyWingTexture();

    // Horizon human warmth & architectural scale
    this.buildIslandsAndTownLights();
    this.lighthouseBeam = this.buildLighthouse();
    this.buildSeaGatePier();
    this.trainGroup = this.buildSeaTrain();
    this.overGroup.add(this.trainGroup);
    this.sailboatGroup = this.buildSailboat();
    this.overGroup.add(this.sailboatGroup);

    // Floating glass Lotus Water Lanterns
    this.buildWaterLotusLanterns(isMobile ? 22 : 28);

    // Interactive 3D Wishing Sky Lantern pool
    this.initWishingLanternPool();

    // Fauna
    this.overGroup.add(this.buildArticulatedBirds(isMobile ? 9 : 12));
    this.butterflyMesh = this.buildOrnateButterflies(isMobile ? 28 : 36);
    this.overGroup.add(this.butterflyMesh);

    // Celestial streaks
    this.cometGroup = this.buildMainComet();
    this.overGroup.add(this.cometGroup);
    this.overGroup.add(this.buildAmbientMeteors());

    // Atmosphere & cinema optics
    this.godRayMesh = this.buildGodRays();
    this.overGroup.add(this.godRayMesh);
    this.petalMesh = this.buildSunlitPetals(isMobile ? 120 : 160);
    this.overGroup.add(this.petalMesh);
    this.overGroup.add(this.buildBreezeRibbons(isMobile ? 24 : 36));
    this.cloudMistMesh = this.buildCloudPiercingMist();
    this.overGroup.add(this.cloudMistMesh);
    this.bokehPts = this.buildCinemaBokeh(14);
    this.overGroup.add(this.bokehPts);
    this.overGroup.add(this.buildLensFlare());

    this.initUserMeteorPool();
  }

  private paintButterflyWingTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    // Right wing centered along left edge (u=0 hinge -> u=1 outer wingtip)
    ctx.save();
    // Forewing graceful curved swallowtail silhouette
    ctx.beginPath();
    ctx.moveTo(10, 118);
    ctx.bezierCurveTo(42, 42, 168, 12, 232, 54);
    ctx.bezierCurveTo(250, 74, 224, 128, 178, 134);
    ctx.bezierCurveTo(132, 140, 48, 132, 10, 122);
    ctx.closePath();

    const fg = ctx.createRadialGradient(54, 102, 12, 135, 82, 165);
    fg.addColorStop(0.0, 'rgba(255, 248, 226, 0.96)');
    fg.addColorStop(0.45, 'rgba(186, 230, 255, 0.88)');
    fg.addColorStop(0.82, 'rgba(255, 214, 152, 0.82)');
    fg.addColorStop(1.0, 'rgba(255, 245, 225, 0.25)');
    ctx.fillStyle = fg;
    ctx.fill();

    // Hindwing dainty curved lobe with tiny swallowtail cusp
    ctx.beginPath();
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(68, 126, 152, 136, 168, 174);
    ctx.bezierCurveTo(176, 200, 148, 226, 134, 240);
    ctx.bezierCurveTo(120, 224, 96, 214, 62, 204);
    ctx.bezierCurveTo(24, 192, 8, 162, 12, 128);
    ctx.closePath();

    const hg = ctx.createRadialGradient(48, 152, 10, 104, 185, 118);
    hg.addColorStop(0.0, 'rgba(255, 244, 218, 0.92)');
    hg.addColorStop(0.55, 'rgba(164, 218, 255, 0.78)');
    hg.addColorStop(0.92, 'rgba(255, 198, 146, 0.72)');
    hg.addColorStop(1.0, 'rgba(255, 236, 204, 0.18)');
    ctx.fillStyle = hg;
    ctx.fill();

    // Delicate wing veins radiating from hinge
    ctx.strokeStyle = 'rgba(255, 250, 238, 0.78)';
    ctx.lineWidth = 2.0;
    const veins: [number, number, number, number][] = [
      [18, 115, 212, 58], [18, 115, 218, 86], [18, 115, 198, 116], [18, 115, 152, 130],
      [20, 132, 158, 166], [20, 132, 146, 202], [20, 132, 114, 218], [20, 132, 70, 196],
    ];
    veins.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) * 0.45, (y1 + y2) * 0.48 - 6, x2, y2);
      ctx.stroke();
    });

    // Iridescent gold-pearl marginal spots
    ctx.fillStyle = 'rgba(255, 252, 238, 0.92)';
    const spots: [number, number, number][] = [
      [206, 66, 5], [208, 92, 4.5], [190, 114, 4], [148, 168, 4], [134, 196, 4.2],
    ];
    spots.forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private buildIslandsAndTownLights(): void {
    // Layered coastal ridges wrapping nicely across center-left & center-right shared frustum
    const islandGeo = new THREE.PlaneGeometry(190, 18, 64, 2);
    const ip = islandGeo.attributes.position;
    for (let i = 0; i < ip.count; i++) {
      const x = ip.getX(i);
      const y = ip.getY(i);
      if (y > 0) {
        const ridge =
          Math.exp(-Math.pow((x + 36) / 22, 2)) * 10.5 +
          Math.exp(-Math.pow((x + 14) / 11, 2)) * 4.8 +
          Math.exp(-Math.pow((x - 38) / 24, 2)) * 9.2 +
          Math.exp(-Math.pow((x - 18) / 12, 2)) * 4.2 +
          Math.exp(-Math.pow((x + 68) / 18, 2)) * 6.8 +
          Math.exp(-Math.pow((x - 68) / 18, 2)) * 6.5 +
          Math.sin(x * 0.24) * 0.65;
        ip.setY(i, ridge - 4.0);
      } else {
        ip.setY(i, -4.4);
      }
    }
    const islandMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMood: this.uMood },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          vec3 c0 = vec3(0.11, 0.08, 0.24); // Deep plum sunset headland
          vec3 c1 = vec3(0.015, 0.04, 0.12); // Starlit sapphire island
          vec3 c2 = vec3(0.12, 0.25, 0.48);  // Misty blue dawn island
          vec3 col = uMood < 1.0 ? mix(c0, c1, uMood) : mix(c1, c2, uMood - 1.0);
          float a = smoothstep(0.0, 0.28, vUv.y) * 0.78 * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          gl_FragColor = vec4(col, a);
        }
      `,
    });
    const islandMesh = new THREE.Mesh(islandGeo, islandMat);
    islandMesh.position.set(0, 3.6, -134);
    islandMesh.renderOrder = 32;
    this.overGroup.add(islandMesh);

    // 120 twinkling warm coastal town lights tucked along the foot of both islands!
    const count = 120;
    const lp = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    let s = 304050;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      const leftSide = i % 2 === 0;
      const base = leftSide ? -32 : 34;
      const x = base + (rnd() - 0.5) * 34;
      const y = 0.65 + Math.pow(rnd(), 1.6) * 3.4;
      const z = -130 + (rnd() - 0.5) * 3.0;
      lp[i * 3] = x;
      lp[i * 3 + 1] = y;
      lp[i * 3 + 2] = z;
      seed[i * 2] = rnd();
      seed[i * 2 + 1] = 2.6 + rnd() * 4.5;
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    lGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    const lMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        varying float vTw;
        varying float vHue;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSeed.y * (120.0 / max(18.0, -mv.z)), 2.8, 9.5);
          vTw = 0.72 + 0.28 * sin(uTime * (1.1 + aSeed.x * 2.2) + aSeed.x * 40.0);
          vHue = aSeed.x;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying float vTw;
        varying float vHue;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          float g = exp(-d * d * 5.2);
          float vis = mix(1.0, 0.36, smoothstep(1.35, 2.0, uMood));
          vec3 col = mix(vec3(1.55, 0.98, 0.44), vec3(1.62, 1.24, 0.72), vHue);
          gl_FragColor = vec4(col * g * vTw * vis, g * vTw * vis);
        }
      `,
    });
    const townPts = new THREE.Points(lGeo, lMat);
    townPts.renderOrder = 34;
    this.overGroup.add(townPts);
  }

  private buildLighthouse(): THREE.Mesh {
    // Minimalist headland lighthouse on left ridge inside mobile 9:16 + desktop 16:9 shared zone
    const grp = new THREE.Group();
    const x = -22, z = -126;

    const towerGeo = new THREE.CylinderGeometry(0.32, 0.68, 7.2, 10);
    const towerMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMood: this.uMood },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          vec3 c0 = vec3(0.08, 0.08, 0.20);
          vec3 c2 = vec3(0.24, 0.38, 0.60);
          vec3 col = mix(c0, c2, smoothstep(0.8, 2.0, uMood));
          // Glowing beacon glass near top
          float lantern = smoothstep(0.80, 0.88, vUv.y);
          col = mix(col, vec3(1.55, 1.18, 0.64), lantern);
          gl_FragColor = vec4(col, 0.88);
        }
      `,
    });
    const tower = new THREE.Mesh(towerGeo, towerMat);
    tower.position.set(x, 3.6, z);
    tower.renderOrder = 36;
    grp.add(tower);

    // Sweeping soft golden lighthouse beam
    const beamGeo = new THREE.PlaneGeometry(46, 8.5);
    beamGeo.translate(23, 0, 0);
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uMood: this.uMood },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          float along = pow(1.0 - vUv.x, 1.65) * smoothstep(0.0, 0.06, vUv.x);
          float coneW = mix(0.14, 1.0, vUv.x);
          float across = exp(-pow((vUv.y - 0.5) * 2.0 / max(0.08, coneW), 2.0) * 3.8);
          float vis = mix(1.0, 0.28, smoothstep(1.35, 2.0, uMood));
          float a = along * across * 0.28 * vis;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vec3(1.38, 1.05, 0.58) * a, a);
        }
      `,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(x, 6.7, z);
    beam.renderOrder = 37;
    grp.add(beam);

    // Long shimmering warm reflection below lighthouse
    const rGeo = new THREE.PlaneGeometry(1.5, 16);
    const rMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uMood: this.uMood },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          float vert = smoothstep(0.0, 0.9, vUv.y);
          float horiz = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 4.5);
          float shim = 0.65 + 0.35 * sin(vUv.y * 42.0 + uTime * 3.2);
          float vis = mix(0.72, 0.20, smoothstep(1.35, 2.0, uMood));
          float a = vert * horiz * shim * vis * 0.45;
          gl_FragColor = vec4(vec3(1.35, 0.98, 0.52) * a, a);
        }
      `,
    });
    const refl = new THREE.Mesh(rGeo, rMat);
    refl.position.set(x, -2.5, z + 8);
    refl.rotation.x = -Math.PI * 0.45;
    refl.renderOrder = 31;
    grp.add(refl);

    this.overGroup.add(grp);
    return beam;
  }

  private buildSeaGatePier(): void {
    // Minimalist poetic Sea-Gate Archway (Torii-like slender star-gate silhouette) on right midground horizon!
    const grp = new THREE.Group();
    const gx = 19, gz = -78;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uMood: this.uMood },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        void main() {
          vec3 c0 = vec3(0.09, 0.06, 0.19);
          vec3 c1 = vec3(0.02, 0.05, 0.15);
          vec3 c2 = vec3(0.10, 0.20, 0.38);
          vec3 col = uMood < 1.0 ? mix(c0, c1, uMood) : mix(c1, c2, uMood - 1.0);
          gl_FragColor = vec4(col, 0.86);
        }
      `,
    });
    // Twin slender pillars
    [-2.4, 2.4].forEach((ox) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.38, 6.2, 0.38), mat);
      p.position.set(gx + ox, 3.0, gz);
      p.renderOrder = 38;
      grp.add(p);
    });
    // Graceful upper crossbeam & tie beam
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.44, 0.56), mat);
    topBeam.position.set(gx, 6.0, gz);
    topBeam.renderOrder = 38;
    grp.add(topBeam);
    const subBeam = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.28, 0.34), mat);
    subBeam.position.set(gx, 4.9, gz);
    subBeam.renderOrder = 38;
    grp.add(subBeam);

    // Subtle warm lantern orb suspended beneath crossbeam + faint reflection
    const orbGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const orbMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime },
      vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        void main() {
          float p = 0.82 + 0.18 * sin(uTime * 2.1);
          gl_FragColor = vec4(vec3(1.52, 1.05, 0.52) * p, 0.9);
        }
      `,
    });
    const orb = new THREE.Mesh(orbGeo, orbMat);
    orb.position.set(gx, 4.4, gz);
    orb.renderOrder = 39;
    grp.add(orb);

    const orbRefl = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 8.5), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float a = smoothstep(0.0, 0.9, vUv.y) * exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 5.0) * (0.65 + 0.35 * sin(vUv.y * 32.0 + uTime * 3.8)) * 0.48;
          gl_FragColor = vec4(vec3(1.42, 0.95, 0.48) * a, a);
        }
      `,
    }));
    orbRefl.position.set(gx, 0.06, gz + 4.8);
    orbRefl.rotation.x = -Math.PI * 0.5;
    orbRefl.renderOrder = 32;
    grp.add(orbRefl);

    this.overGroup.add(grp);
  }

  private buildSeaTrain(): THREE.Group {
    const grp = new THREE.Group();
    const carGeo = new THREE.BoxGeometry(6.2, 1.48, 0.65);
    const carMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uSunsetW: this.uSunsetW, uNightW: this.uNightW },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        uniform float uNightW;
        varying vec2 vUv;
        void main() {
          float wx = fract(vUv.x * 5.0);
          float win = smoothstep(0.14, 0.24, wx) * smoothstep(0.86, 0.76, wx) * smoothstep(0.32, 0.42, vUv.y) * smoothstep(0.80, 0.70, vUv.y);
          vec3 body = vec3(0.05, 0.06, 0.16);
          vec3 lit = vec3(1.62, 1.08, 0.52);
          float vis = clamp(uSunsetW + uNightW * 0.62, 0.0, 1.0);
          float a = (0.86 + win * 0.14) * vis;
          if (a < 0.02) discard;
          gl_FragColor = vec4(mix(body, lit, win), a);
        }
      `,
    });
    const reflMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uSunsetW: this.uSunsetW, uNightW: this.uNightW, uTime: this.uTime },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        uniform float uNightW;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float wx = fract(vUv.x * 5.0);
          float win = smoothstep(0.1, 0.3, wx) * smoothstep(0.9, 0.7, wx);
          float shim = 0.65 + 0.35 * sin(vUv.y * 28.0 + uTime * 4.0);
          float vis = clamp(uSunsetW + uNightW * 0.55, 0.0, 1.0);
          float a = win * smoothstep(0.0, 0.88, vUv.y) * shim * vis * 0.44;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(1.45, 0.96, 0.48) * a, a);
        }
      `,
    });
    const reflGeo = new THREE.PlaneGeometry(5.4, 3.8);
    for (let i = 0; i < 4; i++) {
      const car = new THREE.Mesh(carGeo, carMat);
      car.position.set(i * 6.2 - 9.3, 0.78, -104);
      car.renderOrder = 36;
      grp.add(car);

      const rf = new THREE.Mesh(reflGeo, reflMat);
      rf.position.set(i * 6.2 - 9.3, 0.05, -101);
      rf.rotation.x = -Math.PI * 0.5;
      rf.renderOrder = 31;
      grp.add(rf);
    }
    return grp;
  }

  private buildSailboat(): THREE.Group {
    const grp = new THREE.Group();
    const hullMat = new THREE.MeshBasicMaterial({ color: 0x0c1a38, transparent: true, opacity: 0.88 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.38, 0.6), hullMat);
    hull.position.set(0, 0.18, 0);
    hull.renderOrder = 37;
    grp.add(hull);

    // Graceful triangular sail catching moonlight / dawn glow
    const sailGeo = new THREE.BufferGeometry();
    sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.1, 0.4, 0, -0.1, 3.1, 0, 1.25, 0.48, 0,
    ], 3));
    const sailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uMood: this.uMood },
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uMood;
        varying vec3 vP;
        void main() {
          vec3 c0 = vec3(0.75, 0.50, 0.48);
          vec3 c1 = vec3(0.42, 0.58, 0.88);
          vec3 c2 = vec3(0.96, 0.84, 0.68);
          vec3 col = uMood < 1.0 ? mix(c0, c1, uMood) : mix(c1, c2, uMood - 1.0);
          gl_FragColor = vec4(col, 0.78);
        }
      `,
    });
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.renderOrder = 37;
    grp.add(sail);

    // Tiny warm bow lantern + soft reflection
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd28a }));
    lamp.position.set(1.1, 0.75, 0);
    lamp.renderOrder = 38;
    grp.add(lamp);

    grp.position.set(-14, 0.0, -56);
    return grp;
  }

  private buildWaterLotusLanterns(count: number): void {
    // Soft glowing floating glass lotus bowls (warm golden core + rounded petal aura, zero spiky cones!)
    const aData = new Float32Array(count * 4); // [x, z, scale, phase]
    let s = 612027;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

    for (let i = 0; i < count; i++) {
      const t = i / count;
      const spreadX = (rnd() - 0.5) * (20 + t * 46) + Math.sin(t * Math.PI * 2.0) * 6.0;
      const z = -9.0 - t * 66.0 + (rnd() - 0.5) * 8.0;
      aData[i * 4] = spreadX;
      aData[i * 4 + 1] = z;
      aData[i * 4 + 2] = 0.78 + rnd() * 0.65;
      aData[i * 4 + 3] = rnd() * 6.283;
    }

    // Soft upright glowing lantern flame/petal billboard
    const orbGeo = new THREE.PlaneGeometry(1.15, 0.92);
    orbGeo.translate(0, 0.32, 0);
    orbGeo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    const orbMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uLanternWaterVis: this.uLanternWaterVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vUv = uv;
          vPhase = aData.w;
          float bob = sin(uTime * 1.35 + aData.w) * 0.06;
          vec3 center = vec3(aData.x + sin(uTime * 0.16 + aData.w) * 0.45, bob + 0.24 * aData.z, aData.y);
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 wp = center + right * (position.x * aData.z) + up * (position.y * aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uLanternWaterVis;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vec2 d = (vUv - vec2(0.5, 0.38)) * 2.0;
          float r = length(vec2(d.x, d.y * 1.25));
          float core = exp(-r * r * 11.0);
          float aura = exp(-r * 2.8) * 0.52;
          float bowl = smoothstep(0.68, 0.25, length(vec2(d.x * 0.72, (d.y + 0.24) * 2.2)));
          float flick = 0.86 + 0.14 * sin(uTime * 3.4 + vPhase * 5.0);
          vec3 col = mix(vec3(1.52, 0.86, 0.42), vec3(1.75, 1.48, 0.96), core);
          float a = (core * 0.95 + aura * 0.58 + bowl * 0.32) * flick * uLanternWaterVis;
          if (a < 0.008) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const lanterns = new THREE.InstancedMesh(orbGeo, orbMat, count);
    lanterns.renderOrder = 33;
    lanterns.frustumCulled = false;
    this.overGroup.add(lanterns);

    // Warm elongated glowing reflection on water
    const rGeo = new THREE.PlaneGeometry(1.8, 3.6);
    rGeo.rotateX(-Math.PI / 2);
    rGeo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    const rMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uLanternWaterVis: this.uLanternWaterVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vUv = uv;
          vPhase = aData.w;
          vec3 p = position * aData.z;
          vec3 wp = p + vec3(aData.x + sin(uTime * 0.16 + aData.w) * 0.45, 0.04, aData.y + 0.7);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uLanternWaterVis;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vec2 d = (vUv - 0.5) * 2.0;
          float g = exp(-d.x * d.x * 3.8 - d.y * d.y * 2.4);
          float flick = 0.80 + 0.20 * sin(uTime * 3.2 + vPhase * 4.0);
          float a = g * flick * uLanternWaterVis * 0.44;
          gl_FragColor = vec4(vec3(1.52, 0.96, 0.46) * a, a);
        }
      `,
    });
    const refl = new THREE.InstancedMesh(rGeo, rMat, count);
    refl.renderOrder = 31;
    refl.frustumCulled = false;
    this.overGroup.add(refl);
  }

  private initWishingLanternPool(): void {
    // 12 reusable 3D sculpted Sky Lanterns released by the user in Act 4 (1.6x scale + warm halo!)
    const bodyGeo = new THREE.CylinderGeometry(0.46, 0.30, 0.96, 14, 3, true);
    const bp = bodyGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const y = bp.getY(i);
      const bulge = 1.0 + Math.sin(((y + 0.48) / 0.96) * Math.PI) * 0.34;
      bp.setX(i, bp.getX(i) * bulge);
      bp.setZ(i, bp.getZ(i) * bulge);
    }
    bodyGeo.computeVertexNormals();
    const coreGeo = new THREE.SphereGeometry(0.22, 10, 8);
    const haloGeo = new THREE.PlaneGeometry(3.4, 3.4);
    const reflGeo = new THREE.PlaneGeometry(3.4, 5.2);
    reflGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 12; i++) {
      const grp = new THREE.Group();
      grp.visible = false;
      grp.scale.setScalar(1.6);

      const bodyMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uTime: this.uTime, uAlpha: { value: 0 }, uSeed: { value: i * 1.37 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uAlpha;
          uniform float uSeed;
          varying vec2 vUv;
          void main() {
            float flick = 0.88 + 0.12 * sin(uTime * 5.2 + uSeed);
            vec3 bot = vec3(1.85, 1.12, 0.46);
            vec3 top = vec3(1.38, 0.66, 0.34);
            vec3 col = mix(bot, top, smoothstep(0.0, 0.92, vUv.y)) * flick;
            float a = uAlpha * 0.95;
            gl_FragColor = vec4(col, a);
          }
        `,
      });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.renderOrder = 48;
      grp.add(body);

      const coreMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uAlpha: { value: 0 } },
        vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uAlpha; void main(){ gl_FragColor = vec4(vec3(2.15, 1.68, 1.02) * uAlpha, uAlpha); }`,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = -0.18;
      core.renderOrder = 49;
      grp.add(core);

      // Soft warm outer glow billboard so lantern shines unmistakably against dawn & night skies!
      const halo = new THREE.Mesh(haloGeo, new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uAlpha: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
            vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
            vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            gl_Position = projectionMatrix * (c + vec4(position.x, position.y, 0.0, 0.0));
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            float d = length((vUv - 0.5) * 2.0);
            float g = exp(-d * d * 4.2) * 0.58 * uAlpha;
            gl_FragColor = vec4(vec3(1.65, 1.08, 0.52) * g, g);
          }
        `,
      }));
      halo.renderOrder = 47;
      grp.add(halo);
      grp.userData.halo = halo;

      const reflMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uAlpha: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uAlpha;
          varying vec2 vUv;
          void main() {
            vec2 d = (vUv - 0.5) * 2.0;
            float g = exp(-d.x * d.x * 3.5 - d.y * d.y * 2.2) * uAlpha * 0.52;
            gl_FragColor = vec4(vec3(1.55, 1.0, 0.48) * g, g);
          }
        `,
      });
      const refl = new THREE.Mesh(reflGeo, reflMat);
      refl.renderOrder = 32;
      this.overGroup.add(refl);
      this.overGroup.add(grp);

      this.lanternPool.push({
        group: grp,
        bodyMat,
        coreMat,
        reflMat,
        birth: -999,
        startX: -4.5,
        startZ: -17,
        seed: i * 2.13,
        inUse: false,
      });
      grp.userData.refl = refl;
    }
  }

  public releaseWishingLantern(time: number): { x: number; z: number } {
    const slot = this.lanternPool[this.lanternHead];
    this.lanternHead = (this.lanternHead + 1) % this.lanternPool.length;
    slot.inUse = true;
    slot.birth = time;
    // Left-midground golden frame so lantern rises clearly opposite the guardian whale!
    slot.startX = -6.5 + Math.random() * 4.0;
    slot.startZ = -15.0 - Math.random() * 6.0;
    slot.group.visible = true;
    (slot.group.userData.refl as THREE.Mesh).visible = true;
    return { x: slot.startX, z: slot.startZ };
  }

  private buildOrnateButterflies(count: number): THREE.InstancedMesh {
    // Detailed butterfly: slender curved body + left & right wing quads mapped to 256x256 veined texture!
    const verts = new Float32Array([
      // Right wing (u=0 at body hinge -> u=1 outer tip)
      0.01, 0, 0.36, 0.58, 0, 0.36, 0.01, 0, -0.34,
      0.58, 0, 0.36, 0.58, 0, -0.34, 0.01, 0, -0.34,
      // Left wing (mirrored across X)
      -0.01, 0, 0.36, -0.01, 0, -0.34, -0.58, 0, 0.36,
      -0.58, 0, 0.36, -0.01, 0, -0.34, -0.58, 0, -0.34,
      // Slender central body strip
      -0.025, 0.02, 0.24, 0.025, 0.02, 0.24, -0.015, 0.0, -0.22,
      0.025, 0.02, 0.24, 0.015, 0.0, -0.22, -0.015, 0.0, -0.22,
    ]);
    const uvs = new Float32Array([
      0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0,
      0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0,
      0.02, 0.5, 0.02, 0.5, 0.02, 0.5, 0.02, 0.5, 0.02, 0.5, 0.02, 0.5,
    ]);
    const wingSide = new Float32Array([
      1, 1, 1, 1, 1, 1,
      -1, -1, -1, -1, -1, -1,
      0, 0, 0, 0, 0, 0,
    ]);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('aSide', new THREE.BufferAttribute(wingSide, 1));

    const aData = new Float32Array(count * 4); // [x, y, z, seed]
    let s = 882028;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aData[i * 4] = (rnd() - 0.5) * 34.0;
      aData[i * 4 + 1] = 2.0 + rnd() * 15.0;
      aData[i * 4 + 2] = -5.0 - rnd() * 26.0;
      aData[i * 4 + 3] = rnd() * 6.283;
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        tWing: { value: this.butterflyTex },
        uTime: this.uTime,
        uButterflyVis: this.uButterflyVis,
      },
      vertexShader: /* glsl */ `
        attribute float aSide;
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSide;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSide = aSide;
          vSeed = aData.w;
          vec3 p = position * (0.85 + fract(aData.w * 1.7) * 0.65);

          // Burst-flap-then-glide organic butterfly cadence!
          float cycle = fract(uTime * 0.32 + aData.w * 0.159);
          float isBurst = smoothstep(0.0, 0.10, cycle) * (1.0 - smoothstep(0.55, 0.72, cycle));
          float flapFreq = mix(5.5, 16.5, isBurst);
          float flapAmp = mix(0.28, 1.08, isBurst);
          float flap = sin(uTime * flapFreq + aData.w * 5.0) * flapAmp + 0.18;
          if (abs(aSide) > 0.5) {
            float ang = flap * aSide;
            p.xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xy;
          }

          // Graceful wandering upward breeze arc
          float dx = mod(aData.x + uTime * 1.25 + sin(uTime * 0.7 + aData.w) * 2.4 + 19.0, 38.0) - 19.0;
          float dy = aData.y + sin(uTime * 1.4 + aData.w * 2.0) * 1.6 + mod(uTime * 0.55 + aData.w * 1.8, 10.0) * 0.42;
          float dz = aData.z + cos(uTime * 0.55 + aData.w) * 1.8;

          // Subtle heading pitch
          float yaw = -0.35 + sin(uTime * 0.9 + aData.w) * 0.45;
          p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(dx, dy, dz), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tWing;
        uniform float uButterflyVis;
        varying vec2 vUv;
        varying float vSide;
        varying float vSeed;
        void main() {
          if (uButterflyVis < 0.01) discard;
          if (abs(vSide) < 0.5) {
            gl_FragColor = vec4(vec3(0.32, 0.24, 0.18), uButterflyVis * 0.92);
            return;
          }
          vec4 tex = texture2D(tWing, vUv);
          if (tex.a < 0.08) discard;
          // Delicate golden-cyan rim shimmer
          vec3 tint = mix(vec3(1.18, 0.96, 0.72), vec3(0.82, 1.08, 1.24), sin(vSeed) * 0.5 + 0.5);
          vec3 col = tex.rgb * tint * 1.12;
          gl_FragColor = vec4(col, tex.a * uButterflyVis * 0.92);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 54;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildArticulatedBirds(count: number): THREE.InstancedMesh {
    // Two-segment articulated gull/crane (body + tail + inner wing + outer lagging wingtip!)
    const verts = new Float32Array([
      // Slender body
      0, 0, 0.48, -0.10, -0.02, -0.18, 0.10, -0.02, -0.18,
      // Tail fan
      0, 0, -0.14, -0.20, 0.02, -0.56, 0.20, 0.02, -0.56,
      // Left inner wing
      -0.06, 0, 0.22, -0.58, 0.04, 0.06, -0.06, 0, -0.20,
      -0.58, 0.04, 0.06, -0.56, 0.02, -0.22, -0.06, 0, -0.20,
      // Left outer wingtip
      -0.58, 0.04, 0.06, -1.24, 0.08, -0.16, -0.56, 0.02, -0.22,
      // Right inner wing
      0.06, 0, 0.22, 0.06, 0, -0.20, 0.58, 0.04, 0.06,
      0.58, 0.04, 0.06, 0.06, 0, -0.20, 0.56, 0.02, -0.22,
      // Right outer wingtip
      0.58, 0.04, 0.06, 0.56, 0.02, -0.22, 1.24, 0.08, -0.16,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const aData = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      aData[i * 4] = -38 + i * 6.8 + (i % 3) * 2.2;
      aData[i * 4 + 1] = 14 + Math.sin(i * 1.9) * 5.2;
      aData[i * 4 + 2] = -38 - (i % 4) * 10.5;
      aData[i * 4 + 3] = i * 1.28;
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
          vWing = span / 1.24;
          // Two-segment articulated wingbeat: inner wing drives, outer tip lags organically!
          float inner = smoothstep(0.06, 0.58, span);
          float outer = smoothstep(0.56, 1.24, span);
          float flap = sin(uTime * 3.8 + aData.w) * 0.28 * inner + sin(uTime * 3.8 + aData.w - 0.72) * 0.34 * outer;
          // Alternate gentle soaring glide cycles
          float glide = 0.55 + 0.45 * smoothstep(-0.3, 0.6, sin(uTime * 0.45 + aData.w * 1.3));
          p.y += flap * glide;

          float xMove = mod(aData.x + uTime * 3.4 + 54.0, 108.0) - 54.0;
          float yFloat = aData.y + sin(uTime * 0.65 + aData.w) * 1.5;
          // Yaw slightly toward flight direction (+X)
          p.xz = mat2(0.0, 1.0, -1.0, 0.0) * p.xz;
          vec3 wp = p * 1.35 + vec3(xMove, yFloat, aData.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uSunsetW;
        uniform float uDawnW;
        varying float vWing;
        void main() {
          float vis = clamp(uSunsetW * 0.94 + uDawnW * 1.0, 0.0, 1.0);
          if (vis < 0.02) discard;
          vec3 core = mix(vec3(0.14, 0.10, 0.28), vec3(0.42, 0.58, 0.82), uDawnW);
          vec3 rim = mix(vec3(1.28, 0.78, 0.44), vec3(1.38, 1.18, 0.86), uDawnW);
          gl_FragColor = vec4(mix(core, rim, smoothstep(0.32, 0.95, vWing)), vis * 0.92);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 47;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildSunlitPetals(count: number): THREE.InstancedMesh {
    // Graceful curved cherry-blossom / dawn-light petals tumbling in unified breeze
    const geo = new THREE.PlaneGeometry(0.28, 0.36, 2, 2);
    const gp = geo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i);
      gp.setZ(i, (x * x + y * y) * 1.1);
    }
    const aData = new Float32Array(count * 4);
    let s = 909127;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aData[i * 4] = (rnd() - 0.5) * 44;
      aData[i * 4 + 1] = 1.5 + rnd() * 20;
      aData[i * 4 + 2] = -3 - rnd() * 32;
      aData[i * 4 + 3] = rnd() * 6.283;
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: this.uTime, uPetalVis: this.uPetalVis },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aData.w;
          vec3 p = position * (0.75 + fract(aData.w * 2.1) * 0.7);
          float rx = uTime * (1.2 + fract(aData.w) * 1.5) + aData.w;
          float ry = uTime * (0.9 + fract(aData.w * 1.3) * 1.2) + aData.w * 2.0;
          p.yz = mat2(cos(rx), -sin(rx), sin(rx), cos(rx)) * p.yz;
          p.xz = mat2(cos(ry), -sin(ry), sin(ry), cos(ry)) * p.xz;

          float cx = mod(aData.x + uTime * (1.6 + fract(aData.w) * 1.4) + 22.0, 44.0) - 22.0;
          float cy = mod(aData.y - uTime * (0.35 + fract(aData.w * 1.7) * 0.45) + 22.0, 21.0) + 1.0;
          float cz = aData.z + sin(uTime * 0.8 + aData.w) * 1.5;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(cx, cy, cz), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uPetalVis;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vec2 d = (vUv - 0.5) * 2.0;
          float r = length(vec2(d.x * 1.15, d.y));
          if (r > 1.0) discard;
          float soft = smoothstep(1.0, 0.45, r);
          // Soft peach-gold & pale sakura backlit petals
          vec3 col = mix(vec3(1.24, 0.92, 0.86), vec3(1.36, 1.18, 0.84), sin(vSeed) * 0.5 + 0.5);
          float a = soft * uPetalVis * 0.68;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 56;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildCloudPiercingMist(): THREE.InstancedMesh {
    // 4 soft billowing cloud-veil sheets brushing past camera during Act 2 dive!
    const count = 4;
    const geo = new THREE.PlaneGeometry(42, 24);
    const aData = new Float32Array(count * 3); // [x, y, z]
    aData.set([-6, 15.5, 4, 8, 13.0, -2, -3, 11.2, -9, 5, 9.5, -14]);
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: this.uTime, uCloudMistVis: this.uCloudMistVis, uMood: this.uMood },
      vertexShader: `attribute vec3 aData; varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aData, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uCloudMistVis;
        uniform float uMood;
        varying vec2 vUv;
        void main() {
          vec2 d = (vUv - 0.5) * 2.0;
          float puff = exp(-dot(d, d) * 2.6);
          vec3 col = mix(vec3(0.76, 0.42, 0.56), vec3(0.32, 0.52, 0.88), smoothstep(0.0, 1.5, uMood));
          float a = puff * uCloudMistVis * 0.28;
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.renderOrder = 65;
    m.frustumCulled = false;
    return m;
  }

  private buildCinemaBokeh(count: number): THREE.Points {
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 2);
    let s = 447788;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rnd() - 0.5) * 28;
      pos[i * 3 + 1] = 2.0 + rnd() * 16.0;
      pos[i * 3 + 2] = 6.0 - rnd() * 20.0;
      seed[i * 2] = rnd();
      seed[i * 2 + 1] = 48.0 + rnd() * 68.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uBokehVis: this.uBokehVis, uMood: this.uMood },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        varying float vSeed;
        void main() {
          vSeed = aSeed.x;
          vec3 p = position;
          p.x += sin(uTime * 0.35 + aSeed.x * 12.0) * 1.4;
          p.y += cos(uTime * 0.28 + aSeed.x * 9.0) * 0.9;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSeed.y * (24.0 / max(8.0, -mv.z)), 18.0, 110.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uBokehVis;
        uniform float uMood;
        varying float vSeed;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p) * 2.0;
          if (d > 1.0) discard;
          // Creamy optical aperture disc with delicate bright ring rim
          float disc = smoothstep(1.0, 0.72, d) * 0.55 + smoothstep(0.68, 0.88, d) * (1.0 - smoothstep(0.88, 1.0, d)) * 0.45;
          vec3 cWarm = vec3(1.32, 0.96, 0.58);
          vec3 cCool = vec3(0.46, 0.86, 1.24);
          vec3 col = mix(cWarm, cCool, vSeed * 0.6 * smoothstep(1.5, 0.5, uMood));
          float a = disc * uBokehVis * 0.14;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 66;
    pts.frustumCulled = false;
    return pts;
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
          float halo = exp(-d * 3.8) * 0.48;
          float spike = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 2.6) * 0.75;
          vec3 col = mix(vec3(0.38, 0.84, 1.32), vec3(1.38, 1.26, 1.06), core);
          float a = (core * 1.25 + halo + spike) * uCometOp;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    grp.add(new THREE.Mesh(headGeo, headMat));

    const tailGeo = new THREE.PlaneGeometry(72, 4.6, 24, 1);
    tailGeo.translate(-36, 0, 0);
    const tp = tailGeo.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const t = Math.abs(tp.getX(i)) / 72;
      tp.setY(i, tp.getY(i) * (0.3 + t * 0.85) + t * t * 4.0);
    }
    const tailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uCometOp: this.uCometOp },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uCometOp;
        varying vec2 vUv;
        void main() {
          float along = pow(vUv.x, 1.85);
          float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * (6.2 + (1.0 - vUv.x) * 4.5));
          vec3 c1 = vec3(0.38, 0.84, 1.32);
          vec3 c2 = vec3(1.12, 0.62, 0.88);
          vec3 col = mix(mix(c2, c1, smoothstep(0.2, 0.72, vUv.y)), vec3(1.36, 1.28, 1.12), pow(vUv.x, 2.6));
          float a = along * across * uCometOp * 0.72;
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
    const aData = new Float32Array(count * 4);
    aData.set([
      -28, 36, -85, 0.0, 18, 42, -92, 0.34,
      -8, 32, -88, 0.62, 36, 38, -96, 0.86,
    ]);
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
          p.xy = mat2(cos(-0.42), -sin(-0.42), sin(-0.42), cos(-0.42)) * p.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(aData.x + travel * 0.9, aData.y - travel * 0.42, aData.z), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uNightW;
        varying vec2 vUv;
        varying float vLife;
        void main() {
          float a = pow(vUv.x, 2.5) * exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 9.0) * vLife * uNightW * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(1.05, 1.28, 1.56) * a, a);
        }
      `,
    });
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.renderOrder = 57;
    m.frustumCulled = false;
    return m;
  }

  private buildGodRays(): THREE.InstancedMesh {
    const count = 4;
    const geo = new THREE.PlaneGeometry(18, 128);
    const aData = new Float32Array(count * 3);
    aData.set([-18, 1.15, 0.1, -2, 0.85, 0.4, 14, 1.25, 0.72, 30, 0.78, 0.9]);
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
          vUv = uv; vSeed = aData.z;
          vec3 p = vec3(position.x * aData.y, position.y, position.z);
          float ang = -0.58;
          p.xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + vec3(aData.x + 8.0, 22.0, -72.0 - aData.z * 22.0), 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRayVis;
        uniform float uMood;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float h = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 4.2);
          float v = smoothstep(0.0, 0.42, vUv.y) * smoothstep(1.0, 0.48, vUv.y);
          float shim = 0.78 + 0.22 * sin(uTime * 0.42 + vSeed * 18.0);
          vec3 col = mix(vec3(1.12, 0.68, 0.36), vec3(1.18, 0.94, 0.64), smoothstep(1.0, 2.0, uMood));
          float a = h * v * shim * uRayVis * 0.14;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.renderOrder = 52;
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildBreezeRibbons(count: number): THREE.InstancedMesh {
    const geo = new THREE.PlaneGeometry(1, 1);
    const aData = new Float32Array(count * 4);
    let s = 334455;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < count; i++) {
      aData[i * 4] = (rnd() - 0.5) * 68;
      aData[i * 4 + 1] = 1.5 + rnd() * 22;
      aData[i * 4 + 2] = -6 - rnd() * 44;
      aData[i * 4 + 3] = rnd();
    }
    geo.setAttribute('aData', new THREE.InstancedBufferAttribute(aData, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.uTime, uFlowOpacity: this.uFlowOpacity, uFlowSpeed: this.uFlowSpeed, uMood: this.uMood },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        uniform float uTime;
        uniform float uFlowSpeed;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv; vSeed = aData.w;
          float len = mix(4.2, 13.0, aData.w);
          float thick = mix(0.05, 0.22, aData.w);
          float cx = mod(aData.x + uTime * (6.2 + 9.5 * aData.w) * uFlowSpeed + 34.0, 68.0) - 34.0;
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
          float shape = exp(-pow((vUv.x - 0.5) * 2.0, 2.0) * 3.0) * exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 4.6);
          vec3 c0 = mix(vec3(1.18, 0.72, 0.46), vec3(0.76, 0.54, 1.12), vSeed);
          vec3 c2 = mix(vec3(0.65, 1.02, 1.32), vec3(1.24, 1.08, 0.80), vSeed);
          vec3 col = mix(c0, c2, smoothstep(0.3, 1.8, uMood));
          float a = shape * uFlowOpacity * (0.16 + 0.22 * vSeed);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.renderOrder = 55;
    m.frustumCulled = false;
    return m;
  }

  private buildLensFlare(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uLensFlare: this.uLensFlare, uLensFlarePos: this.uLensFlarePos },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uLensFlare;
        uniform vec2 uLensFlarePos;
        varying vec2 vUv;
        float hex(vec2 p, float r) {
          p = abs(p);
          return max(dot(p, normalize(vec2(1.0, 1.73205))), p.x) - r;
        }
        void main() {
          if (uLensFlare < 0.01) discard;
          vec2 dir = vec2(0.5) - uLensFlarePos;
          vec3 col = vec3(0.0);
          col += vec3(1.22, 0.92, 0.56) * smoothstep(0.02, -0.02, hex(vUv - (uLensFlarePos + dir * 0.65), 0.055)) * 0.14;
          col += vec3(0.56, 0.92, 1.24) * smoothstep(0.015, -0.015, hex(vUv - (uLensFlarePos + dir * 1.15), 0.036)) * 0.12;
          col += vec3(1.20, 0.80, 0.92) * smoothstep(0.025, -0.025, hex(vUv - (uLensFlarePos + dir * 1.55), 0.072)) * 0.08;
          gl_FragColor = vec4(col * uLensFlare, uLensFlare * 0.12);
        }
      `,
    });
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 70;
    m.frustumCulled = false;
    return m;
  }

  private initUserMeteorPool(): void {
    const geo = new THREE.PlaneGeometry(1, 0.34);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uAge: { value: -1 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uAge;
          varying vec2 vUv;
          void main() {
            float life = smoothstep(0.0, 0.06, uAge) * smoothstep(1.35, 0.15, uAge);
            float along = pow(vUv.x, 2.2);
            float across = exp(-pow((vUv.y - 0.5) * 2.0, 2.0) * 7.5);
            vec3 col = mix(vec3(0.45, 0.90, 1.38), vec3(1.42, 1.32, 1.12), pow(vUv.x, 1.8));
            float a = life * along * across;
            if (a < 0.01) discard;
            gl_FragColor = vec4(col * a * 1.15, a);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 60;
      this.overGroup.add(mesh);
      this.meteorPool.push({ start: new THREE.Vector3(), dir: new THREE.Vector3(1, -0.4, 0), birth: -999, len: 14, mesh, mat });
    }
  }

  public spawnUserMeteor(from: THREE.Vector3, to: THREE.Vector3, time: number): void {
    const slot = this.meteorPool[this.meteorHead];
    this.meteorHead = (this.meteorHead + 1) % this.meteorPool.length;
    slot.start.copy(from);
    slot.dir.subVectors(to, from);
    slot.len = Math.max(8, Math.min(24, slot.dir.length() * 1.35));
    if (slot.dir.lengthSq() < 0.01) slot.dir.set(1, -0.35, 0);
    slot.dir.normalize();
    slot.birth = time;
    slot.mesh.visible = true;
    slot.mesh.scale.set(slot.len, 1, 1);
    slot.mesh.rotation.set(0, 0, Math.atan2(slot.dir.y, slot.dir.x));
  }

  public update(
    time: number,
    mood: number,
    sunsetW: number,
    nightW: number,
    dawnW: number,
    cometProg: number,
    cometOp: number,
    rayVis: number,
    butterflyVis: number,
    petalVis: number,
    cloudMistVis: number,
    bokehVis: number,
    lanternWaterVis: number,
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
    this.uCometOp.value = cometOp;
    this.uRayVis.value = rayVis;
    this.uButterflyVis.value = butterflyVis;
    this.uPetalVis.value = petalVis;
    this.uCloudMistVis.value = cloudMistVis;
    this.uBokehVis.value = bokehVis;
    this.uLanternWaterVis.value = lanternWaterVis;
    this.uFlowOpacity.value = flowOp;
    this.uFlowSpeed.value = flowSpeed;
    this.uLensFlare.value = lensFlare;
    this.uLensFlarePos.value.set(0.5 + sunDir.x * 0.42, 0.5 + sunDir.y * 0.42);

    // Gentle rotating lighthouse beam
    this.lighthouseBeam.rotation.y = Math.sin(time * 0.42) * 0.85 - 0.18;

    // Gentle gliding Sea Train
    this.trainGroup.visible = sunsetW > 0.04 || nightW > 0.1;
    this.trainGroup.position.x = ((time * 3.1 + 48) % 140) - 70;

    // Gentle drifting Sailboat
    this.sailboatGroup.position.x = -14 + Math.sin(time * 0.08) * 10;
    this.sailboatGroup.rotation.z = Math.sin(time * 1.1) * 0.045;

    // Epic dual-tail comet
    this.cometGroup.visible = cometOp > 0.01;
    if (this.cometGroup.visible) {
      const span = aspect < 1 ? 48 : 88;
      this.cometGroup.position.set(
        THREE.MathUtils.lerp(-span * 0.65, span * 0.58, cometProg),
        THREE.MathUtils.lerp(42, 22, cometProg),
        -96
      );
    }

    this.godRayMesh.visible = rayVis > 0.01;
    this.butterflyMesh.visible = butterflyVis > 0.01;
    this.petalMesh.visible = petalVis > 0.01;
    this.cloudMistMesh.visible = cloudMistVis > 0.01;
    this.bokehPts.visible = bokehVis > 0.01;

    // Update interactive 3D Wishing Sky Lanterns
    for (let i = 0; i < this.lanternPool.length; i++) {
      const slot = this.lanternPool[i];
      if (!slot.inUse) continue;
      const age = time - slot.birth;
      if (age < 0 || age > 34) {
        slot.inUse = false;
        slot.group.visible = false;
        (slot.group.userData.refl as THREE.Mesh).visible = false;
        continue;
      }
      const x = slot.startX + Math.sin(age * 0.35 + slot.seed) * 1.4 + age * 0.22;
      const y = 1.65 + age * 1.38 + Math.sin(age * 0.9 + slot.seed) * 0.22;
      const z = slot.startZ - age * 0.55;
      const alpha = THREE.MathUtils.smoothstep(age, 0.0, 0.45) * (1.0 - THREE.MathUtils.smoothstep(age, 26.0, 34.0));
      slot.group.position.set(x, y, z);
      slot.group.rotation.z = Math.sin(age * 1.1 + slot.seed) * 0.06;
      slot.bodyMat.uniforms.uAlpha.value = alpha;
      slot.coreMat.uniforms.uAlpha.value = alpha;
      const halo = slot.group.userData.halo as THREE.Mesh;
      (halo.material as THREE.ShaderMaterial).uniforms.uAlpha.value = alpha;

      const refl = slot.group.userData.refl as THREE.Mesh;
      refl.position.set(x, 0.05, z + 0.6);
      slot.reflMat.uniforms.uAlpha.value = alpha * Math.exp(-y * 0.14);
    }

    // Update user-drawn shooting stars
    for (let i = 0; i < this.meteorPool.length; i++) {
      const m = this.meteorPool[i];
      const age = time - m.birth;
      if (age >= 0 && age < 1.4) {
        m.mesh.visible = true;
        m.mat.uniforms.uAge.value = age;
        m.mesh.position.copy(m.start).addScaledVector(m.dir, age * 26.0);
      } else {
        m.mesh.visible = false;
      }
    }
  }

  public dispose(): void {
    this.butterflyTex.dispose();
  }
}
