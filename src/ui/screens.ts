import { ROUND, type Difficulty, type StageId } from '../core/config';
import { MATCH_LIMITS, type MatchSettings } from '../core/match-settings';
import type { StandingRow } from '../round/scoring';
import type { BallShape } from '../core/roster';
import type { InstallPlatform } from '../mobile/install';
import type { QualityLevel } from '../core/visual-quality';
import { formatVersion } from '../core/version';
import { PALETTE } from '../rendering/palette';
import { clearNode, el, hazardSvg, makeButton, shapeSvg } from './dom';

export type HazardKind = 'pin' | 'ram' | 'sun';

export interface ScreenCallbacks {
  onStart(): void;
  onSetupOpen(): void;
  onSetupClose(): void;
  onRoundsChange(delta: number): void;
  onRoundLengthChange(delta: number): void;
  onStageToggle(stage: StageId): void;
  onDifficultySelect(d: Difficulty): void;
  onQualitySelect(q: QualityLevel): void;
  onOptions(): void;
  onOptionsClose(): void;
  onInstall(): void;
  onInstallHelpClose(): void;
  onHelp(): void;
  onSoundSelect(on: boolean): void;
  onFpsSelect(on: boolean): void;
  onFullscreen(): void;
  onFullscreenDismiss(): void;
  onResume(): void;
  onQuitToTitle(): void;
  onRematch(): void;
  onTitle(): void;
  onCloseHelp(): void;
  onIntroSkip(): void;
  onResultsAdvance(): void;
}

export interface StageIntroInfo {
  stageName: string;
  blurb: string;
  mechanism: string;
  roundIndex: number;
  roundsTotal: number;
  accent: string;
  icon: HazardKind;
}

export interface RoundResultsInfo {
  roundIndex: number;
  roundsTotal: number;
  rows: StandingRow[];
  accent: string;
  nextStage: { name: string; blurb: string; icon: HazardKind } | null;
}

export interface MatchResultsInfo {
  rows: StandingRow[];
  winnerId: number | null;
}

/** All menu and overlay screens layered above the canvas. */
export class Screens {
  private readonly cb: ScreenCallbacks;

  readonly titleScreen: HTMLElement;
  readonly stageIntro: HTMLElement;
  readonly countdownOverlay: HTMLElement;
  readonly roundResults: HTMLElement;
  readonly matchResults: HTMLElement;
  readonly helpOverlay: HTMLElement;
  readonly pauseOverlay: HTMLElement;
  readonly fullscreenPrompt: HTMLElement;
  readonly optionsOverlay: HTMLElement;
  readonly installHelpOverlay: HTMLElement;
  readonly matchSetup: HTMLElement;

  private readonly difficultyBtns: HTMLButtonElement[] = [];
  private readonly qualityBtns: HTMLButtonElement[] = [];
  private readonly roundsMinusBtn: HTMLButtonElement;
  private readonly roundsPlusBtn: HTMLButtonElement;
  private readonly timeMinusBtn: HTMLButtonElement;
  private readonly timePlusBtn: HTMLButtonElement;
  private readonly roundsValueEl: HTMLElement;
  private readonly roundTimeValueEl: HTMLElement;
  private readonly stageBtns: Array<{ id: StageId; el: HTMLButtonElement }> = [];
  private readonly muteBtns: HTMLButtonElement[] = [];
  private readonly fpsBtns: HTMLButtonElement[] = [];
  private readonly fullscreenBtns: HTMLButtonElement[] = [];
  private readonly installBtn: HTMLButtonElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly installSteps: HTMLElement;
  private readonly installNote: HTMLElement;

  private readonly countdownNum: HTMLElement;
  private readonly introCard: HTMLElement;
  private readonly roundResultsBody: HTMLElement;
  private readonly matchResultsBody: HTMLElement;

  constructor(parent: HTMLElement, cb: ScreenCallbacks) {
    this.cb = cb;

    // --- title ---------------------------------------------------------------
    this.titleScreen = el('div', 'screen title-screen');
    const hero = el('div', 'title-hero');
    const h1 = el('h1', 'game-title');
    h1.innerHTML = '<span class="title-a">HAMSTER</span> <span class="title-b">BALL</span>';
    hero.appendChild(h1);
    hero.appendChild(el('p', 'tagline', 'A cosy rolling sumo brawl for one hamster and three rivals'));
    this.titleScreen.appendChild(hero);

    const menu = el('div', 'title-menu');
    const btnRow = el('div', 'menu-buttons');
    const startBtn = makeButton('START MATCH', 'btn primary big');
    startBtn.addEventListener('click', () => cb.onSetupOpen());
    const helpBtn = makeButton('HELP', 'btn');
    helpBtn.addEventListener('click', () => cb.onHelp());
    const optionsBtn = makeButton('OPTIONS', 'btn');
    optionsBtn.addEventListener('click', () => cb.onOptions());
    btnRow.append(startBtn, helpBtn, optionsBtn);
    menu.appendChild(btnRow);

    const legend = el('div', 'legend');
    const items: Array<[string, string]> = [
      ['WASD / Arrows', 'Move'],
      ['SPACE', 'Dash'],
      ['P / Esc', 'Pause'],
      ['R', 'Restart match'],
      ['H', 'Help'],
      ['M', 'Mute'],
      ['F', 'FPS counter'],
      ['Gamepad', 'Stick move · A dash · D-pad menus'],
    ];
    for (const [key, label] of items) {
      const item = el('span', 'legend-item');
      item.appendChild(el('kbd', '', key));
      item.appendChild(el('span', '', label));
      legend.appendChild(item);
    }
    menu.appendChild(legend);
    this.titleScreen.appendChild(menu);
    const versionBadge = el('div', 'version-badge', formatVersion());
    versionBadge.setAttribute('aria-label', `Version ${formatVersion()}`);
    this.titleScreen.appendChild(versionBadge);
    parent.appendChild(this.titleScreen);

    // --- stage intro -------------------------------------------------------------
    this.stageIntro = el('div', 'overlay stage-intro');
    this.stageIntro.hidden = true;
    this.introCard = el('div', 'panel intro-card');
    this.stageIntro.appendChild(this.introCard);
    this.stageIntro.addEventListener('click', () => cb.onIntroSkip());
    parent.appendChild(this.stageIntro);

    // --- countdown -----------------------------------------------------------------
    this.countdownOverlay = el('div', 'countdown-overlay');
    this.countdownOverlay.hidden = true;
    this.countdownNum = el('div', 'countdown-num', '3');
    this.countdownOverlay.appendChild(this.countdownNum);
    parent.appendChild(this.countdownOverlay);

    // --- round results ---------------------------------------------------------------
    this.roundResults = el('div', 'overlay round-results');
    this.roundResults.hidden = true;
    const rrPanel = el('div', 'panel results-panel');
    this.roundResultsBody = el('div', 'results-body');
    rrPanel.appendChild(this.roundResultsBody);
    this.roundResults.appendChild(rrPanel);
    this.roundResults.addEventListener('click', (e) => {
      if (e.target === this.roundResults) cb.onResultsAdvance();
    });
    parent.appendChild(this.roundResults);

    // --- match results ---------------------------------------------------------------
    this.matchResults = el('div', 'overlay match-results');
    this.matchResults.hidden = true;
    const mrPanel = el('div', 'panel results-panel match-panel');
    this.matchResultsBody = el('div', 'results-body');
    mrPanel.appendChild(this.matchResultsBody);
    this.matchResults.appendChild(mrPanel);
    parent.appendChild(this.matchResults);

    // --- help ------------------------------------------------------------------------
    this.helpOverlay = el('div', 'overlay help-overlay');
    this.helpOverlay.hidden = true;
    const helpPanel = el('div', 'panel help-panel');
    helpPanel.appendChild(el('h2', '', 'HOW TO PLAY'));
    const helpGrid = el('div', 'help-grid');

    const c1 = el('div', 'help-col');
    c1.appendChild(el('h3', '', 'Controls'));
    const controlsList = el('ul', 'help-list');
    for (const [k, v] of [
      ['WASD / Arrows', 'Move (camera-relative)'],
      ['Space', 'Dash — 17 m/s burst, 1.5 s cooldown, 1.5× hit power'],
      ['P / Esc', 'Pause'],
      ['R', 'Restart match'],
      ['H', 'Help'],
      ['M', 'Mute'],
      ['F', 'Show or hide the FPS counter'],
      ['T', 'Telemetry overlay'],
      ['Options', 'Title or pause → OPTIONS: difficulty, sound, FPS, fullscreen, install app'],
      ['Gamepad', 'Move: stick / D-pad · Dash: A or RT · Pause: Start · Menus: stick / D-pad, A confirm, B back'],
    ]) {
      const li = el('li', '');
      li.appendChild(el('kbd', '', k));
      li.appendChild(document.createTextNode(` ${v}`));
      controlsList.appendChild(li);
    }
    c1.appendChild(controlsList);

    const c2 = el('div', 'help-col');
    c2.appendChild(el('h3', '', 'Rules'));
    const rules = el('ul', 'help-list plain');
    for (const r of [
      'Push rivals off the stage or into a hazard to eliminate them.',
      'The last hamster to touch a victim within 3 seconds earns +1. No touch, no point.',
      'Eliminated balls respawn after 1.6 s with 1 s of invulnerability.',
      'Defaults: 60 s rounds, 6 rounds across 3 arenas — change them in MATCH SETUP before starting. Highest total wins.',
    ]) {
      rules.appendChild(el('li', '', r));
    }
    c2.appendChild(rules);

    const c3 = el('div', 'help-col wide');
    c3.appendChild(el('h3', '', 'Arenas'));
    const arenaHelp: Array<[HazardKind, string, string]> = [
      ['pin', 'Pantry Press', 'Rolling pins crush three marked zones every 4.5 s. Watch the red ring.'],
      ['ram', 'Counter Push', 'Piston rams punch in from opposite edges every 5 s, alternating axes. A hit launches you across the counter at 37 m/s.'],
      ['sun', 'Sunflower Spin', 'The floor rotates and drags balls with it. Two sweeper arms circle the hub.'],
    ];
    for (const [kind, name, text] of arenaHelp) {
      const row = el('div', 'arena-help-row');
      row.appendChild(hazardSvg(kind, '#F2C14E', 40));
      const txt = el('div', '');
      txt.appendChild(el('strong', '', name));
      txt.appendChild(el('span', '', text));
      row.appendChild(txt);
      c3.appendChild(row);
    }

    helpGrid.append(c1, c2, c3);
    helpPanel.appendChild(helpGrid);
    const closeRow = el('div', 'panel-actions');
    const closeBtn = makeButton('CLOSE', 'btn');
    closeBtn.addEventListener('click', () => this.cb.onCloseHelp());
    closeRow.appendChild(closeBtn);
    helpPanel.appendChild(closeRow);
    this.helpOverlay.appendChild(helpPanel);
    this.helpOverlay.addEventListener('click', (e) => {
      if (e.target === this.helpOverlay) this.cb.onCloseHelp();
    });
    parent.appendChild(this.helpOverlay);

    // --- pause ------------------------------------------------------------------------
    this.pauseOverlay = el('div', 'overlay pause-overlay');
    this.pauseOverlay.hidden = true;
    const pausePanel = el('div', 'panel pause-panel');
    pausePanel.appendChild(el('h2', '', 'PAUSED'));
    pausePanel.appendChild(el('p', 'pause-tip', 'Take a breath. The hamsters will wait.'));
    const pauseBtns = el('div', 'pause-buttons');
    const resumeBtn = makeButton('RESUME', 'btn primary');
    resumeBtn.addEventListener('click', () => cb.onResume());
    const pauseOptionsBtn = makeButton('OPTIONS', 'btn');
    pauseOptionsBtn.addEventListener('click', () => cb.onOptions());
    const quitBtn = makeButton('QUIT TO TITLE', 'btn');
    quitBtn.addEventListener('click', () => cb.onQuitToTitle());
    pauseBtns.append(resumeBtn, pauseOptionsBtn, quitBtn);
    pausePanel.appendChild(pauseBtns);
    this.pauseOverlay.appendChild(pausePanel);
    parent.appendChild(this.pauseOverlay);

    // --- fullscreen prompt (shown on touch devices, remembered if dismissed) ------
    this.fullscreenPrompt = el('div', 'overlay fullscreen-prompt');
    this.fullscreenPrompt.hidden = true;
    const fsPanel = el('div', 'panel fullscreen-panel');
    fsPanel.appendChild(el('h2', '', 'Play fullscreen?'));
    fsPanel.appendChild(el('p', 'fullscreen-tip', 'Hide the browser bar and use the whole screen.'));
    const fsBtns = el('div', 'fullscreen-buttons');
    const goFsBtn = makeButton('GO FULLSCREEN', 'btn primary');
    goFsBtn.addEventListener('click', () => cb.onFullscreen());
    const notNowBtn = makeButton('NOT NOW', 'btn');
    notNowBtn.addEventListener('click', () => cb.onFullscreenDismiss());
    fsBtns.append(goFsBtn, notNowBtn);
    fsPanel.appendChild(fsBtns);
    this.fullscreenPrompt.appendChild(fsPanel);
    parent.appendChild(this.fullscreenPrompt);

    // --- options panel (shared by title and pause) --------------------------------
    this.optionsOverlay = el('div', 'overlay options-overlay');
    this.optionsOverlay.hidden = true;
    this.optionsOverlay.setAttribute('role', 'dialog');
    this.optionsOverlay.setAttribute('aria-modal', 'true');
    this.optionsOverlay.setAttribute('aria-label', 'Options');
    const optPanel = el('div', 'panel options-panel');
    optPanel.appendChild(el('h2', '', 'OPTIONS'));

    const diffRow = el('div', 'opt-row');
    diffRow.appendChild(el('span', 'opt-label', 'Difficulty'));
    const seg = el('div', 'opt-seg');
    for (const d of ['EASY', 'NORMAL', 'HARD'] as const) {
      const b = el('button', 'seg-btn', d);
      b.type = 'button';
      b.dataset.difficulty = d;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onDifficultySelect(d));
      this.difficultyBtns.push(b);
      seg.appendChild(b);
    }
    diffRow.appendChild(seg);
    optPanel.appendChild(diffRow);

    const qualityRow = el('div', 'opt-row');
    qualityRow.appendChild(el('span', 'opt-label', 'Quality'));
    const qseg = el('div', 'opt-seg');
    for (const q of ['HIGH', 'LOW'] as const) {
      const b = el('button', 'seg-btn', q);
      b.type = 'button';
      b.dataset.quality = q.toLowerCase();
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onQualitySelect(q.toLowerCase() as QualityLevel));
      this.qualityBtns.push(b);
      qseg.appendChild(b);
    }
    qualityRow.appendChild(qseg);
    optPanel.appendChild(qualityRow);

    const soundRow = el('div', 'opt-row');
    soundRow.appendChild(el('span', 'opt-label', 'Sound'));
    const soundSeg = el('div', 'opt-seg');
    for (const on of [true, false] as const) {
      const b = el('button', 'seg-btn', on ? 'ON' : 'OFF');
      b.type = 'button';
      b.dataset.sound = on ? 'on' : 'off';
      b.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onSoundSelect(on));
      this.muteBtns.push(b);
      soundSeg.appendChild(b);
    }
    soundRow.appendChild(soundSeg);
    optPanel.appendChild(soundRow);

    const fpsRow = el('div', 'opt-row');
    fpsRow.appendChild(el('span', 'opt-label', 'Show FPS'));
    const fpsSeg = el('div', 'opt-seg');
    for (const on of [true, false] as const) {
      const b = el('button', 'seg-btn', on ? 'ON' : 'OFF');
      b.type = 'button';
      b.dataset.fps = on ? 'on' : 'off';
      b.setAttribute('aria-label', on ? 'Show FPS on' : 'Show FPS off');
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onFpsSelect(on));
      this.fpsBtns.push(b);
      fpsSeg.appendChild(b);
    }
    fpsRow.appendChild(fpsSeg);
    optPanel.appendChild(fpsRow);

    const optActions = el('div', 'panel-actions');
    this.fullscreenBtn = makeButton('FULLSCREEN', 'btn');
    this.fullscreenBtns.push(this.fullscreenBtn);
    this.fullscreenBtn.addEventListener('click', () => cb.onFullscreen());
    this.installBtn = makeButton('INSTALL APP', 'btn install');
    this.installBtn.hidden = true;
    this.installBtn.addEventListener('click', () => cb.onInstall());
    const doneBtn = makeButton('DONE', 'btn primary');
    doneBtn.addEventListener('click', () => cb.onOptionsClose());
    optActions.append(this.fullscreenBtn, this.installBtn, doneBtn);
    optPanel.appendChild(optActions);
    optPanel.appendChild(el('div', 'options-version', formatVersion()));

    this.optionsOverlay.appendChild(optPanel);
    this.optionsOverlay.addEventListener('click', (e) => {
      if (e.target === this.optionsOverlay) cb.onOptionsClose();
    });
    parent.appendChild(this.optionsOverlay);

    // --- install help sheet (manual steps on Android / iOS) -----------------------
    this.installHelpOverlay = el('div', 'overlay install-help');
    this.installHelpOverlay.hidden = true;
    this.installHelpOverlay.setAttribute('role', 'dialog');
    this.installHelpOverlay.setAttribute('aria-modal', 'true');
    this.installHelpOverlay.setAttribute('aria-label', 'Install Hamster Ball');
    const installPanel = el('div', 'panel install-panel');
    installPanel.appendChild(el('h2', '', 'Install Hamster Ball'));
    installPanel.appendChild(
      el('p', 'fullscreen-tip', 'Add Hamster Ball to your home screen and play in its own window.'),
    );
    this.installSteps = el('ol', 'install-steps');
    installPanel.appendChild(this.installSteps);
    this.installNote = el('p', 'install-note');
    installPanel.appendChild(this.installNote);
    const installBtns = el('div', 'fullscreen-buttons');
    const gotItBtn = makeButton('GOT IT', 'btn primary');
    gotItBtn.addEventListener('click', () => cb.onInstallHelpClose());
    installBtns.appendChild(gotItBtn);
    installPanel.appendChild(installBtns);
    this.installHelpOverlay.appendChild(installPanel);
    this.installHelpOverlay.addEventListener('click', (e) => {
      if (e.target === this.installHelpOverlay) cb.onInstallHelpClose();
    });
    parent.appendChild(this.installHelpOverlay);

    // --- match setup sheet (opened by START MATCH) --------------------------------
    this.matchSetup = el('div', 'overlay match-setup-overlay');
    this.matchSetup.hidden = true;
    this.matchSetup.setAttribute('role', 'dialog');
    this.matchSetup.setAttribute('aria-modal', 'true');
    this.matchSetup.setAttribute('aria-label', 'Match setup');
    const setupPanel = el('div', 'panel setup-panel');
    setupPanel.appendChild(el('h2', '', 'MATCH SETUP'));

    const stepBtn = (symbol: string, label: string, onClick: () => void): HTMLButtonElement => {
      const b = el('button', 'step-btn', symbol);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', onClick);
      return b;
    };

    const fields = el('div', 'setup-fields');
    const roundsField = el('div', 'setup-field');
    roundsField.appendChild(el('span', 'setup-label', 'Rounds'));
    const roundsStepper = el('div', 'stepper');
    this.roundsMinusBtn = stepBtn('−', 'One fewer round', () => cb.onRoundsChange(-1));
    this.roundsPlusBtn = stepBtn('+', 'One more round', () => cb.onRoundsChange(1));
    this.roundsValueEl = el('span', 'step-value rounds-value', '6');
    roundsStepper.append(this.roundsMinusBtn, this.roundsValueEl, this.roundsPlusBtn);
    roundsField.appendChild(roundsStepper);
    fields.appendChild(roundsField);

    const timeField = el('div', 'setup-field');
    timeField.appendChild(el('span', 'setup-label', 'Round time'));
    const timeStepper = el('div', 'stepper');
    this.timeMinusBtn = stepBtn('−', `One step shorter (${MATCH_LIMITS.roundLengthStep} s)`, () =>
      cb.onRoundLengthChange(-MATCH_LIMITS.roundLengthStep),
    );
    this.timePlusBtn = stepBtn('+', `One step longer (${MATCH_LIMITS.roundLengthStep} s)`, () =>
      cb.onRoundLengthChange(MATCH_LIMITS.roundLengthStep),
    );
    this.roundTimeValueEl = el('span', 'step-value round-time-value', '60 s');
    timeStepper.append(this.timeMinusBtn, this.roundTimeValueEl, this.timePlusBtn);
    timeField.appendChild(timeStepper);
    fields.appendChild(timeField);
    setupPanel.appendChild(fields);

    setupPanel.appendChild(el('span', 'setup-arenas-label', 'Arenas'));
    const chips = el('div', 'arena-chips');
    const arenaChips: Array<{ id: StageId; label: string; color: string }> = [
      { id: 'pantry-press', label: 'PANTRY PRESS', color: PALETTE.terracotta },
      { id: 'counter-push', label: 'COUNTER PUSH', color: PALETTE.stone },
      { id: 'sunflower-spin', label: 'SUNFLOWER SPIN', color: PALETTE.sunflower },
    ];
    for (const arena of arenaChips) {
      const chip = el('button', 'arena-chip');
      chip.type = 'button';
      chip.dataset.stage = arena.id;
      chip.setAttribute('aria-pressed', 'false');
      const dot = el('span', 'dot');
      dot.style.background = arena.color;
      chip.append(dot, document.createTextNode(arena.label), el('span', 'tick', '✓'));
      chip.addEventListener('click', () => cb.onStageToggle(arena.id));
      this.stageBtns.push({ id: arena.id, el: chip });
      chips.appendChild(chip);
    }
    setupPanel.appendChild(chips);

    const setupActions = el('div', 'setup-actions');
    const playBtn = makeButton('PLAY', 'btn primary');
    playBtn.addEventListener('click', () => cb.onStart());
    const backBtn = makeButton('BACK', 'btn');
    backBtn.addEventListener('click', () => cb.onSetupClose());
    setupActions.append(playBtn, backBtn);
    setupPanel.appendChild(setupActions);

    this.matchSetup.appendChild(setupPanel);
    this.matchSetup.addEventListener('click', (e) => {
      if (e.target === this.matchSetup) cb.onSetupClose();
    });
    parent.appendChild(this.matchSetup);
  }

  // --- title ---------------------------------------------------------------

  showTitle(): void {
    this.titleScreen.hidden = false;
  }

  hideTitle(): void {
    this.titleScreen.hidden = true;
  }

  setDifficultyLabel(d: Difficulty): void {
    for (const b of this.difficultyBtns) {
      const active = b.dataset.difficulty === d;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  setQualityLabel(q: QualityLevel): void {
    for (const b of this.qualityBtns) {
      const active = b.dataset.quality === q;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  setMuted(muted: boolean): void {
    const activeValue = muted ? 'off' : 'on';
    for (const b of this.muteBtns) {
      const active = b.dataset.sound === activeValue;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  setFpsLabel(enabled: boolean): void {
    const activeValue = enabled ? 'on' : 'off';
    for (const b of this.fpsBtns) {
      const active = b.dataset.fps === activeValue;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  setFullscreenAvailable(available: boolean): void {
    this.fullscreenBtn.hidden = !available;
    if (!available) this.fullscreenPrompt.hidden = true;
  }

  setFullscreenLabel(on: boolean): void {
    for (const b of this.fullscreenBtns) b.textContent = on ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
  }

  setFullscreenPrompt(visible: boolean): void {
    this.fullscreenPrompt.hidden = !visible;
  }

  isFullscreenPromptVisible(): boolean {
    return !this.fullscreenPrompt.hidden;
  }

  setOptionsVisible(visible: boolean): void {
    this.optionsOverlay.hidden = !visible;
  }

  isOptionsVisible(): boolean {
    return !this.optionsOverlay.hidden;
  }

  setInstallVisible(visible: boolean): void {
    this.installBtn.hidden = !visible;
  }

  showInstallHelp(platform: InstallPlatform): void {
    clearNode(this.installSteps);
    const steps =
      platform === 'ios'
        ? [
            'Tap the Share button.',
            'Scroll down and tap Add to Home Screen.',
            'Tap Add to put Hamster Ball on your home screen.',
          ]
        : [
            'Open the browser menu (⋮).',
            'Tap Install app or Add to Home screen.',
            'Confirm to add Hamster Ball to your home screen.',
          ];
    for (let i = 0; i < steps.length; i++) {
      const li = el('li', '');
      li.appendChild(el('span', 'step-num', String(i + 1)));
      li.appendChild(el('span', '', steps[i]));
      this.installSteps.appendChild(li);
    }
    this.installNote.textContent =
      platform === 'ios'
        ? 'On Android: open the browser menu and choose Install app or Add to Home screen.'
        : 'On iPhone / iPad: tap Share, then Add to Home Screen.';
    this.installHelpOverlay.hidden = false;
  }

  hideInstallHelp(): void {
    this.installHelpOverlay.hidden = true;
  }

  isInstallHelpVisible(): boolean {
    return !this.installHelpOverlay.hidden;
  }

  setMatchSettings(settings: MatchSettings): void {
    this.roundsValueEl.textContent = String(settings.rounds);
    this.roundTimeValueEl.textContent = `${settings.roundLength} s`;
    this.roundsMinusBtn.disabled = settings.rounds <= MATCH_LIMITS.minRounds;
    this.roundsPlusBtn.disabled = settings.rounds >= MATCH_LIMITS.maxRounds;
    this.timeMinusBtn.disabled = settings.roundLength <= MATCH_LIMITS.minRoundLength;
    this.timePlusBtn.disabled = settings.roundLength >= MATCH_LIMITS.maxRoundLength;
    const only = settings.stages.length === 1 ? settings.stages[0] : null;
    for (const { id, el: btn } of this.stageBtns) {
      const on = settings.stages.includes(id);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.disabled = on && id === only;
    }
  }

  setMatchSetupVisible(visible: boolean): void {
    this.matchSetup.hidden = !visible;
  }

  isMatchSetupVisible(): boolean {
    return !this.matchSetup.hidden;
  }

  // --- stage intro -----------------------------------------------------------

  showStageIntro(info: StageIntroInfo): void {
    clearNode(this.introCard);
    this.introCard.style.setProperty('--stage-accent', info.accent);
    const badge = el('div', 'intro-badge', `ROUND ${info.roundIndex + 1} OF ${info.roundsTotal}`);
    const iconWrap = el('div', 'intro-icon');
    iconWrap.appendChild(hazardSvg(info.icon, info.accent, 64));
    const title = el('h2', 'intro-title', info.stageName);
    const blurb = el('p', 'intro-blurb', info.blurb);
    const mech = el('p', 'intro-mech', info.mechanism);
    const skip = el('div', 'intro-skip', `Press any key to continue · auto-starts in ${ROUND.stageIntroDuration} s`);
    this.introCard.append(badge, iconWrap, title, blurb, mech, skip);
    this.stageIntro.hidden = false;
  }

  hideStageIntro(): void {
    this.stageIntro.hidden = true;
  }

  // --- countdown ---------------------------------------------------------------

  setCountdown(text: string | null, variant: 'count' | 'go' = 'count'): void {
    if (text === null) {
      this.countdownOverlay.hidden = true;
      return;
    }
    if (this.countdownOverlay.hidden || this.countdownNum.textContent !== text) {
      this.countdownNum.textContent = text;
      this.countdownNum.classList.remove('pop', 'go');
      void this.countdownNum.offsetWidth;
      this.countdownNum.classList.add('pop');
      if (variant === 'go') this.countdownNum.classList.add('go');
    }
    this.countdownOverlay.hidden = false;
  }

  // --- results --------------------------------------------------------------------

  private buildTable(rows: StandingRow[], primary: 'round' | 'total', highlightId = 0): HTMLElement {
    const table = el('div', 'result-table');
    const header = el('div', 'result-row header');
    header.append(
      el('span', 'col-rank', '#'),
      el('span', 'col-name', 'HAMSTER'),
      el('span', 'col-round', 'ROUND'),
      el('span', 'col-total', 'TOTAL'),
    );
    table.appendChild(header);
    rows.forEach((row, i) => {
      const r = el('div', `result-row${row.ballId === highlightId ? ' me' : ''}${i === 0 ? ' first' : ''}`);
      r.dataset.ballId = String(row.ballId);
      r.appendChild(el('span', 'col-rank', String(i + 1)));
      const nameWrap = el('span', 'col-name');
      nameWrap.appendChild(shapeSvg(row.shape as BallShape, row.color, 26));
      nameWrap.appendChild(el('span', 'result-name', row.name));
      r.appendChild(nameWrap);
      r.appendChild(el('span', `col-round${primary === 'round' ? ' strong' : ''}`, `+${row.roundScore}`));
      r.appendChild(el('span', `col-total${primary === 'total' ? ' strong' : ''}`, String(row.score)));
      table.appendChild(r);
    });
    return table;
  }

  showRoundResults(info: RoundResultsInfo): void {
    clearNode(this.roundResultsBody);
    const panel = this.roundResultsBody.parentElement;
    if (panel) panel.style.setProperty('--stage-accent', info.accent);
    this.roundResultsBody.appendChild(el('div', 'results-kicker', `ROUND ${info.roundIndex + 1} OF ${info.roundsTotal} COMPLETE`));
    this.roundResultsBody.appendChild(el('h2', 'results-title', 'Round results'));
    this.roundResultsBody.appendChild(this.buildTable(info.rows, 'round'));

    const nextBox = el('div', 'next-arena');
    if (info.nextStage) {
      nextBox.appendChild(el('div', 'next-label', 'NEXT ARENA'));
      nextBox.appendChild(hazardSvg(info.nextStage.icon, info.accent, 44));
      const txt = el('div', 'next-text');
      txt.appendChild(el('div', 'next-name', info.nextStage.name));
      txt.appendChild(el('div', 'next-blurb', info.nextStage.blurb));
      nextBox.appendChild(txt);
    } else {
      nextBox.appendChild(el('div', 'next-label', 'FINAL ROUND — NEXT UP: MATCH RESULTS'));
    }
    this.roundResultsBody.appendChild(nextBox);
    this.roundResultsBody.appendChild(el('div', 'results-hint', `SPACE or A to continue · auto-advances in ${ROUND.resultsAutoAdvance} s`));
    this.roundResults.hidden = false;
  }

  hideRoundResults(): void {
    this.roundResults.hidden = true;
  }

  showMatchResults(info: MatchResultsInfo): void {
    clearNode(this.matchResultsBody);
    const winnerRow = info.winnerId !== null ? info.rows.find((r) => r.ballId === info.winnerId) : undefined;
    const banner = el('div', `winner-banner${winnerRow ? '' : ' draw'}`);
    if (winnerRow) {
      banner.appendChild(shapeSvg(winnerRow.shape as BallShape, winnerRow.color, 46));
      banner.appendChild(el('span', 'winner-name', `${winnerRow.name} WINS!`));
    } else {
      banner.appendChild(el('span', 'winner-name', 'DRAW!'));
    }
    this.matchResultsBody.appendChild(banner);
    this.matchResultsBody.appendChild(el('h2', 'results-title', 'Final standings'));
    this.matchResultsBody.appendChild(this.buildTable(info.rows, 'total'));
    const actions = el('div', 'panel-actions');
    const rematch = makeButton('REMATCH', 'btn primary');
    rematch.addEventListener('click', () => this.cb.onRematch());
    const title = makeButton('TITLE', 'btn');
    title.addEventListener('click', () => this.cb.onTitle());
    actions.append(rematch, title);
    this.matchResultsBody.appendChild(actions);
    this.matchResults.hidden = false;
  }

  hideMatchResults(): void {
    this.matchResults.hidden = true;
  }

  // --- help & pause ---------------------------------------------------------------------

  setHelp(visible: boolean): void {
    this.helpOverlay.hidden = !visible;
  }

  isHelpVisible(): boolean {
    return !this.helpOverlay.hidden;
  }

  setPause(visible: boolean): void {
    this.pauseOverlay.hidden = !visible;
  }

  isPauseVisible(): boolean {
    return !this.pauseOverlay.hidden;
  }
}
