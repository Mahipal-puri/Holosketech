// =============================================================
// HoloSketch AI — gesture-system.js
//
// MediaPipe Tasks Vision HandLandmarker (the new, GPU-accelerated API).
// Runs ~2–3× faster than the legacy @mediapipe/hands script. Falls back
// gracefully to CPU delegate when WebGL isn't available.
//
// Loads the library dynamically (only when the user clicks "Enable Camera"),
// so a cold page load stays fast.
// =============================================================

const TASKS_VISION_VERSION = '0.10.14';
const TASKS_VISION_MODULE  = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/vision_bundle.mjs`;
const TASKS_VISION_WASM    = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const TIP   = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const PIP   = { thumb: 3, index: 6, middle: 10, ring: 14, pinky: 18 };
const MCP   = { thumb: 2, index: 5, middle: 9,  ring: 13, pinky: 17 };
const WRIST = 0;

const PALETTE  = ['#00fff7', '#b400ff', '#ff2bd6', '#39ff14', '#ffcb05', '#ff5e00', '#ffffff'];
const TOOLS    = ['pen', 'brush', 'neon', 'eraser'];
const ALPHA    = 0.60;
const STABLE_F = 2;
const PALM_DEBOUNCE_MS = 1400;

let _modulePromise = null;
function loadTasksVision() {
  if (!_modulePromise) {
    _modulePromise = import(/* @vite-ignore */ TASKS_VISION_MODULE);
  }
  return _modulePromise;
}

export class GestureSystem {
  constructor(video, camCanvas) {
    this.video = video;
    this.cv    = camCanvas;
    this.ctx   = camCanvas.getContext('2d');
    this.active = false;

    this._cb       = null;
    this._stateCb  = null;
    this._stream   = null;
    this._landmarker = null;
    this._rafId    = 0;

    this._smooth        = null;
    this._gestureBuf    = [];
    this._lastStable    = 'none';
    this._lastEmitted   = 'none';
    this._strokeActive  = false;
    this._lastStrokeP   = null;
    this._colorIdx      = 0;
    this._toolIdx       = 0;
    this._lastPalmFire  = 0;
    this._mpFrameCount  = 0;
    this._mpSkip        = 2;       // every 3rd frame; Tasks Vision is fast enough to bring this back down
    this._lastInferTs   = -1;
  }

  onGesture(cb) { this._cb = cb; }
  onState(cb)   { this._stateCb = cb; }

  async start() {
    if (this.active) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._emitState('error', 'Camera not supported on this browser');
      throw new Error('getUserMedia unavailable');
    }

    // ---- 1. Camera permission + front-facing stream ----
    try {
      this._stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width:  { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 30, max: 30 }
        },
        audio: false
      });
    } catch (err) {
      this._emitState('error', this._mapError(err));
      throw err;
    }

    this.video.srcObject = this._stream;
    this.video.setAttribute('playsinline', 'true');
    try { await this.video.play(); } catch {}

    // ---- 2. Tasks Vision HandLandmarker ----
    this._emitState('online', 'loading model…');
    try {
      const { HandLandmarker, FilesetResolver } = await loadTasksVision();
      const vision = await FilesetResolver.forVisionTasks(TASKS_VISION_WASM);
      // Try GPU first; fall back to CPU automatically inside MediaPipe if WebGL unavailable.
      this._landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: 'GPU'
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence:  0.4,
        minTrackingConfidence:      0.4
      });
    } catch (err) {
      this._teardownStream();
      this._emitState('error', 'Model load failed: ' + (err.message || err));
      throw err;
    }

    this.active = true;
    this._mpFrameCount = 0;
    this._lastInferTs  = -1;
    this._rafId = requestAnimationFrame(this._tick);
    this._emitState('online', 'tracking');
  }

  stop() {
    this.active = false;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;

    if (this._landmarker) {
      try { this._landmarker.close(); } catch {}
      this._landmarker = null;
    }
    this._teardownStream();
    this._smooth = null;
    this._gestureBuf.length = 0;
    this._lastStable = 'none';
    this._strokeActive = false;
    this._lastStrokeP = null;
    this.ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    this._emitState('offline', '');
  }

  _teardownStream() {
    if (this._stream) {
      try { this._stream.getTracks().forEach(t => t.stop()); } catch {}
      this._stream = null;
    }
    if (this.video) {
      try { this.video.srcObject = null; } catch {}
    }
  }

  _mapError(err) {
    const n = err && err.name;
    if (n === 'NotAllowedError'  || n === 'SecurityError')        return 'Permission denied';
    if (n === 'NotFoundError'    || n === 'OverconstrainedError') return 'No front camera found';
    if (n === 'NotReadableError' || n === 'AbortError')           return 'Camera in use by another app';
    if (n === 'TypeError')                                        return 'Camera requires https or localhost';
    return (err && err.message) || 'Unknown camera error';
  }

  _emitState(s, info) { if (this._stateCb) this._stateCb(s, info); }
  _emit(g, payload)   { if (this._cb)      this._cb(g, payload); }

  // ============================================================
  // Frame pump — paints the selfie preview every animation frame
  // and runs HandLandmarker inference at the throttled rate.
  // ============================================================
  _tick = () => {
    if (!this.active) return;
    if (this.video.readyState >= 2) {
      this._paintVideoFrame();

      const doInfer = (this._mpFrameCount++ % (this._mpSkip + 1)) === 0;
      if (doInfer && this._landmarker) {
        // Tasks Vision requires monotonically increasing timestamps.
        let ts = performance.now();
        if (ts <= this._lastInferTs) ts = this._lastInferTs + 1;
        this._lastInferTs = ts;

        let results;
        try {
          results = this._landmarker.detectForVideo(this.video, ts);
        } catch (err) {
          // Detection occasionally throws on tab-resume; just skip this frame.
          results = null;
        }
        if (results) this._processResults(results.landmarks || []);
      }
    }
    this._rafId = requestAnimationFrame(this._tick);
  };

  // Paint the camera frame (mirrored selfie view) onto the cam canvas.
  _paintVideoFrame() {
    const ctx = this.ctx;
    const W = this.cv.width, H = this.cv.height;
    if (this.video.readyState < 2) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, 0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0, 10, 20, 0.28)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // ============================================================
  // Process landmark results — applies smoothing, classification,
  // and emits gesture events.
  // ============================================================
  _processResults(hands) {
    if (!hands || !hands.length) {
      this._smooth = null;
      this._gestureBuf.length = 0;
      if (this._strokeActive) {
        this._strokeActive = false;
        this._emit('point-end', this._lastStrokeP);
        this._lastStrokeP = null;
      }
      if (this._lastEmitted !== 'none') {
        this._lastEmitted = 'none';
        this._emit('none', null);
      }
      return;
    }

    const raw = hands[0];

    // ---- EMA smoothing ----
    if (!this._smooth) {
      this._smooth = raw.map(p => ({ x: p.x, y: p.y, z: p.z || 0 }));
    } else {
      for (let i = 0; i < raw.length; i++) {
        this._smooth[i].x = ALPHA * raw[i].x + (1 - ALPHA) * this._smooth[i].x;
        this._smooth[i].y = ALPHA * raw[i].y + (1 - ALPHA) * this._smooth[i].y;
      }
    }
    const lm = this._smooth;

    // ---- Draw landmarks atop the video frame ----
    this._drawLandmarks(lm);

    // ---- Classify gesture ----
    const ext = {
      index:  fingerExtended(lm, MCP.index,  PIP.index,  TIP.index),
      middle: fingerExtended(lm, MCP.middle, PIP.middle, TIP.middle),
      ring:   fingerExtended(lm, MCP.ring,   PIP.ring,   TIP.ring),
      pinky:  fingerExtended(lm, MCP.pinky,  PIP.pinky,  TIP.pinky)
    };
    const palmSize  = Math.hypot(lm[MCP.index].x - lm[MCP.pinky].x, lm[MCP.index].y - lm[MCP.pinky].y);
    const pinchDist = Math.hypot(lm[TIP.thumb].x - lm[TIP.index].x, lm[TIP.thumb].y - lm[TIP.index].y);
    const pinchRatio = pinchDist / Math.max(0.001, palmSize);
    const isPinch    = pinchRatio < 0.55;

    let gesture = 'none';
    if (ext.index && ext.middle && ext.ring && ext.pinky)            gesture = 'palm';
    else if (ext.index && ext.middle && !ext.ring && !ext.pinky)     gesture = 'peace';
    else if (isPinch && !ext.middle && !ext.ring && !ext.pinky)      gesture = 'pinch';
    else if (ext.index && !ext.middle && !ext.ring && !ext.pinky)    gesture = 'point';

    // Hysteresis
    this._gestureBuf.push(gesture);
    if (this._gestureBuf.length > STABLE_F) this._gestureBuf.shift();
    let stable;
    if (this._gestureBuf.length === STABLE_F && this._gestureBuf.every(g => g === gesture)) {
      stable = gesture;
      this._lastStable = stable;
    } else {
      stable = this._lastStable;
    }

    // Index-tip position in draw-canvas space (mirrored)
    const ix = 1 - lm[TIP.index].x;
    const iy = lm[TIP.index].y;
    const now = performance.now();

    if (stable === 'palm') {
      if (now - this._lastPalmFire > PALM_DEBOUNCE_MS) {
        this._lastPalmFire = now;
        this._emit('palm', { x: ix, y: iy });
        this._lastEmitted = 'palm';
      }
      if (this._strokeActive) {
        this._strokeActive = false;
        this._emit('point-end', this._lastStrokeP);
        this._lastStrokeP = null;
      }
    } else if (stable === 'pinch') {
      if (this._lastEmitted !== 'pinch') {
        this._colorIdx = (this._colorIdx + 1) % PALETTE.length;
        this._emit('pinch', { color: PALETTE[this._colorIdx] });
        this._lastEmitted = 'pinch';
      }
      if (this._strokeActive) {
        this._strokeActive = false;
        this._emit('point-end', this._lastStrokeP);
        this._lastStrokeP = null;
      }
    } else if (stable === 'peace') {
      if (this._lastEmitted !== 'peace') {
        this._toolIdx = (this._toolIdx + 1) % TOOLS.length;
        this._emit('peace', { tool: TOOLS[this._toolIdx] });
        this._lastEmitted = 'peace';
      }
      if (this._strokeActive) {
        this._strokeActive = false;
        this._emit('point-end', this._lastStrokeP);
        this._lastStrokeP = null;
      }
    } else if (stable === 'point') {
      const p = { x: ix, y: iy };
      if (!this._strokeActive) {
        this._strokeActive = true;
        this._emit('point-start', p);
        this._lastEmitted = 'point';
      } else {
        this._emit('point-move', { ...p, prev: this._lastStrokeP });
      }
      this._lastStrokeP = p;
    } else {
      if (this._strokeActive) {
        this._strokeActive = false;
        this._emit('point-end', this._lastStrokeP);
        this._lastStrokeP = null;
      }
      this._lastEmitted = 'none';
    }
  }

  _drawLandmarks(lm) {
    const ctx = this.ctx;
    const W = this.cv.width, H = this.cv.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(W, 0); ctx.scale(-1, 1);

    const conn = [
      [0,1],[1,2],[2,3],[3,4],
      [0,5],[5,6],[6,7],[7,8],
      [5,9],[9,10],[10,11],[11,12],
      [9,13],[13,14],[14,15],[15,16],
      [13,17],[17,18],[18,19],[19,20],
      [0,17]
    ];
    ctx.strokeStyle = 'rgba(0,255,247,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of conn) {
      ctx.moveTo(lm[a].x * W, lm[a].y * H);
      ctx.lineTo(lm[b].x * W, lm[b].y * H);
    }
    ctx.stroke();

    for (let i = 0; i < lm.length; i++) {
      const p = lm[i];
      const isTip = (i === TIP.index || i === TIP.thumb || i === TIP.middle || i === TIP.ring || i === TIP.pinky);
      ctx.fillStyle = isTip ? '#ff2bd6' : '#00fff7';
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, isTip ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ============================================================
// Helpers
// ============================================================

function fingerExtended(lm, mcpIdx, pipIdx, tipIdx) {
  const ax = lm[mcpIdx].x - lm[pipIdx].x;
  const ay = lm[mcpIdx].y - lm[pipIdx].y;
  const bx = lm[tipIdx].x - lm[pipIdx].x;
  const by = lm[tipIdx].y - lm[pipIdx].y;
  const dot = ax * bx + ay * by;
  const cos = dot / (Math.hypot(ax, ay) * Math.hypot(bx, by) + 1e-6);
  return cos < -0.3;
}
