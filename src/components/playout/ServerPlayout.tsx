import React, { useState } from 'react';
import {
  ArrowDownToLine, Bot, ChevronDown, ChevronUp, Eject, Eye, Link2, Mic, Pause, Play, Radio, Repeat, Server, Square, Trash2, TrendingDown, WifiOff,
} from 'lucide-react';
import { NowPlayingPanel } from '@/components/NowPlayingPanel';
import { formatTime } from '@/lib/playout/model';
import { cartColors } from '@/lib/playout/cartColors';
import type { RemoteCart, RemoteDeck, RemotePlaylistItem, RemotePlayoutState } from '@/lib/playout/remotePlayout';
import type { RemoteCommand } from '@/lib/playout/remoteCommands';
import { serverPlayoutSync, ServerPlayoutView } from '@/services/serverPlayoutSync';
import { useServerPlayout } from '@/hooks/useServerPlayout';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';

/** Sends a command to the server; null while the server does not allow control. */
type Send = ((key: string, command: RemoteCommand) => void) | null;

const useRemoteSend = (enabled: boolean): { send: Send; busy: string | null } => {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const { toast } = useToast();
  if (!enabled) return { send: null, busy: null };
  return {
    busy,
    send: (key, command) => {
      if (busy) return;
      setBusy(key);
      void serverPlayoutSync.send(command).then(result => {
        setBusy(null);
        if (!result.ok) toast({ title: t('remotePlayout.refused'), description: result.error, variant: 'destructive' });
      });
    },
  };
};

const IconButton: React.FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'ok' | 'bad' | 'plain';
  children: React.ReactNode;
}> = ({ label, onClick, disabled, tone = 'plain', children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={onClick}
    disabled={disabled}
    className={`flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border px-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
      tone === 'ok' ? 'border-ok bg-ok text-on-fill hover:bg-ok/85'
        : tone === 'bad' ? 'border-rule bg-raise text-bad hover:bg-bad-soft'
          : 'border-rule bg-raise text-ink hover:bg-raise-2'
    }`}
  >
    {children}
  </button>
);

const DeckCard: React.FC<{ deck: RemoteDeck; send: Send; busy: string | null }> = ({ deck, send, busy }) => {
  const t = useT();
  const playing = deck.status === 'playing';
  const length = deck.end !== undefined ? Math.max(0, deck.end - deck.start) : undefined;
  const elapsed = Math.max(0, deck.position - deck.start);
  const left = deck.end !== undefined ? Math.max(0, deck.end - deck.position) : undefined;
  const progress = length ? Math.min(1, elapsed / length) : 0;
  const run = (action: 'play' | 'pause' | 'stop' | 'fade' | 'eject') =>
    send?.(`deck-${deck.id}-${action}`, { type: 'deck', deck: deck.id, action });
  const isBusy = !!busy?.startsWith(`deck-${deck.id}`);
  return (
    <div className={`rounded-lg border p-3 ${playing ? 'border-ok bg-ok-soft' : 'border-rule bg-paper-2'}`}>
      <div className="mb-1 flex items-center justify-between text-xs uppercase tracking-wide">
        <span className="font-semibold text-ink">{t('deck.player', { id: deck.id })}</span>
        <span className={playing ? 'text-ok' : deck.status === 'error' ? 'text-bad' : 'text-muted'}>
          {deck.fading ? t('remotePlayout.fading') : t(`remotePlayout.status.${deck.status}`)}
        </span>
      </div>
      <div className="truncate font-medium text-ink" title={deck.title ?? undefined}>{deck.title ?? '—'}</div>
      <div className="truncate text-sm text-ink-2">{deck.artist ?? ' '}</div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raise" aria-hidden>
        <div className={`h-full ${playing ? 'bg-ok' : 'bg-muted'}`} style={{ width: `${progress * 100}%` }} />
      </div>
      <div className="mt-1 flex justify-between font-mono text-xs tabular-nums text-muted">
        <span>{deck.title ? formatTime(elapsed) : '--:--'}</span>
        <span className={playing ? 'text-ink' : ''}>{deck.title ? `-${formatTime(left, true)}` : '--:--'}</span>
      </div>
      {send && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {playing ? (
            <IconButton label={t('deck.pauseAria', { id: deck.id })} onClick={() => run('pause')} disabled={isBusy}>
              <Pause size={14} /> {t('deck.pause')}
            </IconButton>
          ) : (
            <IconButton label={t('deck.playAria', { id: deck.id })} tone="ok" onClick={() => run('play')} disabled={isBusy || deck.status === 'empty' || deck.status === 'error'}>
              <Play size={14} /> {deck.status === 'paused' ? t('deck.resume') : t('deck.play')}
            </IconButton>
          )}
          <IconButton label={t('deck.stopAria', { id: deck.id })} tone="bad" onClick={() => run('stop')} disabled={isBusy || (deck.status !== 'playing' && deck.status !== 'paused')}>
            <Square size={14} /> {t('deck.stop')}
          </IconButton>
          <IconButton label={t('deck.fadeAria', { id: deck.id })} onClick={() => run('fade')} disabled={isBusy || !playing || deck.fading}>
            <TrendingDown size={14} /> {t('deck.fade')}
          </IconButton>
          <IconButton label={t('remotePlayout.ejectAria', { id: deck.id })} onClick={() => run('eject')} disabled={isBusy || playing || deck.status === 'empty'}>
            <Eject size={14} />
          </IconButton>
        </div>
      )}
    </div>
  );
};

const PlaylistRow: React.FC<{
  item: RemotePlaylistItem;
  index: number;
  last: boolean;
  decks: RemoteDeck[];
  send: Send;
  busy: string | null;
}> = ({ item, index, last, decks, send, busy }) => {
  const t = useT();
  const key = `item-${item.id}`;
  const run = (action: 'remove' | 'up' | 'down' | 'played' | 'unplayed') =>
    send?.(`${key}-${action}`, { type: 'playlist', itemId: item.id, action });
  const isBusy = !!busy?.startsWith(key);
  return (
    <li
      className={`group flex items-center gap-3 border-b border-rule px-3 py-2 text-sm last:border-b-0 ${
        item.playing ? 'bg-ok-soft' : ''
      } ${item.played || item.missing ? 'text-muted' : 'text-ink'}`}
    >
      <span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-muted">{index + 1}</span>
      {item.voice && <Mic size={14} className="shrink-0 text-info" aria-label={t('playlist.voiceTrack')} />}
      {item.stream && <Radio size={14} className="shrink-0 text-info" aria-label={t('playlist.stream')} />}
      {item.fill && <ArrowDownToLine size={14} className="shrink-0 text-info" aria-label={t('timing.fill')} />}
      <span className={`min-w-0 flex-1 truncate ${item.played ? 'line-through' : ''}`} title={item.title}>{item.title}</span>
      {item.linked && <Link2 size={14} className="shrink-0 text-info" aria-label={t('playlist.linkedTitle')} />}
      {item.missing && <span className="shrink-0 text-xs text-bad">{t('remotePlayout.fileMissing')}</span>}
      {item.fixedTime && <span className="shrink-0 font-mono text-xs text-warn">{item.fixedTime}</span>}
      {item.deck && (
        <span className={`shrink-0 rounded px-1.5 text-xs ${item.playing ? 'bg-ok text-on-fill' : 'bg-raise text-ink-2'}`}>{item.deck}</span>
      )}
      <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-muted">{formatTime(item.duration)}</span>
      {send && (
        <span className="flex shrink-0 items-center gap-1">
          {decks.map(deck => (
            <IconButton
              key={deck.id}
              label={t('playlist.loadInto', { id: deck.id })}
              onClick={() => send(`${key}-load`, { type: 'load', deck: deck.id, itemId: item.id })}
              disabled={isBusy || item.playing || item.missing || deck.status === 'playing' || item.deck === deck.id}
            >
              {deck.id}
            </IconButton>
          ))}
          <IconButton label={t('playlist.moveUp')} onClick={() => run('up')} disabled={isBusy || index === 0}><ChevronUp size={14} /></IconButton>
          <IconButton label={t('playlist.moveDown')} onClick={() => run('down')} disabled={isBusy || last}><ChevronDown size={14} /></IconButton>
          <IconButton
            label={item.played ? t('playlist.markNotPlayed') : t('remotePlayout.markPlayed')}
            onClick={() => run(item.played ? 'unplayed' : 'played')}
            disabled={isBusy || !!item.deck}
          >
            {item.played ? t('remotePlayout.unplay') : t('remotePlayout.played')}
          </IconButton>
          <IconButton label={t('remotePlayout.removeFromPlaylist')} tone="bad" onClick={() => run('remove')} disabled={isBusy || item.playing}>
            <Trash2 size={14} />
          </IconButton>
        </span>
      )}
    </li>
  );
};

const PlaylistView: React.FC<{ playout: RemotePlayoutState; send: Send; busy: string | null }> = ({ playout, send, busy }) => {
  const t = useT();
  if (!playout.playlist.length) {
    return <div className="rounded-lg border border-rule bg-paper-2 p-6 text-center text-sm text-muted">{t('remotePlayout.emptyPlaylist')}</div>;
  }
  return (
    <div className="rounded-lg border border-rule bg-paper-2">
      <div className="flex items-center justify-between border-b border-rule px-3 py-2 text-xs uppercase tracking-wide text-muted">
        <span>{t('playlist.title')}</span>
        <span>{t('remotePlayout.items', { count: playout.playlistTotal })}</span>
      </div>
      <ol className="max-h-[50vh] overflow-y-auto">
        {playout.playlist.map((item, i) => (
          <PlaylistRow
            key={item.id}
            item={item}
            index={i}
            last={i === playout.playlistTotal - 1}
            decks={playout.decks}
            send={send}
            busy={busy}
          />
        ))}
      </ol>
      {playout.playlistTotal > playout.playlist.length && (
        <div className="px-3 py-2 text-xs text-muted">{t('remotePlayout.more', { count: playout.playlistTotal - playout.playlist.length })}</div>
      )}
    </div>
  );
};

const CartButton: React.FC<{ cart: RemoteCart; send: Send; busy: string | null }> = ({ cart, send, busy }) => {
  const t = useT();
  const colors = cartColors(cart.color);
  const length = cart.end !== undefined ? cart.end - cart.start : undefined;
  const remaining = cart.end !== undefined ? Math.max(0, cart.end - cart.position) : undefined;
  const progress = cart.playing && length ? (cart.position - cart.start) / length : 0;
  const clickable = !!send && !!cart.title;
  return (
    <button
      type="button"
      onClick={() => send?.(`cart-${cart.id}`, { type: 'cart', cartId: cart.id })}
      disabled={!clickable || !!busy}
      className={`relative flex h-[3.75rem] flex-col justify-between overflow-hidden rounded-md border p-2 text-left ${
        cart.playing ? 'border-ok' : cart.title ? 'border-transparent' : 'border-dashed border-rule bg-paper-3/60'
      } ${clickable ? 'active:scale-[0.98]' : 'cursor-default'}`}
      style={{ backgroundColor: cart.title ? colors.ground : undefined }}
      aria-label={cart.title ? t(cart.playing ? 'cart.stopAria' : 'cart.playAria', { name: cart.title }) : t('remotePlayout.emptyCart')}
    >
      {cart.playing && <span className="absolute inset-y-0 left-0 bg-ok/25" style={{ width: `${progress * 100}%` }} aria-hidden />}
      <span
        className="relative line-clamp-2 text-sm font-semibold leading-tight text-ink"
        style={cart.title && !cart.playing ? { color: colors.accent } : undefined}
      >
        {cart.title ?? ''}
      </span>
      <span className="relative flex items-end justify-between font-mono text-sm tabular-nums">
        <span className={cart.playing ? 'font-bold text-ok' : 'text-ink-2'}>
          {cart.title ? (cart.playing ? `-${formatTime(remaining, true)}` : formatTime(length)) : ''}
        </span>
        {cart.loop && <Repeat size={12} className="text-muted" />}
      </span>
    </button>
  );
};

const CartwallView: React.FC<{ playout: RemotePlayoutState; send: Send; busy: string | null }> = ({ playout, send, busy }) => {
  const t = useT();
  const carts = playout.carts ?? [];
  if (!carts.some(cart => cart.title)) return null;
  return (
    <div className="space-y-2 rounded-lg border border-rule bg-paper-2 p-3">
      <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted">
        <span>{t('cart.title')}</span>
        {send && (
          <IconButton label={t('remotePlayout.stopAllCarts')} tone="bad" onClick={() => send('carts-stop', { type: 'stopCarts' })} disabled={!!busy || !carts.some(cart => cart.playing)}>
            <Square size={12} /> {t('cart.stopAll')}
          </IconButton>
        )}
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, playout.cartColumns || 4)}, minmax(0, 1fr))` }}>
        {carts.map(cart => <CartButton key={cart.id} cart={cart} send={send} busy={busy} />)}
      </div>
    </div>
  );
};

/** The sync server's playout as it is right now; operable when the server allows it. */
export const ServerPlayoutPanel: React.FC<{ view: ServerPlayoutView }> = ({ view }) => {
  const t = useT();
  const { connected, serverName, playout, error } = view;
  const controllable = connected && !!playout?.controllable;
  const { send, busy } = useRemoteSend(controllable);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="flex items-center gap-2 font-medium text-ink">
          <Server size={16} className="text-muted" />
          {serverName || t('remotePlayout.server')}
        </span>
        <span className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ${connected ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>
          {connected ? <span className="h-2 w-2 rounded-full bg-ok" /> : <WifiOff size={12} />}
          {connected ? t('remotePlayout.live') : t('remotePlayout.notConnected')}
        </span>
        {playout && (send ? (
          <button
            type="button"
            onClick={() => send('automation', { type: 'automation', enabled: !playout.automation })}
            disabled={!!busy}
            aria-pressed={playout.automation}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
              playout.automation ? 'border-info bg-info-soft text-info' : 'border-rule bg-raise text-muted hover:text-ink'
            }`}
          >
            <Bot size={12} /> {playout.automation ? t('remotePlayout.automationOn') : t('remotePlayout.automationOff')}
          </button>
        ) : playout.automation && (
          <span className="flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-xs text-info">
            <Bot size={12} /> {t('panel.automation')}
          </span>
        ))}
        <span className="ml-auto flex items-center gap-1 text-xs text-muted">
          {controllable ? (
            <>{t('remotePlayout.remoteControl')}</>
          ) : (
            <><Eye size={12} /> {t('remotePlayout.readOnly')}</>
          )}
        </span>
      </div>

      {!connected && error && (
        <div className="rounded-lg border border-bad bg-bad-soft px-3 py-2 text-sm text-ink">
          {error}{playout ? t('remotePlayout.lastKnown') : ''}
        </div>
      )}

      {!playout ? (
        <div className="rounded-lg border border-rule bg-paper-2 p-8 text-center text-sm text-muted">
          {connected
            ? t('remotePlayout.notShared')
            : t('remotePlayout.waiting')}
        </div>
      ) : (
        <div className={`space-y-4 ${connected ? '' : 'pointer-events-none opacity-60'}`}>
          {playout.nowPlaying && <NowPlayingPanel view={playout.nowPlaying} size="large" />}
          <div className={`grid gap-3 ${playout.decks.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {playout.decks.map(deck => <DeckCard key={deck.id} deck={deck} send={send} busy={busy} />)}
          </div>
          <PlaylistView playout={playout} send={send} busy={busy} />
          <CartwallView playout={playout} send={send} busy={busy} />
        </div>
      )}
    </div>
  );
};

/**
 * The Playout tab. On a Studio Sync client it can show the server's playout instead of
 * this computer's own; everywhere else it is just the local playout.
 */
export const PlayoutTab: React.FC<{ local: React.ReactNode }> = ({ local }) => {
  const t = useT();
  const view = useServerPlayout();
  const [source, setSource] = useState<'server' | 'local'>('server');
  if (!view.active) return <>{local}</>;

  const tab = (value: 'server' | 'local', label: string) => (
    <button
      type="button"
      onClick={() => setSource(value)}
      aria-pressed={source === value}
      className={`rounded-md px-3 py-1.5 text-sm transition-colors ${source === value ? 'bg-raise text-ink' : 'text-muted hover:text-ink'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-lg border border-rule bg-paper-2 p-1">
        {tab('server', t('remotePlayout.serverTab'))}
        {tab('local', t('remotePlayout.localTab'))}
      </div>
      {source === 'server' ? <ServerPlayoutPanel view={view} /> : local}
    </div>
  );
};
