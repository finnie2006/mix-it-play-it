import React, { useState } from 'react';
import { Download, FileDown, FolderOpen, ListPlus, Newspaper, Plus, Radio, Send, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FixedMode, BroadcastSettings, DEFAULT_NOW_PLAYING_TEMPLATE, NewsSource, NowPlayingOutput, isStreamUrl, newNewsSource } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { BroadcastStatus, NewsStatus } from '@/services/playout/playoutService';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';
import { locale } from '@/i18n/i18n';

const FIELD = 'border-rule bg-raise text-ink';
const ITEM = 'text-ink hover:bg-raise-2';
const SMALL_BUTTON = 'gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink';

interface BroadcastSettingsDialogProps {
  settings: BroadcastSettings;
  status: BroadcastStatus;
  news: NewsStatus[];
  automation: boolean;
}

const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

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

/** One news file: where it is, how old it may be, and optionally where the app fetches it. */
const NewsSourceEditor: React.FC<{
  source: NewsSource;
  status: NewsStatus | undefined;
  desktop: boolean;
  onChange: (patch: Partial<NewsSource>) => void;
  onRemove: () => void;
}> = ({ source, status, desktop, onChange, onRemove }) => {
  const t = useT();
  const age = status?.ageMinutes ?? null;
  const play = source.play ?? { enabled: false, minute: 0, mode: 'hard' as const };
  const badUrl = source.download.enabled && !!source.download.url && !isStreamUrl(source.download.url);

  const chooseFile = async () => {
    const [path] = (await window.electronAPI?.playout?.pickFiles(false)) ?? [];
    if (path) onChange({ path });
  };

  return (
    <div className="space-y-3 rounded-md border border-rule bg-raise/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={source.name}
          onChange={e => onChange({ name: e.target.value })}
          className={`${FIELD} w-40`}
          aria-label={t('news.name')}
          placeholder={t('news.namePlaceholder')}
        />
        <Input
          value={source.path}
          onChange={e => onChange({ path: e.target.value })}
          className={`${FIELD} min-w-0 flex-1 font-mono`}
          aria-label={t('news.file')}
          placeholder={t(source.download.enabled ? 'news.fileOptional' : 'news.filePlaceholder')}
        />
        <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop} onClick={() => void chooseFile()}>
          <FolderOpen size={14} /> {t('news.choose')}
        </Button>
        <Button variant="ghost" size="sm" className="text-muted hover:bg-raise-2 hover:text-bad" onClick={onRemove} aria-label={t('news.remove')} title={t('news.remove')}>
          <Trash2 size={14} />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Label className="text-ink-2">{t('news.maxAge')}</Label>
        <Input
          type="number"
          min={1}
          max={1440}
          value={source.maxAgeMinutes}
          onChange={e => onChange({ maxAgeMinutes: Math.max(1, Math.min(1440, Number(e.target.value) || 1)) })}
          className={`${FIELD} w-20`}
          aria-label={t('news.maxAge')}
        />
        <span className="text-muted">{t('news.minutes')}</span>
        <span className={`ml-auto ${status?.stale ? 'font-medium text-bad' : 'text-muted'}`}>
          {!source.path ? '' : status?.modifiedAt === null ? t('news.missing') : age === null ? '…' : t('news.age', { minutes: age })}
        </span>
      </div>

      <div className="space-y-2 border-t border-rule pt-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={source.download.enabled}
            onCheckedChange={enabled => onChange({ download: { ...source.download, enabled } })}
          />
          {t('news.download')}
        </label>
        {source.download.enabled && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={source.download.url}
              onChange={e => onChange({ download: { ...source.download, url: e.target.value } })}
              className={`${FIELD} min-w-0 flex-1 font-mono ${badUrl ? 'border-bad' : ''}`}
              placeholder="https://…/nieuws.mp3"
              aria-label={t('news.url')}
            />
            <Label className="text-sm text-ink-2">{t('news.everyHourAt')}</Label>
            <Select
              value={String(source.download.minute)}
              onValueChange={v => onChange({ download: { ...source.download, minute: Number(v) } })}
            >
              <SelectTrigger className={`${FIELD} w-20`} aria-label={t('news.minute')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72 border-rule bg-paper-2">
                {Array.from({ length: 60 }, (_, minute) => (
                  <SelectItem key={minute} value={String(minute)} className={ITEM}>:{String(minute).padStart(2, '0')}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              disabled={!desktop || !isStreamUrl(source.download.url) || status?.downloading}
              onClick={() => void playoutService.downloadNews(source.id)}
            >
              <Download size={14} /> {status?.downloading ? t('news.downloading') : t('news.downloadNow')}
            </Button>
          </div>
        )}
        {source.download.enabled && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={source.download.user ?? ''}
                onChange={e => onChange({ download: { ...source.download, user: e.target.value || undefined } })}
                className={`${FIELD} w-48`}
                placeholder={t('news.user')}
                aria-label={t('news.user')}
                autoComplete="off"
              />
              <Input
                type="password"
                value={source.download.password ?? ''}
                onChange={e => onChange({ download: { ...source.download, password: e.target.value || undefined } })}
                className={`${FIELD} w-48`}
                placeholder={t('news.password')}
                aria-label={t('news.password')}
                autoComplete="new-password"
              />
            </div>
            {source.download.password && <p className="text-xs text-muted">{t('broadcast.passwordStored')}</p>}
          </div>
        )}
        {status?.lastDownload && (
          <p className={`text-xs ${status.lastDownload.ok ? 'text-muted' : 'text-bad'}`}>
            {status.lastDownload.ok && status.lastDownload.old
              ? t('news.downloadedOld', { time: clock(status.lastDownload.at) })
              : status.lastDownload.ok
              ? t('news.downloaded', { time: clock(status.lastDownload.at) })
              : t('news.downloadFailed', { time: clock(status.lastDownload.at), error: status.lastDownload.error ?? '' })}
          </p>
        )}
      </div>

      <div className="space-y-2 border-t border-rule pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Switch checked={play.enabled} onCheckedChange={enabled => onChange({ play: { ...play, enabled } })} />
            {t('news.play')}
          </label>
          {play.enabled && (
            <>
              <Select value={String(play.minute)} onValueChange={v => onChange({ play: { ...play, minute: Number(v) } })}>
                <SelectTrigger className={`${FIELD} w-20`} aria-label={t('news.playMinute')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72 border-rule bg-paper-2">
                  {Array.from({ length: 60 }, (_, minute) => (
                    <SelectItem key={minute} value={String(minute)} className={ITEM}>:{String(minute).padStart(2, '0')}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={play.mode} onValueChange={(mode: FixedMode) => onChange({ play: { ...play, mode } })}>
                <SelectTrigger className={`${FIELD} w-auto gap-2`} aria-label={t('fixed.howStarts')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-rule bg-paper-2">
                  <SelectItem value="hard" className={ITEM}>{t('news.playHard')}</SelectItem>
                  <SelectItem value="soft" className={ITEM}>{t('news.playSoft')}</SelectItem>
                </SelectContent>
              </Select>
            </>
          )}
        </div>
        {play.enabled && <p className="text-xs text-muted">{t('news.playHelp')}</p>}
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <Switch checked={!!source.skipWhenOld} onCheckedChange={skip => onChange({ skipWhenOld: skip || undefined })} />
          {t('news.skipWhenOld')}
        </label>
      </div>

      <Button
        variant="outline"
        size="sm"
        className={SMALL_BUTTON}
        disabled={!source.path}
        onClick={() => playoutService.addNewsToPlaylist(source.id)}
      >
        <ListPlus size={14} /> {t('news.addToPlaylist')}
      </Button>
    </div>
  );
};

/** Settings for running the station: safety nets, timing, news, as-run log, voice tracks and now playing. */
export const BroadcastSettingsDialog: React.FC<BroadcastSettingsDialogProps> = ({ settings, status, news, automation }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const playoutOnly = usePlayoutOnly();
  const [from, setFrom] = useState(localDay);
  const [to, setTo] = useState(localDay);
  const { toast } = useToast();
  const api = window.electronAPI?.broadcast;
  const desktop = !!api;

  const update = (patch: Partial<BroadcastSettings>) => playoutService.updateBroadcast({ ...settings, ...patch });
  const updateNowPlaying = <K extends keyof NowPlayingOutput>(key: K, patch: Partial<NowPlayingOutput[K]>) =>
    update({ nowPlaying: { ...settings.nowPlaying, [key]: { ...settings.nowPlaying[key], ...patch } } });
  const updateNews = (id: string, patch: Partial<NewsSource>) =>
    update({ news: settings.news.map(source => (source.id === id ? { ...source, ...patch } : source)) });

  const fail = (title: string, error: unknown) =>
    toast({ title, description: error instanceof Error ? error.message : String(error), variant: 'destructive' });

  const exportLog = async () => {
    if (!api) return;
    try {
      const result = await api.asRunExport(from <= to ? from : to, from <= to ? to : from);
      if (result.saved) toast({ title: t('broadcast.exported'), description: t('broadcast.exportedItems', { count: result.rows }) });
      else if (result.rows === 0) toast({ title: t('broadcast.nothingToExport'), description: t('broadcast.nothingLogged') });
    } catch (error) {
      fail(t('broadcast.exportFailed'), error);
    }
  };

  const np = settings.nowPlaying;
  const npErrors = status.nowPlaying?.errors ?? {};

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 border-rule bg-paper-2 text-ink hover:bg-raise hover:text-ink">
          <Radio size={16} /> {t('broadcast.button')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>{t('broadcast.title')}</DialogTitle>
          <DialogDescription className="text-ink-2">
            {t('broadcast.description')}
            {!automation && ` ${t('broadcast.needsAutomation')}`}
          </DialogDescription>
        </DialogHeader>

        {status.lastAction && (
          <p className="rounded-md border border-rule bg-info-soft px-3 py-2 text-sm text-ink-2">
            <span className="font-mono tabular-nums">{clock(status.lastAction.at)}</span> · {status.lastAction.text}
          </p>
        )}

        <Section
          title={t('broadcast.resumeTitle')}
          description={t('broadcast.resumeDescription')}
          control={<Switch checked={settings.resumeAfterCrash} onCheckedChange={resumeAfterCrash => update({ resumeAfterCrash })} aria-label={t('broadcast.resumeTitle')} />}
        />

        <Section title={t('broadcast.timingTitle')} description={t('broadcast.timingDescription')}>
          <div className="flex flex-wrap items-center gap-3">
            <Label className="text-sm text-ink-2">{t('broadcast.softLimit')}</Label>
            <Select value={String(settings.softMaxLate)} onValueChange={v => update({ softMaxLate: Number(v) })}>
              <SelectTrigger className={`${FIELD} w-40`} aria-label={t('broadcast.softLimit')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-rule bg-paper-2">
                {[...new Set([0, 30, 60, 120, 180, 300, 600, settings.softMaxLate])].sort((a, b) => a - b).map(seconds => (
                  <SelectItem key={seconds} value={String(seconds)} className={ITEM}>
                    {seconds === 0 ? t('broadcast.noLimit') : seconds < 60 ? `${seconds} s` : t('broadcast.minutesShort', { minutes: seconds / 60 })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Section>

        <Section
          title={t('broadcast.deadAirTitle')}
          description={t('broadcast.deadAirDescription')}
          control={<Switch checked={settings.deadAir.enabled} onCheckedChange={enabled => update({ deadAir: { ...settings.deadAir, enabled } })} aria-label={t('broadcast.deadAirTitle')} />}
        >
          {settings.deadAir.enabled && (
            <div className="flex flex-wrap items-center gap-3">
              <Label className="text-sm text-ink-2">{t('broadcast.wait')}</Label>
              <Select value={String(settings.deadAir.seconds)} onValueChange={v => update({ deadAir: { ...settings.deadAir, seconds: Number(v) } })}>
                <SelectTrigger className={`${FIELD} w-28`} aria-label={t('broadcast.deadAirWait')}>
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
          {!playoutOnly && <label className="flex items-center gap-2 text-sm text-ink-2">
            <Switch
              checked={settings.deadAir.onMixerSilence}
              onCheckedChange={onMixerSilence => update({ deadAir: { ...settings.deadAir, onMixerSilence } })}
            />
            {t('broadcast.onMixerSilence')}
          </label>}
        </Section>

        <Section
          title={t('broadcast.fallbackTitle')}
          description={t('broadcast.fallbackDescription')}
          control={
            <Switch
              checked={settings.fallback.enabled}
              disabled={!settings.fallback.folder}
              onCheckedChange={enabled => update({ fallback: { ...settings.fallback, enabled } })}
              aria-label={t('broadcast.fallbackTitle')}
            />
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-ink-2" title={settings.fallback.folder ?? undefined}>
              {settings.fallback.folder ?? t('broadcast.noFolder')}
            </span>
            {status.fallbackFiles !== null && settings.fallback.folder && (
              <span className="text-sm text-muted">{t('broadcast.tracks', { count: status.fallbackFiles })}</span>
            )}
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              disabled={!desktop}
              onClick={() => void playoutService.pickFallbackFolder()}
            >
              <FolderOpen size={14} /> {t('broadcast.chooseFolder')}
            </Button>
          </div>
        </Section>

        <Section
          title={t('news.title')}
          description={t('news.description')}
          control={
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              onClick={() => update({ news: [...settings.news, { ...newNewsSource(), name: t('news.defaultName') }] })}
            >
              <Plus size={14} /> {t('news.add')}
            </Button>
          }
        >
          {settings.news.length === 0 && (
            <p className="flex items-center gap-2 text-sm text-muted"><Newspaper size={14} /> {t('news.none')}</p>
          )}
          {settings.news.map(source => (
            <NewsSourceEditor
              key={source.id}
              source={source}
              status={news.find(n => n.id === source.id)}
              desktop={desktop}
              onChange={patch => updateNews(source.id, patch)}
              onRemove={() => update({ news: settings.news.filter(s => s.id !== source.id) })}
            />
          ))}
        </Section>

        <Section
          title={t('broadcast.asRunTitle')}
          description={t('broadcast.asRunDescription')}
          control={<Switch checked={settings.asRun} onCheckedChange={asRun => update({ asRun })} aria-label={t('broadcast.asRunTitle')} />}
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="asrun-from" className="text-xs text-ink-2">{t('broadcast.from')}</Label>
              <Input id="asrun-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={`${FIELD} w-40`} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="asrun-to" className="text-xs text-ink-2">{t('broadcast.to')}</Label>
              <Input id="asrun-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={`${FIELD} w-40`} />
            </div>
            <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop || !from || !to} onClick={() => void exportLog()}>
              <FileDown size={14} /> {t('broadcast.exportCsv')}
            </Button>
            <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop} onClick={() => void api?.asRunOpenFolder()}>
              <FolderOpen size={14} /> {t('broadcast.openFolder')}
            </Button>
          </div>
        </Section>

        <Section title={t('broadcast.voiceTitle')} description={t('broadcast.voiceDescription')}>
          <div className="flex items-center gap-3">
            <Label className="text-sm text-ink-2">{t('broadcast.duckBy')}</Label>
            <Select value={String(settings.duckDb)} onValueChange={v => update({ duckDb: Number(v) })}>
              <SelectTrigger className={`${FIELD} w-32`} aria-label={t('broadcast.duckBy')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-rule bg-paper-2">
                {[...new Set([0, -6, -10, -15, -20, settings.duckDb])].sort((a, b) => b - a).map(db => (
                  <SelectItem key={db} value={String(db)} className={ITEM}>{db === 0 ? t('broadcast.notAtAll') : `${db} dB`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Section>

        <Section title={t('broadcast.nowPlayingTitle')} description={t('broadcast.nowPlayingDescription')}>
          <div className="space-y-1.5">
            <Label htmlFor="np-template" className="text-xs text-ink-2">{t('broadcast.text')}</Label>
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
              {t('broadcast.textFile')}
            </label>
            {np.textFile.enabled && (
              <div className="flex gap-2">
                <Input
                  value={np.textFile.path}
                  placeholder="/path/to/nowplaying.txt"
                  onChange={e => updateNowPlaying('textFile', { path: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label={t('broadcast.textFileAria')}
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
                  {t('news.choose')}
                </Button>
              </div>
            )}
            {npErrors.textFile && <p className="text-sm text-bad">{t('broadcast.textFileError', { error: npErrors.textFile })}</p>}
          </div>

          <div className="space-y-2 border-t border-rule pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={np.webhook.enabled} onCheckedChange={enabled => updateNowPlaying('webhook', { enabled })} />
              {t('broadcast.webhook')}
            </label>
            {np.webhook.enabled && (
              <Input
                value={np.webhook.url}
                placeholder="https://example.com/api/nowplaying"
                onChange={e => updateNowPlaying('webhook', { url: e.target.value })}
                className={`${FIELD} font-mono`}
                aria-label={t('broadcast.webhookAria')}
              />
            )}
            {npErrors.webhook && <p className="text-sm text-bad">{t('broadcast.webhookError', { error: npErrors.webhook })}</p>}
          </div>

          <div className="space-y-2 border-t border-rule pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch checked={np.icecast.enabled} onCheckedChange={enabled => updateNowPlaying('icecast', { enabled })} />
              {t('broadcast.icecast')}
            </label>
            {np.icecast.enabled && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  value={np.icecast.url}
                  placeholder="http://stream.example.com:8000"
                  onChange={e => updateNowPlaying('icecast', { url: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label={t('broadcast.icecastServer')}
                />
                <Input
                  value={np.icecast.mount}
                  placeholder="/stream"
                  onChange={e => updateNowPlaying('icecast', { mount: e.target.value })}
                  className={`${FIELD} font-mono`}
                  aria-label={t('broadcast.mountPoint')}
                />
                <Input
                  value={np.icecast.user}
                  placeholder="admin"
                  onChange={e => updateNowPlaying('icecast', { user: e.target.value })}
                  className={FIELD}
                  aria-label={t('broadcast.icecastUser')}
                  autoComplete="off"
                />
                <Input
                  type="password"
                  value={np.icecast.password}
                  placeholder={t('broadcast.adminPassword')}
                  onChange={e => updateNowPlaying('icecast', { password: e.target.value })}
                  className={FIELD}
                  aria-label={t('broadcast.icecastPassword')}
                  autoComplete="new-password"
                />
                <p className="text-xs text-muted sm:col-span-2">{t('broadcast.passwordStored')}</p>
              </div>
            )}
            {npErrors.icecast && <p className="text-sm text-bad">{t('broadcast.icecastError', { error: npErrors.icecast })}</p>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3">
            <span className="min-w-0 flex-1 truncate text-sm text-muted">
              {status.nowPlaying
                ? `${t('broadcast.lastSent', { time: clock(status.nowPlaying.at), text: status.nowPlaying.text })}${Object.keys(npErrors).length ? ` ${t('broadcast.withErrors')}` : ''}`
                : t('broadcast.nothingSent')}
            </span>
            <Button
              variant="outline"
              size="sm"
              className={SMALL_BUTTON}
              disabled={!desktop || !(np.textFile.enabled || np.webhook.enabled || np.icecast.enabled)}
              onClick={() => playoutService.testNowPlaying()}
            >
              <Send size={14} /> {t('broadcast.sendNow')}
            </Button>
          </div>
        </Section>
      </DialogContent>
    </Dialog>
  );
};
