import { Uniform } from 'three';
import {
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
} from 'postprocessing';
import * as THREE from 'three';

const cinemaFragment = /* glsl */ `
uniform float uTime;
uniform float uExposure;
uniform float uSaturation;
uniform float uVibrance;
uniform float uVignette;
uniform float uFlareWarmth;
uniform float uUnderwater;
uniform float uDropletWetness;
uniform float uLetterbox;
uniform vec3 uShadowTint;

// Monotonic saturation-preserving shoulder (keeps sun/star cores bright & warm, zero hollow ring!)
vec3 cinemaFilmic(vec3 color) {
  vec3 c = max(vec3(0.0), color);
  float peak = max(c.r, max(c.g, c.b));
  if (peak <= 0.001) return c;
  float mapped = peak / (1.0 + max(0.0, peak - 0.65) * 0.62);
  mapped = min(1.0, mapped);
  vec3 res = c * (mapped / peak);
  // Subtle natural highlight warmth without turning bright gold into grey or hollow rings
  float hi = smoothstep(0.78, 1.65, peak);
  return clamp(mix(res, vec3(mapped), hi * 0.16), 0.0, 1.0);
}

// Delicate procedural lens water droplet sliding downward after breaching!
vec2 dropletOffset(vec2 uv, vec2 center, vec2 radii, float alpha) {
  vec2 d = (uv - center) / radii;
  float r2 = dot(d, d);
  if (r2 > 1.0) return vec2(0.0);
  float lens = (1.0 - r2) * alpha;
  return -d * lens * 0.026;
}

void mainUv(inout vec2 uv) {
  // Subtle gentle underwater liquid wave refraction when submerged!
  if (uUnderwater > 0.005) {
    float amp = 0.0038 * uUnderwater;
    uv.x += sin(uv.y * 18.0 + uTime * 2.2) * amp;
    uv.y += cos(uv.x * 16.0 + uTime * 1.9) * amp * 0.75;
  }

  // Subtle sliding water droplets near outer lens edges on breach (never big center bubbles!)
  if (uDropletWetness > 0.01) {
    float fall = (1.0 - uDropletWetness) * 0.20;
    vec2 off = vec2(0.0);
    off += dropletOffset(uv, vec2(0.08, 0.78 - fall * 1.10), vec2(0.018, 0.032), uDropletWetness * 0.45);
    off += dropletOffset(uv, vec2(0.92, 0.74 - fall * 0.95), vec2(0.016, 0.028), uDropletWetness * 0.45);
    off += dropletOffset(uv, vec2(0.11, 0.44 - fall * 1.25), vec2(0.012, 0.022), uDropletWetness * 0.40);
    off += dropletOffset(uv, vec2(0.89, 0.38 - fall * 1.05), vec2(0.014, 0.024), uDropletWetness * 0.40);
    off += dropletOffset(uv, vec2(0.06, 0.28 - fall * 0.85), vec2(0.015, 0.026), uDropletWetness * 0.38);
    off += dropletOffset(uv, vec2(0.94, 0.50 - fall * 1.20), vec2(0.012, 0.020), uDropletWetness * 0.38);
    uv = clamp(uv + off, 0.001, 0.999);
  }
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = max(vec3(0.0), inputColor.rgb * uExposure);

  // Subtle highlight catchlight on outer lens droplets (zero soap-bubble ring outlines!)
  if (uDropletWetness > 0.01) {
    float fall = (1.0 - uDropletWetness) * 0.20;
    float spec = 0.0;
    vec2 centers[6];
    centers[0] = vec2(0.08, 0.78 - fall * 1.10);
    centers[1] = vec2(0.92, 0.74 - fall * 0.95);
    centers[2] = vec2(0.11, 0.44 - fall * 1.25);
    centers[3] = vec2(0.89, 0.38 - fall * 1.05);
    centers[4] = vec2(0.06, 0.28 - fall * 0.85);
    centers[5] = vec2(0.94, 0.50 - fall * 1.20);
    for (int i = 0; i < 6; i++) {
      vec2 d = (uv - centers[i]) / vec2(0.018, 0.030);
      float r = length(d);
      if (r < 1.0) {
        spec += exp(-dot(d - vec2(-0.28, 0.30), d - vec2(-0.28, 0.30)) * 28.0) * 0.55;
      }
    }
    col += vec3(0.76, 0.94, 1.18) * spec * uDropletWetness * 0.36;
  }

  // Underwater deep gemstone sapphire tint
  if (uUnderwater > 0.005) {
    vec3 uwMul = mix(vec3(1.0), vec3(0.68, 0.92, 1.12), uUnderwater);
    col *= uwMul;
    col += vec3(0.006, 0.036, 0.088) * uUnderwater;
  }

  // 1. Saturation-preserving filmic mapping
  col = cinemaFilmic(col);

  // 2. Lift deepest crushed shadows slightly into cool sapphire air (never muddy grey-black)
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += uShadowTint * (1.0 - smoothstep(0.0, 0.26, luma));

  // 3. Rich oil-painting saturation + adaptive vibrance
  col = mix(vec3(luma), col, uSaturation);
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float sat = maxC - minC;
  float vib = uVibrance * (1.0 - sat * 0.78) * (1.0 - smoothstep(0.80, 1.0, luma));
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 1.0 + vib);

  // 4. Refined film split toning (deep cool sapphire shadows / warm silk highlights)
  vec3 warmHi = mix(vec3(1.00, 1.00, 1.01), vec3(1.055, 0.995, 0.925), uFlareWarmth);
  vec3 coolLo = vec3(0.94, 0.975, 1.05);
  col *= mix(coolLo, warmHi, smoothstep(0.24, 0.85, luma));

  // 5. Gentle cinematic edge vignette
  vec2 dUv = uv - 0.5;
  col *= 1.0 - dot(dUv, dUv) * uVignette;

  // 6. Razor-straight 5% CinemaScope letterbox bars (use undistorted gl_FragCoord!)
  if (uLetterbox > 0.005) {
    float screenY = gl_FragCoord.y / max(1.0, resolution.y);
    float barH = 0.048 * uLetterbox;
    float edgeMask = smoothstep(barH - 0.002, barH + 0.002, screenY) * smoothstep(barH - 0.002, barH + 0.002, 1.0 - screenY);
    col *= mix(0.08, 1.0, edgeMask);
  }

  outputColor = vec4(clamp(col, 0.0, 1.0), inputColor.a);
}
`;

export class CinemaGradeEffect extends Effect {
  constructor() {
    super('CinemaGradeEffect', cinemaFragment, {
      uniforms: new Map<string, Uniform<unknown>>([
        ['uTime', new Uniform(0)],
        ['uExposure', new Uniform(0.96)],
        ['uSaturation', new Uniform(1.16)],
        ['uVibrance', new Uniform(0.28)],
        ['uVignette', new Uniform(0.24)],
        ['uFlareWarmth', new Uniform(0.58)],
        ['uUnderwater', new Uniform(0)],
        ['uDropletWetness', new Uniform(0)],
        ['uLetterbox', new Uniform(0)],
        ['uShadowTint', new Uniform(new THREE.Vector3(0.006, 0.016, 0.042))],
      ]),
    });
  }

  public setState(
    time: number,
    exposure: number,
    saturation: number,
    vibrance: number,
    vignette: number,
    warmth: number,
    underwater: number,
    dropletWetness: number,
    letterbox: number
  ): void {
    (this.uniforms.get('uTime') as Uniform<number>).value = time;
    (this.uniforms.get('uExposure') as Uniform<number>).value = exposure;
    (this.uniforms.get('uSaturation') as Uniform<number>).value = saturation;
    (this.uniforms.get('uVibrance') as Uniform<number>).value = vibrance;
    (this.uniforms.get('uVignette') as Uniform<number>).value = vignette;
    (this.uniforms.get('uFlareWarmth') as Uniform<number>).value = warmth;
    (this.uniforms.get('uUnderwater') as Uniform<number>).value = underwater;
    (this.uniforms.get('uDropletWetness') as Uniform<number>).value = dropletWetness;
    (this.uniforms.get('uLetterbox') as Uniform<number>).value = letterbox;
  }
}

/**
 * 3.0 Cinema-Grade Single-Pass Post Pipeline:
 * - HalfFloatType + stencilBuffer=true + multisampling=0
 * - Strict selective Kawase Mipmap Bloom (only <4% bright star cores, glints & lanterns bloom!)
 * - Merged with CinemaGradeEffect in ONE EffectPass (zero extra full-screen blit!)
 */
export class PostPipeline {
  public readonly composer: EffectComposer;
  public readonly bloom: BloomEffect;
  public readonly grade: CinemaGradeEffect;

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

    this.composer.addPass(new RenderPass(scene, camera));

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.12,
      luminanceSmoothing: 0.24,
      intensity: isMobile ? 0.34 : 0.38,
      radius: 0.62,
      levels: isMobile ? 5 : 6,
      resolutionScale: 0.5,
    });

    this.grade = new CinemaGradeEffect();
    this.composer.addPass(new EffectPass(camera, this.bloom, this.grade));
  }

  public setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  public applyMood(
    time: number,
    sunsetW: number,
    nightW: number,
    dawnW: number,
    underwater: number,
    dropletWetness: number,
    letterbox: number,
    bloomBoost = 0
  ): void {
    // Tight thresholds ensure rich colors never wash out white!
    const threshold = sunsetW * 1.10 + nightW * 0.88 + dawnW * 1.14;
    const baseBloom = sunsetW * 0.34 + nightW * 0.44 + dawnW * 0.36;
    const vig = sunsetW * 0.24 + nightW * 0.30 + dawnW * 0.16;
    const exposure = sunsetW * 0.96 + nightW * 1.04 + dawnW * 0.95;
    const warmth = sunsetW * 0.88 + nightW * 0.12 + dawnW * 0.82;
    const sat = sunsetW * 1.18 + nightW * 1.14 + dawnW * 1.16;
    const vibrance = sunsetW * 0.30 + nightW * 0.24 + dawnW * 0.28;

    this.bloom.luminanceMaterial.threshold = threshold;
    this.bloom.intensity = baseBloom + bloomBoost;
    this.grade.setState(time, exposure, sat, vibrance, vig, warmth, underwater, dropletWetness, letterbox);
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
