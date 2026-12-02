
import React from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { Volume2, VolumeX, Play, Pause, Plus } from 'lucide-react';
import { faderMappingService } from '@/services/faderMappingService';
import { MiniVUMeter } from './MiniVUMeter';
import { useT } from '@/i18n/useT';

interface FaderChannelProps {
  channel: number;
  value: number;
  isActive: boolean;
  isMuted?: boolean;
  commandExecuted?: boolean;
  vuLevel?: number;
  onConfigureClick?: (channel: number) => void;
}

export const FaderChannel: React.FC<FaderChannelProps> = ({ 
  channel, 
  value, 
  isActive,
  isMuted = false,
  vuLevel = -90,
  onConfigureClick
}) => {
  const t = useT();
  const mapping = faderMappingService.getMappingForChannel(channel);
  const hasMapping = mapping !== undefined;
  const faderState = faderMappingService.getFaderState(channel);
  
  // Determine if this channel should show as active based on mapping threshold
  const isAboveThreshold = hasMapping && value >= mapping.threshold;
  const showAsActive = hasMapping ? isAboveThreshold : isActive;
  
  // Determine status based on command content
  const getCommandStatus = () => {
    if (!hasMapping || !mapping.command) return null;
    
    const command = mapping.command.toLowerCase();
    if (command.includes('play')) {
      return showAsActive ? 'PLAYING' : 'STOPPED';
    } else if (command.includes('pause')) {
      return showAsActive ? 'PAUSED' : 'READY';
    } else if (command.includes('stop')) {
      return showAsActive ? 'STOPPED' : 'READY';
    }
    return showAsActive ? 'ACTIVE' : 'IDLE';
  };

  const commandStatus = getCommandStatus();
  
  return (
    <Card className={`p-4 transition-colors duration-300 ${
      showAsActive
        ? 'bg-raise border-ok/50 shadow-lg '
        : 'bg-paper-2 border-rule'
    }`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {isMuted ? (
            <VolumeX size={16} className="text-bad" />
          ) : (
            <Volume2 size={16} className={showAsActive ? 'text-ok' : 'text-muted'} />
          )}
          <span className="font-semibold text-ink">
            Ch {channel}
            {mapping?.isStereo && channel === mapping.channel && " (L)"}
            {mapping?.isStereo && channel === mapping.channel + 1 && " (R)"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* Mini VU Meter */}
          <MiniVUMeter level={vuLevel} className="opacity-80" />
          
          <div className="flex gap-2">
            {commandStatus && (
              <Badge variant={showAsActive ? 'default' : 'secondary'} className={
                showAsActive ? 'bg-ok text-on-fill' : 'bg-raise-2 text-ink-2'
              }>
                {commandStatus === 'PLAYING' && <Play size={12} className="mr-1" />}
                {commandStatus === 'PAUSED' && <Pause size={12} className="mr-1" />}
                {commandStatus}
              </Badge>
            )}
            {isMuted && (
              <Badge variant="destructive" className="bg-bad text-on-fill">
                {t('fader.muted')}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <div className="flex justify-between text-sm mb-1">
            <span className="text-muted">{t('fader.faderPosition')}</span>
            <span className="text-ink font-mono">{Math.round(value)}%</span>
          </div>
          <Progress 
            value={value} 
            className="h-2"
          />
          {hasMapping && (
            <div className="flex justify-between text-xs text-muted mt-1">
              <span>{t('ui.threshold', { threshold: mapping.threshold })}</span>
              <span className={value >= mapping.threshold ? 'text-ok' : 'text-muted'}>
                {value >= mapping.threshold ? t('fader.above') : t('fader.below')}
              </span>
            </div>
          )}
        </div>

        {hasMapping ? (
          <div className="space-y-3 text-sm">
            <div className="text-ink-2 font-medium">{mapping.description}</div>
            
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Volume2 size={14} className="text-muted" />
                <span className="text-ink-2">
                  {t('fader.triggerAt', { threshold: mapping.threshold })}
                  {mapping.isStereo && " (Stereo)"}
                </span>
              </div>
              <div className="text-xs font-mono text-muted bg-paper-3 p-2 rounded">
                {mapping.command}
              </div>
              {faderState?.lastTriggered && (
                <div className="text-xs text-ok">
                  {t('fader.lastTriggered', { value: new Date(faderState.lastTriggered).toLocaleTimeString() })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-center p-4 border-2 border-dashed border-rule rounded-lg bg-paper-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onConfigureClick?.(channel)}
                className="flex items-center gap-2 text-muted hover:text-ink hover:bg-raise transition-colors"
              >
                <Plus size={16} />
                {t('fader.configureFader')}
              </Button>
            </div>
            <div className="text-xs text-muted text-center">
              {t('fader.clickToMapThisFader')}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};
