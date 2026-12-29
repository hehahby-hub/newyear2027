import * as THREE from 'three';

/**
 * Act 1 visual metaphor: fast horizontal blue-white abstract bokeh light streams
 * evoking the hurried late-night city flow ("the rushing tide").
 * Holding/tapping bends streaks gently toward the finger and smoothly brakes them
 * down into the quiet Sky Mirror.
 */
export class FlowTorrent {
  public readonly group = new THREE.Group();
  private readonly mat: THREE.ShaderMaterial;

  constructor(count = 130) {
    const baseGeo = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseGeo.index;
    geo.attributes.position = baseGeo.attributes.position;
    geo.attributes.uv = baseGeo.attributes.uv;

    const offsets = new Float32Array(count * 3);
    const params = new Float32Array(count * 4); // [length, height, speed, seed]

    let s = 42027;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      offsets[i * 3] = (rnd() - 0.5) * 64.0;
      offsets[i * 3 + 1] = 0.8 + Math.pow(rnd(), 0.72) * 18.5;
      offsets[i * 3 + 2] = -6.0 - rnd() * 44.0;

      params[i * 4] = 4.2 + rnd() * 11.5;   // longer dreamy streak length
      params[i * 4 + 1] = 0.08 + rnd() * 0.34; // softer bokeh ribbon thickness
      params[i * 4 + 2] = 10.0 + rnd() * 20.0;  // horizontal velocity
      params[i * 4 + 3] = rnd();                // color/phase seed
    }

    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aParam', new THREE.InstancedBufferAttribute(params, 4));
    geo.instanceCount = count;

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uFlowPhase: { value: 0 },
        uHoldProgress: { value: 0 }, // 0 = fast stream, 1 = stopped & sunk
        uOpacity: { value: 1 },
        uFingerNdc: { value: new THREE.Vector2(0, -0.3) },
        uFingerActive: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute vec4 aParam;
        uniform float uFlowPhase;
        uniform float uHoldProgress;
        uniform vec2 uFingerNdc;
        uniform float uFingerActive;
        varying vec2 vUv;
        varying float vSeed;
        varying float vFade;

        void main() {
          vUv = uv;
          vSeed = aParam.w;

          float len = aParam.x * mix(1.0, 0.28, smoothstep(0.0, 0.85, uHoldProgress));
          float thick = aParam.y * mix(1.0, 2.2, smoothstep(0.2, 1.0, uHoldProgress));

          // Wrap smoothly across [-34, 34]
          float span = 68.0;
          float rawX = aOffset.x + uFlowPhase * aParam.z;
          float cx = mod(rawX + span * 0.5, span) - span * 0.5;
          float cy = aOffset.y * (1.0 - smoothstep(0.35, 1.0, uHoldProgress) * 0.72);
          float cz = aOffset.z;

          // Gentle gravitational pull toward the finger during hold
          vec3 worldCenter = vec3(cx, cy, cz);
          vec4 clipC = projectionMatrix * viewMatrix * vec4(worldCenter, 1.0);
          vec2 ndcC = clipC.xy / max(0.001, clipC.w);
          vec2 toFinger = uFingerNdc - ndcC;
          float pull = exp(-dot(toFinger, toFinger) * 2.8) * uFingerActive;
          worldCenter.xy += toFinger * pull * 3.8;

          // Build camera-facing stretched horizontal ribbon
          vec3 local = vec3(position.x * len, position.y * thick, 0.0);
          worldCenter += local;

          vFade = smoothstep(-33.0, -20.0, cx) * smoothstep(33.0, 20.0, cx);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldCenter, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uHoldProgress;
        varying vec2 vUv;
        varying float vSeed;
        varying float vFade;

        void main() {
          float dx = abs(vUv.x - 0.5) * 2.0;
          float dy = abs(vUv.y - 0.5) * 2.0;
          float headGlow = exp(-dx * dx * 2.6) * exp(-dy * dy * 2.8);
          // Slight leading edge brightening
          float cometBias = smoothstep(0.0, 0.85, vUv.x);
          float shape = headGlow * (0.32 + 0.68 * cometBias);

          vec3 colBlue = vec3(0.42, 0.78, 1.0);
          vec3 colWarm = vec3(1.0, 0.94, 0.82);
          vec3 col = mix(colBlue, colWarm, smoothstep(0.32, 0.90, vSeed) * 0.82);
          // Soft bokeh fade as stream brakes to stillness
          float a = shape * vFade * uOpacity * (0.24 + 0.32 * vSeed) * (1.0 - smoothstep(0.62, 1.0, uHoldProgress));
          gl_FragColor = vec4(col * a * 1.15, a);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  public update(flowPhase: number, holdProgress: number, opacity: number, fingerNdc: THREE.Vector2, fingerActive: number): void {
    this.mat.uniforms.uFlowPhase.value = flowPhase;
    this.mat.uniforms.uHoldProgress.value = holdProgress;
    this.mat.uniforms.uOpacity.value = opacity;
    this.mat.uniforms.uFingerNdc.value.copy(fingerNdc);
    this.mat.uniforms.uFingerActive.value = fingerActive;
    this.group.visible = opacity > 0.005;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}
