import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { hasCustomTitleBar } from '@/components/TitleBar';
import { useT } from '@/i18n/useT';

/**
 * The body of a window of the page (see usePopout), with the app's own title bar where the
 * desktop app draws one. The playout stays in use next to it.
 */
export const PopoutFrame: React.FC<{ popout: Window; title: string; children: React.ReactNode }> = ({ popout, title, children }) => {
  const t = useT();
  return createPortal(
    <div className="flex h-screen flex-col bg-paper text-ink">
      {hasCustomTitleBar && (
        <div className="flex h-8 shrink-0 select-none items-center border-b border-rule bg-paper-2 [-webkit-app-region:drag]">
          <span className="flex-1 truncate px-3 text-xs text-muted">{title}</span>
          <button
            type="button"
            className="flex h-full w-11 items-center justify-center text-muted hover:bg-bad hover:text-on-fill [-webkit-app-region:no-drag]"
            title={t('common.close')}
            aria-label={t('common.close')}
            onClick={() => popout.close()}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {children}
    </div>,
    popout.document.body,
  );
};
