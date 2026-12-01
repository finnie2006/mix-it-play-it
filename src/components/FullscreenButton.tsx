import { Button } from '@/components/ui/button';
import { Maximize, Minimize } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFullscreen } from '@/hooks/useFullscreen';
import { useT } from '@/i18n/useT';

export const FullscreenButton = ({ className }: { className?: string }) => {
  const t = useT();
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="sm" onClick={toggleFullscreen} className={className ?? 'gap-2'}>
          {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          {isFullscreen ? t('fullscreen.exit') : t('fullscreen.enter')}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>{t('fullscreen.hint')}</p>
      </TooltipContent>
    </Tooltip>
  );
};
