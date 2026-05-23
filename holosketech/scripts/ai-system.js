// =============================================================
// HoloSketch AI — ai-system.js
// Simulated client-side AI features:
//  - Beautify : bloom-style glow enhancement of the canvas
//  - Suggest  : rotating canned art suggestions
//  - ShapeAI  : toggles engine's shape-detect mode
// =============================================================

const SUGGESTIONS = [
  "Try a triangle with holographic fill.",
  "Layer a soft cyan halo behind your last shape.",
  "Add a star burst in a corner for asymmetry.",
  "Switch to neon brush — small strokes, big glow.",
  "Sketch a horizon line at 1/3 height for depth.",
  "Use pinch gesture to cycle to magenta.",
  "Press F to flood-fill a closed region.",
  "Add a new layer for accents — keep the base clean.",
  "Holo-fill turns a rectangle into a portal.",
  "Open palm wipes everything — fresh canvas, fresh idea.",
  "Two short lines often suggest more than one long one.",
  "Try eraser at 80% opacity for a misty effect.",
  "Outline first in pen, then bloom with beautify.",
  "Place text on its own layer — easier to re-tint later.",
  "Star → arrow → triangle: a three-shape composition."
];

export class AISystem {
  constructor(engine, suggestionEl, toastFn) {
    this.engine = engine;
    this.suggestionEl = suggestionEl;
    this.toast = toastFn || (() => {});
    this.shapeDetect = false;

    this._suggestionIdx = 0;
    this._suggestionTimer = setInterval(() => this.suggest(true), 7000);
    // initial line
    setTimeout(() => this.suggest(false), 400);
  }

  // ---- Beautify: soft bloom over the composited main canvas ----
  beautify() {
    const main = this.engine.getMainCanvas();
    if (!main || !main.width || !main.height) return;

    // We can't directly mutate the composed main canvas (it's recomposited every action).
    // Instead, paint the bloom into the active layer.
    const layer = this.engine.layers.find(l => l.id === this.engine.activeId);
    if (!layer) return;

    const w = layer.canvas.width, h = layer.canvas.height;

    // Snapshot for undo
    const snap = { layerId: layer.id, img: layer.ctx.getImageData(0, 0, w, h) };

    const dn = document.createElement('canvas');
    const SCALE = 0.25;
    dn.width  = Math.max(1, Math.floor(w * SCALE));
    dn.height = Math.max(1, Math.floor(h * SCALE));
    const dctx = dn.getContext('2d');

    // Downscale the source layer
    dctx.filter = 'blur(2px) saturate(160%)';
    dctx.drawImage(layer.canvas, 0, 0, dn.width, dn.height);

    // Upscale back with extra blur using 'lighter' for additive bloom
    layer.ctx.save();
    layer.ctx.globalCompositeOperation = 'lighter';
    layer.ctx.filter = 'blur(6px) saturate(120%)';
    layer.ctx.globalAlpha = 0.55;
    layer.ctx.drawImage(dn, 0, 0, w, h);
    layer.ctx.filter = 'blur(14px)';
    layer.ctx.globalAlpha = 0.35;
    layer.ctx.drawImage(dn, 0, 0, w, h);
    layer.ctx.restore();

    // commit history
    this.engine.undoStack.push(snap);
    if (this.engine.undoStack.length > 30) this.engine.undoStack.shift();
    this.engine.redoStack.length = 0;
    this.engine._compose();

    this.toast('✨ Beautify — bloom applied');
    this._show("Beautified — bloom + saturation boost applied to active layer.");
  }

  // ---- Suggest: rotate text ----
  suggest(auto = false) {
    if (!auto) this._suggestionIdx = (this._suggestionIdx + 1) % SUGGESTIONS.length;
    else       this._suggestionIdx = (this._suggestionIdx + 1) % SUGGESTIONS.length;
    const text = SUGGESTIONS[this._suggestionIdx];
    this._show(text);
    if (!auto) this.toast('◈ ' + text);
  }

  _show(text) {
    if (!this.suggestionEl) return;
    this.suggestionEl.textContent = text;
    this.suggestionEl.classList.remove('glitch');
    void this.suggestionEl.offsetWidth;
    this.suggestionEl.classList.add('glitch');
  }

  // ---- Shape detection: arm engine for next stroke ----
  toggleShapeDetect() {
    this.shapeDetect = !this.shapeDetect;
    this.engine.setShapeDetect(this.shapeDetect);
    this.toast(this.shapeDetect
      ? '◆ Shape AI armed — next stroke will be snapped'
      : '◆ Shape AI disengaged');
    this._show(this.shapeDetect
      ? "Shape AI armed. Draw a freehand circle, triangle, or rectangle — I'll snap it."
      : "Shape AI disengaged.");
    return this.shapeDetect;
  }
}
