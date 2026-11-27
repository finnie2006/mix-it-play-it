import { Button } from '@/components/ui/button';
import { Maximize, Minimize } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFullscreen } from '@/hooks/useFullscreen';

export const FullscreenButton = ({ className }: { className?: string }) => {
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="sm" onClick={toggleFullscreen} className={className ?? 'gap-2'}>
          {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <p>Press F11 or Escape to toggle fullscreen</p>
      </TooltipContent>
    </Tooltip>
  );
};
