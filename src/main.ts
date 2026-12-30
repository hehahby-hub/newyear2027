import * as THREE from 'three';
import './style.css';
import rawCueMap from './audio/cueMap.json';
import { AudioDirector } from './audio/AudioDirector';
import { SkySystem } from './scene/SkySystem';
import { CrystalMirrorWater } from './scene/CrystalMirrorWater';
import { SculptedWhale } from './scene/SculptedWhale';
import { UnderwaterWorld } from './scene/UnderwaterWorld';
import { CinematicElements } from './scene/CinematicElements';
import { PostPipeline } from './scene/PostPipeline';
import { LetterOverlay } from './ui/LetterOverlay';
import { WallpaperExporter } from './ui/WallpaperExporter';
import type { CueMap, MoodPreset, SceneAct } from './types';

const cueMap = rawCueMap as CueMap;
const isMobile =
  /iPhone|iPad|iPod|Android|Mobile|MicroMessenger/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 0 &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches);

const HOLD_DURATION = 0.56;
const TOTAL_DURATION = 38.0;

// C2 Quintic Smoothstep (zero acceleration jerk!)
function quintic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// 3/4 diagonal leaping whale path spanning underwater palace -> breach -> soaring dawn orbit!
const LEAP_PATH = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-12.5, -4.4, -18.0),  // Act 3 fully submerged deep overhead pass
  new THREE.Vector3(-5.8, -3.9, -20.0),   // gliding cleanly under Snell's window & light shafts
  new THREE.Vector3(-1.2, -0.2, -20.5),   // dramatic breach point (Act 4)
  new THREE.Vector3(1.8, 9.6, -22.5),     // soaring climb piercing air & 900 droplets
  new THREE.Vector3(4.6, 14.6, -26.0),    // radiant apex (Act 5 150° orbit centerpiece!)
  new THREE.Vector3(9.4, 15.2, -32.0),    // gliding through golden God Rays & butterflies
  new THREE.Vector3(15.0, 12.2, -40.0),   // graceful wide turn toward dawn sea-gate
  new THREE.Vector3(19.5, 9.5, -48.0),    // serene cruising guardian in Act 6 (keeps 2027 clear!)
]);

class StarlightMirrorV3 {
  private readonly canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly post: PostPipeline;
  private readonly sky: SkySystem;
  private readonly water: CrystalMirrorWater;
  private readonly whale: SculptedWhale;
  private readonly underwater: UnderwaterWorld;
  private readonly fx: CinematicElements;
  private readonly audio: AudioDirector;
  private readonly ui: LetterOverlay;
  private readonly exporter = new WallpaperExporter();

  // AdaptiveQualityGovernor (keeps 60fps rock-solid!)
  private fpsSamples: number[] = [];
  private qualityTier = 0; // 0=ultra, 1=balanced, 2=perf
  private currentFps = 60;
  private govDone = false;

  // Timeline & state
  private act: SceneAct = 'opening';
  private elapsed = 0;
  private lastFrameMs = performance.now();
  private holdProgress = 0;
  private isHolding = false;
  private autoStopping = false;
  private journeyClock = 0;
  private journeyStartMs = 0;
  private swimPhase = 0;
  private moodCurr = 0.0;
  private moodTarget = 2.0;
  private breachDone = false;
  private breathSoundDone = false;
  private fishHintShown = false;
  private poemShown = false;

  // Interactive states
  private isPointerDown = false;
  private lastTapMs = 0;
  private fishAttractStrength = 0;
  private readonly fishAttractTarget = new THREE.Vector3(0, -5, -16);
  private readonly pointerDownPos = new THREE.Vector2();
  private readonly parallaxTarget = new THREE.Vector2();
  private readonly parallaxCurr = new THREE.Vector2();

  // Camera & whale scratch (Zero-GC)
  private readonly camPosCurr = new THREE.Vector3(0, 19.5, 28);
  private readonly camPosTarget = new THREE.Vector3(0, 19.5, 28);
  private readonly camLookCurr = new THREE.Vector3(0, 9.5, -52);
  private readonly camLookTarget = new THREE.Vector3(0, 9.5, -52);
  private readonly whalePos = new THREE.Vector3();
  private readonly whalePosNext = new THREE.Vector3();
  private readonly whaleFwd = new THREE.Vector3(0, 0.2, -1);
  private readonly whaleHitCenter = new THREE.Vector3();
  private readonly hitSphere = new THREE.Sphere();
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpNdc = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly fishPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 16.5);
  private readonly skyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 32);
  private lastSize = { w: window.innerWidth, h: window.innerHeight };
  private gyroEnabled = false;
  private gyroBaseBeta: number | null = null;
  private rafId = 0;

  // UI refs
  private readonly btnLantern = document.getElementById('btn-lantern')!;
  private readonly btnSound = document.getElementById('btn-sound')!;
  private readonly iconSoundOn = document.getElementById('icon-sound-on')!;
  private readonly iconSoundOff = document.getElementById('icon-sound-off')!;
  private readonly btnReplay = document.getElementById('btn-replay')!;
  private readonly btnWallpaper = document.getElementById('btn-wallpaper')!;
  private readonly btnGyro = document.getElementById('btn-gyro')!;
  private readonly moodButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.mood-pill'));

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: false,
      stencil: true,
    });

    // CRITICAL: Keep SRGBColorSpace so CinemaGradeEffect outputs vivid balanced sRGB!
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const dpr = this.computeSafeDpr(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(this.computeFov(aspect), aspect, 0.5, 420);
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    this.sky = new SkySystem(this.renderer, isMobile);
    this.scene.add(this.sky.skyGroup);

    this.water = new CrystalMirrorWater(this.renderer, this.sky.envRenderTarget.texture, this.sky.getSunDirection());
    this.scene.add(this.water.floorMesh);
    this.scene.add(this.water.surfaceMesh);

    this.whale = new SculptedWhale(this.sky.envRenderTarget.texture, this.sky.getSunDirection());
    this.scene.add(this.whale.underMesh);
    this.scene.add(this.whale.reflMesh);
    this.scene.add(this.whale.aboveMesh);
    this.scene.add(this.whale.ribbonGroup);
    this.scene.add(this.whale.splashPoints);
    this.scene.add(this.whale.burstPoints);

    this.underwater = new UnderwaterWorld(isMobile);
    this.scene.add(this.underwater.group);

    this.fx = new CinematicElements(isMobile);
    this.scene.add(this.fx.overGroup);

    this.post = new PostPipeline(this.renderer, this.scene, this.camera, isMobile);
    this.audio = new AudioDirector(cueMap);
    this.ui = new LetterOverlay(isMobile, () => {}, () => {});

    this.bindEvents();
    this.initAssets();
    this.animate();
  }

  private computeSafeDpr(w: number, h: number): number {
    const pixelBudget = isMobile ? 1.25e6 : 2.15e6;
    const maxCap = isMobile ? 1.5 : 1.75;
    const raw = window.devicePixelRatio || 1;
    const budgetDpr = Math.sqrt(pixelBudget / Math.max(1, w * h));
    return Math.max(1, Math.min(raw, maxCap, budgetDpr));
  }

  private computeFov(aspect: number): number {
    const t = THREE.MathUtils.clamp((aspect - 0.52) / 1.15, 0, 1);
    return THREE.MathUtils.lerp(60, 46, t);
  }

  private async initAssets(): Promise<void> {
    this.audio.preloadIntro().catch(() => {});
    await this.whale.load().catch(() => {});
    const qs = new URLSearchParams(window.location.search);
    if (qs.has('t')) {
      const sec = Number(qs.get('t')) || 0;
      const hook = (window as unknown as { __starlight?: { jumpTo: (s: number) => void; setMood: (m: MoodPreset) => void; releaseLantern: () => void; openLetter: () => void } }).__starlight;
      hook?.jumpTo(sec);
      const m = qs.get('mood') as MoodPreset | null;
      if (m === 'sunset' || m === 'night' || m === 'dawn') hook?.setMood(m);
      if (qs.get('lantern') === '1') hook?.releaseLantern();
      if (qs.get('letter') === '1') hook?.openLetter();
    }
    requestAnimationFrame(() => this.ui.dismissBootVeil());
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', () => {
      this.audio.onVisibilityChange(document.hidden);
      if (!document.hidden) this.lastFrameMs = performance.now();
    });
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafId);
    });

    const openingEl = document.getElementById('opening-overlay')!;
    const onPointerDown = (e: PointerEvent) => {
      if (this.ui.letterOpen || this.ui.wallpaperOpen) return;
      if (isMobile && e.clientX < 24) return;
      this.audio.unlockFromGesture();
      this.isPointerDown = true;
      this.pointerDownPos.set(e.clientX, e.clientY);

      if (this.act === 'opening') {
        this.isHolding = true;
        this.audio.startHoldWind();
      } else if (this.act === 'journey' && this.camera.position.y < -0.5) {
        this.attractFishTo(e.clientX, e.clientY);
      } else if (this.act === 'poem') {
        // Check hit on soaring guardian whale first!
        if (this.tryHitWhale(e.clientX, e.clientY)) {
          this.triggerWhaleResonance();
          return;
        }
        if (e.clientY > window.innerHeight * 0.55) {
          const nowMs = performance.now();
          if (nowMs - this.lastTapMs < 320) {
            // Double tap triggers expansive "Blue Tears" luminous wave!
            this.spawnBlueTearAt(e.clientX, e.clientY);
            this.audio.playLanternArpeggio();
          } else {
            this.spawnRippleAt(e.clientX, e.clientY, 0.98, 0.25 + Math.random() * 0.48);
            this.audio.playRippleNote(e.clientX / window.innerWidth, false);
          }
          this.lastTapMs = nowMs;
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      this.parallaxTarget.set(nx, ny);
      if (this.isPointerDown && this.act === 'journey' && this.camera.position.y < -0.5) {
        this.attractFishTo(e.clientX, e.clientY);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      if (this.act === 'opening') {
        this.isHolding = false;
        this.autoStopping = true;
      } else if (this.act === 'poem' && !this.ui.letterOpen && !this.ui.wallpaperOpen) {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 38 && this.pointerDownPos.y < window.innerHeight * 0.72) {
          this.launchMeteor(this.pointerDownPos.x, this.pointerDownPos.y, e.clientX, e.clientY);
        } else if (dist <= 38 && e.clientY <= window.innerHeight * 0.55 && e.clientY > window.innerHeight * 0.14) {
          this.launchMeteor(e.clientX - 52, e.clientY - 26, e.clientX + 70, e.clientY + 34);
        }
      }
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    openingEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    this.canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

    window.addEventListener('keydown', (e) => {
      if ((e.code === 'Space' || e.code === 'Enter') && this.act === 'opening') {
        e.preventDefault();
        this.audio.unlockFromGesture();
        this.audio.startHoldWind();
        this.autoStopping = true;
      } else if (e.code === 'Escape') {
        if (this.ui.wallpaperOpen) this.ui.closeWallpaper();
        else if (this.ui.letterOpen) this.ui.closeLetter();
      } else if (e.code === 'KeyR' && this.act === 'poem' && !this.ui.letterOpen) {
        this.triggerReplay();
      }
    });

    this.btnLantern.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlockFromGesture();
      this.releaseLantern();
    });
    this.btnSound.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = this.audio.toggleMute();
      this.iconSoundOn.toggleAttribute('hidden', muted);
      this.iconSoundOff.toggleAttribute('hidden', !muted);
    });
    this.btnReplay.addEventListener('click', (e) => { e.stopPropagation(); this.triggerReplay(); });
    this.btnWallpaper.addEventListener('click', (e) => { e.stopPropagation(); this.exportWallpaper(); });

    this.moodButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setMoodPreset(btn.dataset.mood as MoodPreset);
      });
    });

    if (isMobile && typeof DeviceOrientationEvent !== 'undefined') {
      this.btnGyro.hidden = false;
      this.btnGyro.addEventListener('click', (e) => { e.stopPropagation(); this.toggleGyro(); });
    }

    // QA & Automated Inspection Hook
    (window as unknown as { __starlight?: unknown }).__starlight = {
      jumpTo: (sec: number) => {
        this.ui.hideOpening();
        this.ui.hideActHint();
        this.act = sec >= TOTAL_DURATION ? 'poem' : 'journey';
        this.journeyClock = sec;
        this.journeyStartMs = performance.now() - sec * 1000;
        this.breachDone = sec >= 19.2;
        if (this.breachDone && sec < 28) {
          this.water.setWakeA(-1.4, -18.5, this.elapsed - 0.5, 1.0);
        }
        if (sec >= TOTAL_DURATION && !this.poemShown) {
          this.poemShown = true;
          this.setMoodPreset('dawn', true);
          this.ui.showHeroMark();
        }
      },
      setMood: (m: MoodPreset) => this.setMoodPreset(m, true),
      releaseLantern: () => this.releaseLantern(),
      triggerWhalePulse: () => this.triggerWhaleResonance(),
      openLetter: () => this.ui.openLetter(),
      getFps: () => Math.round(this.currentFps),
    };
  }

  private setMoodPreset(m: MoodPreset, instant = false): void {
    this.moodTarget = m === 'sunset' ? 0.0 : m === 'night' ? 1.0 : 2.0;
    if (instant) this.moodCurr = this.moodTarget;
    this.moodButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.mood === m));
  }

  private tryHitWhale(cx: number, cy: number): boolean {
    this.tmpNdc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    this.whale.getHitCenter(this.whaleHitCenter);
    this.hitSphere.set(this.whaleHitCenter, this.whale.getHitRadius());
    return this.raycaster.ray.intersectsSphere(this.hitSphere);
  }

  private triggerWhaleResonance(): void {
    this.whale.triggerResonance(this.elapsed);
    this.audio.playWhaleResonance();
    this.ui.spawnWhisperNote(window.innerWidth * 0.62, window.innerHeight * 0.34, '听见星海的回响了');
  }

  private releaseLantern(): void {
    const { x, z } = this.fx.releaseWishingLantern(this.elapsed);
    this.water.addRipple(x, z, this.elapsed, 0.95, 0.12);
    this.audio.playLanternArpeggio();
    this.ui.spawnWhisperNote(window.innerWidth * 0.5, window.innerHeight * 0.56);
  }

  private attractFishTo(cx: number, cy: number): void {
    this.tmpNdc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.fishPlane, this.tmpVec)) {
      this.fishAttractTarget.set(
        THREE.MathUtils.clamp(this.tmpVec.x, -16, 16),
        THREE.MathUtils.clamp(this.tmpVec.y, -9.5, -1.6),
        THREE.MathUtils.clamp(this.tmpVec.z, -24, -10)
      );
      this.fishAttractStrength = 1.0;
      this.audio.playFishChime(cx / window.innerWidth);
    }
  }

  private async toggleGyro(): Promise<void> {
    if (this.gyroEnabled) {
      this.gyroEnabled = false;
      this.btnGyro.classList.remove('is-active');
      window.removeEventListener('deviceorientation', this.handleGyro);
      return;
    }
    const devOri = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
    if (typeof devOri.requestPermission === 'function') {
      try { if ((await devOri.requestPermission()) !== 'granted') return; } catch { return; }
    }
    this.gyroBaseBeta = null;
    this.gyroEnabled = true;
    this.btnGyro.classList.add('is-active');
    window.addEventListener('deviceorientation', this.handleGyro);
  }

  private readonly handleGyro = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null) return;
    if (this.gyroBaseBeta === null) this.gyroBaseBeta = e.beta;
    this.parallaxTarget.set(
      THREE.MathUtils.clamp((e.gamma || 0) / 24, -1, 1),
      THREE.MathUtils.clamp((e.beta - this.gyroBaseBeta) / 24, -1, 1)
    );
  };

  private spawnRippleAt(cx: number, cy: number, strength: number, hueMix: number): void {
    this.tmpNdc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.waterPlane, this.tmpVec)) {
      this.water.addRipple(
        THREE.MathUtils.clamp(this.tmpVec.x, -48, 48),
        THREE.MathUtils.clamp(this.tmpVec.z, -72, 6),
        this.elapsed,
        strength,
        hueMix
      );
    }
  }

  private spawnBlueTearAt(cx: number, cy: number): void {
    this.tmpNdc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.waterPlane, this.tmpVec)) {
      this.water.triggerBlueTear(
        THREE.MathUtils.clamp(this.tmpVec.x, -42, 42),
        THREE.MathUtils.clamp(this.tmpVec.z, -65, 4),
        this.elapsed,
        1.25
      );
    }
  }

  private launchMeteor(x1: number, y1: number, x2: number, y2: number): void {
    this.tmpNdc.set((x1 / window.innerWidth) * 2 - 1, -(y1 / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    this.raycaster.ray.intersectPlane(this.skyPlane, this.tmpVec);
    this.tmpNdc.set((x2 / window.innerWidth) * 2 - 1, -(y2 / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    this.raycaster.ray.intersectPlane(this.skyPlane, this.tmpVec2);
    this.tmpVec.y = Math.max(4.5, this.tmpVec.y);
    this.tmpVec2.y = Math.max(3.5, this.tmpVec2.y);
    this.fx.spawnUserMeteor(this.tmpVec, this.tmpVec2, this.elapsed);
    this.audio.playMeteorChime();
    this.ui.spawnWhisperNote((x1 + x2) * 0.5, Math.min(y1, y2) - 10);
  }

  private triggerJourney(): void {
    this.act = 'journey';
    this.journeyClock = 0;
    this.journeyStartMs = performance.now();
    this.breachDone = false;
    this.breathSoundDone = false;
    this.fishHintShown = false;
    this.poemShown = false;
    try { navigator.vibrate?.(12); } catch { /* ignore */ }
    this.ui.hideOpening();
    this.audio.drainHoldWindAndDrop();
    this.water.addRipple(0, -14, this.elapsed, 1.15, 0.25);

    setTimeout(() => {
      if (this.act === 'journey') {
        this.audio.startShow();
        this.journeyStartMs = performance.now();
      }
    }, 160);
  }

  private triggerReplay(): void {
    if (this.act === 'replaying') return;
    this.act = 'replaying';
    this.ui.hideHeroMark();
    this.ui.hideActHint();
    this.water.clearWakes();
    this.setMoodPreset('dawn');
    this.audio.fadeOutForReplay(() => {
      this.act = 'journey';
      this.journeyClock = 0;
      this.journeyStartMs = performance.now();
      this.breachDone = false;
      this.breathSoundDone = false;
      this.fishHintShown = false;
      this.poemShown = false;
      this.water.addRipple(0, -14, this.elapsed, 1.05, 0.45);
      this.audio.startShow();
    });
  }

  private async exportWallpaper(): Promise<void> {
    const isPortrait = window.innerWidth < window.innerHeight;
    const prevW = this.lastSize.w;
    const prevH = this.lastSize.h;
    const prevDpr = this.renderer.getPixelRatio();
    try {
      const url = await this.exporter.compose(this.canvas, isPortrait, (w, h) => {
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.fov = this.computeFov(w / h);
        this.camera.updateProjectionMatrix();
        this.sky.resize(w, h);
        this.post.setSize(w, h);
        this.post.render();
      });
      this.ui.showWallpaper(url);
    } finally {
      this.renderer.setPixelRatio(prevDpr);
      this.renderer.setSize(prevW, prevH, false);
      this.camera.aspect = prevW / prevH;
      this.camera.fov = this.computeFov(prevW / prevH);
      this.camera.updateProjectionMatrix();
      this.sky.resize(prevW, prevH);
      this.post.setSize(prevW, prevH);
    }
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.lastSize = { w, h };
    const dpr = this.computeSafeDpr(w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.computeFov(w / h);
    this.camera.updateProjectionMatrix();
    this.sky.resize(w, h);
    this.post.setSize(w, h);
  };

  private updateAdaptiveGovernor(dt: number): void {
    const instFps = 1 / Math.max(0.001, dt);
    this.currentFps = THREE.MathUtils.lerp(this.currentFps, Math.min(120, instFps), 0.08);
    if (this.govDone || this.elapsed < 1.2) return;
    this.fpsSamples.push(instFps);
    if (this.fpsSamples.length >= 90) {
      const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
      if (avg < 36 && this.qualityTier < 2) {
        this.qualityTier = 2;
        this.sky.setQuality(12, 0.36);
      } else if (avg < 48 && this.qualityTier < 1) {
        this.qualityTier = 1;
        this.sky.setQuality(16, 0.42);
      }
      this.govDone = true;
    }
  }

  private readonly animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;
    this.elapsed += dt;
    this.updateAdaptiveGovernor(dt);

    const aspect = this.camera.aspect;
    const bands = this.audio.getBands(dt);
    this.audio.checkAndScheduleLoop();

    // Smooth parallax (expanded free look in Act 6!)
    const paraGain = this.act === 'journey' ? 0.18 : 1.0;
    this.parallaxCurr.x = THREE.MathUtils.damp(this.parallaxCurr.x, this.parallaxTarget.x * paraGain, 2.8, dt);
    this.parallaxCurr.y = THREE.MathUtils.damp(this.parallaxCurr.y, this.parallaxTarget.y * paraGain, 2.8, dt);
    this.fishAttractStrength = THREE.MathUtils.damp(this.fishAttractStrength, 0, 1.4, dt);

    // Visual parameters updated each frame
    let mirrorBoost = 0.24;
    let causticBoost = 0.0;
    let underVis = 0.0;
    let cometProg = 0.0;
    let cometOp = 0.0;
    let rayVis = 0.0;
    let butterflyVis = 0.0;
    let petalVis = 0.0;
    let cloudMistVis = 0.0;
    let bokehVis = 0.0;
    let lanternWaterVis = 0.85;
    let flowOp = 0.0;
    let flowSpeed = 1.0;
    let lensFlare = 0.0;
    let dropletWetness = 0.0;
    let letterbox = 0.0;
    let slowMo = 0.0;
    let burstAge = -1.0;
    let whaleProg = 0.0;
    let whaleOpacity = 0.0;
    let whaleScale = aspect < 1 ? 22.0 : 29.0;
    let whaleRoll = 0.0;

    if (this.act === 'opening') {
      if (this.isHolding || this.autoStopping) {
        const rate = this.autoStopping ? 1.65 : 1.0 / HOLD_DURATION;
        this.holdProgress = Math.min(1, this.holdProgress + dt * rate);
        this.audio.updateHoldWind(this.holdProgress);
      } else {
        this.holdProgress = Math.max(0, this.holdProgress - dt * 1.15);
        this.audio.updateHoldWind(this.holdProgress);
      }
      this.ui.setHoldProgress(this.holdProgress);

      // Opening: High-altitude Sunset Volumetric Cloud Sea glide overlooking town lights, lighthouse & sea train!
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, 0.0, 2.5, dt);
      flowOp = (1.0 - this.holdProgress * 0.72) * 0.55;
      flowSpeed = 0.9 - this.holdProgress * 0.7;
      mirrorBoost = 0.34;
      lanternWaterVis = 0.72;
      this.camPosTarget.set(this.parallaxCurr.x * 2.4, 14.5 + Math.sin(this.elapsed * 0.22) * 0.55, 28.0);
      this.camLookTarget.set(this.parallaxCurr.x * 1.2, 11.8 + this.parallaxCurr.y * -0.8, -52.0);
      whaleProg = 0.0;
      whaleOpacity = 0.0;

      if (this.holdProgress >= 1.0) {
        this.autoStopping = false;
        this.isHolding = false;
        this.triggerJourney();
      }
    } else if (this.act === 'journey') {
      const aTime = this.audio.getSongTime();
      const rawT = aTime > 0.05 ? aTime : (now - this.journeyStartMs) / 1000;
      this.journeyClock = Math.max(this.journeyClock, rawT);
      const t = this.journeyClock;
      letterbox = THREE.MathUtils.smoothstep(t, 0.0, 1.4) * (1.0 - THREE.MathUtils.smoothstep(t, 33.0, 36.8));

      // Bullet-time gentle 0.45x slow-mo right at breach apex (20.2..22.8s)
      if (t > 20.2 && t < 22.8) {
        slowMo = Math.sin(((t - 20.2) / 2.6) * Math.PI) * 0.92;
        if (!this.breathSoundDone && t > 20.6) {
          this.breathSoundDone = true;
          this.audio.playBreathHarmonic();
        }
      }
      this.swimPhase += dt * (1.0 - slowMo * 0.55);

      // Mood curve: Sunset (0..8.5s) -> Violet Bridge -> Starlit Night (10..23s) -> Ice-Cyan -> Radiant Dawn (27..38s)
      if (t < 10.5) this.moodTarget = quintic(t / 10.5);
      else if (t < 22.5) this.moodTarget = 1.0;
      else this.moodTarget = 1.0 + quintic((t - 22.5) / 9.5);
      this.moodCurr = this.moodTarget;

      // Whale glides overhead underwater (Act 3) -> breaches dramatically (Act 4) -> orbits dawn sky (Act 5)
      whaleProg = quintic(THREE.MathUtils.clamp((t - 9.0) / 27.0, 0, 1)) * 0.88 + 0.02;
      whaleOpacity = THREE.MathUtils.smoothstep(t, 9.5, 12.2);
      whaleRoll = Math.sin(whaleProg * Math.PI) * 0.22;

      if (t < 6.0) {
        // ACT 1 (0..6s): High-altitude sunset cloud sea glide
        const u = quintic(t / 6.0);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(0, -4.2, u),
          THREE.MathUtils.lerp(19.5, 18.2, u),
          THREE.MathUtils.lerp(28.0, 14.0, u)
        );
        this.camLookTarget.set(THREE.MathUtils.lerp(0, 2.0, u), THREE.MathUtils.lerp(9.2, 8.6, u), -52.0);
        flowOp = 0.52 * (1.0 - u * 0.4);
      } else if (t < 12.0) {
        // ACT 2 (6..12s): Dramatic Cloud-Piercing Dive toward mirror horizon & aurora!
        const u = quintic((t - 6.0) / 6.0);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(-4.2, -2.5, u),
          THREE.MathUtils.lerp(18.2, 2.2, u),
          THREE.MathUtils.lerp(14.0, 3.0, u)
        );
        this.camLookTarget.set(
          THREE.MathUtils.lerp(2.0, -3.5, u),
          THREE.MathUtils.lerp(8.6, 1.5, u),
          THREE.MathUtils.lerp(-52.0, -28.0, u)
        );
        cloudMistVis = Math.sin(u * Math.PI) * 1.1;
        underVis = quintic((t - 9.2) / 2.8) * 0.65;
        causticBoost = underVis * 0.7;
      } else if (t < 19.0) {
        // ACT 3 (12..19s): TRUE SUBMERGED UNDERWATER STAR PALACE (clean framing below whale belly & Snell's window!)
        const u = quintic((t - 12.0) / 7.0);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(-2.5, 8.5, u),
          THREE.MathUtils.lerp(2.2, -7.2, Math.min(1, u * 1.55)),
          THREE.MathUtils.lerp(3.0, 2.5, u)
        );
        this.camLookTarget.set(
          THREE.MathUtils.lerp(-3.5, -5.0, u),
          THREE.MathUtils.lerp(1.5, -1.2, u),
          THREE.MathUtils.lerp(-28.0, -19.5, u)
        );
        underVis = 1.0;
        causticBoost = 1.25;
        whaleScale = aspect < 1 ? 19.5 : 22.0;
        if (!this.fishHintShown && t > 13.6) {
          this.fishHintShown = true;
          this.ui.showActHint('轻划海水 · 银鱼会向你游来', 3600);
        }
      } else if (t < 25.0) {
        // ACT 4 (19..25s): Explosive Breach seen from heroic 3/4 FRONT-RIGHT side (shows full head, belly & wings!)
        const u = quintic((t - 19.0) / 6.0);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(8.5, aspect < 1 ? 36.0 : 28.0, u),
          THREE.MathUtils.lerp(-7.2, 6.2, u),
          THREE.MathUtils.lerp(2.5, aspect < 1 ? 12.0 : 4.0, u)
        );
        this.camLookTarget.set(
          THREE.MathUtils.lerp(-5.0, 0.5, u),
          THREE.MathUtils.lerp(-1.2, 8.2, u),
          THREE.MathUtils.lerp(-19.5, -21.5, u)
        );
        underVis = 1.0 - quintic((t - 19.5) / 2.2);
        causticBoost = underVis * 0.9;
        dropletWetness = Math.sin(THREE.MathUtils.clamp((t - 19.4) / 5.2, 0, 1) * Math.PI) * 0.82;
        mirrorBoost = 0.36;
        whaleScale = aspect < 1 ? 20.0 : 24.0;
      } else if (t < 33.0) {
        // ACT 5 (25..33s): Majestic 150° Ascending Spiral Orbit — generous safe radius prevents clipping!
        const u = quintic((t - 25.0) / 8.0);
        LEAP_PATH.getPoint(whaleProg, this.tmpVec);
        const baseR = aspect < 1 ? 64.0 : 46.0;
        const angle = THREE.MathUtils.lerp(Math.PI * 0.72, -Math.PI * 0.12, u);
        const elevY = THREE.MathUtils.lerp(9.2, 18.8, u);
        this.camPosTarget.set(
          this.tmpVec.x + Math.cos(angle) * baseR,
          Math.max(3.0, elevY),
          this.tmpVec.z + Math.sin(angle) * baseR
        );
        this.camLookTarget.copy(this.tmpVec);
        this.camLookTarget.y -= 1.0;
        mirrorBoost = 0.36;
        whaleScale = aspect < 1 ? 17.5 : 22.5;
        rayVis = quintic((t - 25.5) / 3.8);
        butterflyVis = quintic((t - 25.8) / 3.5);
        petalVis = quintic((t - 26.2) / 3.5);
        bokehVis = Math.sin(u * Math.PI) * 0.85;
        lensFlare = Math.sin(THREE.MathUtils.clamp((t - 27.5) / 3.0, 0, 1) * Math.PI) * 0.75;
      } else {
        // ACT 6 (33..38s): Serene spiral descent onto golden mirror sea!
        const u = quintic((t - 33.0) / (TOTAL_DURATION - 33.0));
        this.camPosTarget.set(
          THREE.MathUtils.lerp(this.camPosTarget.x, 0, u * 0.25),
          THREE.MathUtils.lerp(18.0, 2.8, u),
          THREE.MathUtils.lerp(this.camPosTarget.z, aspect < 1 ? 26.0 : 21.0, u)
        );
        this.camLookTarget.set(0, THREE.MathUtils.lerp(13.0, aspect < 1 ? 9.8 : 8.0, u), -34);
        mirrorBoost = 0.35;
        rayVis = 0.88;
        butterflyVis = 0.92;
        petalVis = 0.78;
        lanternWaterVis = 1.0;
      }

      // Breach trigger at t = 19.2s
      if (!this.breachDone && t >= 19.2) {
        this.breachDone = true;
        this.water.addRipple(-1.4, -18.5, this.elapsed, 1.5, 0.72);
        this.water.addRipple(-1.4, -18.5, this.elapsed + 0.14, 1.1, 0.22);
        this.water.setWakeA(-1.4, -18.5, this.elapsed, 1.25);
      }
      if (t >= 19.2) {
        burstAge = (t - 19.2) * (1.0 - slowMo * 0.52);
      }

      // Epic dual-tail comet glides across Starlit Night sky above breaching whale
      if (t >= 17.5 && t <= 26.5) {
        cometProg = THREE.MathUtils.clamp((t - 17.5) / 9.0, 0, 1);
        cometOp = Math.sin(cometProg * Math.PI) * 1.1;
      }

      if (t >= TOTAL_DURATION) {
        this.act = 'poem';
        this.poemShown = true;
        this.setMoodPreset('dawn');
        this.ui.showHeroMark();
      }
    } else if (this.act === 'poem') {
      // Generous wide look-around (±32° horizontal / ±12° vertical) + full interactive playground!
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, this.moodTarget, 1.6, dt);
      this.swimPhase += dt * 0.65;

      const lookTiltY = this.ui.letterOpen ? 9.0 : 0;
      const orbitX = this.parallaxCurr.x * 11.5;
      const orbitY = this.parallaxCurr.y * -3.2;
      this.camPosTarget.set(orbitX * 0.72, 2.8 + orbitY * 0.25, aspect < 1 ? 26.0 : 21.0);
      this.camLookTarget.set(orbitX * 1.15, (aspect < 1 ? 9.8 : 8.0) + lookTiltY + orbitY, -34);

      // Guardian whale cruises serenely in upper-right sky (keeps central 2027 typography 100% clear!)
      whaleProg = 0.94 + Math.sin(this.elapsed * 0.08) * 0.04;
      whaleOpacity = 0.94;
      whaleScale = aspect < 1 ? 13.8 : 17.0;
      whaleRoll = Math.sin(this.elapsed * 0.25) * 0.12;

      const sw = THREE.MathUtils.clamp(1.0 - this.moodCurr, 0, 1);
      const nw = THREE.MathUtils.clamp(1.0 - Math.abs(this.moodCurr - 1.0), 0, 1);
      const dw = THREE.MathUtils.clamp(this.moodCurr - 1.0, 0, 1);
      mirrorBoost = 0.34;
      underVis = nw * 0.58;
      causticBoost = nw * 0.45;
      rayVis = dw * 0.90 + sw * 0.22;
      butterflyVis = dw * 0.95;
      petalVis = dw * 0.78 + sw * 0.32;
      lanternWaterVis = 1.0;
      bokehVis = 0.35;
      flowOp = 0.14;
      flowSpeed = 0.32;
      if (nw > 0.3) {
        cometProg = (this.elapsed * 0.045) % 1;
        cometOp = Math.sin(cometProg * Math.PI) * nw * 0.85;
      }
    } else if (this.act === 'replaying') {
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, 0.0, 2.0, dt);
      this.camPosTarget.set(0, 19.5, 28.0);
      this.camLookTarget.set(0, 9.2, -52.0);
    }

    // Frame-rate independent smooth damping
    const dampK = this.act === 'journey' ? 3.4 : 2.6;
    this.camPosCurr.x = THREE.MathUtils.damp(this.camPosCurr.x, this.camPosTarget.x, dampK, dt);
    this.camPosCurr.y = THREE.MathUtils.damp(this.camPosCurr.y, this.camPosTarget.y, dampK, dt);
    this.camPosCurr.z = THREE.MathUtils.damp(this.camPosCurr.z, this.camPosTarget.z, dampK, dt);
    this.camLookCurr.x = THREE.MathUtils.damp(this.camLookCurr.x, this.camLookTarget.x, dampK, dt);
    this.camLookCurr.y = THREE.MathUtils.damp(this.camLookCurr.y, this.camLookTarget.y, dampK, dt);
    this.camLookCurr.z = THREE.MathUtils.damp(this.camLookCurr.z, this.camLookTarget.z, dampK, dt);
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    // Compute smooth submerged factor [0..1] (fix inverted Three.js smoothstep!)
    const submerged = 1.0 - THREE.MathUtils.smoothstep(this.camera.position.y, -0.85, 0.25);
    // CRITICAL: Hide above-water horizon buildings/train/islands when submerged so zero bleed-through!
    this.fx.overGroup.visible = this.camera.position.y > -0.2;

    // Sample whale transform along diagonal leaping curve
    LEAP_PATH.getPoint(THREE.MathUtils.clamp(whaleProg, 0.001, 0.999), this.whalePos);
    LEAP_PATH.getPoint(THREE.MathUtils.clamp(whaleProg + 0.015, 0.001, 1.0), this.whalePosNext);
    this.whaleFwd.subVectors(this.whalePosNext, this.whalePos).normalize();
    if (this.act === 'poem' && aspect < 1) {
      // Gently pull guardian whale inward on narrow 9:16 screens so full silhouette stays framed!
      this.whalePos.x = THREE.MathUtils.lerp(this.whalePos.x, 6.2, 0.78);
      this.whalePos.y = Math.max(this.whalePos.y, 6.4);
      this.whalePos.z = -52.0;
    }

    const sunsetW = THREE.MathUtils.clamp(1.0 - this.moodCurr, 0, 1);
    const nightW = THREE.MathUtils.clamp(1.0 - Math.abs(this.moodCurr - 1.0), 0, 1);
    const dawnW = THREE.MathUtils.clamp(this.moodCurr - 1.0, 0, 1);

    // Update all GPU systems
    this.sky.update(this.renderer, this.camera, this.elapsed, this.moodCurr, bands.bass, bands.highPulse);
    this.water.update(this.elapsed, this.moodCurr, mirrorBoost, causticBoost, this.camera);
    this.whale.setTransform(
      this.whalePos,
      this.whaleFwd,
      whaleRoll,
      whaleScale,
      whaleOpacity,
      this.elapsed,
      this.swimPhase,
      this.moodCurr,
      slowMo,
      this.camera,
      burstAge
    );
    this.underwater.setFishAttract(this.fishAttractTarget, this.fishAttractStrength);
    this.underwater.update(this.elapsed, this.moodCurr, underVis, submerged);
    this.fx.update(
      this.elapsed,
      this.moodCurr,
      sunsetW,
      nightW,
      dawnW,
      cometProg,
      cometOp,
      rayVis,
      butterflyVis,
      petalVis,
      cloudMistVis,
      bokehVis,
      lanternWaterVis,
      flowOp,
      flowSpeed,
      lensFlare,
      this.sky.getSunDirection(),
      aspect
    );

    this.post.applyMood(
      this.elapsed,
      sunsetW,
      nightW,
      dawnW,
      submerged,
      dropletWetness,
      letterbox,
      slowMo * 0.12
    );
    this.post.render();
  };
}

try {
  const testCanvas = document.createElement('canvas');
  if (!(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'))) throw new Error('No WebGL');
  new StarlightMirrorV3();
} catch {
  new LetterOverlay(isMobile, () => {}, () => {}).showFallback();
}
