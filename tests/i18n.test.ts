import { afterEach, describe, expect, it } from 'vitest';
import {
  CATALOGS,
  LOCALE_TAGS,
  formatMessage,
  getLocale,
  hamsterName,
  loadStoredLanguage,
  nativeLanguageName,
  parseLanguageOverride,
  parseStoredLanguage,
  resolveLanguageState,
  resolveLocale,
  setLocale,
  t,
  translate,
  type MessageKey,
} from '../src/i18n';

function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function setStored(value: string | null): void {
  const storage = {
    getItem: (key: string) => (key === 'hamster-ball-lang' ? value : null),
    setItem: () => undefined,
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}

afterEach(() => {
  setLocale('en');
});

describe('language preference and locale resolution', () => {
  it('matches supported device languages in order and falls back to English', () => {
    expect(resolveLocale('auto', ['zh-CN'])).toBe('zh');
    expect(resolveLocale('auto', ['zh-Hans-SG', 'en-US'])).toBe('zh');
    expect(resolveLocale('auto', ['en-US', 'zh-CN'])).toBe('en');
    expect(resolveLocale('auto', ['fr-FR', 'zh-TW'])).toBe('zh');
    expect(resolveLocale('auto', ['ms-MY'])).toBe('ms');
    expect(resolveLocale('auto', ['ms-BN', 'en-US'])).toBe('ms');
    expect(resolveLocale('auto', ['en-GB', 'ms-MY'])).toBe('en');
    expect(resolveLocale('auto', ['fr-FR', 'ms-MY'])).toBe('ms');
    expect(resolveLocale('auto', ['MS-SG'])).toBe('ms');
    expect(resolveLocale('auto', ['msa'])).toBe('ms');
    expect(resolveLocale('auto', ['fr-FR', 'de-DE'])).toBe('en');
    expect(resolveLocale('auto', [])).toBe('en');
    expect(resolveLocale('auto', ['ZH-HK'])).toBe('zh');
  });

  it('honours explicit en/zh/ms preferences over the device language', () => {
    expect(resolveLocale('en', ['zh-CN'])).toBe('en');
    expect(resolveLocale('zh', ['en-US'])).toBe('zh');
    expect(resolveLocale('ms', ['en-US'])).toBe('ms');
  });

  it('parses only valid stored values and defaults to auto', () => {
    expect(parseStoredLanguage('auto')).toBe('auto');
    expect(parseStoredLanguage('en')).toBe('en');
    expect(parseStoredLanguage('zh')).toBe('zh');
    expect(parseStoredLanguage('ms')).toBe('ms');
    expect(parseStoredLanguage('fr')).toBe('auto');
    expect(parseStoredLanguage(null)).toBe('auto');
    expect(parseStoredLanguage('')).toBe('auto');
  });

  it('accepts only en/zh/ms URL overrides', () => {
    expect(parseLanguageOverride('?lang=en')).toBe('en');
    expect(parseLanguageOverride('?lang=zh')).toBe('zh');
    expect(parseLanguageOverride('?lang=ms')).toBe('ms');
    expect(parseLanguageOverride('?lang=fr')).toBeNull();
    expect(parseLanguageOverride('?lang=auto')).toBeNull();
    expect(parseLanguageOverride('')).toBeNull();
  });

  it('resolves URL override > stored preference > device language', () => {
    expect(resolveLanguageState('', 'auto', ['zh-CN'])).toEqual({
      preference: 'auto',
      locale: 'zh',
      urlOverride: false,
    });
    expect(resolveLanguageState('', 'en', ['zh-CN'])).toEqual({
      preference: 'en',
      locale: 'en',
      urlOverride: false,
    });
    expect(resolveLanguageState('?lang=zh', 'en', ['en-US'])).toEqual({
      preference: 'zh',
      locale: 'zh',
      urlOverride: true,
    });
    expect(resolveLanguageState('?lang=ms', 'en', ['en-US'])).toEqual({
      preference: 'ms',
      locale: 'ms',
      urlOverride: true,
    });
    expect(resolveLanguageState('', 'auto', ['ms-MY'])).toEqual({
      preference: 'auto',
      locale: 'ms',
      urlOverride: false,
    });
    expect(resolveLanguageState('?lang=de', 'auto', ['zh-CN'])).toEqual({
      preference: 'auto',
      locale: 'zh',
      urlOverride: false,
    });
  });

  it('reads the stored preference safely and defaults to auto', () => {
    setStored('zh');
    expect(loadStoredLanguage()).toBe('zh');
    setStored('bogus');
    expect(loadStoredLanguage()).toBe('auto');
    setStored(null);
    expect(loadStoredLanguage()).toBe('auto');
  });
});

describe('catalogs and interpolation', () => {
  it('has every English key translated to a non-empty string in every catalog', () => {
    const keys = Object.keys(CATALOGS.en) as MessageKey[];
    expect(keys.length).toBeGreaterThan(100);
    for (const locale of ['zh', 'ms'] as const) {
      for (const key of keys) {
        expect(CATALOGS[locale][key], `${locale}:${key}`).toBeTruthy();
        expect(CATALOGS[locale][key].trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps placeholder names identical across languages', () => {
    for (const key of Object.keys(CATALOGS.en) as MessageKey[]) {
      expect(placeholders(CATALOGS.zh[key]), key).toEqual(placeholders(CATALOGS.en[key]));
      expect(placeholders(CATALOGS.ms[key]), key).toEqual(placeholders(CATALOGS.en[key]));
    }
  });

  it('includes stage metadata for every arena', () => {
    for (const slug of ['pantryPress', 'counterPush', 'sunflowerSpin'] as const) {
      for (const suffix of ['name', 'blurb', 'mechanism'] as const) {
        const key = `stage.${slug}.${suffix}` as MessageKey;
        for (const locale of ['en', 'zh', 'ms'] as const) {
          expect(CATALOGS[locale][key], `${locale}:${key}`).toBeTruthy();
        }
      }
    }
  });

  it('interpolates parameters and leaves missing placeholders untouched', () => {
    expect(formatMessage('ROUND {round} OF {total}', { round: 2, total: 6 })).toBe('ROUND 2 OF 6');
    expect(formatMessage('+1 {name}!', { name: 'Nibbles' })).toBe('+1 Nibbles!');
    expect(formatMessage('{known} {missing}', { known: 'ok' })).toBe('ok {missing}');
    expect(formatMessage('no params')).toBe('no params');
    expect(translate('zh', 'intro.round', { round: 1, total: 6 })).toBe('第 1 / 6 回合');
    expect(translate('ms', 'intro.round', { round: 1, total: 6 })).toBe('PUSINGAN 1 DARIPADA 6');
    expect(translate('ms', 'results.advanceHint', { seconds: 6 })).toBe(
      'SPACE atau A untuk teruskan · mara automatik dalam 6 saat',
    );
    expect(translate('en', 'options.languageAuto', { language: nativeLanguageName('zh') })).toBe('Auto (简体中文)');
    expect(translate('zh', 'options.languageAuto', { language: nativeLanguageName('zh') })).toBe('自动（简体中文）');
    expect(translate('ms', 'options.languageAuto', { language: nativeLanguageName('ms') })).toBe('Auto (Bahasa Melayu)');
  });

  it('switches the active locale for t() and exposes locale tags', () => {
    expect(getLocale()).toBe('en');
    expect(t('options.title')).toBe('OPTIONS');
    setLocale('zh');
    expect(getLocale()).toBe('zh');
    expect(t('options.title')).toBe('选项');
    expect(t('toast.ko', { name: 'Mochi' })).toBe('+1 Mochi！');
    setLocale('ms');
    expect(getLocale()).toBe('ms');
    expect(t('options.title')).toBe('TETAPAN');
    expect(t('options.soundOnAria')).toBe('Bunyi on');
    expect(t('options.off')).toBe('OFF');
    expect(t('pause.title')).toBe('JEDA');
    expect(t('toast.ko', { name: 'Mochi' })).toBe('+1 Mochi!');
    expect(LOCALE_TAGS.zh).toBe('zh-CN');
    expect(LOCALE_TAGS.ms).toBe('ms');
    expect(LOCALE_TAGS.en).toBe('en');
    expect(nativeLanguageName('en')).toBe('English');
    expect(nativeLanguageName('zh')).toBe('简体中文');
    expect(nativeLanguageName('ms')).toBe('Bahasa Melayu');
  });

  it('localizes the game name, title parts and hamster names', () => {
    expect(translate('en', 'app.name')).toBe('Hamster Ball');
    expect(translate('zh', 'app.name')).toBe('仓鼠球');
    expect(translate('ms', 'app.name')).toBe('Bola Hamster');
    expect(translate('en', 'title.nameA')).toBe('HAMSTER');
    expect(translate('en', 'title.nameB')).toBe('BALL');
    expect(translate('zh', 'title.nameA') + translate('zh', 'title.nameB')).toBe('仓鼠球');
    expect(translate('ms', 'title.nameA') + ' ' + translate('ms', 'title.nameB')).toBe('BOLA HAMSTER');
    expect(translate('en', 'title.tagline')).toBe('A cosy rolling sumo brawl for four hamsters');
    expect(translate('zh', 'title.tagline')).toBe('四只仓鼠的温馨相扑大乱斗');
    expect(translate('ms', 'title.tagline')).toBe('Aksi sumo berguling yang santai untuk empat ekor hamster');
    setLocale('en');
    expect([0, 1, 2, 3].map(hamsterName)).toEqual(['Nibbles', 'Biscuit', 'Mochi', 'Peanut']);
    setLocale('zh');
    expect([0, 1, 2, 3].map(hamsterName)).toEqual(['啃啃', '饼干', '团子', '花生']);
    setLocale('ms');
    expect([0, 1, 2, 3].map(hamsterName)).toEqual(['Gigi', 'Biskut', 'Mochi', 'Kacang']);
    expect(t('toast.ko', { name: hamsterName(1) })).toBe('+1 Biskut!');
    expect(t('install.title', { name: t('app.name') })).toBe('Pasang Bola Hamster');
    setLocale('zh');
    expect(t('toast.ko', { name: hamsterName(1) })).toBe('+1 饼干！');
    expect(t('install.title', { name: t('app.name') })).toBe('安装仓鼠球');
  });
});
