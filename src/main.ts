import * as THREE from 'three';
import './style.css';
import rawCueMap from './audio/cueMap.json';
import { AudioDirector } from './audio/AudioDirector';
import { SkyDome } from './scene/SkyDome';
import { SkyMirrorWater } from './scene/SkyMirrorWater';
import { FlowTorrent } from './scene/FlowTorrent';
import { StarWhale } from './scene/StarWhale';
import { CometAndCascade } from './scene/CometAndCascade';
import { PostPipeline } from './scene/PostPipeline';
import { LetterOverlay } from './ui/LetterOverlay';
import { WallpaperExporter } from './ui/WallpaperExporter';
import type { CueMap, SceneAct } from './types';

const cueMap = rawCueMap as CueMap;
const isMobile =
  /iPhone|iPad|iPod|Android|Mobile|MicroMessenger/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 0 &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches);
const HOLD_DURATION = 0.62; // seconds to gracefully brake the rushing tide

class StarlightMirrorApp {
  private readonly canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly post: PostPipeline;
  private readonly sky: SkyDome;
  private readonly water: SkyMirrorWater;
  private readonly torrent: FlowTorrent;
  private readonly whale: StarWhale;
  private readonly comet: CometAndCascade;
  private readonly audio: AudioDirector;
  private readonly ui: LetterOverlay;
  private readonly exporter = new WallpaperExporter();

  // State machine
  private act: SceneAct = 'opening';
  private elapsed = 0;
  private lastFrameMs = performance.now();
  private flowPhase = 0;
  private holdProgress = 0;
  private isHolding = false;
  private autoStopping = false;
  private swimPhase = 0;
  private showStartFallback = 0;
  private breachTriggered = false;
  private breathSoundTriggered = false;
  private reentryTriggered = false;
  private poemShown = false;

  // Pointer & parallax
  private pointerDownPos = new THREE.Vector2();
  private pointerCurrNdc = new THREE.Vector2();
  private isPointerDown = false;
  private parallaxTarget = new THREE.Vector2();
  private parallaxCurr = new THREE.Vector2();
  private gyroEnabled = false;
  private gyroBaseBeta: number | null = null;
  private camLookTarget = new THREE.Vector3(0, 6.5, -24);
  private camLookCurr = new THREE.Vector3(0, 6.5, -24);
  private camPosTarget = new THREE.Vector3(0, 3.2, 16);
  private camPosCurr = new THREE.Vector3(0, 3.2, 16);
  private raycaster = new THREE.Raycaster();
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private skyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 28);
  private tmpVec = new THREE.Vector3();
  private tmpEventPos = new THREE.Vector3(2, 14, -24);
  private rafId = 0;
  private lastSize = { w: window.innerWidth, h: window.innerHeight };

  // Buttons
  private readonly btnSound = document.getElementById('btn-sound')!;
  private readonly iconSoundOn = document.getElementById('icon-sound-on')!;
  private readonly iconSoundOff = document.getElementById('icon-sound-off')!;
  private readonly btnReplay = document.getElementById('btn-replay')!;
  private readonly btnWallpaper = document.getElementById('btn-wallpaper')!;
  private readonly btnGyro = document.getElementById('btn-gyro')!;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false, // PostPipeline handles tone & bloom smoothly without MSAA crashes
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: false,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // Handled by ACES in PostPipeline

    this.camera = new THREE.PerspectiveCamera(
      this.computeVerticalFov(window.innerWidth / window.innerHeight),
      window.innerWidth / window.innerHeight,
      0.5,
      450
    );
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    this.sky = new SkyDome();
    this.scene.add(this.sky.group);

    this.water = new SkyMirrorWater(window.innerWidth * dpr, window.innerHeight * dpr, isMobile);
    this.scene.add(this.water.mesh);

    this.torrent = new FlowTorrent(isMobile ? 96 : 140);
    this.scene.add(this.torrent.group);

    this.whale = new StarWhale(isMobile);
    this.scene.add(this.whale.group);
    this.scene.add(this.whale.getSplashGroup());

    this.comet = new CometAndCascade(isMobile);
    this.scene.add(this.comet.group);

    this.post = new PostPipeline(this.renderer, this.scene, this.camera, isMobile);
    this.audio = new AudioDirector(cueMap);

    this.ui = new LetterOverlay(
      isMobile,
      () => {
        // On opening the letter, tilt camera gently upward toward deep serene indigo zenith
      },
      () => {
        // Return smoothly to horizon mirror composition
      }
    );

    this.bindEvents();
    this.initAssets();
    this.animate();
  }

  private computeVerticalFov(aspect: number): number {
    // Portrait-first horizontal FOV lock so the breaching whale & comet never clip on phones!
    if (aspect < 1.0) {
      const targetFovH = THREE.MathUtils.degToRad(58);
      const fovV = 2 * Math.atan(Math.tan(targetFovH / 2) / Math.max(0.42, aspect));
      return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(fovV), 48, 74);
    }
    // Wide cinematic desktop view
    return aspect > 1.85 ? 44 : 48;
  }

  private async initAssets(): Promise<void> {
    // Boot assets in parallel while showing zero-ms horizon awakening line
    await Promise.all([
      this.whale.load().catch(() => {}),
      this.audio.preloadIntro(),
    ]);
    // Gentle beat so user perceives the horizon coming into focus
    requestAnimationFrame(() => {
      this.ui.dismissBootVeil();
    });
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', () => {
      this.audio.onVisibilityChange(document.hidden);
      if (!document.hidden) {
        this.lastFrameMs = performance.now();
      }
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafId);
    });

    // Opening prompt delegates gestures cleanly
    const openingEl = document.getElementById('opening-overlay')!;
    const onPointerDown = (e: PointerEvent) => {
      if (this.ui.letterOpen || this.ui.wallpaperOpen) return;
      // Avoid hijacking iOS WeChat left-edge back swipe
      if (isMobile && e.clientX < 24) return;

      this.audio.unlockFromGesture();
      this.isPointerDown = true;
      this.pointerDownPos.set(e.clientX, e.clientY);
      this.updatePointerNdc(e.clientX, e.clientY);

      if (this.act === 'opening') {
        this.isHolding = true;
        this.audio.startHoldWind();
      } else if (this.act === 'awakening' || this.act === 'leaping') {
        // Restrained micro feedback during main show without ruining sanctity
        this.spawnRippleAtScreen(e.clientX, e.clientY, 0.45, 0.4);
        this.audio.playRippleNote(e.clientX / window.innerWidth, true);
      } else if (this.act === 'poem') {
        // Immediate soft water ripple if tapping lower sky/mirror
        if (e.clientY > window.innerHeight * 0.56) {
          this.spawnRippleAtScreen(e.clientX, e.clientY, 0.92, 0.25 + Math.random() * 0.5);
          this.audio.playRippleNote(e.clientX / window.innerWidth, false);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      this.updatePointerNdc(e.clientX, e.clientY);
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      this.parallaxTarget.set(nx, ny);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      this.updatePointerNdc(e.clientX, e.clientY);

      if (this.act === 'opening') {
        this.isHolding = false;
        // Never punish a quick tap! Always coast smoothly to full brake on any legitimate tap/press.
        this.autoStopping = true;
      } else if (this.act === 'poem' && !this.ui.letterOpen && !this.ui.wallpaperOpen) {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        const dragDist = Math.hypot(dx, dy);
        if (dragDist > 42 && this.pointerDownPos.y < window.innerHeight * 0.72) {
          // User swiped across night sky -> launch delicate shooting star + micro-glow whisper!
          this.launchUserMeteor(this.pointerDownPos.x, this.pointerDownPos.y, e.clientX, e.clientY);
        } else if (dragDist <= 42 && e.clientY <= window.innerHeight * 0.56 && e.clientY > window.innerHeight * 0.14) {
          // Gentle tap in upper sky also conjures a subtle shooting star & shimmer
          this.launchUserMeteor(e.clientX - 48, e.clientY - 26, e.clientX + 68, e.clientY + 34);
        }
      }
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    openingEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    // Prevent rubber-band scrolling on canvas only (keeps letter scrolling & wallpaper long-press intact)
    this.canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

    // Keyboard shortcuts for desktop users
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (this.act === 'opening') {
          e.preventDefault();
          this.audio.unlockFromGesture();
          this.audio.startHoldWind();
          this.autoStopping = true;
        }
      } else if (e.code === 'Escape') {
        if (this.ui.wallpaperOpen) this.ui.closeWallpaper();
        else if (this.ui.letterOpen) this.ui.closeLetter();
      } else if (e.code === 'KeyR' && this.act === 'poem' && !this.ui.letterOpen) {
        this.triggerReplay();
      }
    });

    // Corner minimal controls
    this.btnSound.addEventListener('click', (e) => {
      e.stopPropagation();
      const muted = this.audio.toggleMute();
      this.iconSoundOn.toggleAttribute('hidden', muted);
      this.iconSoundOff.toggleAttribute('hidden', !muted);
    });

    this.btnReplay.addEventListener('click', (e) => {
      e.stopPropagation();
      this.triggerReplay();
    });

    this.btnWallpaper.addEventListener('click', (e) => {
      e.stopPropagation();
      this.exportWallpaper();
    });

    // Show optional gyro toggle only on supported mobile devices (never auto-prompt permission!)
    if (isMobile && typeof DeviceOrientationEvent !== 'undefined') {
      this.btnGyro.hidden = false;
      this.btnGyro.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleGyro();
      });
    }
  }

  private async toggleGyro(): Promise<void> {
    if (this.gyroEnabled) {
      this.gyroEnabled = false;
      this.btnGyro.classList.remove('is-active');
      window.removeEventListener('deviceorientation', this.handleGyro);
      return;
    }
    const devOri = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof devOri.requestPermission === 'function') {
      try {
        const res = await devOri.requestPermission();
        if (res !== 'granted') return;
      } catch {
        return;
      }
    }
    this.gyroBaseBeta = null;
    this.gyroEnabled = true;
    this.btnGyro.classList.add('is-active');
    window.addEventListener('deviceorientation', this.handleGyro);
  }

  private readonly handleGyro = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null) return;
    if (this.gyroBaseBeta === null) this.gyroBaseBeta = e.beta;
    const gx = THREE.MathUtils.clamp((e.gamma || 0) / 26, -1, 1);
    const gy = THREE.MathUtils.clamp((e.beta - this.gyroBaseBeta) / 26, -1, 1);
    this.parallaxTarget.set(gx, gy);
  };

  private updatePointerNdc(clientX: number, clientY: number): void {
    this.pointerCurrNdc.set(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
  }

  private spawnRippleAtScreen(clientX: number, clientY: number, strength = 0.85, hueMix = 0.25): void {
    const ndc = new THREE.Vector2(
      (clientX / window.innerWidth) * 2 - 1,
      -(clientY / window.innerHeight) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.waterPlane, this.tmpVec)) {
      const zClamped = THREE.MathUtils.clamp(this.tmpVec.z, -65, 6);
      const xClamped = THREE.MathUtils.clamp(this.tmpVec.x, -45, 45);
      this.water.addRipple(xClamped, zClamped, this.elapsed, strength, hueMix);
    }
  }

  private launchUserMeteor(x1: number, y1: number, x2: number, y2: number): void {
    const ndc1 = new THREE.Vector2((x1 / window.innerWidth) * 2 - 1, -(y1 / window.innerHeight) * 2 + 1);
    const ndc2 = new THREE.Vector2((x2 / window.innerWidth) * 2 - 1, -(y2 / window.innerHeight) * 2 + 1);
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    this.raycaster.setFromCamera(ndc1, this.camera);
    this.raycaster.ray.intersectPlane(this.skyPlane, p1);
    this.raycaster.setFromCamera(ndc2, this.camera);
    this.raycaster.ray.intersectPlane(this.skyPlane, p2);
    p1.y = Math.max(4.5, p1.y);
    p2.y = Math.max(3.5, p2.y);

    this.comet.spawnUserMeteor(p1, p2, this.elapsed);
    this.audio.playMeteorChime();
    this.ui.spawnWhisperNote((x1 + x2) * 0.5, Math.min(y1, y2) - 10);
  }

  private triggerAct2(): void {
    this.act = 'awakening';
    this.breachTriggered = false;
    this.breathSoundTriggered = false;
    this.reentryTriggered = false;
    this.poemShown = false;
    this.showStartFallback = this.elapsed;

    // Gentle tactile droplet vibration on Android phones
    try { navigator.vibrate?.(12); } catch { /* ignore */ }

    this.ui.hideOpening();
    this.audio.drainHoldWindAndDrop();
    this.water.addRipple(0, -10, this.elapsed, 1.15, 0.25);

    // 0.2s vacuum silence right before the delicate felt piano enters
    setTimeout(() => {
      if (this.act === 'awakening' || this.act === 'leaping') {
        this.audio.startShow();
        this.showStartFallback = this.elapsed;
      }
    }, 180);
  }

  private triggerReplay(): void {
    if (this.act === 'replaying') return;
    this.act = 'replaying';
    this.ui.hideHeroMark();
    this.water.clearWakes();
    this.audio.fadeOutForReplay(() => {
      this.act = 'awakening';
      this.breachTriggered = false;
      this.breathSoundTriggered = false;
      this.reentryTriggered = false;
      this.poemShown = false;
      this.showStartFallback = this.elapsed;
      this.water.addRipple(0, -10, this.elapsed, 1.05, 0.45);
      this.audio.startShow();
    });
  }

  private async exportWallpaper(): Promise<void> {
    const isPortrait = window.innerWidth < window.innerHeight;
    const prevW = this.lastSize.w;
    const prevH = this.lastSize.h;
    const prevDpr = this.renderer.getPixelRatio();

    try {
      const dataUrl = await this.exporter.compose(this.canvas, isPortrait, (w, h) => {
        // Temporarily boost resolution for crisp 2K snapshot inside same synchronous frame
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.fov = this.computeVerticalFov(w / h);
        this.camera.updateProjectionMatrix();
        this.water.setSize(w, h, false);
        this.post.setSize(w, h);
        this.water.renderReflection(this.renderer, this.scene, this.camera);
        this.post.render();
      });
      this.ui.showWallpaper(dataUrl);
    } finally {
      // Restore normal viewport resolution immediately
      this.renderer.setPixelRatio(prevDpr);
      this.renderer.setSize(prevW, prevH, false);
      this.camera.aspect = prevW / prevH;
      this.camera.fov = this.computeVerticalFov(prevW / prevH);
      this.camera.updateProjectionMatrix();
      this.water.setSize(prevW * prevDpr, prevH * prevDpr, isMobile);
      this.post.setSize(prevW, prevH);
    }
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.lastSize = { w, h };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.computeVerticalFov(w / h);
    this.camera.updateProjectionMatrix();
    this.water.setSize(w * dpr, h * dpr, isMobile);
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

    // Smooth parallax (frame-rate independent for 120Hz ProMotion!)
    this.parallaxCurr.x = THREE.MathUtils.damp(this.parallaxCurr.x, this.parallaxTarget.x, 3.2, dt);
    this.parallaxCurr.y = THREE.MathUtils.damp(this.parallaxCurr.y, this.parallaxTarget.y, 3.2, dt);

    // Phase-normalized timeline driven by real CueMap timestamps
    const tSwell = cueMap.swellStart;
    const tBreath = cueMap.breathHold;
    const tBreach = cueMap.breachImpact;
    const tCascade = cueMap.cascadePeak;
    const tPoem = cueMap.poemReveal;

    // Default visuals
    let calm = 0;
    let torrentOpacity = 0;
    let whaleProgress = 0;
    let whaleOpacity = 0;
    let cometProgress = 0;
    let cometOpacity = 0;
    let flareIntensity = 0;
    let cascadeAge = -1;
    let slowFactor = 0;
    let bokehOpacity = 0;
    let bulgeAmount = 0;
    let causticStrength = 0;
    let shadowStrength = 0;
    let shadowX = -1.8;
    let shadowZ = -14.5;
    let dawnBoost = 0.0;
    let eventGlow = 0.0;
    let burstAge = -1;
    let aberration = 0;
    let bloomBoost = 0;

    if (this.act === 'opening') {
      if (this.isHolding || this.autoStopping) {
        const rate = this.autoStopping ? 1.45 : 1.0 / HOLD_DURATION;
        this.holdProgress = Math.min(1, this.holdProgress + dt * rate);
        this.audio.updateHoldWind(this.holdProgress);
      } else {
        this.holdProgress = Math.max(0, this.holdProgress - dt * 1.15);
        this.audio.updateHoldWind(this.holdProgress);
      }
      this.ui.setHoldProgress(this.holdProgress);
      this.flowPhase += dt * (1.0 - this.holdProgress * 0.88);
      calm = this.holdProgress * 0.8;
      torrentOpacity = 1.0 - Math.pow(this.holdProgress, 2.2) * 0.65;

      // Low horizon calm framing (30% horizon line in portrait!)
      this.camPosTarget.set(this.parallaxCurr.x * 0.9, 2.8, aspect < 1 ? 19.5 : 16.5);
      this.camLookTarget.set(this.parallaxCurr.x * 0.6, aspect < 1 ? 8.2 : 6.0, -24);

      if (this.holdProgress >= 1.0) {
        this.autoStopping = false;
        this.isHolding = false;
        this.triggerAct2();
      }
    } else if (this.act === 'awakening' || this.act === 'leaping' || this.act === 'poem') {
      const audioTime = this.audio.getSongTime();
      const songTime = audioTime > 0.01 ? audioTime : this.elapsed - this.showStartFallback;
      calm = 1.0;

      // Fade lingering torrent streaks softly into mirror
      torrentOpacity = Math.max(0, 0.35 * (1 - songTime / 1.4));

      // Compute bullet-time slow-mo window right around comet parallax crossing (0.8s dream breath)
      const crossingStart = tBreach + 1.05;
      const crossingEnd = crossingStart + 1.15;
      if (songTime > crossingStart && songTime < crossingEnd) {
        const u = (songTime - crossingStart) / (crossingEnd - crossingStart);
        slowFactor = Math.sin(u * Math.PI);
        if (!this.breathSoundTriggered && u > 0.15) {
          this.breathSoundTriggered = true;
          this.audio.playBreathHarmonic();
        }
      }
      this.swimPhase += dt * (1.0 - slowFactor * 0.88);

      // Act 2: mysterious underwater shadow & interference caustics glide beneath mirror
      if (songTime < tBreach + 0.6) {
        const pUnder = THREE.MathUtils.clamp((songTime - 0.5) / Math.max(1.5, tBreach - 0.5), 0, 1);
        shadowStrength = Math.sin(Math.min(1, pUnder * 1.1) * Math.PI) * 0.92;
        shadowX = THREE.MathUtils.lerp(-4.8, -1.3, pUnder);
        shadowZ = THREE.MathUtils.lerp(-24.0, -14.8, pUnder);
        causticStrength = THREE.MathUtils.smoothstep(songTime, tSwell, tBreach - 0.1) * 1.15;
      }

      // Tension dome bulge 0.65s right before breach
      if (songTime > tBreach - 0.7 && songTime < tBreach + 0.55) {
        const ub = (songTime - (tBreach - 0.7)) / 1.25;
        bulgeAmount = Math.sin(ub * Math.PI);
      }

      // Breach impact trigger!
      if (!this.breachTriggered && songTime >= tBreach - 0.05) {
        this.breachTriggered = true;
        this.act = 'leaping';
        this.water.addRipple(-1.3, -14.8, this.elapsed, 1.45, 0.78);
        this.water.addRipple(-1.3, -14.8, this.elapsed + 0.12, 1.0, 0.25);
        this.water.setWakeA(-1.3, -14.8, this.elapsed, 1.15);
      }

      // Whale leap curve progression (wider visible arc window so full body & flippers shine mid-air)
      if (songTime >= tSwell * 0.45 && songTime <= tPoem + 2.6) {
        const wStart = tBreach - 1.85;
        const wEnd = tPoem + 1.05;
        // Apply gentle slow-mo easing during crossing apex
        let rawW = THREE.MathUtils.clamp((songTime - wStart) / Math.max(2.0, wEnd - wStart), 0, 1);
        rawW -= slowFactor * 0.032;
        whaleProgress = THREE.MathUtils.clamp(rawW, 0, 1);
        whaleOpacity = THREE.MathUtils.smoothstep(songTime, tBreach - 1.1, tBreach - 0.1)
          * (1 - THREE.MathUtils.smoothstep(songTime, tPoem - 0.8, tPoem + 1.1));

        if (!this.reentryTriggered && whaleProgress > 0.68) {
          this.reentryTriggered = true;
          this.water.addRipple(7.2 * (aspect < 1 ? 0.65 : 1.1), -42, this.elapsed, 1.15, 0.72);
          this.water.setWakeB(7.2 * (aspect < 1 ? 0.65 : 1.1), -42, this.elapsed, 1.0);
        }

        // Update breach splash burst
        if (songTime >= tBreach - 0.05) {
          burstAge = Math.max(0, songTime - tBreach) * (1 - slowFactor * 0.68);
        }
      }

      // Comet deep-sky crossing aligned to whale apex
      const cStart = tBreath - 1.6;
      const cEnd = tPoem + 1.4;
      if (songTime >= cStart && songTime <= cEnd) {
        cometProgress = THREE.MathUtils.clamp((songTime - cStart) / (cEnd - cStart), 0, 1);
        cometOpacity = Math.sin(cometProgress * Math.PI) * 1.1;
      }

      // Anamorphic lens flare + chromatic aberration pulse on apex crossing
      if (songTime >= tBreach - 0.1 && songTime <= tCascade + 1.8) {
        const uf = (songTime - (tBreach + 0.4)) / 1.4;
        flareIntensity = Math.exp(-uf * uf * 2.5) * (0.65 + slowFactor * 0.55);
        aberration = Math.exp(-Math.pow((songTime - tBreach) / 0.42, 2)) * 0.0024 + slowFactor * 0.0012;
        bloomBoost = slowFactor * 0.24;
      }

      // Starlight cascade rain & macro foreground bokeh droplets
      if (songTime >= tBreach + 0.75) {
        cascadeAge = songTime - (tBreach + 0.75);
      }
      bokehOpacity = slowFactor * 0.92;
      dawnBoost = THREE.MathUtils.smoothstep(songTime, tSwell, tCascade) * 0.85
        + THREE.MathUtils.smoothstep(songTime, tPoem, tPoem + 2.0) * 0.15;
      eventGlow = Math.max(
        THREE.MathUtils.smoothstep(songTime, tBreach - 0.6, tBreach + 0.6) * (1 - THREE.MathUtils.smoothstep(songTime, tCascade, tPoem + 1.0)),
        slowFactor * 0.85
      );
      this.tmpEventPos.copy(this.whale.samplePathAt(whaleProgress, aspect < 1 ? 0.65 : 1.15));

      // Camera choreography (micro-dip -> low dramatic upward sweep -> serene horizon -> gentle zenith when reading letter)
      if (songTime < tBreach) {
        const p = THREE.MathUtils.smoothstep(songTime, 0, tBreach);
        this.camPosTarget.set(this.parallaxCurr.x * 0.8, THREE.MathUtils.lerp(2.8, 2.0, p), aspect < 1 ? 19.5 : 16.5);
        this.camLookTarget.set(-0.6 + this.parallaxCurr.x * 0.5, THREE.MathUtils.lerp(6.8, 4.4, p), -20);
      } else if (songTime < tPoem) {
        const p = THREE.MathUtils.smoothstep(songTime, tBreach, tBreach + 2.2);
        const microShake = Math.exp(-(songTime - tBreach) * 4.5) * Math.sin(songTime * 28.0) * 0.16;
        this.camPosTarget.set(this.parallaxCurr.x * 1.1, 2.1 + microShake, THREE.MathUtils.lerp(aspect < 1 ? 19.5 : 16.5, aspect < 1 ? 22.0 : 18.0, p));
        this.camLookTarget.set(1.2 + this.parallaxCurr.x * 0.8, THREE.MathUtils.lerp(4.4, aspect < 1 ? 10.6 : 8.6, p), -24);
      } else {
        if (!this.poemShown) {
          this.poemShown = true;
          this.act = 'poem';
          this.ui.showHeroMark();
        }
        const readShift = this.ui.letterOpen ? 10.5 : 0;
        this.camPosTarget.set(this.parallaxCurr.x * 1.4, 2.9, aspect < 1 ? 21.5 : 17.8);
        this.camLookTarget.set(this.parallaxCurr.x * 1.1, (aspect < 1 ? 8.8 : 6.8) + readShift, -26);
      }
    } else if (this.act === 'replaying') {
      calm = 0.85;
      this.camPosTarget.set(0, 2.8, aspect < 1 ? 19.5 : 16.5);
      this.camLookTarget.set(0, 6.2, -24);
    }

    // Damp camera smoothly (120Hz safe)
    this.camPosCurr.x = THREE.MathUtils.damp(this.camPosCurr.x, this.camPosTarget.x, 2.6, dt);
    this.camPosCurr.y = THREE.MathUtils.damp(this.camPosCurr.y, this.camPosTarget.y, 2.6, dt);
    this.camPosCurr.z = THREE.MathUtils.damp(this.camPosCurr.z, this.camPosTarget.z, 2.4, dt);
    this.camLookCurr.x = THREE.MathUtils.damp(this.camLookCurr.x, this.camLookTarget.x, 2.4, dt);
    this.camLookCurr.y = THREE.MathUtils.damp(this.camLookCurr.y, this.camLookTarget.y, 2.2, dt);
    this.camLookCurr.z = THREE.MathUtils.damp(this.camLookCurr.z, this.camLookTarget.z, 2.4, dt);
    this.camera.position.copy(this.camPosCurr);
    this.camera.lookAt(this.camLookCurr);

    // Update all scene systems
    this.sky.update(
      this.elapsed,
      bands.bass,
      bands.mid,
      bands.highPulse,
      calm,
      dawnBoost,
      this.tmpEventPos,
      eventGlow,
      aspect
    );

    this.torrent.update(
      this.flowPhase,
      this.holdProgress,
      torrentOpacity,
      this.pointerCurrNdc,
      this.isHolding ? 1.0 : 0.0
    );

    // Also handle portrait-safe FOV and exact whale apex framing
    const spreadX = aspect < 1 ? 0.68 : 1.25;
    const whaleScale = aspect < 1 ? 1.22 : 1.38;
    this.whale.update(
      this.elapsed,
      whaleProgress,
      this.swimPhase,
      whaleOpacity,
      whaleScale,
      spreadX,
      bands.bass,
      bands.mid,
      bands.highPulse,
      slowFactor,
      this.camera,
      burstAge
    );

    this.comet.update(
      this.elapsed,
      cometProgress,
      cometOpacity,
      flareIntensity,
      cascadeAge,
      slowFactor,
      bokehOpacity,
      aspect,
      this.camera,
      this.pointerCurrNdc,
      (rx, rz, hueMix) => {
        this.water.addRipple(rx, rz, this.elapsed, 0.42, hueMix);
      }
    );

    this.water.update(
      this.elapsed,
      this.camera,
      bands.bass,
      calm,
      new THREE.Vector3(-1.3, 0, -14.8),
      causticStrength,
      -1.3,
      -14.8,
      bulgeAmount,
      shadowX,
      shadowZ,
      shadowStrength,
      whaleScale
    );

    this.post.setBreachFX(aberration, bloomBoost);

    // Linear HDR planar mirror reflection pass -> main HDR composer pass
    this.water.renderReflection(this.renderer, this.scene, this.camera);
    this.post.render();
  };
}

// WebGL support check with graceful fallback displaying the full v7 letter
try {
  const testCanvas = document.createElement('canvas');
  const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
  if (!gl) {
    throw new Error('No WebGL');
  }
  new StarlightMirrorApp();
} catch {
  const fallbackOverlay = new LetterOverlay(isMobile, () => {}, () => {});
  fallbackOverlay.showFallback();
}
