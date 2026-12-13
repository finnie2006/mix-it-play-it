import React, { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useT } from '@/i18n/useT';
import { APP_NAME } from '@/lib/appName';

const controls = typeof window !== 'undefined' ? window.electronAPI?.windowControls : undefined;
/** The app draws its own title bar only where the window manager draws none (Linux on Wayland). */
export const hasCustomTitleBar = !!controls?.customFrame;

const BUTTON = 'flex h-full w-11 items-center justify-center text-muted hover:bg-raise-2 hover:text-ink [-webkit-app-region:no-drag]';

/** Title bar with drag area and window buttons; hidden in fullscreen. */
export const TitleBar: React.FC = () => {
  const t = useT();
  const [maximized, setMaximized] = useState(false);
  const { isFullscreen } = useFullscreen();

  useEffect(() => {
    if (!controls) return;
    let cancelled = false;
    void controls.isMaximized().then(value => { if (!cancelled) setMaximized(value); });
    const off = controls.onMaximized(setMaximized);
    return () => { cancelled = true; off(); };
  }, []);

  if (!controls || isFullscreen) return null;

  return (
    <div
      className="relative z-[60] flex h-8 shrink-0 select-none items-center border-b border-rule bg-paper-2 [-webkit-app-region:drag]"
      onDoubleClick={() => void controls.toggleMaximize()}
    >
      <span className="flex-1 truncate px-3 text-xs text-muted">{APP_NAME}</span>
      <button type="button" className={BUTTON} title={t('window.minimise')} onClick={() => void controls.minimize()} onDoubleClick={e => e.stopPropagation()}>
        <Minus size={14} />
      </button>
      <button type="button" className={BUTTON} title={maximized ? t('window.restore') : t('window.maximise')} onClick={() => void controls.toggleMaximize()} onDoubleClick={e => e.stopPropagation()}>
        {maximized ? <Copy size={12} /> : <Square size={12} />}
      </button>
      <button type="button" className={`${BUTTON} hover:bg-bad! hover:text-on-fill!`} title={t('common.close')} onClick={() => void controls.close()} onDoubleClick={e => e.stopPropagation()}>
        <X size={15} />
      </button>
    </div>
  );
};
