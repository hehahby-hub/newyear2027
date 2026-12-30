import { LETTER_CONTENT } from '../content/letter';

/**
 * 3.0 Collector's 2K Wallpaper Exporter:
 * - Uses LXGW WenKai Screen + Cormorant Garamond with gold-pearl star-orbit double frame
 * - Corner celestial star ornaments + HBY gilded star seal colophon
 * - Exports JPEG 0.94 DataURL into a real <img> modal for WeChat / iOS long-press save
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
      // proceed gracefully
    }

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

    // Subtle atmospheric framing vignette
    const vig = ctx.createRadialGradient(
      outW * 0.5, outH * 0.45, Math.min(outW, outH) * 0.22,
      outW * 0.5, outH * 0.5, Math.max(outW, outH) * 0.74
    );
    vig.addColorStop(0, 'rgba(5, 13, 34, 0.0)');
    vig.addColorStop(1, 'rgba(4, 9, 24, 0.36)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, outW, outH);

    // Double hairline star-orbit gilded frame
    const pad = isPortrait ? 52 : 48;
    const pad2 = pad + 10;
    ctx.strokeStyle = 'rgba(244, 218, 178, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(pad, pad, outW - pad * 2, outH - pad * 2);
    ctx.strokeStyle = 'rgba(244, 218, 178, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(pad2, pad2, outW - pad2 * 2, outH - pad2 * 2);

    // Corner four-point gold stars
    const starPts: [number, number][] = [
      [pad, pad], [outW - pad, pad], [pad, outH - pad], [outW - pad, outH - pad],
    ];
    ctx.fillStyle = 'rgba(249, 228, 194, 0.86)';
    starPts.forEach(([sx, sy]) => this.drawFourPointStar(ctx, sx, sy, 8));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (isPortrait) {
      // Reserve top 22% for iPhone/Android lock-screen clock
      const yearY = outH * 0.305;
      ctx.font = '300 20px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(246, 224, 188, 0.74)';
      this.drawTrackedText(ctx, '✦  NEW YEAR  ✦', outW / 2, yearY - 82, 8);

      ctx.font = '300 116px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(252, 245, 234, 0.96)';
      ctx.shadowColor = 'rgba(5, 13, 34, 0.62)';
      ctx.shadowBlur = 24;
      this.drawTrackedText(ctx, LETTER_CONTENT.year, outW / 2, yearY, 28);

      ctx.font = '400 32px "LXGW WenKai Screen", "Kaiti SC", "STKaiti", serif';
      ctx.fillStyle = 'rgba(252, 246, 236, 0.90)';
      ctx.shadowBlur = 16;
      this.drawTrackedText(ctx, '人慢半拍，', outW / 2, yearY + 106, 6);
      this.drawTrackedText(ctx, '好多细微的好光景才会亮给你看。', outW / 2, yearY + 158, 4);

      ctx.shadowBlur = 0;
      this.drawSealColophon(ctx, outW / 2, outH - pad - 54, LETTER_CONTENT.wallpaperCaption, true);
    } else {
      const yearY = outH * 0.295;
      ctx.font = '300 20px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(246, 224, 188, 0.74)';
      this.drawTrackedText(ctx, '✦  NEW YEAR  ✦', outW / 2, yearY - 82, 10);

      ctx.font = '300 124px "Cormorant Garamond", Georgia, serif';
      ctx.fillStyle = 'rgba(252, 245, 234, 0.96)';
      ctx.shadowColor = 'rgba(5, 13, 34, 0.56)';
      ctx.shadowBlur = 28;
      this.drawTrackedText(ctx, LETTER_CONTENT.year, outW / 2, yearY, 34);

      ctx.font = '400 32px "LXGW WenKai Screen", "Kaiti SC", "STKaiti", serif';
      ctx.fillStyle = 'rgba(252, 246, 236, 0.90)';
      ctx.shadowBlur = 16;
      this.drawTrackedText(ctx, LETTER_CONTENT.wallpaperQuote, outW / 2, yearY + 104, 5);

      ctx.shadowBlur = 0;
      this.drawSealColophon(ctx, outW - pad - 120, outH - pad - 44, '2027 · HBY', false);
    }

    return off.toDataURL('image/jpeg', 0.94);
  }

  private drawFourPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : r * 0.24;
      const ang = (i * Math.PI) / 4;
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawSealColophon(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, centered: boolean): void {
    const sx = centered ? x - 86 : x - 64;
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 210, 158, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(sx, y, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(249, 224, 182, 0.88)';
    this.drawFourPointStar(ctx, sx, y, 7.5);
    ctx.font = '400 23px "Cormorant Garamond", Georgia, serif';
    ctx.fillStyle = 'rgba(248, 236, 214, 0.76)';
    ctx.textAlign = 'left';
    this.drawTrackedTextLeft(ctx, label, sx + 28, y + 1, 6);
    ctx.restore();
  }

  private drawTrackedTextLeft(
    ctx: CanvasRenderingContext2D,
    text: string,
    startX: number,
    y: number,
    tracking: number
  ): void {
    const chars = Array.from(text);
    let x = startX;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, y);
      x += ctx.measureText(chars[i]).width + tracking;
    }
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
