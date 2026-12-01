// The app's languages. English is the source: every key exists there, and the other
// languages must have every key too (the type of `nl` enforces that).
//
// Use `t()` in plain code and the `useT()` hook in components, so they redraw when the
// language changes. Values in a text are written as {name}: t('deck.left', { time: '0:12' }).
import { en, type MessageKey } from './messages/en';
import { nl } from './messages/nl';

export type Language = 'en' | 'nl';
/** What the user chose: a language, or follow the system. */
export type LanguageSetting = Language | 'system';
export type { MessageKey };

export const LANGUAGES: ReadonlyArray<{ value: Language; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Nederlands' },
];

const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, nl };
const STORAGE_KEY = 'ui-language';

const isLanguage = (value: unknown): value is Language => value === 'en' || value === 'nl';

/** The system language when it is one the app has, otherwise English. */
export function systemLanguage(languages: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): Language {
  for (const tag of languages) {
    const base = tag?.toLowerCase().split('-')[0];
    if (isLanguage(base)) return base;
  }
  return 'en';
}

function loadSetting(): LanguageSetting {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLanguage(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

let setting: LanguageSetting = loadSetting();
/** Set by a page that takes its language from elsewhere (the dashboard follows the studio app). */
let override: Language | null = null;
const listeners = new Set<() => void>();

export const getLanguageSetting = (): LanguageSetting => setting;

export const getLanguage = (): Language => override ?? (setting === 'system' ? systemLanguage() : setting);

function changed() {
  const language = getLanguage();
  if (typeof document !== 'undefined') document.documentElement.lang = language;
  if (typeof window !== 'undefined') window.electronAPI?.setLanguage?.(language);
  listeners.forEach(listener => listener());
}

export function setLanguageSetting(next: LanguageSetting) {
  if (next === setting) return;
  setting = next;
  try {
    if (next === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // The choice still holds for this session
  }
  changed();
}

/** Shows this language regardless of the setting (not saved); null goes back to the setting. */
export function setLanguageOverride(language: string | null | undefined) {
  const next = isLanguage(language) ? language : null;
  if (next === override) return;
  override = next;
  changed();
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type TranslateValues = Record<string, string | number>;

export function translate(language: Language, key: MessageKey, values?: TranslateValues): string {
  const text = MESSAGES[language][key] ?? en[key] ?? key;
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

/** The text in the current language. In components use useT(), which also redraws on a change. */
export const t = (key: MessageKey, values?: TranslateValues): string => translate(getLanguage(), key, values);

/** BCP 47 tag for dates and numbers in the current language. */
export const locale = (): string => (getLanguage() === 'nl' ? 'nl-NL' : 'en-GB');

/** Tells the page and the desktop app which language is shown; call once at start. */
export function initLanguage() {
  changed();
}
