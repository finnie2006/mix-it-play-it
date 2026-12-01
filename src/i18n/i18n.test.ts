import { afterEach, describe, expect, it } from 'vitest';
import { en, type MessageKey } from './messages/en';
import { nl } from './messages/nl';
import { getLanguage, setLanguageOverride, setLanguageSetting, systemLanguage, t, translate } from './i18n';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

afterEach(() => {
  setLanguageOverride(null);
  setLanguageSetting('system');
});

describe('messages', () => {
  it('has a Dutch text for every key, with the same {values}', () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(nl[key], key).toBeTruthy();
      expect(placeholders(nl[key]), key).toEqual(placeholders(en[key]));
    }
  });
});

describe('translate', () => {
  it('fills in values and leaves unknown ones visible', () => {
    expect(translate('en', 'deck.player', { id: 'A' })).toBe('Player A');
    expect(translate('nl', 'deck.player', { id: 'B' })).toBe('Speler B');
    expect(translate('en', 'deck.player')).toBe('Player {id}');
  });
});

describe('language choice', () => {
  it('follows the system language when it is one the app has', () => {
    expect(systemLanguage(['nl-BE', 'en-US'])).toBe('nl');
    expect(systemLanguage(['de-DE', 'en-GB'])).toBe('en');
    expect(systemLanguage(['fr-FR'])).toBe('en');
  });

  it('uses the chosen language, and an override above that', () => {
    setLanguageSetting('nl');
    expect(getLanguage()).toBe('nl');
    expect(t('common.cancel')).toBe('Annuleren');
    setLanguageOverride('en');
    expect(t('common.cancel')).toBe('Cancel');
    // Unknown languages from a dashboard snapshot are ignored
    setLanguageOverride('xx');
    expect(getLanguage()).toBe('nl');
  });
});
