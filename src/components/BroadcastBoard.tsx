import React from 'react';
import { Activity, Mic } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { VUMeter } from '@/components/VUMeter';
import { AnalogClock } from '@/components/AnalogClock';
import { OnAirBar } from '@/components/OnAirBar';
import { DashboardStatusBar } from '@/components/DashboardStatusBar';
import { BoardNotes } from '@/components/BoardNotes';
import { DEFAULT_BOARD } from '@/lib/boardOptions';
import { channelLabelClass } from '@/lib/broadcastStatus';
import { formatTime } from '@/lib/utils';
import type { DashboardSnapshot } from '@/lib/dashboardSnapshot';
import type { VUMeterData } from '@/services/vuMeterService';
import { useT } from '@/i18n/useT';

const SILENT_DB = -90;

/** A dashboard card whose body stretches, so 'fill' meters can use the full height. */
export const MeterCard: React.FC<{ title: string; icon: React.ReactNode; large: boolean; className?: string; children: React.ReactNode }> = ({
  title, icon, large, className = '', children,
}) => (
  <Card className={`flex min-h-0 min-w-0 flex-col overflow-hidden border-rule bg-paper-2 ${large ? 'p-6' : 'p-5'} ${className}`}>
    <h3 className={`mb-3 flex items-center gap-2 font-semibold text-ink ${large ? 'text-2xl' : 'text-lg'}`}>
      {icon}
      {title}
    </h3>
    <div className="min-h-0 flex-1">{children}</div>
  </Card>
);

interface BroadcastBoardProps {
  snapshot: DashboardSnapshot;
  meterData: VUMeterData | null;
  firmwareVersion: string | null;
  large: boolean;
  /** The now-playing bar (the app renders it live from its playout). */
  nowPlaying?: React.ReactNode;
  /** Extra controls on the right of the on-air bar (e.g. the fullscreen button). */
  onAirControls?: React.ReactNode;
}

/** The broadcasting dashboard body, from plain data: on-air bar, playout, meters, clock and status. */
export const BroadcastBoard: React.FC<BroadcastBoardProps> = ({ snapshot, meterData, firmwareVersion, large, nowPlaying, onAirControls }) => {
  const t = useT();
  const { channels, mics, bus } = snapshot;
  const board = snapshot.board ?? DEFAULT_BOARD;
  const level = (index: number) => meterData?.channels[index] || SILENT_DB;
  const mainLR = [level(36), level(37)];
  const busLevel = meterData?.buses?.[bus.busNumber - 1] || SILENT_DB;
  // Buses are mono; stereo shows the same level twice
  const busMeters = meterData && bus.enabled && meterData.buses ? (bus.isStereo ? [busLevel, busLevel] : [busLevel]) : [];

  const technical: Array<[string, string]> = [
    [t('board.firmware'), firmwareVersion ?? '…'],
    ...snapshot.technical,
    [t('board.channelsMonitored'), String(meterData?.channels.length || 0)],
    [t('board.lastMeterUpdate'), meterData ? formatTime(new Date(meterData.timestamp), snapshot.use24Hour) : '—'],
  ];

  // PGM gets the most room: it is what goes on air
  const columns = [
    'minmax(0,1fr)',
    ...(mics.length > 0 ? ['minmax(0,1fr)'] : []),
    ...(board.clock !== 'hidden' ? ['minmax(15rem,0.85fr)'] : []),
    'minmax(0,1.3fr)',
    ...(bus.enabled ? ['minmax(0,1fr)'] : []),
  ].join(' ');
  const cardHeight = large ? '' : 'h-[26rem] xl:h-auto';
  // Spread mics evenly over at most two rows of four (5 → 3 + 2, not 4 + 1)
  const shownMics = mics.slice(0, 8);
  const perRow = Math.ceil(shownMics.length / Math.ceil(shownMics.length / 4));
  const micRows = [shownMics.slice(0, perRow), shownMics.slice(perRow)].filter(row => row.length > 0);

  return (
    <>
      <OnAirBar
        openMics={snapshot.onAir.openMics}
        configured={snapshot.onAir.configured}
        speakersMuted={snapshot.onAir.speakersMuted}
        size={large ? 'large' : 'normal'}
      >
        {onAirControls}
      </OnAirBar>

      {board.nowPlaying && nowPlaying}
      {snapshot.notes && <BoardNotes notes={snapshot.notes} large={large} />}

      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-(--dashboard-columns) ${large ? 'min-h-0 flex-1 gap-6' : 'xl:h-[34rem]'}`}
        style={{ '--dashboard-columns': columns } as React.CSSProperties}
      >
        <MeterCard
          title={snapshot.hasMappings ? t('board.mappedChannels') : t('board.inputChannels')}
          icon={<Activity size={large ? 24 : 20} />}
          large={large}
          className={cardHeight}
        >
          <div
            className={`h-full ${
              channels.length >= 5
                ? 'grid grid-cols-3 grid-rows-2 gap-x-3 gap-y-4'
                : channels.length >= 3 ? 'grid grid-cols-2 grid-rows-2 gap-x-3 gap-y-4' : 'flex justify-around'
            }`}
          >
            {channels.map((channel, index) => (
              channel.isStereo ? (
                <div key={`input-stereo-${index}`} className="flex h-full min-h-0 min-w-0 flex-col items-center">
                  <span
                    className={`mb-1 max-w-full truncate rounded px-1.5 py-0.5 text-xs font-mono font-semibold ${channelLabelClass(channel.status, 'player') || 'text-ink-2'}`}
                    title={channel.label}
                  >
                    {channel.label}
                  </span>
                  <div className="flex min-h-0 flex-1 gap-1">
                    <VUMeter level={level(channel.index)} label="L" height="fill" muted={channel.status === 'muted'} />
                    <VUMeter level={level(channel.index + 1)} label="R" height="fill" showScale={false} muted={channel.status === 'muted'} />
                  </div>
                </div>
              ) : (
                <VUMeter
                  key={`input-${index}`}
                  level={level(channel.index)}
                  label={channel.label}
                  height="fill"
                  status={channel.status}
                  tone="player"
                />
              )
            ))}
          </div>
        </MeterCard>

        {mics.length > 0 && (
          <MeterCard
            title={t('board.microphones', { count: mics.length })}
            icon={<Mic size={large ? 24 : 20} />}
            large={large}
            className={cardHeight}
          >
            <div className="flex h-full flex-col gap-4">
              {micRows.map((row, rowIndex) => (
                <div key={rowIndex} className="flex min-h-0 min-w-0 flex-1 justify-around gap-1">
                  {row.map((mic, index) => (
                    <VUMeter
                      key={`mic-${mic.channel}`}
                      level={level(mic.channel - 1)}
                      label={mic.label}
                      height="fill"
                      showScale={index === 0}
                      status={mic.status}
                      tone="mic"
                    />
                  ))}
                </div>
              ))}
              {mics.length > 8 && (
                <div className="text-center text-xs text-muted">{t('board.moreChannels', { count: mics.length - 8 })}</div>
              )}
            </div>
          </MeterCard>
        )}

        {board.clock !== 'hidden' && (
          <Card className={`flex items-center justify-center border-rule bg-paper-2 ${large ? 'p-6' : 'p-5'}`}>
            <div className={`w-full ${large ? 'scale-125' : ''}`}>
              <AnalogClock use24Hour={snapshot.use24Hour} digital={board.clock === 'digital'} />
            </div>
          </Card>
        )}

        <MeterCard
          title={t('board.output', { name: snapshot.mainLabel })}
          icon={<Activity size={large ? 24 : 20} />}
          large={large}
          className={cardHeight}
        >
          <div className="flex h-full justify-center gap-8">
            {mainLR.map((value, index) => (
              <VUMeter
                key={`main-${index}`}
                level={value}
                label={index === 0 ? 'L' : 'R'}
                height="fill"
                width="wide"
                showScale={index === 0}
              />
            ))}
          </div>
        </MeterCard>

        {bus.enabled && (
          <MeterCard
            title={t('board.output', { name: bus.label })}
            icon={<Activity size={large ? 24 : 20} />}
            large={large}
            className={cardHeight}
          >
            <div className="flex h-full justify-center gap-6">
              {busMeters.map((value, index) => (
                <VUMeter
                  key={`bus-${index}`}
                  level={value}
                  label={bus.isStereo ? (index === 0 ? 'L' : 'R') : bus.label}
                  height="fill"
                  showScale={index === 0}
                />
              ))}
            </div>
          </MeterCard>
        )}
      </div>

      {board.statusBar && (
        <DashboardStatusBar
          mixerConnected={snapshot.mixerConnected}
          sceneName={snapshot.scene}
          silence={snapshot.silence}
          technical={technical}
          size={large ? 'large' : 'normal'}
        />
      )}
    </>
  );
};
