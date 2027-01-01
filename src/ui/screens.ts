import { ROUND, type Difficulty, type StageId } from '../core/config';
import { MATCH_LIMITS, type MatchSettings } from '../core/match-settings';
import type { StandingRow } from '../round/scoring';
import type { BallShape } from '../core/roster';
import type { InstallPlatform } from '../mobile/install';
import type { QualityLevel } from '../core/visual-quality';
import { formatVersion } from '../core/version';
import { PALETTE } from '../rendering/palette';
import { hamsterName, nativeLanguageName, t, type LanguagePreference, type Locale } from '../i18n';
import { clearNode, el, hazardSvg, makeButton, shapeSvg } from './dom';

export type HazardKind = 'pin' | 'ram' | 'sun';
export type OptionsPage = 'gameplay' | 'display';

export interface LanguageUiState {
  preference: LanguagePreference;
  locale: Locale;
  deviceLocale: Locale;
}

export interface ScreenCallbacks {
  onStart(): void;
  onSetupOpen(): void;
  onSetupClose(): void;
  onRoundsChange(delta: number): void;
  onRoundLengthChange(delta: number): void;
  onStageToggle(stage: StageId): void;
  onDifficultySelect(d: Difficulty): void;
  onQualitySelect(q: QualityLevel): void;
  onLanguageSelect(preference: LanguagePreference): void;
  onOptionsPageChange(source?: HTMLElement): void;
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

const PAGE_ORDER: readonly OptionsPage[] = ['gameplay', 'display'];

/** All menu and overlay screens layered above the canvas. */
export class Screens {
  private readonly parent: HTMLElement;
  private readonly cb: ScreenCallbacks;
  private readonly roots: HTMLElement[] = [];
  private readonly languagePreference: LanguagePreference;
  private readonly languageLocale: Locale;
  private readonly languageDeviceLocale: Locale;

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
  readonly languagePickerOverlay: HTMLElement;

  private readonly titleLanguageBtn: HTMLButtonElement;
  private readonly titleLanguageName: HTMLElement;
  private readonly optionsLanguageBtn: HTMLButtonElement;
  private readonly optionsLanguageValue: HTMLElement;
  private readonly pickerButtons: Array<{ pref: LanguagePreference; el: HTMLButtonElement }> = [];
  private readonly pagePrevBtn: HTMLButtonElement;
  private readonly pageNextBtn: HTMLButtonElement;
  private readonly pageCurrentEl: HTMLElement;
  private readonly pagePanels: Array<{ page: OptionsPage; el: HTMLElement }> = [];
  private optionsPage: OptionsPage = 'gameplay';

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
  private readonly legendFullscreenItem: HTMLElement;
  private readonly helpFullscreenItem: HTMLElement;
  private readonly installSteps: HTMLElement;
  private readonly installNote: HTMLElement;

  private readonly countdownNum: HTMLElement;
  private readonly introCard: HTMLElement;
  private readonly roundResultsBody: HTMLElement;
  private readonly matchResultsBody: HTMLElement;

  constructor(parent: HTMLElement, cb: ScreenCallbacks, language: LanguageUiState) {
    this.parent = parent;
    this.cb = cb;
    this.languagePreference = language.preference;
    this.languageLocale = language.locale;
    this.languageDeviceLocale = language.deviceLocale;

    // --- title ---------------------------------------------------------------
    this.titleScreen = el('div', 'screen title-screen');
    const hero = el('div', 'title-hero');
    const h1 = el('h1', 'game-title');
    h1.appendChild(el('span', 'title-a', t('title.nameA')));
    // Latin titles separate words with a space; Chinese characters sit side by side.
    if (this.languageLocale !== 'zh') h1.appendChild(document.createTextNode(' '));
    h1.appendChild(el('span', 'title-b', t('title.nameB')));
    hero.appendChild(h1);
    hero.appendChild(el('p', 'tagline', t('title.tagline')));
    this.titleScreen.appendChild(hero);

    const menu = el('div', 'title-menu');
    const btnRow = el('div', 'menu-buttons');
    const startBtn = makeButton(t('title.start'), 'btn primary big');
    startBtn.addEventListener('click', () => cb.onSetupOpen());
    const helpBtn = makeButton(t('title.help'), 'btn');
    helpBtn.addEventListener('click', () => cb.onHelp());
    const optionsBtn = makeButton(t('title.options'), 'btn');
    optionsBtn.addEventListener('click', () => cb.onOptions());
    btnRow.append(startBtn, helpBtn, optionsBtn);
    menu.appendChild(btnRow);

    const legend = el('div', 'legend');
    const legendItem = (key: string, label: string): HTMLElement => {
      const item = el('span', 'legend-item');
      item.appendChild(el('kbd', '', key));
      item.appendChild(el('span', '', label));
      return item;
    };
    legend.append(
      legendItem(t('legend.moveKey'), t('legend.move')),
      legendItem(t('legend.dashKey'), t('legend.dash')),
      legendItem(t('legend.pauseKey'), t('legend.pause')),
      legendItem(t('legend.restartKey'), t('legend.restart')),
      legendItem(t('legend.helpKey'), t('legend.help')),
      legendItem(t('legend.muteKey'), t('legend.mute')),
    );
    this.legendFullscreenItem = legendItem(t('legend.fullscreenKey'), t('legend.fullscreen'));
    legend.append(this.legendFullscreenItem, legendItem(t('legend.gamepadKey'), t('legend.gamepad')));
    menu.appendChild(legend);
    this.titleScreen.appendChild(menu);
    const versionBadge = el('div', 'version-badge', formatVersion());
    versionBadge.setAttribute('aria-label', t('title.versionAria', { version: formatVersion() }));
    this.titleScreen.appendChild(versionBadge);

    // Globe button appended after the main menu so gamepad focus still starts on START MATCH.
    this.titleLanguageBtn = el('button', 'title-lang-btn') as HTMLButtonElement;
    this.titleLanguageBtn.type = 'button';
    this.titleLanguageBtn.setAttribute('aria-haspopup', 'dialog');
    this.titleLanguageBtn.setAttribute('aria-expanded', 'false');
    this.titleLanguageBtn.innerHTML =
      '<svg class="globe-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M3 12h18M12 3c3 3.2 4.4 6.2 4.4 9s-1.4 5.8-4.4 9c-3-3.2-4.4-6.2-4.4-9S9 6.2 12 3z" fill="none" stroke="currentColor" stroke-width="2"/></svg>' +
      '<span class="title-lang-name"></span><span class="value-chevron" aria-hidden="true"></span>';
    this.titleLanguageName = this.titleLanguageBtn.querySelector('.title-lang-name') as HTMLElement;
    this.titleLanguageName.textContent = nativeLanguageName(this.languageLocale);
    this.titleLanguageBtn.setAttribute('aria-label', t('title.languageAria', { language: nativeLanguageName(this.languageLocale) }));
    this.titleLanguageBtn.addEventListener('click', () => this.openLanguagePicker());
    this.titleScreen.appendChild(this.titleLanguageBtn);
    this.addRoot(this.titleScreen);

    // --- stage intro -------------------------------------------------------------
    this.stageIntro = el('div', 'overlay stage-intro');
    this.stageIntro.hidden = true;
    this.introCard = el('div', 'panel intro-card');
    this.stageIntro.appendChild(this.introCard);
    this.stageIntro.addEventListener('click', () => cb.onIntroSkip());
    this.addRoot(this.stageIntro);

    // --- countdown -----------------------------------------------------------------
    this.countdownOverlay = el('div', 'countdown-overlay');
    this.countdownOverlay.hidden = true;
    this.countdownNum = el('div', 'countdown-num', '3');
    this.countdownOverlay.appendChild(this.countdownNum);
    this.addRoot(this.countdownOverlay);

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
    this.addRoot(this.roundResults);

    // --- match results ---------------------------------------------------------------
    this.matchResults = el('div', 'overlay match-results');
    this.matchResults.hidden = true;
    const mrPanel = el('div', 'panel results-panel match-panel');
    this.matchResultsBody = el('div', 'results-body');
    mrPanel.appendChild(this.matchResultsBody);
    this.matchResults.appendChild(mrPanel);
    this.addRoot(this.matchResults);

    // --- help ------------------------------------------------------------------------
    this.helpOverlay = el('div', 'overlay help-overlay');
    this.helpOverlay.hidden = true;
    const helpPanel = el('div', 'panel help-panel');
    helpPanel.appendChild(el('h2', '', t('help.title')));
    const helpGrid = el('div', 'help-grid');

    const c1 = el('div', 'help-col');
    c1.appendChild(el('h3', '', t('help.controls')));
    const controlsList = el('ul', 'help-list');
    const helpItem = (k: string, v: string): HTMLElement => {
      const li = el('li', '');
      li.appendChild(el('kbd', '', k));
      li.appendChild(document.createTextNode(` ${v}`));
      return li;
    };
    controlsList.append(
      helpItem(t('help.controls.moveKey'), t('help.controls.move')),
      helpItem(t('help.controls.dashKey'), t('help.controls.dash')),
      helpItem(t('help.controls.pauseKey'), t('help.controls.pause')),
      helpItem(t('help.controls.restartKey'), t('help.controls.restart')),
      helpItem(t('help.controls.helpKey'), t('help.controls.help')),
      helpItem(t('help.controls.muteKey'), t('help.controls.mute')),
    );
    this.helpFullscreenItem = helpItem(t('help.controls.fullscreenKey'), t('help.controls.fullscreen'));
    controlsList.append(
      this.helpFullscreenItem,
      helpItem(t('help.controls.telemetryKey'), t('help.controls.telemetry')),
      helpItem(t('help.controls.optionsKey'), t('help.controls.options')),
      helpItem(t('help.controls.gamepadKey'), t('help.controls.gamepad')),
    );
    c1.appendChild(controlsList);

    const c2 = el('div', 'help-col');
    c2.appendChild(el('h3', '', t('help.rules')));
    const rules = el('ul', 'help-list plain');
    for (const r of [
      t('help.rules.push'),
      t('help.rules.credit'),
      t('help.rules.respawn'),
      t('help.rules.defaults'),
    ]) {
      rules.appendChild(el('li', '', r));
    }
    c2.appendChild(rules);

    const c3 = el('div', 'help-col wide');
    c3.appendChild(el('h3', '', t('help.arenas')));
    const arenaHelp: Array<[HazardKind, string, string]> = [
      ['pin', t('stage.pantryPress.name'), t('help.arena.pantryPress')],
      ['ram', t('stage.counterPush.name'), t('help.arena.counterPush')],
      ['sun', t('stage.sunflowerSpin.name'), t('help.arena.sunflowerSpin')],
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
    const closeBtn = makeButton(t('help.close'), 'btn');
    closeBtn.addEventListener('click', () => this.cb.onCloseHelp());
    closeRow.appendChild(closeBtn);
    helpPanel.appendChild(closeRow);
    this.helpOverlay.appendChild(helpPanel);
    this.helpOverlay.addEventListener('click', (e) => {
      if (e.target === this.helpOverlay) this.cb.onCloseHelp();
    });
    this.addRoot(this.helpOverlay);

    // --- pause ------------------------------------------------------------------------
    this.pauseOverlay = el('div', 'overlay pause-overlay');
    this.pauseOverlay.hidden = true;
    const pausePanel = el('div', 'panel pause-panel');
    pausePanel.appendChild(el('h2', '', t('pause.title')));
    pausePanel.appendChild(el('p', 'pause-tip', t('pause.tip')));
    const pauseBtns = el('div', 'pause-buttons');
    const resumeBtn = makeButton(t('pause.resume'), 'btn primary');
    resumeBtn.addEventListener('click', () => cb.onResume());
    const pauseOptionsBtn = makeButton(t('pause.options'), 'btn');
    pauseOptionsBtn.addEventListener('click', () => cb.onOptions());
    const quitBtn = makeButton(t('pause.quit'), 'btn');
    quitBtn.addEventListener('click', () => cb.onQuitToTitle());
    pauseBtns.append(resumeBtn, pauseOptionsBtn, quitBtn);
    pausePanel.appendChild(pauseBtns);
    this.pauseOverlay.appendChild(pausePanel);
    this.addRoot(this.pauseOverlay);

    // --- fullscreen prompt (shown on touch devices, remembered if dismissed) ------
    this.fullscreenPrompt = el('div', 'overlay fullscreen-prompt');
    this.fullscreenPrompt.hidden = true;
    const fsPanel = el('div', 'panel fullscreen-panel');
    fsPanel.appendChild(el('h2', '', t('fullscreen.promptTitle')));
    fsPanel.appendChild(el('p', 'fullscreen-tip', t('fullscreen.promptTip')));
    const fsBtns = el('div', 'fullscreen-buttons');
    const goFsBtn = makeButton(t('fullscreen.go'), 'btn primary');
    goFsBtn.addEventListener('click', () => cb.onFullscreen());
    const notNowBtn = makeButton(t('fullscreen.notNow'), 'btn');
    notNowBtn.addEventListener('click', () => cb.onFullscreenDismiss());
    fsBtns.append(goFsBtn, notNowBtn);
    fsPanel.appendChild(fsBtns);
    this.fullscreenPrompt.appendChild(fsPanel);
    this.addRoot(this.fullscreenPrompt);

    // --- options panel (shared by title and pause) --------------------------------
    this.optionsOverlay = el('div', 'overlay options-overlay');
    this.optionsOverlay.hidden = true;
    this.optionsOverlay.setAttribute('role', 'dialog');
    this.optionsOverlay.setAttribute('aria-modal', 'true');
    this.optionsOverlay.setAttribute('aria-label', t('options.title'));
    const optPanel = el('div', 'panel options-panel');
    optPanel.appendChild(el('h2', '', t('options.title')));

    const switcher = el('div', 'page-switcher');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', t('options.pagesAria'));
    this.pagePrevBtn = makeButton('←', 'seg-btn page-arrow');
    this.pagePrevBtn.setAttribute('aria-label', t('options.prevPage'));
    this.pageCurrentEl = el('div', 'page-current', t('options.pageGameplay'));
    this.pageCurrentEl.setAttribute('aria-live', 'polite');
    this.pageNextBtn = makeButton('→', 'seg-btn page-arrow');
    this.pageNextBtn.setAttribute('aria-label', t('options.nextPage'));
    switcher.append(this.pagePrevBtn, this.pageCurrentEl, this.pageNextBtn);
    this.pagePrevBtn.addEventListener('click', () => this.stepOptionsPage(-1, this.pagePrevBtn));
    this.pageNextBtn.addEventListener('click', () => this.stepOptionsPage(1, this.pageNextBtn));
    const arrowKey = (e: KeyboardEvent): void => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const step = e.key === 'ArrowLeft' ? -1 : 1;
      const target = step < 0 ? this.pagePrevBtn : this.pageNextBtn;
      target.focus();
      this.stepOptionsPage(step, target);
    };
    this.pagePrevBtn.addEventListener('keydown', arrowKey);
    this.pageNextBtn.addEventListener('keydown', arrowKey);
    optPanel.appendChild(switcher);

    const gameplayPage = el('div', 'opt-page');
    const displayPage = el('div', 'opt-page');
    displayPage.hidden = true;
    this.pagePanels.push({ page: 'gameplay', el: gameplayPage }, { page: 'display', el: displayPage });

    // Gameplay page: difficulty + language
    const diffRow = el('div', 'opt-row');
    diffRow.appendChild(el('span', 'opt-label', t('options.difficulty')));
    const seg = el('div', 'opt-seg');
    const diffLabels: Record<Difficulty, string> = {
      EASY: t('options.easy'),
      NORMAL: t('options.normal'),
      HARD: t('options.hard'),
    };
    for (const d of ['EASY', 'NORMAL', 'HARD'] as const) {
      const b = el('button', 'seg-btn', diffLabels[d]);
      b.type = 'button';
      b.dataset.difficulty = d;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onDifficultySelect(d));
      this.difficultyBtns.push(b);
      seg.appendChild(b);
    }
    diffRow.appendChild(seg);
    gameplayPage.appendChild(diffRow);

    const languageRow = el('div', 'opt-row');
    languageRow.appendChild(el('span', 'opt-label', t('options.language')));
    const langSeg = el('div', 'opt-seg');
    this.optionsLanguageBtn = el('button', 'value-btn') as HTMLButtonElement;
    this.optionsLanguageBtn.type = 'button';
    this.optionsLanguageBtn.setAttribute('aria-haspopup', 'dialog');
    this.optionsLanguageBtn.setAttribute('aria-expanded', 'false');
    this.optionsLanguageValue = el('span', 'value-label', this.languageValueLabel());
    this.optionsLanguageBtn.append(this.optionsLanguageValue, el('span', 'value-chevron'));
    this.optionsLanguageBtn.setAttribute('aria-label', t('options.languagePickerAria', { language: this.languageValueLabel() }));
    this.optionsLanguageBtn.addEventListener('click', () => this.openLanguagePicker());
    langSeg.appendChild(this.optionsLanguageBtn);
    languageRow.appendChild(langSeg);
    gameplayPage.appendChild(languageRow);

    // Display & Audio page: quality, sound, FPS
    const qualityRow = el('div', 'opt-row');
    qualityRow.appendChild(el('span', 'opt-label', t('options.quality')));
    const qseg = el('div', 'opt-seg');
    const qualityLabels: Record<'high' | 'low', string> = { high: t('options.high'), low: t('options.low') };
    for (const q of ['HIGH', 'LOW'] as const) {
      const level = q.toLowerCase() as QualityLevel;
      const b = el('button', 'seg-btn', qualityLabels[level]);
      b.type = 'button';
      b.dataset.quality = level;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onQualitySelect(level));
      this.qualityBtns.push(b);
      qseg.appendChild(b);
    }
    qualityRow.appendChild(qseg);
    displayPage.appendChild(qualityRow);

    const soundRow = el('div', 'opt-row');
    soundRow.appendChild(el('span', 'opt-label', t('options.sound')));
    const soundSeg = el('div', 'opt-seg');
    for (const on of [true, false] as const) {
      const b = el('button', 'seg-btn', on ? t('options.on') : t('options.off'));
      b.type = 'button';
      b.dataset.sound = on ? 'on' : 'off';
      b.setAttribute('aria-label', on ? t('options.soundOnAria') : t('options.soundOffAria'));
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onSoundSelect(on));
      this.muteBtns.push(b);
      soundSeg.appendChild(b);
    }
    soundRow.appendChild(soundSeg);
    displayPage.appendChild(soundRow);

    const fpsRow = el('div', 'opt-row');
    fpsRow.appendChild(el('span', 'opt-label', t('options.fps')));
    const fpsSeg = el('div', 'opt-seg');
    for (const on of [true, false] as const) {
      const b = el('button', 'seg-btn', on ? t('options.on') : t('options.off'));
      b.type = 'button';
      b.dataset.fps = on ? 'on' : 'off';
      b.setAttribute('aria-label', on ? t('options.fpsOnAria') : t('options.fpsOffAria'));
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => cb.onFpsSelect(on));
      this.fpsBtns.push(b);
      fpsSeg.appendChild(b);
    }
    fpsRow.appendChild(fpsSeg);
    displayPage.appendChild(fpsRow);

    optPanel.append(gameplayPage, displayPage);

    const optActions = el('div', 'panel-actions');
    this.fullscreenBtn = makeButton(t('fullscreen.button'), 'btn');
    this.fullscreenBtns.push(this.fullscreenBtn);
    this.fullscreenBtn.addEventListener('click', () => cb.onFullscreen());
    this.installBtn = makeButton(t('options.install'), 'btn install');
    this.installBtn.hidden = true;
    this.installBtn.addEventListener('click', () => cb.onInstall());
    const doneBtn = makeButton(t('options.done'), 'btn primary');
    doneBtn.addEventListener('click', () => cb.onOptionsClose());
    optActions.append(this.fullscreenBtn, this.installBtn, doneBtn);
    optPanel.appendChild(optActions);
    optPanel.appendChild(el('div', 'options-version', formatVersion()));

    this.optionsOverlay.appendChild(optPanel);
    this.optionsOverlay.addEventListener('click', (e) => {
      if (e.target === this.optionsOverlay) cb.onOptionsClose();
    });
    this.addRoot(this.optionsOverlay);

    // --- language picker sheet (opened from Options or the title globe button) ----
    this.languagePickerOverlay = el('div', 'overlay language-picker-overlay');
    this.languagePickerOverlay.hidden = true;
    this.languagePickerOverlay.setAttribute('role', 'dialog');
    this.languagePickerOverlay.setAttribute('aria-modal', 'true');
    this.languagePickerOverlay.setAttribute('aria-label', t('options.language'));
    const pickerPanel = el('div', 'panel language-panel');
    pickerPanel.appendChild(el('h2', '', t('options.language')));
    pickerPanel.appendChild(el('p', 'language-sub', t('options.pickerSub')));
    const langGrid = el('div', 'lang-grid');
    const choices: Array<[LanguagePreference, string]> = [
      ['auto', this.autoLabel()],
      ['en', nativeLanguageName('en')],
      ['zh', nativeLanguageName('zh')],
      ['ms', nativeLanguageName('ms')],
    ];
    for (const [pref, label] of choices) {
      const b = el('button', 'lang-btn') as HTMLButtonElement;
      b.type = 'button';
      b.dataset.lang = pref;
      const active = pref === this.languagePreference;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      const check = el('span', 'lang-check', '✓');
      check.setAttribute('aria-hidden', 'true');
      b.append(el('span', 'lang-btn-label', label), check);
      b.addEventListener('click', () => {
        this.hideLanguagePicker();
        this.cb.onLanguageSelect(pref);
      });
      this.pickerButtons.push({ pref, el: b });
      langGrid.appendChild(b);
    }
    pickerPanel.appendChild(langGrid);
    const pickerActions = el('div', 'panel-actions');
    const pickerDone = makeButton(t('options.done'), 'btn primary');
    pickerDone.addEventListener('click', () => this.hideLanguagePicker());
    pickerActions.appendChild(pickerDone);
    pickerPanel.appendChild(pickerActions);
    this.languagePickerOverlay.appendChild(pickerPanel);
    this.languagePickerOverlay.addEventListener('click', (e) => {
      if (e.target === this.languagePickerOverlay) this.hideLanguagePicker();
    });
    this.addRoot(this.languagePickerOverlay);

    // --- install help sheet (manual steps on Android / iOS) -----------------------
    this.installHelpOverlay = el('div', 'overlay install-help');
    this.installHelpOverlay.hidden = true;
    this.installHelpOverlay.setAttribute('role', 'dialog');
    this.installHelpOverlay.setAttribute('aria-modal', 'true');
    this.installHelpOverlay.setAttribute('aria-label', t('install.title', { name: t('app.name') }));
    const installPanel = el('div', 'panel install-panel');
    installPanel.appendChild(el('h2', '', t('install.title', { name: t('app.name') })));
    installPanel.appendChild(el('p', 'fullscreen-tip', t('install.tip', { name: t('app.name') })));
    this.installSteps = el('ol', 'install-steps');
    installPanel.appendChild(this.installSteps);
    this.installNote = el('p', 'install-note');
    installPanel.appendChild(this.installNote);
    const installBtns = el('div', 'fullscreen-buttons');
    const gotItBtn = makeButton(t('install.gotIt'), 'btn primary');
    gotItBtn.addEventListener('click', () => cb.onInstallHelpClose());
    installBtns.appendChild(gotItBtn);
    installPanel.appendChild(installBtns);
    this.installHelpOverlay.appendChild(installPanel);
    this.installHelpOverlay.addEventListener('click', (e) => {
      if (e.target === this.installHelpOverlay) cb.onInstallHelpClose();
    });
    this.addRoot(this.installHelpOverlay);

    // --- match setup sheet (opened by START MATCH) --------------------------------
    this.matchSetup = el('div', 'overlay match-setup-overlay');
    this.matchSetup.hidden = true;
    this.matchSetup.setAttribute('role', 'dialog');
    this.matchSetup.setAttribute('aria-modal', 'true');
    this.matchSetup.setAttribute('aria-label', t('setup.title'));
    const setupPanel = el('div', 'panel setup-panel');
    setupPanel.appendChild(el('h2', '', t('setup.title')));

    const stepBtn = (symbol: string, label: string, onClick: () => void): HTMLButtonElement => {
      const b = el('button', 'step-btn', symbol);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.addEventListener('click', onClick);
      return b;
    };

    const fields = el('div', 'setup-fields');
    const roundsField = el('div', 'setup-field');
    roundsField.appendChild(el('span', 'setup-label', t('setup.rounds')));
    const roundsStepper = el('div', 'stepper');
    this.roundsMinusBtn = stepBtn('−', t('setup.roundsFewerAria'), () => cb.onRoundsChange(-1));
    this.roundsPlusBtn = stepBtn('+', t('setup.roundsMoreAria'), () => cb.onRoundsChange(1));
    this.roundsValueEl = el('span', 'step-value rounds-value', '6');
    roundsStepper.append(this.roundsMinusBtn, this.roundsValueEl, this.roundsPlusBtn);
    roundsField.appendChild(roundsStepper);
    fields.appendChild(roundsField);

    const timeField = el('div', 'setup-field');
    timeField.appendChild(el('span', 'setup-label', t('setup.roundTime')));
    const timeStepper = el('div', 'stepper');
    this.timeMinusBtn = stepBtn('−', t('setup.timeShorterAria', { step: MATCH_LIMITS.roundLengthStep }), () =>
      cb.onRoundLengthChange(-MATCH_LIMITS.roundLengthStep),
    );
    this.timePlusBtn = stepBtn('+', t('setup.timeLongerAria', { step: MATCH_LIMITS.roundLengthStep }), () =>
      cb.onRoundLengthChange(MATCH_LIMITS.roundLengthStep),
    );
    this.roundTimeValueEl = el('span', 'step-value round-time-value', t('setup.seconds', { value: 60 }));
    timeStepper.append(this.timeMinusBtn, this.roundTimeValueEl, this.timePlusBtn);
    timeField.appendChild(timeStepper);
    fields.appendChild(timeField);
    setupPanel.appendChild(fields);

    setupPanel.appendChild(el('span', 'setup-arenas-label', t('setup.arenas')));
    const chips = el('div', 'arena-chips');
    const arenaChips: Array<{ id: StageId; label: string; color: string }> = [
      { id: 'pantry-press', label: t('stage.pantryPress.name'), color: PALETTE.terracotta },
      { id: 'counter-push', label: t('stage.counterPush.name'), color: PALETTE.stone },
      { id: 'sunflower-spin', label: t('stage.sunflowerSpin.name'), color: PALETTE.sunflower },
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
    const playBtn = makeButton(t('setup.play'), 'btn primary');
    playBtn.addEventListener('click', () => cb.onStart());
    const backBtn = makeButton(t('setup.back'), 'btn');
    backBtn.addEventListener('click', () => cb.onSetupClose());
    setupActions.append(playBtn, backBtn);
    setupPanel.appendChild(setupActions);

    this.matchSetup.appendChild(setupPanel);
    this.matchSetup.addEventListener('click', (e) => {
      if (e.target === this.matchSetup) cb.onSetupClose();
    });
    this.addRoot(this.matchSetup);

    this.applyOptionsPage();
  }

  private addRoot<T extends HTMLElement>(node: T): T {
    this.roots.push(node);
    this.parent.appendChild(node);
    return node;
  }

  private languageValueLabel(): string {
    if (this.languagePreference === 'auto') return this.autoLabel();
    return nativeLanguageName(this.languagePreference);
  }

  private autoLabel(): string {
    return t('options.languageAuto', { language: nativeLanguageName(this.languageDeviceLocale) });
  }

  private openLanguagePicker(): void {
    this.languagePickerOverlay.hidden = false;
    this.titleLanguageBtn.setAttribute('aria-expanded', 'true');
    this.optionsLanguageBtn.setAttribute('aria-expanded', 'true');
    const active = this.pickerButtons.find((b) => b.pref === this.languagePreference) ?? this.pickerButtons[0];
    active?.el.focus({ preventScroll: true });
  }

  hideLanguagePicker(): void {
    if (this.languagePickerOverlay.hidden) return;
    this.languagePickerOverlay.hidden = true;
    this.titleLanguageBtn.setAttribute('aria-expanded', 'false');
    this.optionsLanguageBtn.setAttribute('aria-expanded', 'false');
  }

  isLanguagePickerVisible(): boolean {
    return !this.languagePickerOverlay.hidden;
  }

  private applyOptionsPage(): void {
    for (const panel of this.pagePanels) {
      panel.el.hidden = panel.page !== this.optionsPage;
    }
    this.pageCurrentEl.textContent = t(this.optionsPage === 'gameplay' ? 'options.pageGameplay' : 'options.pageDisplay');
  }

  private stepOptionsPage(step: number, source?: HTMLElement): void {
    const idx = PAGE_ORDER.indexOf(this.optionsPage);
    const next = PAGE_ORDER[(idx + step + PAGE_ORDER.length) % PAGE_ORDER.length];
    this.optionsPage = next;
    this.applyOptionsPage();
    this.cb.onOptionsPageChange(source);
  }

  /** Remove every screen root so a new localized instance can replace this one. */
  destroy(): void {
    for (const root of this.roots) root.remove();
    this.roots.length = 0;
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
    this.legendFullscreenItem.hidden = !available;
    this.helpFullscreenItem.hidden = !available;
    if (!available) this.fullscreenPrompt.hidden = true;
  }

  setFullscreenLabel(on: boolean): void {
    for (const b of this.fullscreenBtns) b.textContent = on ? t('fullscreen.exit') : t('fullscreen.button');
  }

  setFullscreenPrompt(visible: boolean): void {
    this.fullscreenPrompt.hidden = !visible;
  }

  isFullscreenPromptVisible(): boolean {
    return !this.fullscreenPrompt.hidden;
  }

  setOptionsVisible(visible: boolean): void {
    this.optionsOverlay.hidden = !visible;
    if (!visible) this.hideLanguagePicker();
  }

  isOptionsVisible(): boolean {
    return !this.optionsOverlay.hidden;
  }

  setInstallVisible(visible: boolean): void {
    this.installBtn.hidden = !visible;
  }

  showInstallHelp(platform: InstallPlatform): void {
    clearNode(this.installSteps);
    const appName = t('app.name');
    const steps =
      platform === 'ios'
        ? [t('install.ios.step1'), t('install.ios.step2'), t('install.ios.step3', { name: appName })]
        : [t('install.android.step1'), t('install.android.step2'), t('install.android.step3', { name: appName })];
    for (let i = 0; i < steps.length; i++) {
      const li = el('li', '');
      li.appendChild(el('span', 'step-num', String(i + 1)));
      li.appendChild(el('span', '', steps[i]));
      this.installSteps.appendChild(li);
    }
    this.installNote.textContent = platform === 'ios' ? t('install.noteAndroid') : t('install.noteIos');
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
    this.roundTimeValueEl.textContent = t('setup.seconds', { value: settings.roundLength });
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
    const badge = el('div', 'intro-badge', t('intro.round', { round: info.roundIndex + 1, total: info.roundsTotal }));
    const iconWrap = el('div', 'intro-icon');
    iconWrap.appendChild(hazardSvg(info.icon, info.accent, 64));
    const title = el('h2', 'intro-title', info.stageName);
    const blurb = el('p', 'intro-blurb', info.blurb);
    const mech = el('p', 'intro-mech', info.mechanism);
    const skip = el('div', 'intro-skip', t('intro.skip', { seconds: ROUND.stageIntroDuration }));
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
      el('span', 'col-name', t('results.headerHamster')),
      el('span', 'col-round', t('results.headerRound')),
      el('span', 'col-total', t('results.headerTotal')),
    );
    table.appendChild(header);
    rows.forEach((row, i) => {
      const r = el('div', `result-row${row.ballId === highlightId ? ' me' : ''}${i === 0 ? ' first' : ''}`);
      r.dataset.ballId = String(row.ballId);
      r.appendChild(el('span', 'col-rank', String(i + 1)));
      const nameWrap = el('span', 'col-name');
      nameWrap.appendChild(shapeSvg(row.shape as BallShape, row.color, 26));
      nameWrap.appendChild(el('span', 'result-name', hamsterName(row.ballId)));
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
    this.roundResultsBody.appendChild(
      el('div', 'results-kicker', t('results.roundKicker', { round: info.roundIndex + 1, total: info.roundsTotal })),
    );
    this.roundResultsBody.appendChild(el('h2', 'results-title', t('results.roundTitle')));
    this.roundResultsBody.appendChild(this.buildTable(info.rows, 'round'));

    const nextBox = el('div', 'next-arena');
    if (info.nextStage) {
      nextBox.appendChild(el('div', 'next-label', t('results.nextArena')));
      nextBox.appendChild(hazardSvg(info.nextStage.icon, info.accent, 44));
      const txt = el('div', 'next-text');
      txt.appendChild(el('div', 'next-name', info.nextStage.name));
      txt.appendChild(el('div', 'next-blurb', info.nextStage.blurb));
      nextBox.appendChild(txt);
    } else {
      nextBox.appendChild(el('div', 'next-label', t('results.finalRound')));
    }
    this.roundResultsBody.appendChild(nextBox);
    this.roundResultsBody.appendChild(el('div', 'results-hint', t('results.advanceHint', { seconds: ROUND.resultsAutoAdvance })));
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
      banner.appendChild(el('span', 'winner-name', t('results.winner', { name: hamsterName(winnerRow.ballId) })));
    } else {
      banner.appendChild(el('span', 'winner-name', t('results.draw')));
    }
    this.matchResultsBody.appendChild(banner);
    this.matchResultsBody.appendChild(el('h2', 'results-title', t('results.finalStandings')));
    this.matchResultsBody.appendChild(this.buildTable(info.rows, 'total'));
    const actions = el('div', 'panel-actions');
    const rematch = makeButton(t('results.rematch'), 'btn primary');
    rematch.addEventListener('click', () => this.cb.onRematch());
    const title = makeButton(t('results.title'), 'btn');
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
