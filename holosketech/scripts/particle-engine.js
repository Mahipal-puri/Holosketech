// =============================================================
// HoloSketch AI — particle-engine.js
// Particle pool with cached glow sprites + on-demand RAF.
// =============================================================

const IS_MOBILE = (() => {
  if (typeof navigator === 'undefined') return false;
  if (navigator.userAgentData?.mobile) return true;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
})();
const POOL_CAP        = IS_MOBILE ? 1000 : 1800;
const SHOCKWAVE_COUNT = IS_MOBILE ? 140  : 220;

const SPRITE_SIZE = 64;
const SPRITE_PALETTE = [
  '#00fff7','#ff2bd6','#b400ff','#39ff14','#ffcb05','#ff5e00','#ffffff'
];

function buildSprite(color) {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE_SIZE;
  const ctx = c.getContext('2d');
  const cx = SPRITE_SIZE / 2;
  const g = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0,    hexToRgba(color, 1.0));
  g.addColorStop(0.35, hexToRgba(color, 0.55));
  g.addColorStop(1,    hexToRgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return c;
}

export class ParticleEngine {
  constructor(particleCanvas, eraseCanvas) {
    this.pcv = particleCanvas;
    this.pctx = particleCanvas.getContext('2d');
    this.ecv = eraseCanvas;
    this.ectx = eraseCanvas.getContext('2d');

    this.dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));

    /** @type {Array<{x:number,y:number,vx:number,vy:number,life:number,maxLife:number,color:string,size:number}>} */
    this.particles = [];
    /** @type {Array<{cx:number,cy:number,r:number,maxR:number,life:number,maxLife:number,color:string}>} */
    this.rings     = [];

    this._sprites = new Map(SPRITE_PALETTE.map(c => [c.toLowerCase(), buildSprite(c)]));

    this._fps    = 60;
    this._lastT  = performance.now();
    this._fpsCb  = null;

    this._raf    = null;
  }

  setFPS(cb) { this._fpsCb = cb; }

  _spriteFor(color) {
    const key = color.toLowerCase();
    let s = this._sprites.get(key);
    if (!s) {
      s = buildSprite(color);
      this._sprites.set(key, s);
    }
    return s;
  }

  // ---- emit ----

  emitTrail(x, y, color, count = 4) {
    for (let i = 0; i < count; i++) {
      const a  = Math.random() * Math.PI * 2;
      const sp = Math.random() * 1.2 + 0.2;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        maxLife: 50 + Math.random() * 30,
        color,
        size: Math.random() * 2.2 + 0.8
      });
    }
    this._capPool();
    this._kick();
  }

  emitBurst(x, y, color = '#00fff7', count = 60, speed = 5) {
    for (let i = 0; i < count; i++) {
      const a  = Math.random() * Math.PI * 2;
      const sp = Math.random() * speed + 1;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        maxLife: 60 + Math.random() * 60,
        color,
        size: Math.random() * 3 + 1.4
      });
    }
    this._capPool();
    this._kick();
  }

  emitShockwave(cx, cy) {
    const colors = ['#00fff7', '#ff2bd6', '#b400ff', '#39ff14', '#ffffff'];
    for (let i = 0; i < SHOCKWAVE_COUNT; i++) {
      const a  = Math.random() * Math.PI * 2;
      const sp = Math.random() * 7 + 2;
      this.particles.push({
        x: cx, y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        maxLife: 70 + Math.random() * 50,
        color: colors[(Math.random() * colors.length) | 0],
        size: Math.random() * 3.5 + 1.6
      });
    }
    const ringColors = ['#00fff7', '#ff2bd6', '#b400ff'];
    const r0 = Math.min(this.pcv.width, this.pcv.height) / this.dpr;
    for (let i = 0; i < 3; i++) {
      this.rings.push({
        cx, cy,
        r: 0,
        maxR: r0 * (0.6 + i * 0.25),
        life: 0,
        maxLife: 60 + i * 12,
        color: ringColors[i]
      });
    }
    this._capPool();
    this._kick();
  }

  _capPool() {
    if (this.particles.length > POOL_CAP) this.particles.splice(0, this.particles.length - POOL_CAP);
  }

  clear() {
    this.particles.length = 0;
    this.rings.length = 0;
    this._wipe();
  }

  _wipe() {
    this.pctx.save();
    this.pctx.setTransform(1, 0, 0, 1, 0, 0);
    this.pctx.clearRect(0, 0, this.pcv.width, this.pcv.height);
    this.pctx.restore();
    this.ectx.save();
    this.ectx.setTransform(1, 0, 0, 1, 0, 0);
    this.ectx.clearRect(0, 0, this.ecv.width, this.ecv.height);
    this.ectx.restore();
  }

  _needsTick() { return this.particles.length > 0 || this.rings.length > 0; }

  _kick() {
    if (this._raf) return;
    this._lastT = performance.now();
    this._raf = requestAnimationFrame(this._tick);
  }

  // ---- tick ----
  _tick = (t) => {
    const dt = t - this._lastT;
    this._lastT = t;
    this._fps = this._fps * 0.92 + (1000 / Math.max(1, dt)) * 0.08;
    if (this._fpsCb) this._fpsCb(this._fps);

    // ---- update ----
    const decay = 0.965;
    for (const p of this.particles) {
      p.vx *= decay; p.vy *= decay;
      p.x  += p.vx;  p.y  += p.vy;
      p.life++;
    }
    for (const r of this.rings) { r.life++; r.r = (r.life / r.maxLife) * r.maxR; }

    this.particles = this.particles.filter(p => p.life < p.maxLife);
    this.rings     = this.rings.filter(r => r.life < r.maxLife);

    // ---- render particles via cached sprites ----
    const pctx = this.pctx;
    pctx.save();
    pctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.pcv.width  / this.dpr;
    const H = this.pcv.height / this.dpr;

    // trail fade
    pctx.globalCompositeOperation = 'destination-out';
    pctx.fillStyle = 'rgba(0,0,0,0.22)';
    pctx.fillRect(0, 0, W, H);

    pctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const t01 = 1 - p.life / p.maxLife;
      const size = p.size * 8 * (0.5 + t01 * 0.8);
      const sprite = this._spriteFor(p.color);
      pctx.globalAlpha = Math.min(1, 0.9 * t01);
      pctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    pctx.globalAlpha = 1;
    pctx.restore();

    // ---- render shockwave rings ----
    const ectx = this.ectx;
    ectx.save();
    ectx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const EW = this.ecv.width  / this.dpr;
    const EH = this.ecv.height / this.dpr;
    ectx.globalCompositeOperation = 'destination-out';
    ectx.fillStyle = 'rgba(0,0,0,0.18)';
    ectx.fillRect(0, 0, EW, EH);

    ectx.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const t01 = 1 - r.life / r.maxLife;
      ectx.strokeStyle = hexToRgba(r.color, t01);
      ectx.lineWidth = 4 + t01 * 6;
      ectx.shadowBlur = 12 * t01;            // was 30 — much cheaper
      ectx.shadowColor = r.color;
      ectx.beginPath();
      ectx.arc(r.cx, r.cy, r.r, 0, Math.PI * 2);
      ectx.stroke();

      ectx.lineWidth = 1;
      ectx.shadowBlur = 0;                   // inner ring needs no glow — outer one already provides it
      ectx.beginPath();
      ectx.arc(r.cx, r.cy, r.r * 0.92, 0, Math.PI * 2);
      ectx.stroke();
    }
    ectx.restore();

    // ---- continue or stop ----
    if (this._needsTick()) {
      this._raf = requestAnimationFrame(this._tick);
    } else {
      // one final wipe so the trail decays to nothing
      this._wipe();
      this._raf = null;
    }
  };

  dispose() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }
}

function hexToRgba(hex, a) {
  if (hex[0] !== '#' || hex.length < 7) return `rgba(255,255,255,${a})`;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}
