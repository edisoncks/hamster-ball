export type InstallPlatform = 'android' | 'ios' | 'other';

export interface InstallChoice {
  outcome?: 'accepted' | 'dismissed';
  platform?: string;
}

interface BeforeInstallPromptEventLike extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<InstallChoice | void> | void;
  readonly userChoice?: Promise<InstallChoice>;
}

/** Device family used to choose the manual install steps. */
export function detectInstallPlatform(nav: Navigator = navigator): InstallPlatform {
  const ua = nav.userAgent || '';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  // iPadOS reports a desktop Mac user agent but keeps touch support.
  if (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'other';
}

/** True when the game is already running as an installed app or fullscreen PWA. */
export function isStandaloneDisplay(win: Window = window): boolean {
  if (typeof win.matchMedia === 'function') {
    if (win.matchMedia('(display-mode: standalone)').matches) return true;
    if (win.matchMedia('(display-mode: fullscreen)').matches) return true;
  }
  return (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** True only when the manifest launched a fullscreen display mode (no system bars). */
export function isFullscreenDisplayMode(win: Window = window): boolean {
  return typeof win.matchMedia === 'function' && win.matchMedia('(display-mode: fullscreen)').matches;
}

/**
 * Drives the title-screen INSTALL APP button.
 *
 * Browsers that fire `beforeinstallprompt` (Chrome, Edge, Samsung Internet and
 * Brave builds that support it) get the native install dialog via prompt().
 * Android and iOS browsers without that event get a short manual steps sheet.
 * The button stays hidden on desktop browsers that never offer installation,
 * and hides everywhere once the app is installed or already running standalone.
 */
export class InstallManager {
  readonly platform: InstallPlatform;
  private deferred: BeforeInstallPromptEventLike | null = null;
  private installed: boolean;
  private disposeDisplayWatch: (() => void) | null = null;

  constructor(private readonly onChange: () => void) {
    this.platform = detectInstallPlatform();
    this.installed = isStandaloneDisplay();
  }

  /** Whether the title-screen INSTALL APP button should be shown. */
  get available(): boolean {
    if (this.installed) return false;
    return this.deferred !== null || this.platform !== 'other';
  }

  start(): void {
    window.addEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', this.handleAppInstalled);
    if (typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(display-mode: standalone)');
      const listener = (): void => this.refreshInstalled();
      if (typeof query.addEventListener === 'function') {
        query.addEventListener('change', listener);
        this.disposeDisplayWatch = () => query.removeEventListener('change', listener);
      }
    }
    this.onChange();
  }

  dispose(): void {
    window.removeEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', this.handleAppInstalled);
    this.disposeDisplayWatch?.();
    this.disposeDisplayWatch = null;
  }

  /**
   * Call directly from the INSTALL APP click handler so prompt() stays inside
   * the user gesture. Returns 'prompted' after opening the native dialog,
   * 'instructions' when the platform needs manual steps, or 'unavailable'.
   */
  async promptOrInstructions(): Promise<'prompted' | 'instructions' | 'unavailable'> {
    if (this.installed) return 'unavailable';
    const deferred = this.deferred;
    if (deferred) {
      // A BeforeInstallPromptEvent can only be prompted once.
      this.deferred = null;
      let choice: InstallChoice | undefined;
      try {
        const promptResult = await deferred.prompt();
        choice = (await deferred.userChoice) ?? promptResult ?? undefined;
      } catch {
        /* dismissed or invalid prompt: leave the install entry available */
      }
      if (choice?.outcome === 'accepted') this.installed = true;
      this.onChange();
      return 'prompted';
    }
    if (this.platform !== 'other') return 'instructions';
    return 'unavailable';
  }

  private refreshInstalled(): void {
    if (!isStandaloneDisplay()) return;
    this.installed = true;
    this.deferred = null;
    this.onChange();
  }

  private handleBeforeInstallPrompt = (event: Event): void => {
    // Defer the browser's default prompt so the explicit INSTALL APP button can
    // trigger it on a user tap.
    event.preventDefault();
    this.deferred = event as BeforeInstallPromptEventLike;
    this.onChange();
  };

  private handleAppInstalled = (): void => {
    this.installed = true;
    this.deferred = null;
    this.onChange();
  };
}
