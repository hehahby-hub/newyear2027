import { LETTER_CONTENT, MICRO_GLOW_NOTES, formatTimestamp } from '../content/letter';

/**
 * Manages the frameless celestial UI states:
 * - Zero-ms horizon boot veil fadeout
 * - Opening hold/tap ring progress
 * - Act 4 pure hero mark (85%+ unobstructed sky)
 * - Frameless zenith letter reading state (v7 copy verbatim + HBY + live timestamp)
 * - Delicate floating micro-glow whispers spawned by shooting stars
 */
export class LetterOverlay {
  private readonly bootHorizon = document.getElementById('boot-horizon')!;
  private readonly openingOverlay = document.getElementById('opening-overlay')!;
  private readonly openingHintText = document.getElementById('opening-hint-text')!;
  private readonly holdCircle = document.getElementById('hold-progress-circle') as unknown as SVGCircleElement;
  private readonly heroMark = document.getElementById('hero-mark')!;
  private readonly heroQuote = document.getElementById('hero-quote')!;
  private readonly openLetterBtn = document.getElementById('open-letter-btn')!;
  private readonly letterOverlay = document.getElementById('letter-overlay')!;
  private readonly letterScrim = document.getElementById('letter-scrim')!;
  private readonly letterBody = document.getElementById('letter-body')!;
  private readonly letterSig = document.getElementById('letter-sig')!;
  private readonly letterTime = document.getElementById('letter-time')!;
  private readonly closeLetterBtn = document.getElementById('close-letter-btn')!;
  private readonly cornerControls = document.getElementById('corner-controls')!;
  private readonly moodSwitcher = document.getElementById('mood-switcher')!;
  private readonly skyHint = document.getElementById('sky-hint')!;
  private readonly actHint = document.getElementById('act-hint')!;
  private readonly whisperLayer = document.getElementById('whisper-layer')!;
  private actHintTimer = 0;
  private readonly wallpaperModal = document.getElementById('wallpaper-modal')!;
  private readonly wallpaperImg = document.getElementById('wallpaper-preview-img') as HTMLImageElement;
  private readonly wallpaperLink = document.getElementById('wallpaper-download-link') as HTMLAnchorElement;
  private readonly wallpaperTip = document.getElementById('wallpaper-tip')!;
  private readonly wallpaperClose = document.getElementById('wallpaper-close-btn')!;
  private readonly wallpaperBackdrop = document.getElementById('wallpaper-backdrop')!;

  private noteIdx = 0;
  private isLetterOpen = false;
  private isWallpaperOpen = false;
  private readonly circumference = 2 * Math.PI * 36;

  constructor(
    isMobile: boolean,
    private readonly onOpenLetter: () => void,
    private readonly onCloseLetter: () => void
  ) {
    if (isMobile) {
      document.documentElement.classList.add('is-touch-mobile');
      this.openingHintText.textContent = LETTER_CONTENT.openingHint;
      this.wallpaperTip.textContent = '长按海报 · 保存 2027 专属壁纸';
    } else {
      this.openingHintText.textContent = LETTER_CONTENT.openingHintDesktop;
      this.wallpaperTip.textContent = '点击保存或右键另存为 2K 桌面壁纸';
    }

    this.heroQuote.textContent = LETTER_CONTENT.heroQuote;
    this.letterSig.textContent = LETTER_CONTENT.signature;
    this.letterTime.textContent = formatTimestamp(new Date());

    // Render v7 paragraphs verbatim with subtle staggered reveal delays
    this.letterBody.innerHTML = '';
    LETTER_CONTENT.paragraphs.forEach((text, i) => {
      const p = document.createElement('p');
      p.textContent = text;
      p.style.transitionDelay = `${0.08 + i * 0.085}s`;
      if (i === LETTER_CONTENT.paragraphs.length - 1) {
        p.classList.add('is-last-line');
      }
      this.letterBody.appendChild(p);
    });

    this.openLetterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openLetter();
    });
    this.closeLetterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeLetter();
    });
    this.letterScrim.addEventListener('click', () => this.closeLetter());
    this.wallpaperClose.addEventListener('click', () => this.closeWallpaper());
    this.wallpaperBackdrop.addEventListener('click', () => this.closeWallpaper());
  }

  public get letterOpen(): boolean {
    return this.isLetterOpen;
  }

  public get wallpaperOpen(): boolean {
    return this.isWallpaperOpen;
  }

  public dismissBootVeil(): void {
    this.bootHorizon.classList.add('is-ready');
    setTimeout(() => {
      this.bootHorizon.style.display = 'none';
    }, 1200);
  }

  public setHoldProgress(progress: number): void {
    const clamped = Math.max(0, Math.min(1, progress));
    this.holdCircle.style.strokeDashoffset = String(this.circumference * (1 - clamped));
  }

  public hideOpening(): void {
    this.openingOverlay.classList.add('is-hidden');
  }

  public showOpening(): void {
    this.setHoldProgress(0);
    this.openingOverlay.classList.remove('is-hidden');
  }

  public showHeroMark(): void {
    this.heroMark.classList.remove('is-recessed');
    this.heroMark.classList.add('is-visible');
    this.cornerControls.classList.add('is-visible');
    this.moodSwitcher.classList.add('is-visible');
    this.skyHint.classList.add('is-visible');
  }

  public hideHeroMark(): void {
    this.heroMark.classList.remove('is-visible', 'is-recessed');
    this.cornerControls.classList.remove('is-visible');
    this.moodSwitcher.classList.remove('is-visible');
    this.skyHint.classList.remove('is-visible');
    this.closeLetter(true);
  }

  public openLetter(): void {
    if (this.isLetterOpen) return;
    this.isLetterOpen = true;
    this.letterTime.textContent = formatTimestamp(new Date());
    this.heroMark.classList.add('is-recessed');
    this.letterOverlay.classList.add('is-open');
    this.letterOverlay.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('is-letter-open');
    this.onOpenLetter();
  }

  public closeLetter(silent = false): void {
    if (!this.isLetterOpen) return;
    this.isLetterOpen = false;
    this.letterOverlay.classList.remove('is-open');
    this.letterOverlay.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('is-letter-open');
    if (!silent) {
      this.heroMark.classList.remove('is-recessed');
      this.onCloseLetter();
    }
  }

  public showActHint(text: string, durationMs = 3400): void {
    window.clearTimeout(this.actHintTimer);
    this.actHint.textContent = text;
    this.actHint.classList.add('is-visible');
    this.actHintTimer = window.setTimeout(() => {
      this.actHint.classList.remove('is-visible');
    }, durationMs);
  }

  public hideActHint(): void {
    window.clearTimeout(this.actHintTimer);
    this.actHint.classList.remove('is-visible');
  }

  public spawnWhisperNote(clientX: number, clientY: number, customText?: string): void {
    const text = customText || MICRO_GLOW_NOTES[this.noteIdx % MICRO_GLOW_NOTES.length];
    if (!customText) this.noteIdx++;
    const el = document.createElement('div');
    el.className = 'whisper-note';
    el.textContent = text;
    // Clamp nicely inside viewport margins so text never clips on mobile edges
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clampedX = Math.max(88, Math.min(vw - 88, clientX));
    const clampedY = Math.max(72, Math.min(vh * 0.68, clientY));
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
    this.whisperLayer.appendChild(el);
    setTimeout(() => el.remove(), 3300);
  }

  public showWallpaper(dataUrl: string): void {
    this.isWallpaperOpen = true;
    this.wallpaperImg.src = dataUrl;
    this.wallpaperLink.href = dataUrl;
    this.wallpaperModal.classList.add('is-open');
    this.wallpaperModal.setAttribute('aria-hidden', 'false');
  }

  public closeWallpaper(): void {
    if (!this.isWallpaperOpen) return;
    this.isWallpaperOpen = false;
    this.wallpaperModal.classList.remove('is-open');
    this.wallpaperModal.setAttribute('aria-hidden', 'true');
  }

  public showFallback(): void {
    const fv = document.getElementById('fallback-view')!;
    const fl = document.getElementById('fallback-letter')!;
    fl.innerHTML = LETTER_CONTENT.paragraphs.map((p) => `<p>${p}</p>`).join('');
    fv.hidden = false;
    this.dismissBootVeil();
  }
}
