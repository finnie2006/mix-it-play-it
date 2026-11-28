import React, { useState } from 'react';
import { FileDown, FolderOpen, Radio, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BroadcastSettings, DEFAULT_NOW_PLAYING_TEMPLATE, NowPlayingOutput } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { BroadcastStatus } from '@/services/playout/playoutService';
import { useToast } from '@/hooks/use-toast';

const FIELD = 'border-rule bg-raise text-ink';
const ITEM = 'text-ink hover:bg-raise-2';
const SMALL_BUTTON = 'gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink';

interface BroadcastSettingsDialogProps {
  settings: BroadcastSettings;
  status: BroadcastStatus;
  automation: boolean;
}

const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const Section: React.FC<{ title: string; description: string; control?: React.ReactNode; children?: React.ReactNode }> = ({
  title, description, control, children,
}) => (
  <section className="space-y-3 rounded-md border border-rule p-3">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <p className="text-sm text-muted">{description}</p>
      </div>
      {control}
    </div>
    {children}
  </section>
);

/** Settings for running the station: safety nets, as-run log, voice tracks and now playing. */
export const BroadcastSettingsDialog: React.FC<BroadcastSettingsDialogProps> = ({ settings, status, automation }) => {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(localDay);
  const [to, setTo] = useState(localDay);
  const { toast } = useToast();
  const api = window.electronAPI?.broadcast;
  const desktop = !!api;

  const update = (patch: Partial<BroadcastSettings>) => playoutService.updateBroadcast({ ...settings, ...patch });
  const updateNowPlaying = <K extends keyof NowPlayingOutput>(key: K, patch: Partial<NowPlayingOutput[K]>) =>
    update({ nowPlaying: { ...settings.nowPlaying, [key]: { ...settings.nowPlaying[key], ...patch } } });

  const fail = (title: string, error: unknown) =>
    toast({ title, description: error instanceof Error ? error.message : String(error), variant: 'destructive' });

  const exportLog = async () => {
    if (!api) return;
    try {
      const result = await api.asRunExport(from <= to ? from : to, from <= to ? to : from);
      if (result.saved) toast({ title: 'As-run log exported', description: `${result.rows} items.` });
      else if (result.rows === 0) toast({ title: 'Nothing to export', description: 'No items were logged on those days.' });
    } catch (error) {
      fail('Export failed', error);
    }
  };

  const np = settings.nowPlaying;
  const npErrors = status.nowPlaying?.errors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 border-rule bg-paper-2 text-ink hover:bg-raise hover:text-ink">
          <Radio size={16} /> Broadcast
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>Broadcast</DialogTitle>
          <DialogDescription className="text-ink-2">
            Safety nets for automation, the as-run log, voice tracks and where the item on air is announced.
            {!automation && ' The safety nets and fixed times only work while automation is on.'}
          </DialogDescription>
        </DialogHeader>

        {status.lastAction && (
          <p className="rounded-md border border-rule bg-info-soft px-3 py-2 text-sm text-ink-2">
            <span className="font-mono tabular-nums">{clock(status.lastAction.at)}</span> · {status.lastAction.text}
          </p>
        )}

        <Section
          title="Carry on after a crash"
          description="If the app crashes or is restarted within five minutes, the players pick up where they were (plus the time the restart took). A normal close does not resume."
          control={<Switch checked={settings.resumeAfterCrash} onCheckedChange={resumeAfterCrash => update({ resumeAfterCrash })} aria-label="Carry on after a crash" />}
        />

        <Section
          title="Dead air"
          description="With automation on: when the playout goes quiet by itself (an item failed, nothing was ready), the next item starts after this many seconds. Not when someone stopped the air by hand."
          control={<Switch checked={settings.deadAir.enabled} onCheckedChange={enabled => update({ deadAir: { ...settings.deadAir, enabled } })} aria-label="Dead air" />}
        >
          {settings.deadAir.enabled && (
            <div className="flex flex-wrap items-center gap-3">
              <Label className="text-sm text-ink-2">Wait</Label>
              <Select value={String(settings.deadAir.seconds)} onValueChange={v => update({ deadAir: { ...settings.deadAir, seconds: Number(v) } })}>
                <SelectTrigger className={`${FIELD} w-28`} aria-label="Dead air wait">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-rule bg-paper-2">
                  {[...new Set([3, 5, 8, 10, 15, 30, settings.deadAir.seconds])].sort((a, b) => a - b).map(seconds => (
                    <SelectItem key={seconds} value={String(seconds)} className={ITEM}>{seconds} s</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <Switch
              checked={settings.deadAir.onMixerSilence}
              onCheckedChange={onMixerSilence => update({ deadAir: { ...settings.deadAir, onMixerSilence } })}
            />
            Also skip to the next item on the mixer&apos;s silence alarm (set it up under Advanced settings → Silence detection)
          </label>
        </Section>

        <Section
          title="Fallback folder"
          description="With automation on: when the playlist runs out, random tracks from this folder are added (not the most recently played ones)."
          control={
            <Switch
              checked={settings.fallback.enabled}
              disabled={!settings.fallback.folder}
              onCheckedChange={enabled => update({ fallback: { ...settings.fallback, enabled } })}
              aria-label="Fallback folder"
            />
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-ink-2" title={settings.fallback.folder ?? undefined}>
              {settings.fallback.folder ?? 'No folder chosen'}
            </span>
            {status.fallbackFiles !== null && settings.fallback.folder && (
              <span className="text-sm text-muted">{status.fallbackFiles} tracks</span>
            )}
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              disabled={!desktop}
              onClick={() => void playoutService.pickFallbackFolder()}
            >
              <FolderOpen size={14} /> Choose folder…
            </Button>
          </div>
        </Section>

        <Section
          title="As-run log"
          description="Every item that went on air (players and carts), with start, end and file. One CSV file per day in the app data folder, for music rights reports."
          control={<Switch checked={settings.asRun} onCheckedChange={asRun => update({ asRun })} aria-label="As-run log" />}
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="asrun-from" className="text-xs text-ink-2">From</Label>
              <Input id="asrun-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={`${FIELD} w-40`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="asrun-to" className="text-xs text-ink-2">To</Label>
              <Input id="asrun-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={`${FIELD} w-40`} />
            </div>
            <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop || !from || !to} onClick={() => void exportLog()}>
              <FileDown size={14} /> Export CSV…
            </Button>
            <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop} onClick={() => void api?.asRunOpenFolder()}>
              <FolderOpen size={14} /> Open folder
            </Button>
          </div>
        </Section>

        <Section
          title="Voice tracks"
          description="Record a voice track with the microphone button in the playlist. While it plays, the other players duck by this much."
        >
          <div className="flex items-center gap-3">
            <Label className="text-sm text-ink-2">Duck music by</Label>
            <Select value={String(settings.duckDb)} onValueChange={v => update({ duckDb: Number(v) })}>
              <SelectTrigger className={`${FIELD} w-32`} aria-label="Duck music by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-rule bg-paper-2">
                {[...new Set([0, -6, -10, -15, -20, settings.duckDb])].sort((a, b) => b - a).map(db => (
                  <SelectItem key={db} value={String(db)} className={ITEM}>{db === 0 ? 'Not at all' : `${db} dB`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Section>

        <Section
          title="Now playing"
          description="Announces each new item on air (not voice tracks). The text below is used everywhere; it can hold {artist}, {title}, {album}, {year}, {genre} and {duration}."
        >
          <div className="space-y-1.5">
            <Label htmlFor="np-template" className="text-xs text-ink-2">Text</Label>
            <Input
              id="np-template"
              value={np.textFile.template}
              placeholder={DEFAULT_NOW_PLAYING_TEMPLATE}
              onChange={e => updateNowPlaying('textFile', { template: e.target.value })}
              className={FIELD}
            />
          </div>

          <div className="space-y-2 border-t border-rule pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={np.textFile.enabled} onCheckedChange={enabled => updateNowPlaying('textFile', { enabled })} />
              Text file (for a stream encoder, OBS or RDS software)
            </label>
            {np.textFile.enabled && (
              <div className="flex gap-2">
                <Input
                  value={np.textFile.path}
                  placeholder="/path/to/nowplaying.txt"
                  onChange={e => updateNowPlaying('textFile', { path: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label="Text file"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className={SMALL_BUTTON}
                  disabled={!desktop}
                  onClick={async () => {
                    const path = await api?.pickNowPlayingFile();
                    if (path) updateNowPlaying('textFile', { path });
                  }}
                >
                  Choose…
                </Button>
              </div>
            )}
            {npErrors.textFile && <p className="text-sm text-bad">Text file: {npErrors.textFile}</p>}
          </div>

          <div className="space-y-2 border-t border-rule pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={np.webhook.enabled} onCheckedChange={enabled => updateNowPlaying('webhook', { enabled })} />
              Webhook (POSTs the item as JSON, e.g. to the website)
            </label>
            {np.webhook.enabled && (
              <Input
                value={np.webhook.url}
                placeholder="https://example.com/api/nowplaying"
                onChange={e => updateNowPlaying('webhook', { url: e.target.value })}
                className={`${FIELD} font-mono`}
                aria-label="Webhook address"
              />
            )}
            {npErrors.webhook && <p className="text-sm text-bad">Webhook: {npErrors.webhook}</p>}
          </div>

          <div className="space-y-2 border-t border-rule pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={np.icecast.enabled} onCheckedChange={enabled => updateNowPlaying('icecast', { enabled })} />
              Icecast stream title
            </label>
            {np.icecast.enabled && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={np.icecast.url}
                  placeholder="http://stream.example.com:8000"
                  onChange={e => updateNowPlaying('icecast', { url: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label="Icecast server"
                />
                <Input
                  value={np.icecast.mount}
                  placeholder="/stream"
                  onChange={e => updateNowPlaying('icecast', { mount: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label="Mount point"
                />
                <Input
                  value={np.icecast.user}
                  placeholder="admin"
                  onChange={e => updateNowPlaying('icecast', { user: e.target.value })}
                  className={FIELD}
                  aria-label="Icecast user"
                  autoComplete="off"
                />
                <Input
                  type="password"
                  value={np.icecast.password}
                  placeholder="Admin password"
                  onChange={e => updateNowPlaying('icecast', { password: e.target.value })}
                  className={FIELD}
                  aria-label="Icecast password"
                  autoComplete="new-password"
                />
                <p className="text-xs text-muted sm:col-span-2">The password is stored on this computer, in the app&apos;s settings.</p>
              </div>
            )}
            {npErrors.icecast && <p className="text-sm text-bad">Icecast: {npErrors.icecast}</p>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3">
            <span className="min-w-0 flex-1 truncate text-sm text-muted">
              {status.nowPlaying
                ? `Last sent ${clock(status.nowPlaying.at)}: “${status.nowPlaying.text}”${Object.keys(npErrors).length ? ' (with errors)' : ''}`
                : 'Nothing sent yet'}
            </span>
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              disabled={!desktop || !(np.textFile.enabled || np.webhook.enabled || np.icecast.enabled)}
              onClick={() => playoutService.testNowPlaying()}
            >
              <Send size={14} /> Send now
            </Button>
          </div>
        </Section>
      </DialogContent>
    </Dialog>
  );
};
