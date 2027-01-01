import { STORAGE_KEYS } from '../core/config';
import { en, type MessageCatalog, type MessageKey } from './en';
import { ms } from './ms';
import { zh } from './zh';

export type { MessageKey };
export type Locale = 'en' | 'zh' | 'ms';
export type LanguagePreference = 'auto' | 'en' | 'zh' | 'ms';
export type MessageParams = Record<string, string | number>;

export const CATALOGS: Record<Locale, MessageCatalog> = { en, zh, ms };
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', zh: '简体中文', ms: 'Bahasa Melayu' };
export const LOCALE_TAGS: Record<Locale, string> = { en: 'en', zh: 'zh-CN', ms: 'ms' };
const LOCALES = Object.keys(CATALOGS) as Locale[];

let activeLocale: Locale = 'en';

export function getLocale(): Locale {
  return activeLocale;
}

/** Set the active locale and keep the document language attribute and tab title in sync. */
export function setLocale(locale: Locale): void {
  activeLocale = LOCALES.includes(locale) ? locale : 'en';
  if (typeof document !== 'undefined') {
    document.documentElement.lang = LOCALE_TAGS[activeLocale];
    document.title = translate(activeLocale, 'app.name');
  }
}

export function formatMessage(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

/** Pure translation helper; `t()` below uses the active locale. */
export function translate(locale: Locale, key: MessageKey, params?: MessageParams): string {
  const catalog = CATALOGS[locale] ?? en;
  return formatMessage(catalog[key] ?? en[key], params);
}

export function t(key: MessageKey, params?: MessageParams): string {
  return translate(activeLocale, key, params);
}

const HAMSTER_NAME_KEYS = [
  'hamster.nibbles',
  'hamster.biscuit',
  'hamster.mochi',
  'hamster.peanut',
] as const;

/** Localized display name for a roster id (0 Nibbles … 3 Peanut). */
export function hamsterName(ballId: number): string {
  return t(HAMSTER_NAME_KEYS[ballId] ?? HAMSTER_NAME_KEYS[0]);
}

export function nativeLanguageName(locale: Locale): string {
  return LANGUAGE_NAMES[locale];
}

export function normalizeLanguage(raw: unknown): LanguagePreference | null {
  return raw === 'auto' || (LOCALES as string[]).includes(raw as string) ? (raw as LanguagePreference) : null;
}

/** Stored preference; missing or corrupt values fall back to `auto`. */
export function parseStoredLanguage(raw: string | null | undefined): LanguagePreference {
  return normalizeLanguage(raw) ?? 'auto';
}

/** Valid `?lang=en|zh|ms` override; anything else is ignored. */
export function parseLanguageOverride(search: string): Locale | null {
  const raw = new URLSearchParams(search).get('lang');
  return (LOCALES as string[]).includes(raw ?? '') ? (raw as Locale) : null;
}

/** Map a device/browser language list to a supported locale, preferring order. */
export function resolveLocale(preference: LanguagePreference, languages: readonly string[]): Locale {
  if (preference !== 'auto') return preference;
  for (const tag of languages) {
    const base = String(tag).toLowerCase().split(/[-_]/)[0];
    if (base === 'zh') return 'zh';
    if (base === 'ms' || base === 'msa') return 'ms';
    if (base === 'en') return 'en';
  }
  return 'en';
}

export interface LanguageState {
  /** Preference active for this session (URL override wins for display/selection). */
  preference: LanguagePreference;
  locale: Locale;
  urlOverride: boolean;
}

/** Resolve preference + locale: `?lang=` override, then stored preference, else auto. */
export function resolveLanguageState(
  search: string,
  stored: LanguagePreference,
  languages: readonly string[],
): LanguageState {
  const override = parseLanguageOverride(search);
  const preference: LanguagePreference = override ?? stored;
  return {
    preference,
    locale: resolveLocale(preference, languages),
    urlOverride: override !== null,
  };
}

export function loadStoredLanguage(): LanguagePreference {
  try {
    return parseStoredLanguage(localStorage.getItem(STORAGE_KEYS.language));
  } catch {
    return 'auto';
  }
}

export function saveStoredLanguage(preference: LanguagePreference): void {
  try {
    localStorage.setItem(STORAGE_KEYS.language, preference);
  } catch {
    /* storage may be unavailable */
  }
}
