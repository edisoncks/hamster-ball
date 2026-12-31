import { ROSTER } from '../core/roster';
import { BALL } from '../core/config';
import { hamsterName, t } from '../i18n';
import { clearNode, el, shapeSvg } from './dom';

export interface HudState {
  /** Seconds left in the round. */
  timeLeft: number;
  roundIndex: number;
  roundsTotal: number;
  stageName: string;
  stageAccent: string;
  scores: readonly number[];
  roundScores: readonly number[];
  /** Player dash cooldown remaining in seconds (0 = ready). */
  dashCooldown: number;
}

interface CardRefs {
  root: HTMLElement;
  name: HTMLElement;
  ballId: number;
  total: HTMLElement;
  round: HTMLElement;
  iconWrap: HTMLElement;
  lastTotal: number;
  lastRound: number;
}

const RING_RADIUS = 19;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** In-game HUD: timer, score cards, round/stage label, dash ring, toasts. */
export class Hud {
  readonly root: HTMLElement;
  private timerEl: HTMLElement;
  private roundEl: HTMLElement;
  private stageEl: HTMLElement;
  private cards: CardRefs[] = [];
  private dashFg: SVGCircleElement | null = null;
  private dashRingWrap: HTMLElement | null = null;
  private toastArea: HTMLElement;
  private hintEl: HTMLElement;
  private lastTimerText = '';
  private roundText = '';
  private lastCooldown = -1;
  private timers: number[] = [];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud');
    this.root.hidden = true;

    const top = el('div', 'hud-top');
    this.root.appendChild(top);

    const leftGroup = el('div', 'score-group left');
    const rightGroup = el('div', 'score-group right');
    top.appendChild(leftGroup);

    const timerBox = el('div', 'timer-box');
    this.timerEl = el('div', 'timer', '60');
    this.timerEl.setAttribute('aria-label', t('hud.timerAria'));
    timerBox.appendChild(this.timerEl);
    const sub = el('div', 'hud-sub');
    this.roundEl = el('span', 'chip round-chip', t('hud.round', { round: 1, total: 6 }));
    this.stageEl = el('span', 'chip stage-chip', t('stage.pantryPress.name'));
    sub.appendChild(this.roundEl);
    sub.appendChild(this.stageEl);
    timerBox.appendChild(sub);
    top.appendChild(timerBox);
    top.appendChild(rightGroup);

    for (const profile of ROSTER) {
      const card = el('div', `score-card${profile.id === 0 ? ' me' : ''}`);
      card.dataset.ballId = String(profile.id);
      const iconWrap = el('div', 'icon-wrap');
      iconWrap.appendChild(shapeSvg(profile.shape, profile.color, 30));
      if (profile.id === 0) {
        // dash cooldown ring around the player's icon
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        ring.setAttribute('viewBox', '0 0 48 48');
        ring.setAttribute('width', '48');
        ring.setAttribute('height', '48');
        ring.setAttribute('class', 'dash-ring');
        ring.setAttribute('aria-hidden', 'true');
        const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        bg.setAttribute('cx', '24');
        bg.setAttribute('cy', '24');
        bg.setAttribute('r', String(RING_RADIUS));
        bg.setAttribute('class', 'dash-ring-bg');
        const fg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        fg.setAttribute('cx', '24');
        fg.setAttribute('cy', '24');
        fg.setAttribute('r', String(RING_RADIUS));
        fg.setAttribute('class', 'dash-ring-fg');
        fg.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
        fg.setAttribute('stroke-dashoffset', '0');
        ring.appendChild(bg);
        ring.appendChild(fg);
        iconWrap.appendChild(ring);
        this.dashFg = fg;
        this.dashRingWrap = iconWrap;
        iconWrap.title = t('hud.dashCooldown');
      }
      card.appendChild(iconWrap);

      const info = el('div', 'card-info');
      const name = el('div', 'card-name', hamsterName(profile.id));
      const scoreLine = el('div', 'card-scores');
      const total = el('span', 'card-total', '0');
      const round = el('span', 'card-round', '+0');
      scoreLine.appendChild(total);
      scoreLine.appendChild(round);
      info.appendChild(name);
      info.appendChild(scoreLine);
      card.appendChild(info);

      const firstTwo = profile.id < 2;
      (firstTwo ? leftGroup : rightGroup).appendChild(card);
      this.cards.push({ root: card, name, ballId: profile.id, total, round, iconWrap, lastTotal: -1, lastRound: -1 });
    }

    this.toastArea = el('div', 'toast-area');
    this.root.appendChild(this.toastArea);

    this.hintEl = el('div', 'controls-hint', t('hud.hint'));
    this.root.appendChild(this.hintEl);

    parent.appendChild(this.root);
  }

  /** Refresh static labels after a live language change. */
  refreshLanguage(): void {
    this.timerEl.setAttribute('aria-label', t('hud.timerAria'));
    this.hintEl.textContent = t('hud.hint');
    for (const card of this.cards) {
      card.name.textContent = hamsterName(card.ballId);
      card.iconWrap.title = t('hud.dashCooldown');
    }
    this.roundText = '';
  }

  show(): void {
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
    clearNode(this.toastArea);
  }

  /** Fade the controls hint after the given delay (seconds). */
  armHint(timeout = 10): void {
    this.hintEl.classList.remove('faded');
    window.setTimeout(() => {
      this.hintEl.classList.add('faded');
    }, timeout * 1000);
  }

  update(state: HudState): void {
    const timerText = String(Math.max(0, Math.ceil(state.timeLeft)));
    if (timerText !== this.lastTimerText) {
      this.lastTimerText = timerText;
      this.timerEl.textContent = timerText;
      this.timerEl.classList.toggle('urgent', state.timeLeft <= 10);
    }
    const roundText = t('hud.round', { round: state.roundIndex + 1, total: state.roundsTotal });
    if (this.roundEl.textContent !== roundText || this.roundText !== roundText) {
      this.roundText = roundText;
      this.roundEl.textContent = roundText;
    }
    if (this.stageEl.textContent !== state.stageName) {
      this.stageEl.textContent = state.stageName;
      this.stageEl.style.setProperty('--stage-accent', state.stageAccent);
    }
    for (let i = 0; i < this.cards.length; i++) {
      const card = this.cards[i];
      const total = state.scores[i] ?? 0;
      const round = state.roundScores[i] ?? 0;
      if (card.lastTotal !== total) {
        card.lastTotal = total;
        card.total.textContent = String(total);
        if (total > 0) {
          card.root.classList.remove('bump');
          // force reflow to restart the bump animation
          void card.root.offsetWidth;
          card.root.classList.add('bump');
        }
      }
      if (card.lastRound !== round) {
        card.lastRound = round;
        card.round.textContent = `+${round}`;
      }
    }
    // dash ring
    if (this.dashFg && this.dashRingWrap) {
      const cd = Math.max(0, Math.min(BALL.dashCooldown, state.dashCooldown));
      if (Math.abs(cd - this.lastCooldown) > 0.01) {
        this.lastCooldown = cd;
        const frac = cd / BALL.dashCooldown;
        this.dashFg.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * frac).toFixed(2));
        this.dashRingWrap.classList.toggle('ready', cd <= 0.001);
      }
    }
  }

  /** Floating "+1 Nibbles!" toast. */
  toast(text: string, color: string): void {
    const t = el('div', 'toast', text);
    t.style.setProperty('--toast-color', color);
    this.toastArea.appendChild(t);
    const id = window.setTimeout(() => {
      t.remove();
      this.timers = this.timers.filter((x) => x !== id);
    }, 1500);
    this.timers.push(id);
  }

  destroy(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
    this.root.remove();
  }
}
