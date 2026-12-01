import React, { useSyncExternalStore } from 'react';
import { Languages } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getLanguageSetting, LANGUAGES, setLanguageSetting, subscribeLanguage, systemLanguage, type LanguageSetting as Setting } from '@/i18n/i18n';
import { useT } from '@/i18n/useT';

/** Language of the app on this computer; takes effect at once. */
export const LanguageSetting: React.FC = () => {
  const t = useT();
  const setting = useSyncExternalStore(subscribeLanguage, getLanguageSetting, getLanguageSetting);
  const systemName = LANGUAGES.find(language => language.value === systemLanguage())?.label ?? 'English';

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label className="text-sm font-medium flex items-center gap-2 text-ink">
          <Languages size={16} />
          {t('language.title')}
        </Label>
        <p className="text-xs text-muted">{t('language.description')}</p>
      </div>
      <div className="space-y-2 pl-6 border-l-2 border-rule">
        <Select value={setting} onValueChange={value => setLanguageSetting(value as Setting)}>
          <SelectTrigger className="bg-raise border-rule text-ink" aria-label={t('language.title')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-raise border-rule">
            <SelectItem value="system" className="text-ink hover:bg-raise-2 focus:bg-raise-2">
              {t('language.system', { language: systemName })}
            </SelectItem>
            {LANGUAGES.map(language => (
              <SelectItem key={language.value} value={language.value} className="text-ink hover:bg-raise-2 focus:bg-raise-2">
                {language.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
};
