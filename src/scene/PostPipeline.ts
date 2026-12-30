import { Uniform } from 'three';
import {
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
} from 'postprocessing';
import * as THREE from 'three';

const shinkaiFragment = /* glsl */ `
uniform float uExposure;
uniform float uVibrance;
uniform float uVignette;
uniform float uFlareWarmth;
uniform vec3 uShadowTint;

vec3 pbrNeutralToneMapping(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return max(color, vec3(0.0));
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return clamp(mix(color, vec3(newPeak), g), 0.0, 1.0);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = max(vec3(0.0), inputColor.rgb * uExposure);

  // 1. Khronos PBR Neutral mapping preserves vivid Shinkai cobalt/violet/gold without ACES grey shift
  col = pbrNeutralToneMapping(col);

  // 2. Lift deepest shadows with luminous air-cobalt (never muddy black)
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += uShadowTint * (1.0 - smoothstep(0.0, 0.28, luma));

  // 3. Adaptive Vibrance boosts mid-saturation tones while keeping crisp white-gold highlights pure
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = maxC - minC;
  float vib = uVibrance * (1.0 - sat * 0.85) * (1.0 - smoothstep(0.76, 1.0, luma));
  col = mix(vec3(luma), col, 1.0 + vib);

  // 4. Subtle anime split toning (warm luminous highs / cool airy shadows)
  vec3 warmHi = mix(vec3(1.01, 1.00, 0.99), vec3(1.045, 1.005, 0.945), uFlareWarmth);
  vec3 coolLo = vec3(0.955, 0.985, 1.045);
  col *= mix(coolLo, warmHi, smoothstep(0.22, 0.84, luma));

  // 5. Ultra-clean cinematic vignette (dynamically drops near 0.08 at radiant dawn!)
  vec2 dUv = uv - 0.5;
  col *= 1.0 - dot(dUv, dUv) * uVignette;

  outputColor = vec4(clamp(col, 0.0, 1.0), inputColor.a);
}
`;

export class ShinkaiGradeEffect extends Effect {
  constructor() {
    super('ShinkaiGradeEffect', shinkaiFragment, {
      uniforms: new Map<string, Uniform<unknown>>([
        ['uExposure', new Uniform(1.06)],
        ['uVibrance', new Uniform(0.26)],
        ['uVignette', new Uniform(0.18)],
        ['uFlareWarmth', new Uniform(0.55)],
        ['uShadowTint', new Uniform(new THREE.Vector3(0.008, 0.018, 0.045))],
      ]),
    });
  }

  public setGrade(exposure: number, vibrance: number, vignette: number, warmth: number): void {
    (this.uniforms.get('uExposure') as Uniform<number>).value = exposure;
    (this.uniforms.get('uVibrance') as Uniform<number>).value = vibrance;
    (this.uniforms.get('uVignette') as Uniform<number>).value = vignette;
    (this.uniforms.get('uFlareWarmth') as Uniform<number>).value = warmth;
  }
}

/**
 * 2.0 Shinkai Luminous Single-Pass Post Pipeline:
 * - HalfFloatType + stencilBuffer=true (enables 1-Bit Stencil whale reflection!) + multisampling=0
 * - Half-resolution Kawase Mipmap Bloom (strict threshold > 1.0 at dawn/sunset for crystal clarity)
 * - Merged with ShinkaiGradeEffect in ONE EffectPass (zero extra full-screen blit!)
 */
export class PostPipeline {
  public readonly composer: EffectComposer;
  public readonly bloom: BloomEffect;
  public readonly grade: ShinkaiGradeEffect;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isMobile: boolean
  ) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0,
      stencilBuffer: true,
    });

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.96,
      luminanceSmoothing: 0.22,
      intensity: isMobile ? 0.42 : 0.48,
      radius: 0.68,
      levels: isMobile ? 5 : 6,
      resolutionScale: 0.5,
    });

    this.grade = new ShinkaiGradeEffect();

    const fxPass = new EffectPass(camera, this.bloom, this.grade);
    this.composer.addPass(fxPass);
  }

  public setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  /**
   * Dynamically couples Bloom threshold, intensity, exposure & vignette to mood phase:
   * mood: 0 = magical sunset, 1 = gemstone starlit night, 2 = radiant 2027 dawn
   */
  public applyMood(sunsetW: number, nightW: number, dawnW: number, bloomBoost = 0): void {
    const threshold = sunsetW * 0.96 + nightW * 0.80 + dawnW * 1.06;
    const baseBloom = sunsetW * 0.46 + nightW * 0.56 + dawnW * 0.48;
    const vig = sunsetW * 0.18 + nightW * 0.26 + dawnW * 0.08;
    const exposure = sunsetW * 1.08 + nightW * 1.12 + dawnW * 1.04;
    const warmth = sunsetW * 0.85 + nightW * 0.15 + dawnW * 0.78;
    const vibrance = sunsetW * 0.28 + nightW * 0.22 + dawnW * 0.26;

    this.bloom.luminanceMaterial.threshold = threshold;
    this.bloom.intensity = baseBloom + bloomBoost;
    this.grade.setGrade(exposure, vibrance, vig, warmth);
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
