// =============================================================
// HoloSketch AI — canvas-engine.js
// Drawing tools, shapes, layers, history, keyboard shortcuts.
// =============================================================

const SHORTCUTS = {
  KeyP: 'pen', KeyB: 'brush', KeyN: 'neon', KeyE: 'eraser',
  KeyR: 'rect', KeyC: 'circle', KeyT: 'triangle', KeyL: 'line',
  KeyS: 'star', KeyF: 'fill', KeyX: 'text', KeyV: 'select'
};

const HISTORY_CAP = 30;

export class CanvasEngine {
  constructor(refs) {
    this.refs       = refs;             // { stage, draw, overlay, particle, erase }
    this.draw       = refs.draw;        // main composited canvas (display)
    this.dctx       = this.draw.getContext('2d');
    this.overlay    = refs.overlay;
    this.octx       = this.overlay.getContext('2d');

    this.tool       = 'pen';
    this.color      = '#00fff7';
    this.size       = 6;
    this.opacity    = 1;
    this.glow       = true;
    this.holoFill   = false;

    // Cap DPR at 1.5 — on retina (2x) and HiDPI (3x) screens this drops pixel
    // work to 25–56% with no visible quality loss for neon strokes.
    this.dpr        = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    this.cssW       = 0;
    this.cssH       = 0;

    this.layers     = [];
    this.activeId   = null;
    this._nextId    = 1;

    // Action snapshots — global ring buffer keyed by layer
    this.undoStack  = [];
    this.redoStack  = [];

    // Active stroke / shape state
    this._drawing   = false;
    this._startX    = 0;
    this._startY    = 0;
    this._lastX     = 0;
    this._lastY     = 0;
    this._strokePts = [];

    // Listeners
    this._strokeCb   = null;
    this._shapeCb    = null;
    this._layerCb    = null;
    this._cursorCb   = null;
    this._cursorTextCb = null;

    // Shape-detect arming (from AI system)
    this._shapeDetect = false;

    // Compose coalescing
    this._composeScheduled = false;
    // Cursor callback coalescing
    this._cursorScheduled  = false;
    this._cursorPendX = 0;
    this._cursorPendY = 0;

    this._installResize();
    this._installPointer();
    this._installKeys();

    this.addLayer('Layer 1');
    this.activeId = this.layers[0].id;
  }

  _holoPhaseNow() { return (performance.now() / 4000) % 1; }

  // ============ Resize / DPR ============
  _installResize() {
    const ro = new ResizeObserver(() => this._resize());
    ro.observe(this.refs.stage);
    this._resize();
  }

  _resize() {
    const rect = this.refs.stage.getBoundingClientRect();
    const cssW = Math.max(1, Math.floor(rect.width));
    const cssH = Math.max(1, Math.floor(rect.height));
    if (cssW === this.cssW && cssH === this.cssH) return;

    const oldW = this.cssW, oldH = this.cssH;
    this.cssW = cssW; this.cssH = cssH;
    const dpr = this.dpr;

    for (const c of [this.draw, this.overlay, this.refs.particle, this.refs.erase]) {
      c.width  = cssW * dpr;
      c.height = cssH * dpr;
    }

    // Resize layer canvases — keep existing pixels (paint old into new)
    for (const layer of this.layers) {
      if (oldW > 0 && oldH > 0) {
        const tmp = document.createElement('canvas');
        tmp.width  = layer.canvas.width;
        tmp.height = layer.canvas.height;
        tmp.getContext('2d').drawImage(layer.canvas, 0, 0);
        layer.canvas.width  = cssW * dpr;
        layer.canvas.height = cssH * dpr;
        layer.ctx = layer.canvas.getContext('2d');
        layer.ctx.drawImage(tmp, 0, 0, cssW * dpr, cssH * dpr);
      } else {
        layer.canvas.width  = cssW * dpr;
        layer.canvas.height = cssH * dpr;
        layer.ctx = layer.canvas.getContext('2d');
      }
    }

    this._compose();
  }

  // ============ Layers ============
  addLayer(name = `Layer ${this.layers.length + 1}`) {
    const id  = this._nextId++;
    const cv  = document.createElement('canvas');
    cv.width  = Math.max(1, this.cssW * this.dpr);
    cv.height = Math.max(1, this.cssH * this.dpr);
    const ctx = cv.getContext('2d');

    const layer = { id, name, visible: true, opacity: 1, canvas: cv, ctx };
    this.layers.push(layer);
    this.activeId = id;
    this._notifyLayers();
    return layer;
  }

  removeLayer(id) {
    const i = this.layers.findIndex(l => l.id === id);
    if (i < 0 || this.layers.length <= 1) return;
    this.layers.splice(i, 1);
    if (this.activeId === id) this.activeId = this.layers[Math.min(i, this.layers.length - 1)].id;
    this.undoStack = this.undoStack.filter(s => s.layerId !== id);
    this.redoStack = this.redoStack.filter(s => s.layerId !== id);
    this._notifyLayers();
    this._compose();
  }

  setActiveLayer(id) {
    if (this.layers.some(l => l.id === id)) {
      this.activeId = id;
      this._notifyLayers();
    }
  }

  toggleLayerVisible(id) {
    const l = this.layers.find(x => x.id === id);
    if (!l) return;
    l.visible = !l.visible;
    this._notifyLayers();
    this._compose();
  }

  moveLayer(id, dir) {
    const i = this.layers.findIndex(l => l.id === id);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= this.layers.length) return;
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this._notifyLayers();
    this._compose();
  }

  _getActiveLayer() { return this.layers.find(l => l.id === this.activeId); }

  // ============ Setters ============
  setTool(t) {
    if (!t) return;
    this.tool = t;
    this._notifyCursorText();
  }
  setColor(c)   { this.color = c; }
  setSize(n)    { this.size = Math.max(1, Math.min(80, n|0)); }
  setOpacity(o) { this.opacity = Math.max(0.05, Math.min(1, o)); }
  setGlow(b)    { this.glow = !!b; }
  setHoloFill(b){ this.holoFill = !!b; }
  setShapeDetect(b) { this._shapeDetect = !!b; }

  // ============ Listener hooks (used by app.js) ============
  onStroke(cb)      { this._strokeCb = cb; }
  onShape(cb)       { this._shapeCb  = cb; }
  onLayerChange(cb) { this._layerCb  = cb; this._notifyLayers(); }
  onCursor(cb)      { this._cursorCb = cb; }
  onCursorText(cb)  { this._cursorTextCb = cb; this._notifyCursorText(); }

  _notifyLayers() {
    if (this._layerCb) this._layerCb(this.layers.map(l => ({
      id: l.id, name: l.name, visible: l.visible, opacity: l.opacity,
      active: l.id === this.activeId
    })));
  }
  _notifyCursorText() {
    if (this._cursorTextCb) this._cursorTextCb(this.tool);
  }

  // ============ Pointer events ============
  _installPointer() {
    const el = this.draw;
    el.style.touchAction = 'none';

    el.addEventListener('pointerdown', this._onDown);
    el.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup',   this._onUp);
    window.addEventListener('pointercancel', this._onUp);
  }

  _toLocal(e) {
    const r = this.draw.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _onDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    this.draw.setPointerCapture?.(e.pointerId);
    const { x, y } = this._toLocal(e);
    this._drawing = true;
    this._startX = this._lastX = x;
    this._startY = this._lastY = y;
    this._strokePts = [{ x, y }];

    // snapshot the layer BEFORE the action
    this._actionSnapshot = this._snapshotActive();

    const tool = this.tool;
    if (tool === 'pen' || tool === 'brush' || tool === 'neon' || tool === 'eraser') {
      this._beginFreehand(x, y);
    } else if (tool === 'fill') {
      this._floodFill(x, y);
      this._commitAction();
    } else if (tool === 'text') {
      const txt = prompt('Enter text:', '');
      if (txt) this._drawText(txt, x, y);
      this._commitAction();
      this._drawing = false;
    }
    // shapes & select: drawn on pointerup using start/end
  };

  _scheduleCursor(x, y) {
    this._cursorPendX = x;
    this._cursorPendY = y;
    if (this._cursorScheduled || !this._cursorCb) return;
    this._cursorScheduled = true;
    requestAnimationFrame(() => {
      this._cursorScheduled = false;
      this._cursorCb(this._cursorPendX, this._cursorPendY);
    });
  }

  _onMove = (e) => {
    const { x, y } = this._toLocal(e);
    this._scheduleCursor(x, y);

    if (!this._drawing) return;

    const tool = this.tool;
    if (tool === 'pen' || tool === 'brush' || tool === 'neon' || tool === 'eraser') {
      this._extendFreehand(this._lastX, this._lastY, x, y);
      if (tool === 'neon' && this._strokeCb) this._strokeCb(x, y, this.color);
      this._lastX = x; this._lastY = y;
      this._strokePts.push({ x, y });
    } else if (this._isShape(tool)) {
      this._previewShape(this._startX, this._startY, x, y, tool);
    } else if (tool === 'select') {
      this._previewSelect(this._startX, this._startY, x, y);
    }
  };

  _onUp = (e) => {
    if (!this._drawing) return;
    const { x, y } = this._toLocal(e);
    const tool = this.tool;

    if (this._isShape(tool)) {
      this._commitShape(this._startX, this._startY, x, y, tool);
      this._clearOverlay();
      if (this._shapeCb) this._shapeCb({ tool, x0: this._startX, y0: this._startY, x1: x, y1: y });
    } else if (tool === 'pen' || tool === 'brush' || tool === 'neon' || tool === 'eraser') {
      // Shape detect: replace freehand with snapped shape
      if (this._shapeDetect && tool !== 'eraser' && this._strokePts.length > 8) {
        const snapped = this._detectShape(this._strokePts);
        if (snapped) {
          this._restoreSnapshot(this._actionSnapshot);          // erase the freehand
          this._actionSnapshot = this._snapshotActive();        // refresh snapshot
          this._commitShape(snapped.x0, snapped.y0, snapped.x1, snapped.y1, snapped.kind);
          if (this._shapeCb) this._shapeCb({ tool: snapped.kind, ...snapped, detected: true });
        }
      }
    } else if (tool === 'select') {
      this._clearOverlay();
    }

    this._commitAction();
    this._drawing = false;
    try { this.draw.releasePointerCapture?.(e.pointerId); } catch {}
  };

  _isShape(t) { return ['rect','circle','triangle','line','arrow','star'].includes(t); }

  // ============ Freehand drawing ============
  _strokeStyle(ctx) {
    const c = this.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = c;
    ctx.globalAlpha = this.opacity;

    if (this.tool === 'pen') {
      // Pen is the speed tool — no shadow at all, regardless of glow toggle.
      ctx.lineWidth = Math.max(1, this.size * 0.6);
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'source-over';
    } else if (this.tool === 'brush') {
      ctx.lineWidth = this.size * 1.2;
      ctx.shadowBlur = this.glow ? 6 : 0;
      ctx.shadowColor = c;
      ctx.globalCompositeOperation = 'source-over';
    } else if (this.tool === 'neon') {
      // Neon keeps its full glow — that's the point of the tool.
      ctx.lineWidth = this.size;
      ctx.shadowBlur = this.glow ? 18 : 6;
      ctx.shadowColor = c;
      ctx.globalCompositeOperation = 'lighter';
    } else if (this.tool === 'eraser') {
      ctx.lineWidth = this.size * 1.4;
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.globalAlpha = 1;
    }
  }

  _beginFreehand(x, y) {
    const L = this._getActiveLayer(); if (!L) return;
    const ctx = L.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    this._strokeStyle(ctx);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.01, y + 0.01);  // dot
    ctx.stroke();
    ctx.restore();
    this._compose();
  }

  _extendFreehand(x0, y0, x1, y1) {
    const L = this._getActiveLayer(); if (!L) return;
    const ctx = L.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    this._strokeStyle(ctx);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    // smooth with quadratic midpoint
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    ctx.quadraticCurveTo(x0, y0, mx, my);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
    this._compose();
  }

  // ============ Shape preview / commit ============
  _shapeStyle(ctx, kind) {
    const c = this.color;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, this.size);
    ctx.globalAlpha = this.opacity;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = this.glow ? 16 : 0;
    ctx.shadowColor = c;
    ctx.strokeStyle = c;

    if (this.holoFill) {
      const g = ctx.createLinearGradient(0, 0, this.cssW, this.cssH);
      const p = (this._holoPhaseNow() % 1);
      g.addColorStop(Math.max(0, p - 0.4), 'rgba(0,255,247,0.55)');
      g.addColorStop(p,                    'rgba(255,43,214,0.55)');
      g.addColorStop(Math.min(1, p + 0.4), 'rgba(180,0,255,0.55)');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = c + '33';   // ~20% alpha
    }
  }

  _previewShape(x0, y0, x1, y1, kind) {
    const ctx = this.octx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    this._shapeStyle(ctx, kind);
    this._drawShape(ctx, x0, y0, x1, y1, kind, true);
    ctx.restore();
  }

  _commitShape(x0, y0, x1, y1, kind) {
    const L = this._getActiveLayer(); if (!L) return;
    const ctx = L.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._shapeStyle(ctx, kind);
    this._drawShape(ctx, x0, y0, x1, y1, kind, false);
    ctx.restore();
    this._compose();
  }

  _drawShape(ctx, x0, y0, x1, y1, kind, isPreview) {
    if (kind === 'rect') {
      const x = Math.min(x0, x1), y = Math.min(y0, y1);
      const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
      if (this.holoFill || isPreview) ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    } else if (kind === 'circle') {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      else { ctx.arc(cx, cy, Math.max(rx, ry), 0, Math.PI * 2); }
      if (this.holoFill || isPreview) ctx.fill();
      ctx.stroke();
    } else if (kind === 'triangle') {
      const x = Math.min(x0, x1), y = Math.min(y0, y1);
      const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w,     y + h);
      ctx.lineTo(x,         y + h);
      ctx.closePath();
      if (this.holoFill || isPreview) ctx.fill();
      ctx.stroke();
    } else if (kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    } else if (kind === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const len = Math.max(10, this.size * 2.5);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - len * Math.cos(ang - Math.PI / 7), y1 - len * Math.sin(ang - Math.PI / 7));
      ctx.lineTo(x1 - len * Math.cos(ang + Math.PI / 7), y1 - len * Math.sin(ang + Math.PI / 7));
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (kind === 'star') {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const r1 = Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0)) / 2;
      const r2 = r1 * 0.42;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = (i % 2 === 0) ? r1 : r2;
        const a = (-Math.PI / 2) + i * Math.PI / 5;
        const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      if (this.holoFill || isPreview) ctx.fill();
      ctx.stroke();
    }
  }

  _previewSelect(x0, y0, x1, y1) {
    const ctx = this.octx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    ctx.strokeStyle = 'rgba(0,255,247,0.9)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 4]);
    const x = Math.min(x0, x1), y = Math.min(y0, y1);
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  _clearOverlay() {
    this.octx.save();
    this.octx.setTransform(1, 0, 0, 1, 0, 0);
    this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.octx.restore();
  }

  // ============ Text / Fill ============
  _drawText(txt, x, y) {
    const L = this._getActiveLayer(); if (!L) return;
    const ctx = L.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = this.glow ? 14 : 0;
    ctx.font = `${Math.max(14, this.size * 3)}px Orbitron, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(txt, x, y);
    ctx.restore();
    this._compose();
  }

  // Simple scanline flood fill on the active layer
  _floodFill(sx, sy) {
    const L = this._getActiveLayer(); if (!L) return;
    const w = L.canvas.width, h = L.canvas.height;
    const px = Math.floor(sx * this.dpr), py = Math.floor(sy * this.dpr);
    if (px < 0 || py < 0 || px >= w || py >= h) return;

    const img = L.ctx.getImageData(0, 0, w, h);
    const data = img.data;
    const idx = (x, y) => (y * w + x) * 4;

    const sr = data[idx(px, py)], sg = data[idx(px, py) + 1], sb = data[idx(px, py) + 2], sa = data[idx(px, py) + 3];

    const hex = this.color;
    const tr = parseInt(hex.slice(1, 3), 16);
    const tg = parseInt(hex.slice(3, 5), 16);
    const tb = parseInt(hex.slice(5, 7), 16);
    const ta = Math.round(255 * this.opacity);

    if (sr === tr && sg === tg && sb === tb && sa === ta) return;

    const match = (i) => {
      return Math.abs(data[i] - sr) < 8 && Math.abs(data[i+1] - sg) < 8 &&
             Math.abs(data[i+2] - sb) < 8 && Math.abs(data[i+3] - sa) < 8;
    };

    const stack = [[px, py]];
    let safety = w * h;
    while (stack.length && safety-- > 0) {
      const [x, y] = stack.pop();
      let xL = x;
      while (xL >= 0 && match(idx(xL, y))) xL--;
      xL++;
      let spanU = false, spanD = false;
      for (let xR = xL; xR < w && match(idx(xR, y)); xR++) {
        const i = idx(xR, y);
        data[i]   = tr; data[i+1] = tg; data[i+2] = tb; data[i+3] = ta;
        if (y > 0)     { const m = match(idx(xR, y - 1)); if (m && !spanU) { stack.push([xR, y - 1]); spanU = true; } else if (!m) spanU = false; }
        if (y < h - 1) { const m = match(idx(xR, y + 1)); if (m && !spanD) { stack.push([xR, y + 1]); spanD = true; } else if (!m) spanD = false; }
      }
    }

    L.ctx.putImageData(img, 0, 0);
    this._compose();
  }

  // ============ Shape detection (AI) ============
  _detectShape(pts) {
    if (pts.length < 8) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    }
    const w = maxX - minX, h = maxY - minY;
    if (w < 10 && h < 10) return null;

    const first = pts[0], last = pts[pts.length - 1];
    const closed = Math.hypot(first.x - last.x, first.y - last.y) < Math.max(w, h) * 0.25;

    // Path length
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y);

    if (!closed) {
      // line vs freehand: straightness
      const direct = Math.hypot(last.x - first.x, last.y - first.y);
      if (direct / len > 0.9) {
        return { kind: 'line', x0: first.x, y0: first.y, x1: last.x, y1: last.y };
      }
      return null;
    }

    // Closed: circle vs polygon. Use radius variance from centroid.
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let meanR = 0;
    for (const p of pts) meanR += Math.hypot(p.x - cx, p.y - cy);
    meanR /= pts.length;
    let varR = 0;
    for (const p of pts) {
      const d = Math.hypot(p.x - cx, p.y - cy) - meanR;
      varR += d * d;
    }
    varR /= pts.length;
    const stdR = Math.sqrt(varR);
    const circleScore = stdR / meanR;

    if (circleScore < 0.18) {
      return { kind: 'circle', x0: minX, y0: minY, x1: maxX, y1: maxY };
    }

    // Polygon: simplify and count corners
    const simp = ramerDouglasPeucker(pts, Math.max(w, h) * 0.06);
    const corners = simp.length - 1;  // closed

    if (corners <= 3) return { kind: 'triangle', x0: minX, y0: minY, x1: maxX, y1: maxY };
    if (corners >= 4 && corners <= 5 && Math.abs(w - h) / Math.max(w, h) < 0.4) {
      // could be square-ish — call rect
      return { kind: 'rect', x0: minX, y0: minY, x1: maxX, y1: maxY };
    }
    if (corners >= 8) return { kind: 'star', x0: minX, y0: minY, x1: maxX, y1: maxY };
    return { kind: 'rect', x0: minX, y0: minY, x1: maxX, y1: maxY };
  }

  // ============ History ============
  _snapshotActive() {
    const L = this._getActiveLayer();
    if (!L) return null;
    return { layerId: L.id, img: L.ctx.getImageData(0, 0, L.canvas.width, L.canvas.height) };
  }

  _restoreSnapshot(snap) {
    if (!snap) return;
    const L = this.layers.find(l => l.id === snap.layerId);
    if (!L) return;
    L.ctx.putImageData(snap.img, 0, 0);
    this._compose();
  }

  _commitAction() {
    if (!this._actionSnapshot) return;
    this.undoStack.push(this._actionSnapshot);
    if (this.undoStack.length > HISTORY_CAP) this.undoStack.shift();
    this.redoStack.length = 0;
    this._actionSnapshot = null;
  }

  undo() {
    const snap = this.undoStack.pop();
    if (!snap) return;
    const L = this.layers.find(l => l.id === snap.layerId);
    if (!L) return;
    const cur = { layerId: L.id, img: L.ctx.getImageData(0, 0, L.canvas.width, L.canvas.height) };
    L.ctx.putImageData(snap.img, 0, 0);
    this.redoStack.push(cur);
    this._compose();
  }

  redo() {
    const snap = this.redoStack.pop();
    if (!snap) return;
    const L = this.layers.find(l => l.id === snap.layerId);
    if (!L) return;
    const cur = { layerId: L.id, img: L.ctx.getImageData(0, 0, L.canvas.width, L.canvas.height) };
    L.ctx.putImageData(snap.img, 0, 0);
    this.undoStack.push(cur);
    this._compose();
  }

  // ============ Clear ============
  clearAll() {
    // snapshot every layer so undo restores everything
    const before = this.layers.map(L => ({
      layerId: L.id,
      img: L.ctx.getImageData(0, 0, L.canvas.width, L.canvas.height)
    }));
    for (const L of this.layers) L.ctx.clearRect(0, 0, L.canvas.width, L.canvas.height);
    // push them all (most-recent first so undo unwinds in reverse order)
    for (const s of before) {
      this.undoStack.push(s);
      if (this.undoStack.length > HISTORY_CAP) this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this._compose();
  }

  // ============ Composition ============
  _scheduleCompose() {
    if (this._composeScheduled) return;
    this._composeScheduled = true;
    requestAnimationFrame(() => {
      this._composeScheduled = false;
      this._composeNow();
    });
  }

  _compose() { this._scheduleCompose(); }   // legacy alias used by hot paths

  _composeNow() {
    const c = this.draw;
    this.dctx.save();
    this.dctx.setTransform(1, 0, 0, 1, 0, 0);
    this.dctx.clearRect(0, 0, c.width, c.height);
    this.dctx.globalCompositeOperation = 'source-over';
    for (const L of this.layers) {
      if (!L.visible) continue;
      this.dctx.globalAlpha = L.opacity;
      this.dctx.drawImage(L.canvas, 0, 0);
    }
    this.dctx.restore();
  }

  // ============ Keyboard ============
  _installKeys() {
    window.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') { e.preventDefault(); this.undo();  this._notifyLayers(); return; }
        if (e.code === 'KeyY') { e.preventDefault(); this.redo();  this._notifyLayers(); return; }
      } else {
        const t2 = SHORTCUTS[e.code];
        if (t2) {
          e.preventDefault();
          this.setTool(t2);
          window.dispatchEvent(new CustomEvent('hs:toolchange', { detail: t2 }));
        }
      }
    });
  }

  // ============ Public ============
  getMainCanvas() { return this.draw; }
  getLayerCount() { return this.layers.length; }

  // Gesture-driven drawing (stage-local CSS px coordinates)
  gestureDown(x, y) {
    if (this._drawing) return;
    this._drawing = true;
    this._startX = this._lastX = x;
    this._startY = this._lastY = y;
    this._strokePts = [{ x, y }];
    this._actionSnapshot = this._snapshotActive();
    this._beginFreehand(x, y);
    this._scheduleCursor(x, y);
  }
  gestureMove(x, y) {
    this._scheduleCursor(x, y);
    if (!this._drawing) return;
    this._extendFreehand(this._lastX, this._lastY, x, y);
    if (this.tool === 'neon' && this._strokeCb) this._strokeCb(x, y, this.color);
    this._lastX = x; this._lastY = y;
    this._strokePts.push({ x, y });
  }
  gestureUp() {
    if (!this._drawing) return;
    if (this._shapeDetect && this.tool !== 'eraser' && this._strokePts.length > 8) {
      const snapped = this._detectShape(this._strokePts);
      if (snapped) {
        this._restoreSnapshot(this._actionSnapshot);
        this._actionSnapshot = this._snapshotActive();
        this._commitShape(snapped.x0, snapped.y0, snapped.x1, snapped.y1, snapped.kind);
        if (this._shapeCb) this._shapeCb({ tool: snapped.kind, ...snapped, detected: true });
      }
    }
    this._commitAction();
    this._drawing = false;
  }
}

// ---- helpers ----

function ramerDouglasPeucker(points, epsilon) {
  if (points.length < 3) return points.slice();
  const keep = new Array(points.length).fill(false);
  keep[0] = true; keep[points.length - 1] = true;

  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const ax = points[a].x, ay = points[a].y;
    const bx = points[b].x, by = points[b].y;
    const dx = bx - ax, dy = by - ay;
    const segLen2 = dx * dx + dy * dy || 1;

    for (let i = a + 1; i < b; i++) {
      const px = points[i].x - ax, py = points[i].y - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / segLen2));
      const projX = ax + t * dx, projY = ay + t * dy;
      const d = Math.hypot(points[i].x - projX, points[i].y - projY);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > epsilon && idx !== -1) {
      keep[idx] = true;
      stack.push([a, idx], [idx, b]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}
