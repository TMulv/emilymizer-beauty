import './styles.css';
import { LOOKS } from './looksData.js';
import { PhotoTurntable } from './turntable.js';

const appEl = document.getElementById('app');
const backdropEl = document.getElementById('studio-backdrop');
const stageEl = document.getElementById('turntable-stage');
const layersEl = document.getElementById('photo-layers');
const compassSvg = document.getElementById('compass-svg');
const compassTicks = document.getElementById('compass-ticks');

const titleEl = document.getElementById('look-title');
const lookNumberEl = document.getElementById('look-number');
const subtitleEl = document.getElementById('look-subtitle');
const lookSwitcherEl = document.getElementById('look-switcher');
const angleStopsEl = document.getElementById('angle-stops');

const degreeValue = document.getElementById('degree-value');
const scrubber = document.getElementById('angle-scrubber');
const btnSpin = document.getElementById('btn-spin');
const btnSpeed = document.getElementById('btn-speed');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnZoom = document.getElementById('btn-zoom');
const zoomLabel = document.getElementById('zoom-label');
const btnDownload = document.getElementById('btn-download');
const btnClean = document.getElementById('btn-clean');
const btnRestoreHud = document.getElementById('btn-restore-hud');
const dragHint = document.getElementById('drag-hint');

// Draw 36 architectural compass ticks on the floor SVG ring
for (let deg = 0; deg < 360; deg += 10) {
  const rad = ((deg - 90) * Math.PI) / 180;
  const isCardinal = deg % 90 === 0;
  const isMajor = deg % 45 === 0;
  const rOut = 176;
  const rIn = isCardinal ? 154 : isMajor ? 162 : 169;
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('x1', String((200 + Math.cos(rad) * rIn).toFixed(1)));
  line.setAttribute('y1', String((200 + Math.sin(rad) * rIn).toFixed(1)));
  line.setAttribute('x2', String((200 + Math.cos(rad) * rOut).toFixed(1)));
  line.setAttribute('y2', String((200 + Math.sin(rad) * rOut).toFixed(1)));
  line.setAttribute('stroke-width', isCardinal ? '2' : isMajor ? '1.3' : '0.8');
  line.setAttribute('stroke-opacity', isCardinal ? '0.85' : isMajor ? '0.5' : '0.24');
  compassTicks.appendChild(line);
}

let currentLook = LOOKS[0];
let isScrubbing = false;
const SPEEDS = [0.5, 1, 2];
let speedIdx = 1;

function setSpinUI(playing) {
  btnSpin.classList.toggle('is-playing', playing);
  btnSpin.setAttribute('aria-pressed', String(playing));
}

function dismissHint() {
  dragHint.classList.add('is-dismissed');
}

const turntable = new PhotoTurntable(stageEl, layersEl, compassSvg, {
  onDragStart() {
    appEl.classList.add('is-dragging');
    dismissHint();
  },
  onDragEnd() {
    appEl.classList.remove('is-dragging');
  },
  onAutoSpinChange(playing) {
    setSpinUI(playing);
  },
  onZoomChange(z) {
    zoomLabel.textContent = `${z.toFixed(1)}×`;
  },
  onAngleChange(deg, nearestFrame) {
    degreeValue.textContent = String(deg).padStart(3, '0');
    if (!isScrubbing) {
      scrubber.value = String(deg);
    }
    if (nearestFrame) {
      for (const btn of angleStopsEl.querySelectorAll('.angle-btn')) {
        btn.classList.toggle('is-active', Number(btn.dataset.deg) === nearestFrame.deg);
      }
    }
  },
});

function renderAngleButtons() {
  angleStopsEl.innerHTML = '';
  const frames = turntable.getActiveFrames();
  for (const frame of frames) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'angle-btn';
    btn.dataset.deg = String(frame.deg);
    btn.title = `${frame.label} (${frame.deg}°)`;
    btn.innerHTML = `<span>${frame.label}</span>`;
    btn.addEventListener('click', () => {
      dismissHint();
      if (turntable.isAutoSpinning) {
        turntable.setAutoSpin(false);
        setSpinUI(false);
      }
      turntable.goToAngle(frame.deg);
    });
    angleStopsEl.appendChild(btn);
  }
}

function renderLookSwitcher() {
  lookSwitcherEl.innerHTML = '';
  for (const look of LOOKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.className = 'look-pill';
    btn.dataset.lookId = look.id;
    btn.setAttribute('aria-selected', String(look.id === currentLook.id));
    if (look.id === currentLook.id) btn.classList.add('is-active');

    const countLabel = look.isFull360
      ? `360° · ${look.frames.length} angles`
      : `${look.frames.length} angles`;

    btn.innerHTML = `
      <img src="${look.thumb}" alt="${look.title}" />
      <div class="look-pill-meta">
        <span class="look-pill-num">Look ${look.number}</span>
        <span class="look-pill-name">${look.title}</span>
        <span class="look-pill-sub">${countLabel}</span>
      </div>
    `;
    btn.addEventListener('click', () => selectLook(look.id));
    lookSwitcherEl.appendChild(btn);
  }
}

async function selectLook(lookId) {
  const look = LOOKS.find((l) => l.id === lookId) || LOOKS[0];
  currentLook = look;

  document.documentElement.style.setProperty('--accent', look.accent);
  backdropEl.style.background = look.backdrop;
  if (lookNumberEl) lookNumberEl.textContent = `LOOK ${look.number}`;
  titleEl.textContent = look.title;
  subtitleEl.textContent = look.subtitle;

  for (const pill of lookSwitcherEl.querySelectorAll('.look-pill')) {
    const active = pill.dataset.lookId === look.id;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-selected', String(active));
  }

  turntable.setAutoSpin(false);
  setSpinUI(false);
  await turntable.setLook(look, { exactOnly: false, resetAngle: true });
  renderAngleButtons();
  // Trigger highlight on 0°
  const first = turntable.getNearestFrame();
  if (first) {
    for (const btn of angleStopsEl.querySelectorAll('.angle-btn')) {
      btn.classList.toggle('is-active', Number(btn.dataset.deg) === first.deg);
    }
  }
}

// Auto-spin button
btnSpin.addEventListener('click', () => {
  dismissHint();
  const next = !turntable.isAutoSpinning;
  turntable.setAutoSpin(next);
  setSpinUI(next);
});

// Speed button
btnSpeed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  const mult = SPEEDS[speedIdx];
  turntable.setSpinSpeed(mult);
  btnSpeed.textContent = `${mult}×`;
  if (!turntable.isAutoSpinning) {
    turntable.setAutoSpin(true);
    setSpinUI(true);
  }
});

// 360° Scrubber
scrubber.addEventListener('pointerdown', () => {
  isScrubbing = true;
  dismissHint();
  if (turntable.isAutoSpinning) {
    turntable.setAutoSpin(false);
    setSpinUI(false);
  }
});

scrubber.addEventListener('input', () => {
  turntable.scrubToAngle(Number(scrubber.value));
});

window.addEventListener('pointerup', () => {
  if (isScrubbing) {
    isScrubbing = false;
    turntable.snapToNearest();
  }
});

// Left / Right step buttons
btnPrev.addEventListener('click', () => {
  dismissHint();
  turntable.setAutoSpin(false);
  setSpinUI(false);
  turntable.stepFrame(-1);
});

btnNext.addEventListener('click', () => {
  dismissHint();
  turntable.setAutoSpin(false);
  setSpinUI(false);
  turntable.stepFrame(1);
});

// Zoom pill toggle
btnZoom.addEventListener('click', () => {
  if (turntable.targetZoom > 1.15) {
    turntable.setZoom(1);
  } else {
    turntable.setZoom(2.0);
  }
});

// Download current exact photo
btnDownload.addEventListener('click', () => {
  const frame = turntable.getNearestFrame();
  if (!frame) return;
  const a = document.createElement('a');
  a.href = frame.src;
  a.download = `${currentLook.id}-${frame.deg}deg.jpg`;
  a.click();
});

// Clean View toggle
function toggleClean(force) {
  const next = force ?? !appEl.classList.contains('is-clean');
  appEl.classList.toggle('is-clean', next);
}

btnClean.addEventListener('click', () => toggleClean(true));
btnRestoreHud.addEventListener('click', () => toggleClean(false));

// Keyboard navigation
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space') {
    e.preventDefault();
    const next = !turntable.isAutoSpinning;
    turntable.setAutoSpin(next);
    setSpinUI(next);
  } else if (e.key === 'ArrowRight') {
    turntable.setAutoSpin(false);
    setSpinUI(false);
    turntable.stepFrame(1);
  } else if (e.key === 'ArrowLeft') {
    turntable.setAutoSpin(false);
    setSpinUI(false);
    turntable.stepFrame(-1);
  } else if (e.key.toLowerCase() === 'h') {
    toggleClean();
  } else if (e.key === 'Escape') {
    if (appEl.classList.contains('is-clean')) toggleClean(false);
    else if (turntable.targetZoom > 1.05) turntable.setZoom(1);
  } else if (e.key.toLowerCase() === 'r') {
    turntable.setZoom(1);
    turntable.goToAngle(0);
  }
});

// Initialize
renderLookSwitcher();
selectLook('look1');
