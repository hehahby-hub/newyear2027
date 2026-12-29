import { LETTER_CONTENT } from '../content/letter';

/**
 * Offscreen 2K Wallpaper Exporter without preserveDrawingBuffer overhead:
 * - Temporarily upscales WebGL render to 2K inside the exact same synchronous frame
 *   after composer.render(), copies pixels to an offscreen 2D Canvas, then restores size.
 * - Composes magazine-grade warm-moon typography with lock-screen clock safe zone on mobile.
 * - Exports JPEG 0.94 DataURL into a real <img> modal so WeChat / iOS long-press save works 100%.
 */
export class WallpaperExporter {
  public async compose(
    webglCanvas: HTMLCanvasElement,
    isPortrait: boolean,
    renderSnapshot: (w: number, h: number) => void
  ): Promise<string> {
    const outW = isPortrait ? 1080 : 1920;
    const outH = isPortrait ? 1920 : 1080;

    try {
      await document.fonts.ready;
    } catch {
      // proceed with fallback serif stack
    }

    // Synchronous single-frame 2K capture (no preserveDrawingBuffer needed!)
    renderSnapshot(outW, outH);

    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');

    // Cover-fit WebGL frame cleanly
    const srcW = webglCanvas.width;
    const srcH = webglCanvas.height;
    const srcRatio = srcW / srcH;
    const dstRatio = outW / outH;
    let drawW = outW, drawH = outH, drawX = 0, drawY = 0;
    if (srcRatio > dstRatio) {
      drawH = outH;
      drawW = outH * srcRatio;
      drawX = (outW - drawW) / 2;
    } else {
      drawW = outW;
      drawH = outW / srcRatio;
      drawY = (outH - drawH) / 2;
    }
    ctx.drawImage(webglCanvas, drawX, drawY, drawW, drawH);

    // Subtle poetic atmospheric vignette for legibility
    const vig = ctx.createRadialGradient(
      outW * 0.5, outH * 0.45, Math.min(outW, outH) * 0.18,
      outW * 0.5, outH * 0.5, Math.max(outW, outH) * 0.72
    );
    vig.addColorStop(0, 'rgba(6, 17, 38, 0.0)');
    vig.addColorStop(1, 'rgba(4, 10, 24, 0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, outW, outH);

    // Subtle fine frame border
    const pad = isPortrait ? 56 : 52;
    ctx.strokeStyle = 'rgba(245, 239, 230, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, outW - pad * 2, outH - pad * 2);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (isPortrait) {
      // Reserve top 22% for iPhone/Android lock-screen clock!
      const yearY = outH * 0.31;
      ctx.font = '300 112px "Cormorant Garamond", "Noto Serif SC", Georgia, serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.94)';
      ctx.shadowColor = 'rgba(4, 12, 28, 0.55)';
      ctx.shadowBlur = 24;
      this.drawTrackedText(ctx, LETTER_CONTENT.year, outW / 2, yearY, 26);

      ctx.font = '300 28px "Noto Serif SC", "Songti SC", serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.86)';
      ctx.shadowBlur = 16;
      this.drawTrackedText(ctx, '人慢半拍，', outW / 2, yearY + 102, 5);
      this.drawTrackedText(ctx, '好多细微的好光景才会亮给你看。', outW / 2, yearY + 150, 4);

      // Delicate bottom colophon
      ctx.shadowBlur = 0;
      ctx.font = '300 22px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.58)';
      this.drawTrackedText(ctx, LETTER_CONTENT.wallpaperCaption, outW / 2, outH - pad - 42, 8);
    } else {
      const yearY = outH * 0.30;
      ctx.font = '300 120px "Cormorant Garamond", "Noto Serif SC", Georgia, serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.94)';
      ctx.shadowColor = 'rgba(4, 12, 28, 0.52)';
      ctx.shadowBlur = 28;
      this.drawTrackedText(ctx, LETTER_CONTENT.year, outW / 2, yearY, 32);

      ctx.font = '300 28px "Noto Serif SC", "Songti SC", serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.85)';
      ctx.shadowBlur = 16;
      this.drawTrackedText(ctx, LETTER_CONTENT.wallpaperQuote, outW / 2, yearY + 96, 5);

      ctx.shadowBlur = 0;
      ctx.textAlign = 'right';
      ctx.font = '300 22px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(245, 239, 230, 0.62)';
      ctx.fillText('2027 · HBY', outW - pad - 24, outH - pad - 28);
    }

    return off.toDataURL('image/jpeg', 0.94);
  }

  private drawTrackedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    centerX: number,
    y: number,
    tracking: number
  ): void {
    const chars = Array.from(text);
    const widths = chars.map((c) => ctx.measureText(c).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
    let x = centerX - totalW / 2;
    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, y);
      x += widths[i] + tracking;
    }
    ctx.textAlign = 'center';
  }
}
