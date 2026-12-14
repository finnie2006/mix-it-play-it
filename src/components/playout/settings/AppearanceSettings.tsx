import React, { useSyncExternalStore } from 'react';
import { Check } from 'lucide-react';
import { colorSchemeService } from '@/services/colorSchemeService';
import { ACCENT_SWATCH, ACCENTS, appearanceService, SCALES, useAppearance, type Accent } from '@/services/appearanceService';
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';

const SCHEME_NAMES: Record<string, MessageKey> = { default: 'appearance.scheme.graphite', slate: 'appearance.scheme.slate', light: 'appearance.scheme.paper' };
const ACCENT_NAMES: Record<Accent, MessageKey> = {
  ink: 'appearance.accent.ink',
  blue: 'appearance.accent.blue',
  cyan: 'appearance.accent.cyan',
  violet: 'appearance.accent.violet',
  pink: 'appearance.accent.pink',
  orange: 'appearance.accent.orange',
};

const currentScheme = () => colorSchemeService.getCurrentScheme().id;

/** Colour scheme, accent and interface scale of this computer. */
export const AppearanceSettings: React.FC = () => {
  const t = useT();
  const scheme = useSyncExternalStore(colorSchemeService.subscribe, currentScheme);
  const { accent, scale } = useAppearance();

  return (
    <>
      <section className="space-y-2">
        <h3 className="font-medium">{t('appearance.scheme')}</h3>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('appearance.scheme')}>
          {colorSchemeService.getAllSchemes().map(option => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={scheme === option.id}
              onClick={() => colorSchemeService.setScheme(option.id)}
              className={`overflow-hidden rounded-md border text-left text-sm ${scheme === option.id ? 'border-focus ring-1 ring-focus' : 'border-rule hover:border-rule-2'}`}
            >
              {/* A small picture of the scheme: ground, panel, text and a lit control */}
              <span className="flex h-12 items-end gap-1.5 p-2" style={{ background: option.colors.background }}>
                <span className="h-full flex-1 rounded-sm p-1" style={{ background: option.colors.backgroundSecondary }}>
                  <span className="block h-1.5 w-3/4 rounded-full" style={{ background: option.colors.text }} />
                  <span className="mt-1 block h-1.5 w-1/2 rounded-full" style={{ background: option.colors.textSecondary }} />
                </span>
                <span className="h-4 w-6 rounded-sm" style={{ background: option.colors.success }} />
              </span>
              <span className="block bg-raise px-2 py-1.5">{SCHEME_NAMES[option.id] ? t(SCHEME_NAMES[option.id]) : option.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="font-medium">{t('appearance.accent')}</h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('appearance.accent')}>
          {ACCENTS.map(option => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={accent === option}
              title={t(ACCENT_NAMES[option])}
              onClick={() => appearanceService.set({ accent: option })}
              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${accent === option ? 'border-focus bg-raise-2' : 'border-rule bg-raise hover:bg-raise-2'}`}
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-rule-2" style={{ background: ACCENT_SWATCH[option] }}>
                {accent === option && <Check size={12} color="oklch(20% 0.01 250)" strokeWidth={3} />}
              </span>
              {t(ACCENT_NAMES[option])}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{t('appearance.accentHelp')}</p>
      </section>

      <section className="space-y-2">
        <h3 className="font-medium">{t('appearance.scale')}</h3>
        <div className="inline-grid grid-cols-4 gap-0.5 rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('appearance.scale')}>
          {SCALES.map(option => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={scale === option}
              onClick={() => appearanceService.set({ scale: option })}
              className={`rounded px-3 py-1 text-sm tabular-nums ${scale === option ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              {option}%
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">{t('appearance.scaleHelp')}</p>
      </section>
    </>
  );
};
