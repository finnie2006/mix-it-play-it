import React from 'react';
import { AlertTriangle, Disc3, Grid3x3, Mic, Radio } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { VUMeter } from '@/components/VUMeter';
import { AnalogClock } from '@/components/AnalogClock';
import { MeterCard } from '@/components/BroadcastBoard';
import { BoardNotes } from '@/components/BoardNotes';
import { BoardOptions, DEFAULT_BOARD } from '@/lib/boardOptions';
import type { DashboardPlayout } from '@/lib/dashboardSnapshot';
import type { PlayoutLevels } from '@/services/playoutMeterPublisher';
import { useT } from '@/i18n/useT';

const SILENT_DB = -90;

interface PlayoutBoardProps {
  playout: DashboardPlayout;
  levels: PlayoutLevels | null;
  use24Hour: boolean;
  large: boolean;
  nowPlaying?: React.ReactNode;
  /** On the right of the top bar (the fullscreen button). */
  controls?: React.ReactNode;
  /** What is shown besides the meters (older apps send none). */
  board?: BoardOptions;
  notes?: { pinned: string; hour: string } | null;
}

/** A stereo meter pair under one label, the label lit while it plays. */
const StereoMeter: React.FC<{ label: string; levels: [number, number] | undefined; playing: boolean; showScale: boolean }> = ({ label, levels, playing, showScale }) => (
  <div className="flex h-full min-h-0 min-w-0 flex-col items-center">
    <span className={`mb-1 max-w-full truncate rounded px-1.5 py-0.5 font-mono text-xs font-semibold ${playing ? 'bg-ok text-on-fill' : 'text-ink-2'}`} title={label}>
      {label}
    </span>
    <div className="flex min-h-0 flex-1 gap-1">
      <VUMeter level={levels?.[0] ?? SILENT_DB} label="L" height="fill" showScale={showScale} />
      <VUMeter level={levels?.[1] ?? SILENT_DB} label="R" height="fill" showScale={false} />
    </div>
  </div>
);

/**
 * The dashboard when the app is only a playout: no mixer, so the meters are those of the
 * players, the cartwall and a microphone the app listens to itself.
 */
export const PlayoutBoard: React.FC<PlayoutBoardProps> = ({ playout, levels, use24Hour, large, nowPlaying, controls, board = DEFAULT_BOARD, notes }) => {
  const t = useT();
  const playing = [
    ...playout.players.filter(player => player.playing).map(player => player.label),
    ...(playout.cartwall.playing ? [t('board.cartwall')] : []),
  ];
  const columns = [
    `minmax(0,${Math.max(1, playout.players.length * 0.6)}fr)`,
    'minmax(0,0.8fr)',
    ...(playout.mic !== null ? ['minmax(0,0.6fr)'] : []),
    ...(board.clock !== 'hidden' ? ['minmax(15rem,0.85fr)'] : []),
  ].join(' ');
  const cardHeight = large ? '' : 'h-[26rem] xl:h-auto';
  const icon = large ? 24 : 20;

  return (
    <>
      <div className={`flex items-center gap-4 rounded-lg border border-rule bg-paper-2 text-ink-2 ${large ? 'px-6 py-4' : 'px-4 py-3'}`}>
        <div className="flex shrink-0 items-center gap-3">
          <Radio size={large ? 32 : 22} className={playing.length ? 'text-ok' : 'text-muted'} />
          <span className={`font-bold tracking-widest ${large ? 'text-4xl' : 'text-2xl'}`}>{t('board.playout')}</span>
        </div>
        <div className={`min-w-0 flex-1 truncate ${large ? 'text-2xl' : 'text-lg'} ${playing.length ? 'font-semibold text-ink' : 'text-muted'}`}>
          {playing.length ? playing.join(' · ') : t('board.nothingPlaying')}
        </div>
        {controls && <div className="flex shrink-0 items-center gap-2">{controls}</div>}
      </div>

      {board.nowPlaying && nowPlaying}
      {notes && <BoardNotes notes={notes} large={large} />}

      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-(--dashboard-columns) ${large ? 'min-h-0 flex-1 gap-6' : 'xl:h-[34rem]'}`}
        style={{ '--dashboard-columns': columns } as React.CSSProperties}
      >
        <MeterCard title={t('board.players')} icon={<Disc3 size={icon} />} large={large} className={cardHeight}>
          <div className="flex h-full justify-around gap-3">
            {playout.players.map((player, index) => (
              <StereoMeter key={player.id} label={player.label} levels={levels?.decks[player.id]} playing={player.playing} showScale={index === 0} />
            ))}
          </div>
        </MeterCard>

        <MeterCard title={t('board.cartwall')} icon={<Grid3x3 size={icon} />} large={large} className={cardHeight}>
          <div className="flex h-full justify-center">
            <StereoMeter label="CART" levels={levels?.cartwall} playing={playout.cartwall.playing} showScale />
          </div>
        </MeterCard>

        {playout.mic !== null && (
          <MeterCard title={t('board.mic')} icon={<Mic size={icon} />} large={large} className={cardHeight}>
            {levels?.micProblem && levels.mic === null ? (
              <p role="alert" className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-warn">
                <AlertTriangle size={24} />
                {t('board.micProblem')}
                <span className="text-xs text-muted">{levels.micProblem}</span>
              </p>
            ) : (
              <div className="flex h-full justify-center">
                <VUMeter level={levels?.mic ?? SILENT_DB} label={playout.mic} height="fill" tone="mic" />
              </div>
            )}
          </MeterCard>
        )}

        {board.clock !== 'hidden' && (
          <Card className={`flex items-center justify-center border-rule bg-paper-2 ${large ? 'p-6' : 'p-5'}`}>
            <div className={`w-full ${large ? 'scale-125' : ''}`}>
              <AnalogClock use24Hour={use24Hour} digital={board.clock === 'digital'} />
            </div>
          </Card>
        )}
      </div>
    </>
  );
};
