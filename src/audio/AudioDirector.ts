import type { AudioBands, CueMap } from '../types';

const MAX_VOICES = 6;

// Lush E major / Lydian romantic chord voicings matching Starlit Romance!
const CHORD_NOTES: Record<string, number[]> = {
  Emaj7: [329.63, 415.30, 493.88, 622.25, 659.25, 739.99, 830.61, 987.77],
  'C#m9': [277.18, 329.63, 415.30, 493.88, 622.25, 659.25, 739.99, 830.61],
  Amaj9: [220.00, 277.18, 329.63, 415.30, 493.88, 659.25, 739.99, 830.61],
  Badd11: [246.94, 329.63, 369.99, 493.88, 622.25, 659.25, 739.99, 987.77],
};

// Tiny 44ms silent WAV data URI used strictly to switch iOS WKWebView audio session to playback
const SILENT_WAV_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Audio-First Director for Starlight Mirror 2027:
 * - iOS silent-switch bypass (audioSession + silent <audio> session unlock)
 * - Dual-segment gapless M4A architecture (act1-3 fast preload + act4 seamless loop)
 * - OutputLatency-compensated songTime synced to CueMap
 * - Smooth 3-band spectral envelope (bass / mid / high transient flux)
 * - Hold-to-quiet wind lowpass drain -> 0.2s vacuum silence -> waterdrop harmonic
 * - Chord-aware 6-voice interactive celesta/piano synthesizer with algorithmic reverb
 * - 1.2s reverse lowpass sweep replay transition (zero DC clicks)
 */
export class AudioDirector {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array | null = null;
  private prevHighEnergy = 0;

  private introBuffer: AudioBuffer | null = null;
  private loopBuffer: AudioBuffer | null = null;
  private introSource: AudioBufferSourceNode | null = null;
  private loopSource: AudioBufferSourceNode | null = null;

  private windNode: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private startCtxTime = 0;
  private isPlayingMusic = false;
  private loopScheduled = false;
  private muted = false;
  private hasRealAudio = false;
  private usingProceduralBed = false;
  private proceduralTimer: number | null = null;
  private activeVoices = 0;
  private silentUnlockEl: HTMLAudioElement | null = null;

  // Smoothed spectral bands
  private bands: AudioBands = { bass: 0, mid: 0, highPulse: 0, energy: 0 };

  // Fallback harmonic timers
  private lastChordIdx = 0;

  constructor(private readonly cueMap: CueMap) {
    // Prepare hidden silent audio element for iOS hardware mute bypass
    this.silentUnlockEl = document.createElement('audio');
    this.silentUnlockEl.src = SILENT_WAV_URI;
    this.silentUnlockEl.setAttribute('playsinline', 'true');
    this.silentUnlockEl.preload = 'auto';
    this.silentUnlockEl.volume = 0.01;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public async preloadIntro(): Promise<void> {
    try {
      const res = await fetch(this.cueMap.files.act1_3);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      if (!this.ctx) this.ensureContext();
      if (this.ctx) {
        this.introBuffer = await this.ctx.decodeAudioData(buf.slice(0));
        this.hasRealAudio = true;
      }
    } catch {
      // Graceful fallback to procedural ambient piano bed if audio files not yet bundled
      this.hasRealAudio = false;
    }
  }

  public async preloadLoop(): Promise<void> {
    try {
      const res = await fetch(this.cueMap.files.act4_loop);
      if (!res.ok) return;
      const buf = await res.arrayBuffer();
      if (this.ctx) {
        this.loopBuffer = await this.ctx.decodeAudioData(buf.slice(0));
      }
    } catch {
      // ignore; intro or procedural fallback covers gracefully
    }
  }

  /**
   * Must be called synchronously inside a pointerdown / click / keydown gesture handler!
   */
  public unlockFromGesture(): void {
    try {
      // iOS 17+ AudioSession playback hint
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // ignore unsupported browsers
    }

    // Play 50ms silent WAV to flip WKWebView out of ambient mute category
    this.silentUnlockEl?.play().catch(() => {});

    this.ensureContext();
    if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
      this.ctx.resume().catch(() => {});
    }
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();

    // Master dynamics compressor prevents clipping on rapid chord clicks
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.connect(this.ctx.destination);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.92;
    this.masterGain.connect(comp);

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 1.0;
    this.musicGain.connect(this.analyser);
    this.analyser.connect(this.masterGain);

    // SFX Bus with lush lightweight algorithmic hall reverb
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.85;
    this.reverbNode = this.createReverb(2.4, 2.8);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.42;
    this.sfxBus.connect(this.masterGain);
    this.sfxBus.connect(this.reverbNode);
    this.reverbNode.connect(wet);
    wet.connect(this.masterGain);

    // Watch iOS 'interrupted' state
    this.ctx.onstatechange = () => {
      if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') && !document.hidden && this.isPlayingMusic) {
        this.ctx.resume().catch(() => {});
      }
    };
  }

  private createReverb(duration: number, decay: number): ConvolverNode {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.6;
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = impulse;
    return conv;
  }

  /**
   * Soft city-night breeze texture during Opening hold, drained through a lowpass filter
   * into 0.2s vacuum silence right before the waterdrop triggers Act 2.
   */
  public startHoldWind(): void {
    if (!this.ctx || !this.sfxBus || this.windNode) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (last + 0.04 * white) / 1.04; // pink/brown soft breeze
      last = data[i];
      data[i] *= 2.4;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.14, this.ctx.currentTime + 0.12);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start();

    this.windNode = src;
    this.windFilter = filter;
    this.windGain = gain;
  }

  public updateHoldWind(progress: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    const cutoff = THREE.MathUtils.lerp(1400, 120, Math.min(1, progress));
    this.windFilter.frequency.setTargetAtTime(cutoff, now, 0.04);
    this.windGain.gain.setTargetAtTime(0.14 * (1 - progress * 0.72), now, 0.04);
  }

  public drainHoldWindAndDrop(): void {
    if (this.ctx && this.windNode && this.windGain) {
      const now = this.ctx.currentTime;
      this.windGain.gain.cancelScheduledValues(now);
      this.windGain.gain.setValueAtTime(Math.max(0.001, this.windGain.gain.value), now);
      this.windGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      const old = this.windNode;
      setTimeout(() => {
        try { old.stop(); } catch { /* ignore */ }
      }, 240);
      this.windNode = null;
      this.windFilter = null;
      this.windGain = null;
    }
    this.playWaterdropBell(587.33, 0.36); // D5 crystalline drop
  }

  /**
   * Starts the main music timeline aligned to 0.0s.
   * Uses the real Google Flow Music master if loaded; otherwise plays a tender procedural
   * Dmaj7 felt-piano & shimmer bed so the experience is never silent.
   */
  public startShow(): void {
    this.ensureContext();
    if (!this.ctx || !this.musicGain) return;

    this.stopSources();
    const now = this.ctx.currentTime;
    this.startCtxTime = now;
    this.isPlayingMusic = true;
    this.loopScheduled = false;

    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0.001, now);
    this.musicGain.gain.linearRampToValueAtTime(0.95, now + 0.25);

    if (this.hasRealAudio && this.introBuffer) {
      this.usingProceduralBed = false;
      const src = this.ctx.createBufferSource();
      src.buffer = this.introBuffer;
      src.connect(this.musicGain);
      src.start(now);
      this.introSource = src;
      this.preloadLoop(); // silently load Act 4 loop during 16s performance
    } else {
      this.usingProceduralBed = true;
      this.startProceduralScore();
    }
  }

  /**
   * High-precision outputLatency-compensated playback timestamp (seconds since show start).
   */
  public getSongTime(): number {
    if (!this.ctx || !this.isPlayingMusic) return 0;
    const lat = (this.ctx as AudioContext & { outputLatency?: number }).outputLatency
      || this.ctx.baseLatency
      || 0;
    return Math.max(0, this.ctx.currentTime - this.startCtxTime - Math.min(0.28, lat));
  }

  public checkAndScheduleLoop(): void {
    if (!this.ctx || !this.musicGain || !this.isPlayingMusic || this.loopScheduled || this.usingProceduralBed) {
      return;
    }
    const songTime = this.getSongTime();
    if (this.loopBuffer && songTime >= this.cueMap.loopStart - 1.2) {
      this.loopScheduled = true;
      const xfade = this.cueMap.crossfadeDuration || 2.2;
      const targetCtxTime = this.startCtxTime + this.cueMap.loopStart;
      const playAt = Math.max(this.ctx.currentTime + 0.02, targetCtxTime);

      const loopGain = this.ctx.createGain();
      loopGain.gain.setValueAtTime(0.0001, playAt);
      loopGain.gain.linearRampToValueAtTime(1.0, playAt + xfade);
      loopGain.connect(this.musicGain);

      const src = this.ctx.createBufferSource();
      src.buffer = this.loopBuffer;
      src.loop = true;
      src.connect(loopGain);
      src.start(playAt);
      this.loopSource = src;

      // Gently fade out intro tail over same crossfade window
      if (this.introSource) {
        const oldIntro = this.introSource;
        const fadeOutGain = this.ctx.createGain();
        fadeOutGain.gain.setValueAtTime(1.0, playAt);
        fadeOutGain.gain.linearRampToValueAtTime(0.0001, playAt + xfade);
        oldIntro.disconnect();
        oldIntro.connect(fadeOutGain);
        fadeOutGain.connect(this.musicGain);
        setTimeout(() => {
          try { oldIntro.stop(); } catch { /* ignore */ }
        }, Math.max(100, (playAt - this.ctx!.currentTime + xfade + 0.2) * 1000));
        this.introSource = null;
      }
    }
  }

  /**
   * 1.2s underwater reverse lowpass sweep for seamless replay ("潜渊回溯").
   */
  public fadeOutForReplay(onDone: () => void): void {
    if (!this.ctx || !this.musicGain) {
      onDone();
      return;
    }
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(Math.max(0.001, this.musicGain.gain.value), now);
    this.musicGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    // Subtle shimmering underwater sweep
    if (this.sfxBus) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(146.83, now);
      osc.frequency.exponentialRampToValueAtTime(293.66, now + 0.95);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, now);
      filter.frequency.exponentialRampToValueAtTime(1800, now + 0.95);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 1.2);
    }

    setTimeout(() => {
      this.stopSources();
      onDone();
    }, 1150);
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.92, this.ctx.currentTime, 0.08);
    }
    return this.muted;
  }

  public onVisibilityChange(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) {
      this.ctx.suspend().catch(() => {});
    } else if (!this.muted && this.isPlayingMusic) {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Returns current chord name synced to cueMap.chordTimeline for harmonic interaction.
   */
  public getCurrentChord(): string {
    const t = this.getSongTime() % 12.0; // 4 bars @ 80 BPM
    const list = this.cueMap.chordTimeline;
    for (let i = list.length - 1; i >= 0; i--) {
      if (t >= list[i].time % 12.0) {
        this.lastChordIdx = i;
        return list[i].chord;
      }
    }
    return list[this.lastChordIdx % Math.max(1, list.length)]?.chord || 'Emaj7';
  }

  /**
   * Interactive harmonic ripple note (locked to current chord tones, max 6 voices).
   */
  public playRippleNote(normalizedX: number, quiet = false): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.activeVoices >= MAX_VOICES) return;
    const chord = this.getCurrentChord();
    const notes = CHORD_NOTES[chord] || CHORD_NOTES.Emaj7;
    const idx = Math.max(0, Math.min(notes.length - 1, Math.floor(normalizedX * notes.length)));
    const freq = notes[idx];
    this.playWaterdropBell(freq, quiet ? 0.07 : 0.22);
  }

  /**
   * Interactive delicate meteor chime shimmer (high crystalline celesta harmonic).
   */
  public playMeteorChime(): void {
    if (!this.ctx || !this.sfxBus || this.muted || this.activeVoices >= MAX_VOICES) return;
    const chord = this.getCurrentChord();
    const notes = CHORD_NOTES[chord] || CHORD_NOTES.Emaj7;
    const freq = notes[Math.min(notes.length - 1, 4 + Math.floor(Math.random() * 4))] * 2.0;
    this.playWaterdropBell(freq, 0.14, 1.9);
  }

  /**
   * Subtle crystalline breath harmonic played at bullet-time apex pause.
   */
  public playBreathHarmonic(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    this.playWaterdropBell(1174.66, 0.18, 2.8); // D6
    this.playWaterdropBell(1479.98, 0.11, 2.6); // F#6
  }

  /**
   * Warm ascending E-major harp arpeggio played when releasing a 2027 Wishing Sky Lantern.
   */
  public playLanternArpeggio(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const notes = [329.63, 415.30, 493.88, 622.25, 830.61]; // E4 G#4 B4 D#5 G#5
    notes.forEach((f, idx) => {
      window.setTimeout(() => {
        if (!this.muted) this.playWaterdropBell(f, 0.13, 2.5);
      }, idx * 85);
    });
  }

  /**
   * Ethereal singing whale harmonic resonance chord when clicking the soaring humpback.
   */
  public playWhaleResonance(): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    [164.81, 246.94, 329.63].forEach((freq, i) => {
      if (!this.ctx || !this.sfxBus) return;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.96, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.9);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.985, now + 2.6);
      filter.type = 'lowpass';
      filter.frequency.value = 640;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.14 : 0.08, now + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 2.9);
    });
  }

  private lastFishChimeMs = 0;

  /**
   * Soft underwater water-bell chime when guiding the silver fish school (throttled 350ms).
   */
  public playFishChime(normalizedX: number): void {
    const nowMs = performance.now();
    if (nowMs - this.lastFishChimeMs < 350) return;
    this.lastFishChimeMs = nowMs;
    this.playRippleNote(normalizedX, true);
  }

  private playWaterdropBell(freq: number, volume = 0.2, decaySec = 2.1): void {
    if (!this.ctx || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.activeVoices++;

    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const g2 = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2.0, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.exponentialRampToValueAtTime(volume * 0.24, now + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + decaySec * 0.45);

    osc.connect(g);
    harmonic.connect(g2);
    g2.connect(g);
    g.connect(this.sfxBus);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + decaySec + 0.05);
    harmonic.stop(now + decaySec * 0.5 + 0.05);
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  /**
   * Computes smoothed 3-band spectral envelope + high transient flux (never raw strobe FFT).
   */
  public getBands(dt: number): AudioBands {
    if (!this.analyser || !this.freqData || !this.isPlayingMusic) {
      this.bands.bass *= 0.94;
      this.bands.mid *= 0.94;
      this.bands.highPulse *= 0.9;
      this.bands.energy *= 0.94;
      return this.bands;
    }

    this.analyser.getByteFrequencyData(this.freqData as Uint8Array<ArrayBuffer>);
    const n = this.freqData.length;
    let bSum = 0, mSum = 0, hSum = 0;
    for (let i = 1; i < 6; i++) bSum += this.freqData[i];
    for (let i = 8; i < 28; i++) mSum += this.freqData[i];
    for (let i = 32; i < Math.min(n, 72); i++) hSum += this.freqData[i];

    const rawBass = bSum / (5 * 255);
    const rawMid = mSum / (20 * 255);
    const rawHigh = hSum / (40 * 255);

    const k = Math.min(1, dt * 6.5);
    this.bands.bass += (rawBass - this.bands.bass) * k;
    this.bands.mid += (rawMid - this.bands.mid) * k;

    // Spectral flux trigger on rising high frequencies (piano/celesta notes)
    const flux = Math.max(0, (rawHigh - this.prevHighEnergy) * 4.8);
    this.prevHighEnergy = this.prevHighEnergy * 0.7 + rawHigh * 0.3;
    if (flux > this.bands.highPulse) {
      this.bands.highPulse = Math.min(1.0, flux);
    } else {
      this.bands.highPulse *= Math.pow(0.08, dt);
    }
    this.bands.energy = (this.bands.bass + this.bands.mid + rawHigh) / 3;
    return this.bands;
  }

  private startProceduralScore(): void {
    // Graceful Dmaj7 cinematic felt-piano & shimmer fallback if real M4A is absent
    const seq = [293.66, 369.99, 440.0, 554.37, 659.25, 587.33, 440.0, 369.99];
    let step = 0;
    const tick = () => {
      if (!this.isPlayingMusic || !this.usingProceduralBed || !this.ctx || !this.musicGain) return;
      const now = this.ctx.currentTime;
      const freq = seq[step % seq.length] * (step % 16 >= 8 ? 1.0 : 1.0);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.16, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 2.5);
      step++;
      this.proceduralTimer = window.setTimeout(tick, 714); // 84 BPM 8th-feel
    };
    tick();
  }

  private stopSources(): void {
    if (this.proceduralTimer !== null) {
      clearTimeout(this.proceduralTimer);
      this.proceduralTimer = null;
    }
    try { this.introSource?.stop(); } catch { /* ignore */ }
    try { this.loopSource?.stop(); } catch { /* ignore */ }
    this.introSource = null;
    this.loopSource = null;
    this.isPlayingMusic = false;
    this.loopScheduled = false;
  }

  public dispose(): void {
    this.stopSources();
    this.ctx?.close().catch(() => {});
  }
}

// Local helper so AudioDirector stays standalone
const THREE = {
  MathUtils: {
    lerp: (a: number, b: number, t: number) => a + (b - a) * t,
  },
};
