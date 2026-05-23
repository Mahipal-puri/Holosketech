// =============================================================
// HoloSketch AI — export-system.js
// PNG, JPG, SVG, clipboard exporters.
// =============================================================

export class ExportSystem {
  constructor(engine, toast) {
    this.engine = engine;
    this.toast = toast || (() => {});
  }

  _flatten(jpgBackground = null) {
    const src = this.engine.getMainCanvas();
    const out = document.createElement('canvas');
    out.width = src.width; out.height = src.height;
    const ctx = out.getContext('2d');
    if (jpgBackground) {
      ctx.fillStyle = jpgBackground;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.drawImage(src, 0, 0);
    return out;
  }

  _download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  _ts() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  exportPNG() {
    const cv = this._flatten();
    cv.toBlob((blob) => {
      if (!blob) return this.toast('PNG export failed');
      this._download(blob, `holosketch-${this._ts()}.png`);
      this.toast('▽ PNG saved');
    }, 'image/png');
  }

  exportJPG() {
    const cv = this._flatten('#03040c');   // dark cyber bg
    cv.toBlob((blob) => {
      if (!blob) return this.toast('JPG export failed');
      this._download(blob, `holosketch-${this._ts()}.jpg`);
      this.toast('▽ JPG saved');
    }, 'image/jpeg', 0.92);
  }

  async exportSVG() {
    const cv = this._flatten();
    const dataUrl = cv.toDataURL('image/png');
    const w = cv.width, h = cv.height;
    const svg =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n` +
      `  <image href="${dataUrl}" x="0" y="0" width="${w}" height="${h}" />\n` +
      `</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    this._download(blob, `holosketch-${this._ts()}.svg`);
    this.toast('▽ SVG saved (raster-wrapped)');
  }

  async copyToClipboard() {
    try {
      const cv = this._flatten();
      const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
      if (!blob) throw new Error('blob failed');
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      this.toast('⎘ Copied to clipboard');
    } catch (err) {
      this.toast('Clipboard copy failed: ' + (err.message || err));
    }
  }
}
