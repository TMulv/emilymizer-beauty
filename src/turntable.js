function mod360(deg) {
  return ((deg % 360) + 360) % 360;
}

function shortestDelta(fromDeg, toDeg) {
  let d = mod360(toDeg) - mod360(fromDeg);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export class PhotoTurntable {
  constructor(stageEl, layersEl, compassSvg, callbacks = {}) {
    this.stageEl = stageEl;
    this.layersEl = layersEl;
    this.compassSvg = compassSvg;
    this.callbacks = callbacks;

    this.look = null;
    this.activeFrames = [];
    this.imgNodes = new Map();
    this.exactOnly = false;

    // Continuous angle in [0, 360)
    this.angle = 0;
    this.velocity = 0;
    this.targetAngle = null;

    // Auto-spin state
    this.isAutoSpinning = false;
    this.spinSpeed = 1; // multiplier

    // Zoom & pan state
    this.zoom = 1;
    this.targetZoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;

    // Pointer interaction
    this.isPointerDown = false;
    this.lastX = 0;
    this.lastY = 0;
    this.lastTime = 0;
    this.dragMoved = false;

    this._lastReportedDeg = -1;
    this._lastFrameKey = '';
    this._lastTick = performance.now();

    this._bindEvents();
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  _bindEvents() {
    this.stageEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.stageEl.setPointerCapture(e.pointerId);
      this.isPointerDown = true;
      this.dragMoved = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastTime = performance.now();
      this.velocity = 0;
      this.targetAngle = null;
      this.stageEl.classList.add('is-dragging');
      this.callbacks.onDragStart?.();
    });

    this.stageEl.addEventListener('pointermove', (e) => {
      if (!this.isPointerDown) return;
      const now = performance.now();
      const dt = Math.max(8, now - this.lastTime);
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;

      if (this.zoom > 1.06) {
        // Pan zoomed studio photograph smoothly
        const maxPanX = ((this.zoom - 1) * this.layersEl.clientWidth) * 0.45;
        const maxPanY = ((this.zoom - 1) * this.layersEl.clientHeight) * 0.45;
        this.targetPanX = Math.max(-maxPanX, Math.min(maxPanX, this.targetPanX + dx));
        this.targetPanY = Math.max(-maxPanY, Math.min(maxPanY, this.targetPanY + dy));
      } else {
        // Dragging right -> left rotates her counter-clockwise (increasing angle: 0 -> 45 -> 90)
        const sensitivity = 360 / Math.max(460, window.innerWidth * 0.62);
        const deltaDeg = -dx * sensitivity;
        this.angle = mod360(this.angle + deltaDeg);
        this.velocity = (deltaDeg / dt) * 16.6;
        if (this.isAutoSpinning) {
          this.setAutoSpin(false);
          this.callbacks.onAutoSpinChange?.(false);
        }
      }

      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lastTime = now;
    });

    const endDrag = () => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      this.stageEl.classList.remove('is-dragging');
      this.callbacks.onDragEnd?.();
      // Gently snap toward nearest photo frame once velocity slows
      if (this.zoom <= 1.06 && Math.abs(this.velocity) < 1.2) {
        this.snapToNearest();
      }
    };

    this.stageEl.addEventListener('pointerup', endDrag);
    this.stageEl.addEventListener('pointercancel', endDrag);

    // Wheel zoom
    this.stageEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? -0.18 : 0.18;
        this.setZoom(this.targetZoom + factor);
      },
      { passive: false }
    );

    // Double-click to zoom in / reset
    this.stageEl.addEventListener('dblclick', (e) => {
      if (this.targetZoom > 1.15) {
        this.setZoom(1);
      } else {
        // Focus slightly toward clicked region
        const rect = this.layersEl.getBoundingClientRect();
        const rx = (e.clientX - (rect.left + rect.width / 2)) / rect.width;
        const ry = (e.clientY - (rect.top + rect.height / 2)) / rect.height;
        this.setZoom(2.15);
        this.targetPanX = -rx * rect.width * 0.75;
        this.targetPanY = -ry * rect.height * 0.75;
      }
    });
  }

  async setLook(look, { exactOnly = false, resetAngle = true } = {}) {
    this.look = look;
    this.exactOnly = exactOnly;
    this._rebuildActiveFrames();

    if (resetAngle) {
      this.angle = this.activeFrames[0]?.deg ?? 0;
      this.velocity = 0;
      this.targetAngle = null;
      this.setZoom(1);
    }

    // Build image DOM layers for this look
    this.layersEl.innerHTML = '';
    this.imgNodes.clear();

    const refFrame = look.frames[0];
    const refHeight = refFrame.botY - refFrame.topY;

    const loadPromises = look.frames.map((frame) => {
      const img = document.createElement('img');
      img.className = 'turntable-frame';
      img.alt = `${look.title} — ${frame.label} (${frame.deg}°)`;
      img.draggable = false;
      img.decoding = 'async';

      // Micro-align head crown, shoes, and horizontal center across all angles
      const frameH = frame.botY - frame.topY;
      const scale = Math.max(0.95, Math.min(1.05, refHeight / frameH));
      const dxPct = (0.5 - frame.cx) * 100;
      const dyPct = (refFrame.botY - frame.botY) * 100;
      img.style.setProperty('--align-x', `${dxPct.toFixed(3)}%`);
      img.style.setProperty('--align-y', `${dyPct.toFixed(3)}%`);
      img.style.setProperty('--align-scale', scale.toFixed(4));
      img.style.opacity = '0';

      this.layersEl.appendChild(img);
      this.imgNodes.set(frame.deg, img);

      return new Promise((resolve) => {
        img.onload = () => resolve(frame);
        img.onerror = () => resolve(frame);
        img.src = frame.src;
      });
    });

    await Promise.all(loadPromises);
    this._renderFrames();
    this._notifyState(true);
  }

  setExactOnly(exactOnly) {
    if (!this.look) return;
    this.exactOnly = exactOnly;
    this._rebuildActiveFrames();
    this.snapToNearest();
    this._renderFrames();
    this._notifyState(true);
  }

  _rebuildActiveFrames() {
    if (!this.look) {
      this.activeFrames = [];
      return;
    }
    const filtered = this.exactOnly
      ? this.look.frames.filter((f) => f.original)
      : this.look.frames;
    this.activeFrames = (filtered.length ? filtered : this.look.frames)
      .slice()
      .sort((a, b) => a.deg - b.deg);
  }

  getActiveFrames() {
    return this.activeFrames;
  }

  setAutoSpin(enabled) {
    this.isAutoSpinning = enabled;
    if (enabled) {
      this.targetAngle = null;
      this.velocity = 0;
      if (this.targetZoom > 1.05) this.setZoom(1);
    } else {
      this.snapToNearest();
    }
  }

  setSpinSpeed(mult) {
    this.spinSpeed = mult;
  }

  setZoom(val) {
    this.targetZoom = Math.max(1, Math.min(2.8, val));
    if (this.targetZoom <= 1.02) {
      this.targetZoom = 1;
      this.targetPanX = 0;
      this.targetPanY = 0;
    } else if (this.isAutoSpinning) {
      this.setAutoSpin(false);
      this.callbacks.onAutoSpinChange?.(false);
    }
    this.callbacks.onZoomChange?.(this.targetZoom);
  }

  goToAngle(deg) {
    this.velocity = 0;
    this.targetAngle = mod360(deg);
  }

  stepFrame(dir) {
    if (this.activeFrames.length <= 1) return;
    const nearest = this.getNearestFrame();
    const idx = this.activeFrames.findIndex((f) => f.deg === nearest.deg);
    const nextIdx = (idx + dir + this.activeFrames.length) % this.activeFrames.length;
    this.goToAngle(this.activeFrames[nextIdx].deg);
  }

  scrubToAngle(deg) {
    this.velocity = 0;
    this.targetAngle = null;
    this.angle = mod360(deg);
    this._renderFrames();
    this._notifyState(false);
  }

  snapToNearest() {
    const nearest = this.getNearestFrame();
    if (nearest) {
      this.targetAngle = nearest.deg;
    }
  }

  getNearestFrame() {
    if (!this.activeFrames.length) return null;
    let best = this.activeFrames[0];
    let bestDist = Infinity;
    for (const f of this.activeFrames) {
      const dist = Math.abs(shortestDelta(this.angle, f.deg));
      if (dist < bestDist) {
        bestDist = dist;
        best = f;
      }
    }
    return best;
  }

  _getBracketingFrames(angle) {
    const frames = this.activeFrames;
    if (frames.length === 0) return null;
    if (frames.length === 1) return { a: frames[0], b: frames[0], t: 0 };

    const aNorm = mod360(angle);
    // Find pair (prev, next) bracketing aNorm around the 360° circle
    let idxNext = frames.findIndex((f) => f.deg > aNorm);
    if (idxNext === -1) idxNext = 0;
    const idxPrev = (idxNext - 1 + frames.length) % frames.length;

    const prev = frames[idxPrev];
    const next = frames[idxNext];

    const span = mod360(next.deg - prev.deg) || 360;
    const offset = mod360(aNorm - prev.deg);
    const t = Math.max(0, Math.min(1, offset / span));
    return { a: prev, b: next, t };
  }

  _renderFrames() {
    const bracket = this._getBracketingFrames(this.angle);
    if (!bracket) return;

    // Smooth perceptual crossfade when rotating, crisp lock near exact stops
    const { a, b, t } = bracket;
    // Ease the blend curve slightly so exact angles hold rock-solid crispness
    const smoothT = t * t * (3 - 2 * t);
    const wA = a.deg === b.deg ? 1 : 1 - smoothT;
    const wB = a.deg === b.deg ? 0 : smoothT;

    for (const [deg, img] of this.imgNodes.entries()) {
      if (deg === a.deg) {
        img.style.opacity = String(wA.toFixed(4));
        img.style.zIndex = wA >= wB ? '2' : '1';
      } else if (deg === b.deg) {
        img.style.opacity = String(wB.toFixed(4));
        img.style.zIndex = wB > wA ? '2' : '1';
      } else {
        img.style.opacity = '0';
        img.style.zIndex = '0';
      }
    }

    // Rotate architectural floor compass ring synchronously
    if (this.compassSvg) {
      this.compassSvg.style.transform = `rotate(${-this.angle.toFixed(2)}deg)`;
    }
  }

  _notifyState(force) {
    const rounded = Math.round(mod360(this.angle)) % 360;
    const nearest = this.getNearestFrame();
    const key = nearest ? `${this.look?.id}:${nearest.deg}:${this.exactOnly}` : '';

    if (force || rounded !== this._lastReportedDeg || key !== this._lastFrameKey) {
      this._lastReportedDeg = rounded;
      this._lastFrameKey = key;
      this.callbacks.onAngleChange?.(rounded, nearest);
    }
  }

  _tick(now) {
    this._raf = requestAnimationFrame((t) => this._tick(t));
    const dt = Math.min(50, now - this._lastTick);
    this._lastTick = now;

    // Update angle from auto-spin, inertia, or snap target
    if (!this.isPointerDown) {
      if (this.isAutoSpinning && this.activeFrames.length > 1) {
        // Gentle runway turntable pace: ~38°/sec at 1x
        this.angle = mod360(this.angle + (38 * this.spinSpeed * dt) / 1000);
      } else if (Math.abs(this.velocity) > 0.08) {
        this.angle = mod360(this.angle + this.velocity * (dt / 16.6));
        this.velocity *= Math.pow(0.91, dt / 16.6);
        if (Math.abs(this.velocity) <= 0.18) {
          this.velocity = 0;
          this.snapToNearest();
        }
      } else if (this.targetAngle !== null) {
        const diff = shortestDelta(this.angle, this.targetAngle);
        if (Math.abs(diff) < 0.2) {
          this.angle = this.targetAngle;
          this.targetAngle = null;
        } else {
          this.angle = mod360(this.angle + diff * Math.min(1, dt * 0.012));
        }
      }
    }

    // Smooth zoom & pan damping
    const lerp = Math.min(1, dt * 0.015);
    this.zoom += (this.targetZoom - this.zoom) * lerp;
    this.panX += (this.targetPanX - this.panX) * lerp;
    this.panY += (this.targetPanY - this.panY) * lerp;

    this.layersEl.style.transform = `translate3d(${this.panX.toFixed(1)}px, ${this.panY.toFixed(1)}px, 0) scale(${this.zoom.toFixed(4)})`;
    this.stageEl.classList.toggle('is-zoomed', this.zoom > 1.05);

    this._renderFrames();
    this._notifyState(false);
  }
}
