import React, { useState } from 'react';
import { Download, FileDown, FolderOpen, ListPlus, Newspaper, Plus, Send, SlidersHorizontal, Trash2 } from 'lucide-react';
import { NewsBedEditor } from '../NewsBedEditor';
import { formatPrecise } from '../waveDraw';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/components/ui/native-select';
import { FixedMode, BroadcastSettings as Settings, DEFAULT_BED_GAIN_DB, DEFAULT_NOW_PLAYING_TEMPLATE, NewsSource, NowPlayingOutput, isStreamUrl, newNewsSource } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { BroadcastStatus, NewsStatus } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';
import { locale } from '@/i18n/i18n';
import type { Notify } from './notice';

const FIELD = 'border-rule bg-raise text-ink';
const SMALL_BUTTON = 'gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink';

interface BroadcastSettingsProps {
  /** The tab that is open. */
  part: 'broadcast' | 'news' | 'logs';
  settings: Settings;
  status: BroadcastStatus;
  news: NewsStatus[];
  automation: boolean;
  notify: Notify;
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
  const bed = source.bed ?? { enabled: false, path: '', gainDb: DEFAULT_BED_GAIN_DB, newsAt: 0 };
  const [editingBed, setEditingBed] = useState(false);
  const badUrl = source.download.enabled && !!source.download.url && !isStreamUrl(source.download.url);

  const chooseFile = async () => {
    const [path] = (await window.electronAPI?.playout?.pickFiles(false)) ?? [];
    if (path) onChange({ path });
  };

  const chooseBed = async () => {
    const [path] = (await window.electronAPI?.playout?.pickFiles(false)) ?? [];
    if (path) onChange({ bed: { ...bed, path } });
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
            <NativeSelect
              value={String(source.download.minute)}
              onChange={({ target: { value: v } }) => onChange({ download: { ...source.download, minute: Number(v) } })}
              className="w-20"
              aria-label={t('news.minute')}
            >
              {Array.from({ length: 60 }, (_, minute) => (
                <option key={minute} value={String(minute)}>:{String(minute).padStart(2, '0')}</option>
              ))}
            </NativeSelect>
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
              <NativeSelect value={String(play.minute)} onChange={({ target: { value: v } }) => onChange({ play: { ...play, minute: Number(v) } })} className="w-20" aria-label={t('news.playMinute')}>
                {Array.from({ length: 60 }, (_, minute) => (
                  <option key={minute} value={String(minute)}>:{String(minute).padStart(2, '0')}</option>
                ))}
              </NativeSelect>
              <NativeSelect value={play.mode} onChange={({ target: { value: v } }) => onChange({ play: { ...play, mode: v as FixedMode } })} className="w-auto" aria-label={t('fixed.howStarts')}>
                <option value="hard">{t('news.playHard')}</option>
                <option value="soft">{t('news.playSoft')}</option>
              </NativeSelect>
            </>
          )}
        </div>
        {play.enabled && <p className="text-xs text-muted">{t('news.playHelp')}</p>}
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <Switch checked={!!source.skipWhenOld} onCheckedChange={skip => onChange({ skipWhenOld: skip || undefined })} />
          {t('news.skipWhenOld')}
        </label>
      </div>

      <div className="space-y-2 border-t border-rule pt-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch checked={bed.enabled} onCheckedChange={enabled => onChange({ bed: { ...bed, enabled } })} />
          {t('news.bed')}
        </label>
        {bed.enabled && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={bed.path}
                onChange={e => onChange({ bed: { ...bed, path: e.target.value } })}
                className={`${FIELD} min-w-0 flex-1 font-mono`}
                aria-label={t('news.bedFile')}
                placeholder={t('news.bedPlaceholder')}
              />
              <Button variant="outline" size="sm" className={SMALL_BUTTON} disabled={!desktop} onClick={() => void chooseBed()}>
                <FolderOpen size={14} /> {t('news.choose')}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Label className="text-ink-2">{t('news.bedLevel')}</Label>
              <Input
                type="number"
                min={-40}
                max={0}
                value={bed.gainDb}
                onChange={e => onChange({ bed: { ...bed, gainDb: Math.max(-40, Math.min(0, Math.round(Number(e.target.value) || 0))) } })}
                className={`${FIELD} w-20`}
                aria-label={t('news.bedLevel')}
              />
              <span className="text-muted">dB</span>
              <span className="text-ink-2">
                {bed.newsAt > 0 ? t('news.bedNewsAt', { time: formatPrecise(bed.newsAt) }) : t('news.bedTogether')}
              </span>
              <Button
                variant="outline"
                size="sm"
                className={SMALL_BUTTON}
                disabled={!desktop || !bed.path || !source.path}
                onClick={() => setEditingBed(true)}
              >
                <SlidersHorizontal size={14} /> {t('news.bedEdit')}
              </Button>
            </div>
            <p className="text-xs text-muted">{t('news.bedHelp')}</p>
            <NewsBedEditor
              open={editingBed}
              bedPath={bed.path}
              newsPath={source.path}
              newsAt={bed.newsAt}
              gainDb={bed.gainDb}
              onSave={values => onChange({ bed: { ...bed, ...values } })}
              onClose={() => setEditingBed(false)}
            />
          </>
        )}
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
export const BroadcastSettings: React.FC<BroadcastSettingsProps> = ({ part, settings, status, news, automation, notify }) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  const [from, setFrom] = useState(localDay);
  const [to, setTo] = useState(localDay);
  const api = window.electronAPI?.broadcast;
  const desktop = !!api;

  const update = (patch: Partial<Settings>) => playoutService.updateBroadcast({ ...settings, ...patch });
  const updateNowPlaying = <K extends keyof NowPlayingOutput>(key: K, patch: Partial<NowPlayingOutput[K]>) =>
    update({ nowPlaying: { ...settings.nowPlaying, [key]: { ...settings.nowPlaying[key], ...patch } } });
  const updateNews = (id: string, patch: Partial<NewsSource>) =>
    update({ news: settings.news.map(source => (source.id === id ? { ...source, ...patch } : source)) });

  const fail = (title: string, error: unknown) =>
    notify({ title, description: error instanceof Error ? error.message : String(error), variant: 'destructive' });

  const exportLog = async () => {
    if (!api) return;
    try {
      const result = await api.asRunExport(from <= to ? from : to, from <= to ? to : from);
      if (result.saved) notify({ title: t('broadcast.exported'), description: t('broadcast.exportedItems', { count: result.rows }) });
      else if (result.rows === 0) notify({ title: t('broadcast.nothingToExport'), description: t('broadcast.nothingLogged') });
    } catch (error) {
      fail(t('broadcast.exportFailed'), error);
    }
  };

  const np = settings.nowPlaying;
  const npErrors = status.nowPlaying?.errors ?? {};

  if (part === 'news') {
    return (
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
    );
  }

  if (part === 'logs') {
    return (
      <>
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
      </>
    );
  }

  return (
    <>
      {!automation && <p className="text-sm text-ink-2">{t('broadcast.needsAutomation')}</p>}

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
          <NativeSelect value={String(settings.softMaxLate)} onChange={({ target: { value: v } }) => update({ softMaxLate: Number(v) })} className="w-40" aria-label={t('broadcast.softLimit')}>
            {[...new Set([0, 30, 60, 120, 180, 300, 600, settings.softMaxLate])].sort((a, b) => a - b).map(seconds => (
              <option key={seconds} value={String(seconds)}>
                {seconds === 0 ? t('broadcast.noLimit') : seconds < 60 ? `${seconds} s` : t('broadcast.minutesShort', { minutes: seconds / 60 })}
              </option>
            ))}
          </NativeSelect>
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
            <NativeSelect value={String(settings.deadAir.seconds)} onChange={({ target: { value: v } }) => update({ deadAir: { ...settings.deadAir, seconds: Number(v) } })} className="w-28" aria-label={t('broadcast.deadAirWait')}>
              {[...new Set([3, 5, 8, 10, 15, 30, settings.deadAir.seconds])].sort((a, b) => a - b).map(seconds => (
                <option key={seconds} value={String(seconds)}>{seconds} s</option>
              ))}
            </NativeSelect>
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

      <Section title={t('broadcast.voiceTitle')} description={t('broadcast.voiceDescription')}>
        <div className="flex items-center gap-3">
          <Label className="text-sm text-ink-2">{t('broadcast.duckBy')}</Label>
          <NativeSelect value={String(settings.duckDb)} onChange={({ target: { value: v } }) => update({ duckDb: Number(v) })} className="w-32" aria-label={t('broadcast.duckBy')}>
            {[...new Set([0, -6, -10, -15, -20, settings.duckDb])].sort((a, b) => b - a).map(db => (
              <option key={db} value={String(db)}>{db === 0 ? t('broadcast.notAtAll') : `${db} dB`}</option>
            ))}
          </NativeSelect>
        </div>
      </Section>
    </>
  );
};
