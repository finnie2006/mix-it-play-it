import React from 'react';
import { Radio } from 'lucide-react';
import packageJson from '../../package.json';
import { useT } from '@/i18n/useT';
import { APP_NAME } from '@/lib/appName';

interface LoadingScreenProps {
  isVisible: boolean;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ isVisible }) => {
  const t = useT();
  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-paper">
      <div className="relative flex flex-col items-center justify-center gap-8">
        <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-rule bg-paper-2">
          <Radio className="text-ink" size={26} />
        </div>

        <div className="text-center space-y-2">
          <h1 className="text-3xl font-medium text-ink">
            {APP_NAME}
          </h1>
          <p className="text-muted">
            {t('loading.subtitle')}
          </p>
        </div>

        {/* Loading progress indicator */}
        <div className="flex flex-col items-center gap-3">
          <div className="w-64 h-1 bg-raise rounded-full overflow-hidden">
            <div className="h-full w-full bg-ink-2 origin-left animate-loading-bar"></div>
          </div>
          <p className="text-muted text-sm">{t('loading.initializing')}</p>
        </div>

        {/* Audio visualization bars */}
        <div className="flex h-8 items-end gap-1" aria-hidden="true">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="w-1.5 h-8 bg-ok origin-bottom audio-bar"
              style={{
                animationDelay: `${index * 0.1}s`
              }}
            ></div>
          ))}
        </div>

        <div className="absolute -bottom-24 text-muted text-xs font-mono">
          v{packageJson.version}
        </div>
      </div>
    </div>
  );
};
