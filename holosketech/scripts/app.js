// =============================================================
// HoloSketch AI — app.js
// Bootstrap: wires Canvas, Particle, Gesture, AI, Export systems
// to the DOM toolbar / panels.
// =============================================================

import { CanvasEngine }    from './canvas-engine.js';
import { ParticleEngine }  from './particle-engine.js';
import { GestureSystem }   from './gesture-system.js';
import { AISystem }        from './ai-system.js';
import { ExportSystem }    from './export-system.js';

// ---- DOM refs ----
const $  = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const stage    = $('stage');
const draw     = $('draw-canvas');
const overlay  = $('overlay-canvas');
const particle = $('particle-canvas');
const erase    = $('erase-canvas');
const cam      = $('cam-canvas');
const video    = $('cam-video');

const toolbar      = $('toolbar');
const sizeIn       = $('size');
const sizeVal      = $('size-val');
const opacityIn    = $('opacity');
const opacityVal   = $('opacity-val');
const glowIn       = $('glow');
const holoIn       = $('holo-fill');
const colorIn      = $('color');
const swatches     = $('swatches');

const layerList    = $('layer-list');
const layerAdd     = $('layer-add');
const layerDel     = $('layer-del');
const layerUp      = $('layer-up');
const layerDn      = $('layer-dn');

const hudTool      = $('hud-tool');
const hudColor     = $('hud-color');
const hudSize      = $('hud-size');
const hudLayer     = $('hud-layer');
const hudGesture   = $('hud-gesture');
const hudFPS       = $('hud-fps');
const hudCursor    = $('hud-cursor');
const hudWarn      = $('hud-warn');
const suggestionEl = $('suggestion');
const statusDot    = $('status-dot');
const cursorHint   = $('cursor-hint');

const undoBtn      = $('undo');
const redoBtn      = $('redo');
const aiBeautify   = $('ai-beautify');
const aiSuggest    = $('ai-suggest');
const aiShape      = $('ai-shape');

const expPNG       = $('export-png');
const expJPG       = $('export-jpg');
const expSVG       = $('export-svg');
const expCopy      = $('export-copy');
const clearBtn     = $('clear-all');

const gestureBtn   = $('gesture-toggle');
const toastEl      = $('toast');

// ---- Toast helper ----
let _toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// ---- Construct subsystems ----
const engine = new CanvasEngine({ stage, draw, overlay, particle, erase });
const particles = new ParticleEngine(particle, erase);
const gestures  = new GestureSystem(video, cam);
const ai        = new AISystem(engine, suggestionEl, toast);
const exporter  = new ExportSystem(engine, toast);

// ---- Tool buttons ----
function setActiveTool(t) {
  for (const btn of $$('.tool-btn[data-tool]', toolbar)) {
    btn.setAttribute('aria-pressed', btn.dataset.tool === t ? 'true' : 'false');
  }
  hudTool.textContent = labelFor(t);
}
function labelFor(t) {
  const map = { pen:'Pen', brush:'Brush', neon:'Neon', eraser:'Eraser',
    rect:'Rectangle', circle:'Circle', triangle:'Triangle', line:'Line',
    arrow:'Arrow', star:'Star', fill:'Fill', text:'Text', select:'Select' };
  return map[t] || t;
}

toolbar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tool-btn[data-tool]');
  if (!btn) return;
  const t = btn.dataset.tool;
  engine.setTool(t);
  setActiveTool(t);
});

// Engine-driven tool change (keyboard shortcuts)
window.addEventListener('hs:toolchange', (e) => setActiveTool(e.detail));

// ---- Color ----
function setActiveColor(c) {
  engine.setColor(c);
  colorIn.value = c;
  hudColor.innerHTML = `<span class="hud-color-swatch" style="background:${c}"></span>${c.toUpperCase()}`;
  for (const sw of $$('.swatch', swatches)) {
    sw.setAttribute('aria-pressed', sw.dataset.color.toLowerCase() === c.toLowerCase() ? 'true' : 'false');
  }
}
swatches.addEventListener('click', (e) => {
  const sw = e.target.closest('.swatch');
  if (!sw) return;
  setActiveColor(sw.dataset.color);
});
colorIn.addEventListener('input', () => setActiveColor(colorIn.value));

// ---- Sliders / toggles ----
sizeIn.addEventListener('input', () => {
  engine.setSize(+sizeIn.value);
  sizeVal.textContent = sizeIn.value;
  hudSize.textContent = sizeIn.value + ' px';
});
opacityIn.addEventListener('input', () => {
  const v = +opacityIn.value;
  engine.setOpacity(v / 100);
  opacityVal.textContent = v;
});
glowIn.addEventListener('change', () => engine.setGlow(glowIn.checked));
holoIn.addEventListener('change', () => engine.setHoloFill(holoIn.checked));

// ---- Undo / redo ----
undoBtn.addEventListener('click', () => { engine.undo(); renderLayers(engine.layers); });
redoBtn.addEventListener('click', () => { engine.redo(); renderLayers(engine.layers); });

// ---- AI buttons ----
aiBeautify.addEventListener('click', () => ai.beautify());
aiSuggest .addEventListener('click', () => ai.suggest(false));
aiShape   .addEventListener('click', () => {
  const on = ai.toggleShapeDetect();
  aiShape.setAttribute('aria-pressed', on ? 'true' : 'false');
});

// ---- Export ----
expPNG .addEventListener('click', () => exporter.exportPNG());
expJPG .addEventListener('click', () => exporter.exportJPG());
expSVG .addEventListener('click', () => exporter.exportSVG());
expCopy.addEventListener('click', () => exporter.copyToClipboard());

// ---- Clear ----
clearBtn.addEventListener('click', () => {
  if (!confirm('Clear all layers? Undoable.')) return;
  engine.clearAll();
  particles.emitShockwave(stage.clientWidth / 2, stage.clientHeight / 2);
  fireHudWarn();
});

// ---- Layers UI ----
function renderLayers(layers) {
  layerList.innerHTML = '';
  // top of UI = top of stack visually = last in array
  [...layers].reverse().forEach(l => {
    const li = document.createElement('li');
    li.dataset.id = l.id;
    if (l.active) li.classList.add('active');
    li.innerHTML = `
      <button class="l-vis" title="Toggle visibility">${l.visible ? '◉' : '◌'}</button>
      <span class="l-name">${escapeHtml(l.name)}</span>
      <span class="l-thumb"></span>
    `;
    li.addEventListener('click', (e) => {
      if (e.target.closest('.l-vis')) {
        engine.toggleLayerVisible(l.id);
      } else {
        engine.setActiveLayer(l.id);
      }
    });
    layerList.appendChild(li);
  });
  const active = layers.find(l => l.active);
  if (active) hudLayer.textContent = active.name;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

layerAdd.addEventListener('click', () => engine.addLayer());
layerDel.addEventListener('click', () => engine.removeLayer(engine.activeId));
layerUp .addEventListener('click', () => engine.moveLayer(engine.activeId,  1));
layerDn .addEventListener('click', () => engine.moveLayer(engine.activeId, -1));

engine.onLayerChange(renderLayers);

// ---- Engine cursor + neon trail ----
engine.onCursor((x, y) => {
  const r = stage.getBoundingClientRect();
  cursorHint.style.left = (x) + 'px';
  cursorHint.style.top  = (y) + 'px';
  hudCursor.textContent = `${x.toFixed(0)} , ${y.toFixed(0)}`;
});
engine.onStroke((x, y, color) => particles.emitTrail(x, y, color, 3));
engine.onCursorText((t) => hudTool.textContent = labelFor(t));

// ---- FPS (dedicated lightweight RAF, decoupled from particle engine) ----
(function fpsLoop() {
  let last = performance.now();
  let ema  = 60;
  let lastDisplayed = -1;
  function tick(t) {
    const dt = t - last; last = t;
    if (dt > 0 && dt < 250) {              // ignore tab-resume spikes
      ema = ema * 0.92 + (1000 / dt) * 0.08;
    }
    const v = Math.round(ema);
    if (v !== lastDisplayed) {
      hudFPS.textContent = v;
      lastDisplayed = v;
    }
    if (document.visibilityState === 'visible') {
      requestAnimationFrame(tick);
    } else {
      // resume when visible again
      document.addEventListener('visibilitychange', resume, { once: true });
    }
  }
  function resume() {
    last = performance.now();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

// ---- HUD warn flash ----
function fireHudWarn() {
  hudWarn.classList.remove('fire');
  void hudWarn.offsetWidth;
  hudWarn.classList.add('fire');
}

// ---- Gestures ----
gestures.onState((state, info) => {
  if (state === 'online') {
    hudGesture.textContent = 'Tracking';
    statusDot.style.background = 'var(--neon-green)';
    statusDot.style.boxShadow = '0 0 10px var(--neon-green)';
    gestureBtn.textContent = 'Stop Camera';
    gestureBtn.classList.add('armed');
  } else if (state === 'error') {
    hudGesture.textContent = 'Error: ' + info;
    gestureBtn.textContent = 'Enable Camera';
    gestureBtn.classList.remove('armed');
    toast('Camera error: ' + info);
  } else {
    hudGesture.textContent = 'Offline';
    statusDot.style.background = 'var(--neon-cyan)';
    statusDot.style.boxShadow = '0 0 12px var(--neon-cyan)';
    gestureBtn.textContent = 'Enable Camera';
    gestureBtn.classList.remove('armed');
  }
});

// Gesture-driven stroke interpolation —
// MediaPipe runs at ~8 fps (skip=2 of 24 fps camera), but browser RAF is ~60 fps.
// We lerp the drawing cursor toward the most recent gesture sample each frame
// so strokes look smooth instead of dot-to-dot.
let _gCur = null, _gTarget = null, _gRaf = null;
function _gestureLerpTick() {
  _gRaf = null;
  if (!_gTarget || !_gCur) return;
  const dx = _gTarget.x - _gCur.x;
  const dy = _gTarget.y - _gCur.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5) {
    _gCur.x = _gTarget.x; _gCur.y = _gTarget.y;
    engine.gestureMove(_gCur.x, _gCur.y);
    return;
  }
  _gCur.x += dx * 0.35;
  _gCur.y += dy * 0.35;
  engine.gestureMove(_gCur.x, _gCur.y);
  _gRaf = requestAnimationFrame(_gestureLerpTick);
}
function _kickGestureLerp() {
  if (_gRaf) return;
  _gRaf = requestAnimationFrame(_gestureLerpTick);
}

gestures.onGesture((g, payload) => {
  if (g === 'none') {
    if (gestures.active) hudGesture.textContent = 'Searching…';
    return;
  } else if (gestures.active) {
    const labels = { palm:'🖐 Palm', pinch:'✊ Pinch', peace:'✌ Peace',
      'point-start':'☝ Draw', 'point-move':'☝ Draw', 'point-end':'☝ Lift' };
    hudGesture.textContent = labels[g] || 'Tracking';
  }
  if (g === 'palm') {
    engine.clearAll();
    particles.emitShockwave(stage.clientWidth / 2, stage.clientHeight / 2);
    fireHudWarn();
    toast('🖐 Palm erase — canvas wiped');
  } else if (g === 'pinch' && payload?.color) {
    setActiveColor(payload.color);
    toast('✊ Color → ' + payload.color);
  } else if (g === 'peace' && payload?.tool) {
    engine.setTool(payload.tool);
    setActiveTool(payload.tool);
    toast('✌ Tool → ' + labelFor(payload.tool));
  } else if (g === 'point-start') {
    const x = payload.x * stage.clientWidth;
    const y = payload.y * stage.clientHeight;
    _gCur = { x, y };
    _gTarget = null;
    engine.gestureDown(x, y);
  } else if (g === 'point-move') {
    const x = payload.x * stage.clientWidth;
    const y = payload.y * stage.clientHeight;
    if (!_gCur) _gCur = { x, y };
    _gTarget = { x, y };
    _kickGestureLerp();
  } else if (g === 'point-end') {
    if (_gTarget && _gCur) engine.gestureMove(_gTarget.x, _gTarget.y);
    _gCur = null; _gTarget = null;
    if (_gRaf) { cancelAnimationFrame(_gRaf); _gRaf = null; }
    engine.gestureUp();
  }
});

gestureBtn.addEventListener('click', async () => {
  if (gestureBtn.disabled) return;
  if (gestures.active) {
    gestures.stop();
    return;
  }
  gestureBtn.disabled = true;
  gestureBtn.textContent = 'Starting…';
  try {
    await gestures.start();
  } catch (err) {
    // state callback already updated label + toasted error
  } finally {
    gestureBtn.disabled = false;
  }
});

// (Stage cursor position is updated via engine.onCursor, which is RAF-throttled.)

// ---- Initial UI state sync ----
setActiveTool('pen');
setActiveColor('#00fff7');
engine.setSize(+sizeIn.value);
engine.setOpacity(+opacityIn.value / 100);
engine.setGlow(glowIn.checked);
engine.setHoloFill(holoIn.checked);
hudSize.textContent = sizeIn.value + ' px';

// ---- Splash boot suggestion ----
setTimeout(() => toast('HoloSketch AI online — draw anywhere'), 600);
