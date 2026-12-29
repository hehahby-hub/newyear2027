import * as THREE from 'three';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  BlendFunction,
} from 'postprocessing';

/**
 * Mobile-safe Linear HDR Post-Processing Pipeline:
 * - multisampling: 0 (avoids iOS WKWebView MSAA FBO crashes & tile-GPU resolve overhead)
 * - HalfFloatType frame buffer so HDR bloom seamlessly links sky, whale, and mirror reflection
 * - Ultra-subtle 1.2% film grain + ACES Filmic + transient chromatic aberration on breach
 */
export class PostPipeline {
  public readonly composer: EffectComposer;
  private readonly bloom: BloomEffect;
  private readonly chromatic: ChromaticAberrationEffect;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isMobile: boolean
  ) {
    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0,
    });

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.78,
      luminanceSmoothing: 0.28,
      intensity: isMobile ? 0.56 : 0.62,
      radius: 0.74,
    });

    this.chromatic = new ChromaticAberrationEffect({
      offset: new THREE.Vector2(0, 0),
      radialModulation: true,
      modulationOffset: 0.25,
    });

    const noise = new NoiseEffect({
      blendFunction: BlendFunction.SOFT_LIGHT,
      premultiply: false,
    });
    noise.blendMode.opacity.value = 0.032; // ~1.2% perceived analog film grain

    const vignette = new VignetteEffect({
      eskil: false,
      offset: 0.28,
      darkness: 0.36,
    });

    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const fxPass = new EffectPass(
      camera,
      this.bloom,
      this.chromatic,
      noise,
      vignette,
      toneMapping
    );
    this.composer.addPass(fxPass);
  }

  public setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  public setBreachFX(aberrationAmt: number, bloomBoost: number): void {
    this.chromatic.offset.set(aberrationAmt, aberrationAmt * 0.45);
    this.bloom.intensity = 0.58 + bloomBoost;
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    this.composer.dispose();
  }
}
