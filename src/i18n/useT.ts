import { useCallback, useSyncExternalStore } from 'react';
import { getLanguage, subscribeLanguage, translate, type Language, type MessageKey, type TranslateValues } from './i18n';

/** The translate function for the current language; the component redraws when it changes. */
export function useT(): (key: MessageKey, values?: TranslateValues) => string {
  const language = useLanguage();
  return useCallback((key: MessageKey, values?: TranslateValues) => translate(language, key, values), [language]);
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}
