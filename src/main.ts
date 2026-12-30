import * as THREE from 'three';
import './style.css';
import rawCueMap from './audio/cueMap.json';
import { AudioDirector } from './audio/AudioDirector';
import { SkySystem } from './scene/SkySystem';
import { CrystalMirrorWater } from './scene/CrystalMirrorWater';
import { SculptedWhale } from './scene/SculptedWhale';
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

// C2 Quintic Smoothstep (zero acceleration jerk -> zero motion sickness!)
function quintic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

// 3/4 diagonal leaping curve (guarantees majestic silhouette in BOTH 9:16 mobile & 16:9 desktop!)
const LEAP_PATH = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-12.0, -7.8, -14.0),  // deep underwater approach (Shot 2 overhead view!)
  new THREE.Vector3(-5.8, -4.6, -16.5),   // gliding beneath silver fish vortex
  new THREE.Vector3(-1.4, -0.4, -18.5),   // dramatic breach point (Shot 3 low angle!)
  new THREE.Vector3(1.2, 8.8, -21.0),     // soaring climb piercing air & droplets
  new THREE.Vector3(3.6, 13.8, -23.5),    // radiant apex (Shot 4 110° orbit centerpiece!)
  new THREE.Vector3(7.4, 15.2, -27.5),    // sweeping sunlit glide through God Rays
  new THREE.Vector3(11.8, 12.6, -34.0),   // graceful wide turn toward dawn horizon
  new THREE.Vector3(16.0, 9.6, -42.0),    // recedes serenely into distant cruising sky
]);

class StarlightMirrorV2 {
  private readonly canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly post: PostPipeline;
  private readonly sky: SkySystem;
  private readonly water: CrystalMirrorWater;
  private readonly whale: SculptedWhale;
  private readonly fx: CinematicElements;
  private readonly audio: AudioDirector;
  private readonly ui: LetterOverlay;
  private readonly exporter = new WallpaperExporter();

  // State
  private act: SceneAct = 'opening';
  private elapsed = 0;
  private lastFrameMs = performance.now();
  private holdProgress = 0;
  private isHolding = false;
  private autoStopping = false;
  private journeyClock = 0;
  private journeyStartMs = 0;
  private swimPhase = 0;
  private moodCurr = 0.0; // 0=sunset, 1=night, 2=dawn
  private moodTarget = 2.0;
  private breachDone = false;
  private breathSoundDone = false;
  private poemShown = false;

  // Controls & Zero-GC scratch pool
  private isPointerDown = false;
  private readonly pointerDownPos = new THREE.Vector2();
  private readonly parallaxTarget = new THREE.Vector2();
  private readonly parallaxCurr = new THREE.Vector2();
  private readonly camPosCurr = new THREE.Vector3(0, 1.8, 22);
  private readonly camPosTarget = new THREE.Vector3(0, 1.8, 22);
  private readonly camLookCurr = new THREE.Vector3(0, 5.2, -32);
  private readonly camLookTarget = new THREE.Vector3(0, 5.2, -32);
  private readonly whalePos = new THREE.Vector3();
  private readonly whalePosNext = new THREE.Vector3();
  private readonly whaleFwd = new THREE.Vector3(0, 0.2, -1);
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();
  private readonly tmpNdc = new THREE.Vector2();
  private readonly raycaster = new THREE.Raycaster();
  private readonly waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly skyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 32);
  private lastSize = { w: window.innerWidth, h: window.innerHeight };
  private gyroEnabled = false;
  private gyroBaseBeta: number | null = null;
  private rafId = 0;

  // UI buttons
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

    // CRITICAL FIX: SRGBColorSpace restores true luminous Shinkai brightness (fixes v1 dark/grey bug!)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const dpr = this.computeSafeDpr(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(this.computeFov(aspect), aspect, 0.5, 420);
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    this.sky = new SkySystem(this.renderer);
    this.scene.add(this.sky.skyGroup);

    this.water = new CrystalMirrorWater(this.sky.envRenderTarget.texture, this.sky.getSunDirection());
    this.scene.add(this.water.floorMesh);
    this.scene.add(this.water.surfaceMesh);

    this.whale = new SculptedWhale(this.sky.envRenderTarget.texture, this.sky.getSunDirection());
    this.scene.add(this.whale.underMesh);
    this.scene.add(this.whale.reflMesh);
    this.scene.add(this.whale.aboveMesh);
    this.scene.add(this.whale.splashPoints);

    this.fx = new CinematicElements(isMobile);
    this.scene.add(this.fx.underGroup);
    this.scene.add(this.fx.overGroup);

    this.post = new PostPipeline(this.renderer, this.scene, this.camera, isMobile);
    this.audio = new AudioDirector(cueMap);
    this.ui = new LetterOverlay(isMobile, () => {}, () => {});

    this.bindEvents();
    this.initAssets();
    this.animate();
  }

  private computeSafeDpr(w: number, h: number): number {
    // Dynamic pixel-fill cap prevents DPR-3 phones from throttling!
    const pixelBudget = isMobile ? 1.35e6 : 2.1e6;
    const maxCap = isMobile ? 1.5 : 1.75;
    const raw = window.devicePixelRatio || 1;
    const budgetDpr = Math.sqrt(pixelBudget / Math.max(1, w * h));
    return Math.max(1, Math.min(raw, maxCap, budgetDpr));
  }

  private computeFov(aspect: number): number {
    // Continuously interpolated FOV capped strictly to avoid fisheye & keep whale monumental
    const t = THREE.MathUtils.clamp((aspect - 0.52) / 1.15, 0, 1);
    return THREE.MathUtils.lerp(59, 46, t);
  }

  private async initAssets(): Promise<void> {
    // Unblock first frame! Audio downloads silently in background while user admires sunset mirror
    this.audio.preloadIntro().catch(() => {});
    await this.whale.load().catch(() => {});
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
      } else if (this.act === 'poem' && e.clientY > window.innerHeight * 0.55) {
        this.spawnRippleAt(e.clientX, e.clientY, 0.95, 0.25 + Math.random() * 0.45);
        this.audio.playRippleNote(e.clientX / window.innerWidth, false);
      } else if (this.act === 'journey') {
        this.spawnRippleAt(e.clientX, e.clientY, 0.45, 0.5);
        this.audio.playRippleNote(e.clientX / window.innerWidth, true);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      this.parallaxTarget.set(nx, ny);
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

    this.btnSound.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = this.audio.toggleMute();
      this.iconSoundOn.toggleAttribute('hidden', muted);
      this.iconSoundOff.toggleAttribute('hidden', !muted);
    });
    this.btnReplay.addEventListener('click', (e) => { e.stopPropagation(); this.triggerReplay(); });
    this.btnWallpaper.addEventListener('click', (e) => { e.stopPropagation(); this.exportWallpaper(); });

    // Mood switcher pills (Sunset / Starlit Night / Radiant Dawn)
    this.moodButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = btn.dataset.mood as MoodPreset;
        this.setMoodPreset(m);
      });
    });

    if (isMobile && typeof DeviceOrientationEvent !== 'undefined') {
      this.btnGyro.hidden = false;
      this.btnGyro.addEventListener('click', (e) => { e.stopPropagation(); this.toggleGyro(); });
    }

    // Debug/QA jump hook for automated visual capture (no impact on real visitors)
    (window as unknown as { __starlight?: unknown }).__starlight = {
      jumpTo: (sec: number) => {
        this.ui.hideOpening();
        this.act = sec >= 36 ? 'poem' : 'journey';
        this.journeyClock = sec;
        this.journeyStartMs = performance.now() - sec * 1000;
        this.breachDone = sec >= 15.0;
        if (this.breachDone && sec < 24) {
          this.water.setWakeA(-1.4, -18.5, this.elapsed - 0.5, 1.0);
        }
        if (sec >= 36 && !this.poemShown) {
          this.poemShown = true;
          this.ui.showHeroMark();
        }
      },
      setMood: (m: MoodPreset) => this.setMoodPreset(m, true),
    };
  }

  private setMoodPreset(m: MoodPreset, instant = false): void {
    this.moodTarget = m === 'sunset' ? 0.0 : m === 'night' ? 1.0 : 2.0;
    if (instant) this.moodCurr = this.moodTarget;
    this.moodButtons.forEach((b) => b.classList.toggle('is-active', b.dataset.mood === m));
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
    this.water.clearWakes();
    this.setMoodPreset('dawn');
    this.audio.fadeOutForReplay(() => {
      this.act = 'journey';
      this.journeyClock = 0;
      this.journeyStartMs = performance.now();
      this.breachDone = false;
      this.breathSoundDone = false;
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
    this.post.setSize(w, h);
  };

  private readonly animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;
    this.elapsed += dt;

    const aspect = this.camera.aspect;
    const bands = this.audio.getBands(dt);
    this.audio.checkAndScheduleLoop();

    // Smooth parallax (attenuated during 110° orbit to prevent motion sickness)
    const paraGain = this.act === 'journey' ? 0.22 : 1.0;
    this.parallaxCurr.x = THREE.MathUtils.damp(this.parallaxCurr.x, this.parallaxTarget.x * paraGain, 3.0, dt);
    this.parallaxCurr.y = THREE.MathUtils.damp(this.parallaxCurr.y, this.parallaxTarget.y * paraGain, 3.0, dt);

    // Visual parameters updated each frame (Zero-GC locals)
    let mirrorBoost = 0.24;
    let causticBoost = 0.0;
    let underVis = 0.0;
    let cometProg = 0.0;
    let cometOp = 0.0;
    let rayVis = 0.0;
    let butterflyVis = 0.0;
    let flowOp = 0.0;
    let flowSpeed = 1.0;
    let lensFlare = 0.0;
    let slowMo = 0.0;
    let burstAge = -1.0;
    let whaleProg = 0.0;
    let whaleOpacity = 0.0;
    let whaleScale = aspect < 1 ? 21.5 : 28.5; // Monumental sculpted humpback framed cleanly on both screens!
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

      // Magical Sunset opening glide over mirror water (sea train + warm shore lamps + sun glitter!)
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, 0.0, 2.5, dt);
      flowOp = (1.0 - this.holdProgress * 0.72) * 0.85;
      flowSpeed = 1.0 - this.holdProgress * 0.82;
      mirrorBoost = 0.34;
      const glideZ = 22.0 + Math.sin(this.elapsed * 0.16) * 2.5;
      this.camPosTarget.set(this.parallaxCurr.x * 1.6, 1.85, glideZ);
      this.camLookTarget.set(this.parallaxCurr.x * 0.8, 5.8 + this.parallaxCurr.y * -0.4, -36);

      // Subtle distant whale shadow lurking beneath sunset mirror
      whaleProg = 0.06;
      whaleOpacity = 0.35;
      if (this.holdProgress >= 1.0) {
        this.autoStopping = false;
        this.isHolding = false;
        this.triggerJourney();
      }
    } else if (this.act === 'journey') {
      const aTime = this.audio.getSongTime();
      const rawT = aTime > 0.05 ? aTime : (now - this.journeyStartMs) / 1000;
      // Normalize against a ~36s majestic 5-shot theatrical sequence (synced to Starlit Romance cues!)
      this.journeyClock = Math.max(this.journeyClock, rawT);
      const t = this.journeyClock;
      const totalDur = 36.0;

      // Bullet-time 2.2s gentle 0.45x slow-mo right at breach apex (t ~ 16.0..18.2s)
      if (t > 15.6 && t < 18.2) {
        slowMo = Math.sin(((t - 15.6) / 2.6) * Math.PI) * 0.92;
        if (!this.breathSoundDone && t > 16.0) {
          this.breathSoundDone = true;
          this.audio.playBreathHarmonic();
        }
      }
      this.swimPhase += dt * (1.0 - slowMo * 0.55);

      // Mood curve: Sunset (0..8s) -> Violet Bridge -> Starlit Night (10..22s) -> Ice-Cyan Bridge -> Radiant Dawn (26..36s)
      if (t < 11.5) this.moodTarget = quintic(t / 11.5);
      else if (t < 20.0) this.moodTarget = 1.0;
      else this.moodTarget = 1.0 + quintic((t - 20.0) / 10.5);
      this.moodCurr = this.moodTarget;

      // Whale leap choreography along diagonal 3/4 path
      whaleProg = quintic(THREE.MathUtils.clamp((t - 2.0) / 31.0, 0, 1)) * 0.88 + 0.04;
      whaleOpacity = THREE.MathUtils.smoothstep(t, 1.5, 4.5);
      whaleRoll = Math.sin(whaleProg * Math.PI) * 0.24;

      // Camera Choreography (5 C2 Quintic Shots, zero motion sickness!)
      if (t < 8.5) {
        // Shot 1 -> Shot 2: rise gently from sunset skim to overhead 35° view into crystal underwater!
        const u = quintic(t / 8.5);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(0, -10.5, u),
          THREE.MathUtils.lerp(1.85, 11.5, u),
          THREE.MathUtils.lerp(22.0, 8.5, u)
        );
        this.camLookTarget.set(
          THREE.MathUtils.lerp(0, -6.2, u),
          THREE.MathUtils.lerp(5.8, -3.2, u),
          THREE.MathUtils.lerp(-36.0, -16.5, u)
        );
        mirrorBoost = THREE.MathUtils.lerp(0.32, 0.0, u); // becomes 92% crystal transparent!
        underVis = quintic((t - 2.2) / 3.8);
        causticBoost = underVis * 1.1;
        flowOp = (1.0 - u) * 0.35;
      } else if (t < 15.6) {
        // Shot 2 -> Shot 3: sweep low to dramatic upward breach angle with breathing room above snout!
        const u = quintic((t - 8.5) / 7.1);
        this.camPosTarget.set(
          THREE.MathUtils.lerp(-10.5, -16.5, u),
          THREE.MathUtils.lerp(11.5, 2.8, u),
          THREE.MathUtils.lerp(8.5, aspect < 1 ? 29.0 : 21.5, u)
        );
        this.camLookTarget.set(
          THREE.MathUtils.lerp(-6.2, 0.5, u),
          THREE.MathUtils.lerp(-3.2, 10.2, u),
          THREE.MathUtils.lerp(-16.5, -21.0, u)
        );
        mirrorBoost = THREE.MathUtils.lerp(0.0, 0.38, u);
        underVis = 1.0 - quintic((t - 10.5) / 3.5);
        causticBoost = underVis * 0.85;
      } else if (t < 29.0) {
        // Shot 4: Majestic 110° Slow Ascending Orbit around the soaring sculpted whale into Radiant Dawn!
        const u = quintic((t - 15.6) / 13.4);
        LEAP_PATH.getPoint(whaleProg, this.tmpVec);
        // Portrait 9:16 gets generous safe radius so full wingspan + head NEVER clip off edges!
        const baseR = aspect < 1 ? 56.0 : 34.0;
        const angle = THREE.MathUtils.lerp(Math.PI * 0.62, -Math.PI * 0.02, u);
        const elevY = THREE.MathUtils.lerp(4.6, 17.5, u);
        this.camPosTarget.set(
          this.tmpVec.x + Math.cos(angle) * baseR,
          Math.max(2.2, elevY),
          this.tmpVec.z + Math.sin(angle) * baseR
        );
        this.camLookTarget.copy(this.tmpVec);
        this.camLookTarget.y -= 1.2;
        mirrorBoost = 0.36;
        rayVis = quintic((t - 20.5) / 5.5);
        butterflyVis = quintic((t - 22.0) / 5.0);
        lensFlare = Math.sin(THREE.MathUtils.clamp((t - 22.8) / 3.2, 0, 1) * Math.PI) * 0.95;
      } else {
        // Shot 5: Descend serenely through morning breeze to golden mirror eye-level
        const u = quintic((t - 29.0) / (totalDur - 29.0));
        this.camPosTarget.set(
          THREE.MathUtils.lerp(this.camPosTarget.x, 0, u * 0.25),
          THREE.MathUtils.lerp(16.5, 2.8, u),
          THREE.MathUtils.lerp(this.camPosTarget.z, aspect < 1 ? 26.0 : 21.0, u)
        );
        this.camLookTarget.set(0, THREE.MathUtils.lerp(12.0, aspect < 1 ? 9.5 : 7.8, u), -34);
        mirrorBoost = 0.34;
        rayVis = 0.85;
        butterflyVis = 0.9;
      }

      // Breach trigger at t = 14.5s
      if (!this.breachDone && t >= 14.2) {
        this.breachDone = true;
        this.water.addRipple(-1.4, -18.5, this.elapsed, 1.5, 0.72);
        this.water.addRipple(-1.4, -18.5, this.elapsed + 0.14, 1.1, 0.22);
        this.water.setWakeA(-1.4, -18.5, this.elapsed, 1.2);
      }
      if (t >= 14.2) {
        burstAge = (t - 14.2) * (1.0 - slowMo * 0.55);
      }

      // Epic dual-tail comet glides across starry night sky above the breaching whale
      if (t >= 11.2 && t <= 22.5) {
        cometProg = THREE.MathUtils.clamp((t - 11.2) / 11.3, 0, 1);
        cometOp = Math.sin(cometProg * Math.PI) * 1.1;
      }

      if (t >= totalDur) {
        this.act = 'poem';
        this.poemShown = true;
        this.setMoodPreset('dawn');
        this.ui.showHeroMark();
      }
    } else if (this.act === 'poem') {
      // Free panoramic look around (±18° horizontal / ±8° vertical) + interactive mood switching!
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, this.moodTarget, 1.6, dt);
      this.swimPhase += dt * 0.65;

      const lookTiltY = this.ui.letterOpen ? 9.0 : 0;
      const orbitX = this.parallaxCurr.x * 7.5;
      const orbitY = this.parallaxCurr.y * -2.2;
      this.camPosTarget.set(orbitX * 0.65, 2.8 + orbitY * 0.2, aspect < 1 ? 26.0 : 21.0);
      this.camLookTarget.set(orbitX, (aspect < 1 ? 9.6 : 7.8) + lookTiltY + orbitY, -34);

      // Gentle cruising whale soaring gracefully in the upper-right sky (leaves 2027 typography crystal clear!)
      const cruiseT = 0.84 + Math.sin(this.elapsed * 0.08) * 0.09;
      whaleProg = cruiseT;
      whaleOpacity = 0.92;
      whaleScale = aspect < 1 ? 18.0 : 21.5;
      whaleRoll = Math.sin(this.elapsed * 0.25) * 0.14;

      // Living ecosystem matches chosen mood preset!
      const sw = THREE.MathUtils.clamp(1.0 - this.moodCurr, 0, 1);
      const nw = THREE.MathUtils.clamp(1.0 - Math.abs(this.moodCurr - 1.0), 0, 1);
      const dw = THREE.MathUtils.clamp(this.moodCurr - 1.0, 0, 1);
      mirrorBoost = 0.34;
      underVis = nw * 0.68;
      causticBoost = nw * 0.6;
      rayVis = dw * 0.92 + sw * 0.25;
      butterflyVis = dw * 0.95;
      flowOp = 0.14; // delicate prevailing breeze wisps
      flowSpeed = 0.32;
      if (nw > 0.3) {
        cometProg = (this.elapsed * 0.045) % 1;
        cometOp = Math.sin(cometProg * Math.PI) * nw * 0.85;
      }
    } else if (this.act === 'replaying') {
      this.moodCurr = THREE.MathUtils.damp(this.moodCurr, 0.0, 2.0, dt);
      this.camPosTarget.set(0, 2.0, 22.0);
      this.camLookTarget.set(0, 5.5, -34);
    }

    // Smooth camera damping (frame-rate independent 120Hz safe)
    const dampK = this.act === 'journey' ? 3.2 : 2.6;
    this.camPosCurr.x = THREE.MathUtils.damp(this.camPosCurr.x, this.camPosTarget.x, dampK, dt);
    this.camPosCurr.y = THREE.MathUtils.damp(this.camPosCurr.y, this.camPosTarget.y, dampK, dt);
    this.camPosCurr.z = THREE.MathUtils.damp(this.camPosCurr.z, this.camPosTarget.z, dampK, dt);
    this.camLookCurr.x = THREE.MathUtils.damp(this.camLookCurr.x, this.camLookTarget.x, dampK, dt);
    this.camLookCurr.y = THREE.MathUtils.damp(this.camLookCurr.y, this.camLookTarget.y, dampK, dt);
    this.camLookCurr.z = THREE.MathUtils.damp(this.camLookCurr.z, this.camLookTarget.z, dampK, dt);
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    // Sample whale position & tangent (Zero-GC!)
    LEAP_PATH.getPoint(THREE.MathUtils.clamp(whaleProg, 0.001, 0.999), this.whalePos);
    LEAP_PATH.getPoint(THREE.MathUtils.clamp(whaleProg + 0.015, 0.001, 1.0), this.whalePosNext);
    this.whaleFwd.subVectors(this.whalePosNext, this.whalePos).normalize();

    const sunsetW = THREE.MathUtils.clamp(1.0 - this.moodCurr, 0, 1);
    const nightW = THREE.MathUtils.clamp(1.0 - Math.abs(this.moodCurr - 1.0), 0, 1);
    const dawnW = THREE.MathUtils.clamp(this.moodCurr - 1.0, 0, 1);

    // Update all GPU systems
    this.sky.update(this.renderer, this.elapsed, this.moodCurr, bands.bass, bands.highPulse);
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
    this.fx.update(
      this.elapsed,
      this.moodCurr,
      sunsetW,
      nightW,
      dawnW,
      underVis,
      cometProg,
      cometOp,
      rayVis,
      butterflyVis,
      flowOp,
      flowSpeed,
      lensFlare,
      this.sky.getSunDirection(),
      aspect
    );

    this.post.applyMood(sunsetW, nightW, dawnW, slowMo * 0.14);
    this.post.render();
  };
}

try {
  const testCanvas = document.createElement('canvas');
  if (!(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'))) throw new Error('No WebGL');
  new StarlightMirrorV2();
} catch {
  new LetterOverlay(isMobile, () => {}, () => {}).showFallback();
}
