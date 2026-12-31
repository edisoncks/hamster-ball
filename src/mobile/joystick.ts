import { MOBILE } from '../core/config';
import { t } from '../i18n';
import { el } from '../ui/dom';

/**
 * Dynamic virtual joystick: touching anywhere in the left half of the screen
 * spawns the base at the touch point. Works with touch, pen and mouse so the
 * mobile UI can be previewed on desktop with `?touch=1`.
 */
export class VirtualJoystick {
  readonly zone: HTMLElement;
  private readonly ghost: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private activePointer: number | null = null;
  private originX = 0;
  private originY = 0;
  private rawX = 0;
  private rawY = 0;
  private readonly maxRadius = 46;

  constructor(parent: HTMLElement) {
    this.zone = el('div', 'joystick-zone');
    this.ghost = el('div', 'joystick-ghost');
    this.ghost.setAttribute('aria-hidden', 'true');
    this.ghost.appendChild(el('div', 'joystick-ghost-knob'));
    this.zone.appendChild(this.ghost);
    this.base = el('div', 'joystick-base');
    this.base.hidden = true;
    this.knob = el('div', 'joystick-knob');
    this.base.appendChild(this.knob);
    this.zone.appendChild(this.base);
    parent.appendChild(this.zone);

    this.zone.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove, { passive: false });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  private onDown = (e: PointerEvent): void => {
    if (this.activePointer !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.activePointer = e.pointerId;
    this.originX = e.clientX;
    this.originY = e.clientY;
    this.rawX = 0;
    this.rawY = 0;
    this.base.style.left = `${e.clientX}px`;
    this.base.style.top = `${e.clientY}px`;
    this.knob.style.transform = 'translate(0px, 0px)';
    this.ghost.hidden = true;
    this.base.hidden = false;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    e.preventDefault();
  };

  private onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    const dx = e.clientX - this.originX;
    const dy = e.clientY - this.originY;
    const len = Math.hypot(dx, dy);
    const scale = len > this.maxRadius ? this.maxRadius / len : 1;
    this.knob.style.transform = `translate(${(dx * scale).toFixed(1)}px, ${(dy * scale).toFixed(1)}px)`;
    let nx = dx / this.maxRadius;
    let ny = -dy / this.maxRadius;
    const m = Math.hypot(nx, ny);
    if (m > 1) {
      nx /= m;
      ny /= m;
    }
    this.rawX = nx;
    this.rawY = ny;
    e.preventDefault();
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    this.release();
  };

  private release(): void {
    this.activePointer = null;
    this.rawX = 0;
    this.rawY = 0;
    this.base.hidden = true;
    this.ghost.hidden = false;
  }

  /** Normalised vector with a dead zone, y positive = up-screen. */
  getVector(): { x: number; y: number } {
    const m = Math.hypot(this.rawX, this.rawY);
    const dz = MOBILE.joystickDeadzone;
    if (m < dz) return { x: 0, y: 0 };
    const scaled = Math.min(1, (m - dz) / (1 - dz));
    return { x: (this.rawX / m) * scaled, y: (this.rawY / m) * scaled };
  }

  setEnabled(enabled: boolean): void {
    this.zone.hidden = !enabled;
    if (!enabled) this.release();
    else this.ghost.hidden = this.activePointer !== null;
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.zone.remove();
  }
}

const DASH_RADIUS = 19;
const DASH_CIRCUMFERENCE = 2 * Math.PI * DASH_RADIUS;

/** Touch overlay for gameplay: joystick zone, DASH button with cooldown ring, pause button. */
export class MobileControls {
  readonly root: HTMLElement;
  readonly joystick: VirtualJoystick;
  private readonly dashBtn: HTMLButtonElement;
  private readonly dashFg: SVGCircleElement;
  private readonly pauseBtn: HTMLButtonElement;
  private lastCooldown = -1;

  constructor(
    parent: HTMLElement,
    onDash: () => void,
    onPause: () => void,
  ) {
    this.root = el('div', 'mobile-ui');
    this.root.hidden = true;
    this.joystick = new VirtualJoystick(this.root);

    this.dashBtn = el('button', 'dash-button', t('mobile.dash')) as HTMLButtonElement;
    this.dashBtn.type = 'button';
    this.dashBtn.setAttribute('aria-label', t('mobile.dashAria'));
    const ns = 'http://www.w3.org/2000/svg';
    const ring = document.createElementNS(ns, 'svg');
    ring.setAttribute('viewBox', '0 0 48 48');
    ring.setAttribute('aria-hidden', 'true');
    const bg = document.createElementNS(ns, 'circle');
    bg.setAttribute('cx', '24');
    bg.setAttribute('cy', '24');
    bg.setAttribute('r', String(DASH_RADIUS));
    bg.setAttribute('fill', 'none');
    bg.setAttribute('stroke', 'rgba(45,49,66,0.25)');
    bg.setAttribute('stroke-width', '4');
    const fg = document.createElementNS(ns, 'circle');
    fg.setAttribute('cx', '24');
    fg.setAttribute('cy', '24');
    fg.setAttribute('r', String(DASH_RADIUS));
    fg.setAttribute('fill', 'none');
    fg.setAttribute('stroke', '#2D3142');
    fg.setAttribute('stroke-width', '4');
    fg.setAttribute('stroke-linecap', 'round');
    fg.setAttribute('stroke-dasharray', String(DASH_CIRCUMFERENCE));
    fg.setAttribute('stroke-dashoffset', '0');
    ring.append(bg, fg);
    this.dashBtn.appendChild(ring);
    this.dashFg = fg;
    this.dashBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onDash();
    });
    this.root.appendChild(this.dashBtn);

    this.pauseBtn = el('button', 'mobile-pause-button', 'II') as HTMLButtonElement;
    this.pauseBtn.type = 'button';
    this.pauseBtn.setAttribute('aria-label', t('mobile.pauseAria'));
    this.pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onPause();
    });
    this.root.appendChild(this.pauseBtn);

    parent.appendChild(this.root);
  }

  show(): void {
    this.root.hidden = false;
    this.joystick.setEnabled(true);
  }

  hide(): void {
    this.root.hidden = true;
    this.joystick.setEnabled(false);
  }

  setPlaying(playing: boolean): void {
    this.root.hidden = !playing;
    this.joystick.setEnabled(playing);
  }

  updateCooldown(remaining: number, max: number): void {
    const cd = Math.max(0, Math.min(max, remaining));
    if (Math.abs(cd - this.lastCooldown) < 0.01) return;
    this.lastCooldown = cd;
    this.dashFg.setAttribute('stroke-dashoffset', (DASH_CIRCUMFERENCE * (cd / max)).toFixed(2));
    this.dashBtn.classList.toggle('cooling', cd > 0.001);
  }

  /** Refresh labels after a live language change without rebuilding the overlay. */
  refreshLanguage(): void {
    const label = this.dashBtn.firstChild;
    if (label) label.textContent = t('mobile.dash');
    this.dashBtn.setAttribute('aria-label', t('mobile.dashAria'));
    this.pauseBtn.setAttribute('aria-label', t('mobile.pauseAria'));
  }
}

export function createRotateGate(parent: HTMLElement): {
  el: HTMLElement;
  update(touchMode: boolean): void;
  refreshLanguage(): void;
} {
  const gate = el('div', 'rotate-gate');
  gate.hidden = true;
  gate.appendChild(el('div', 'phone'));
  const title = el('h2', '', t('rotate.title'));
  const body = el('p', '', t('rotate.body'));
  gate.appendChild(title);
  gate.appendChild(body);
  parent.appendChild(gate);
  const update = (touchMode: boolean): void => {
    const portrait = window.innerHeight > window.innerWidth;
    gate.hidden = !(touchMode && portrait);
  };
  const refreshLanguage = (): void => {
    title.textContent = t('rotate.title');
    body.textContent = t('rotate.body');
  };
  return { el: gate, update, refreshLanguage };
}
