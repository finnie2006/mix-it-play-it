import React, { useCallback, useEffect, useState } from 'react';
import { MonitorUp, MonitorX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n/useT';

const api = typeof window !== 'undefined' ? window.electronAPI?.dashboardWindow : undefined;

/**
 * Opens the broadcasting dashboard in a window of its own, fullscreen on another screen
 * when there is one. With more than one screen, a choice of screen appears while it is open.
 * Desktop app only.
 */
export const DashboardWindowButton: React.FC<{ className?: string }> = ({ className }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [displays, setDisplays] = useState<DashboardDisplay[]>([]);

  const refresh = useCallback(() => {
    void api?.getState().then(state => {
      setOpen(state.open);
      setDisplays(state.displays);
    });
  }, []);

  useEffect(() => {
    if (!api) return;
    refresh();
    return api.onChanged(refresh);
  }, [refresh]);

  if (!api) return null;

  const current = displays.find(display => display.current);
  const screenName = (display: DashboardDisplay, index: number) =>
    `${display.label || t('dashboardWindow.screen', { number: index + 1 })} (${display.width}×${display.height})${display.primary ? ` · ${t('dashboardWindow.primary')}` : ''}`;

  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={className ?? 'gap-2'}
            aria-pressed={open}
            onClick={() => void (open ? api.close() : api.open())}
          >
            {open ? <MonitorX size={16} /> : <MonitorUp size={16} />}
            {open ? t('dashboardWindow.close') : t('dashboardWindow.open')}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>{t('dashboardWindow.hint')}</p>
        </TooltipContent>
      </Tooltip>
      {open && displays.length > 1 && (
        <Select value={current ? String(current.id) : undefined} onValueChange={value => void api.open(Number(value))}>
          <SelectTrigger className="h-9 w-auto gap-2 border-rule bg-paper-2 text-ink" aria-label={t('dashboardWindow.chooseScreen')}>
            <SelectValue placeholder={t('dashboardWindow.chooseScreen')} />
          </SelectTrigger>
          <SelectContent className="border-rule bg-paper-2">
            {displays.map((display, index) => (
              <SelectItem key={display.id} value={String(display.id)} className="text-ink hover:bg-raise-2">
                {screenName(display, index)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
};
