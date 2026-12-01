import React, { useState } from 'react';
import { Radio } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DEFAULT_STREAM_SILENCE_SECONDS, isStreamUrl, parseLength } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';

const FIELD = 'border-rule bg-raise text-ink';
const SILENCE_CHOICES = [0, 10, 15, 30, 60];

/**
 * Adds an internet stream to the playlist, for example a programme relayed from another
 * station. It plays live for its planned length and then hands over to the next item.
 */
export const StreamDialog: React.FC<{ className?: string }> = ({ className }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [length, setLength] = useState('1:00:00');
  const [silence, setSilence] = useState(DEFAULT_STREAM_SILENCE_SECONDS);

  const seconds = parseLength(length);
  const urlOk = isStreamUrl(url);
  const valid = urlOk && seconds !== null;

  const add = () => {
    if (!valid) return;
    playoutService.addStream({ title, url, duration: seconds!, silenceTimeout: silence });
    setOpen(false);
    setTitle('');
    setUrl('');
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className={className} title={t('stream.buttonTitle')}>
          <Radio size={16} /> {t('stream.button')}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-lg border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>{t('stream.title')}</DialogTitle>
          <DialogDescription className="text-ink-2">{t('stream.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            add();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="stream-title">{t('stream.name')}</Label>
            <Input id="stream-title" value={title} onChange={e => setTitle(e.target.value)} placeholder={t('stream.namePlaceholder')} className={FIELD} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="stream-url">{t('stream.url')}</Label>
            <Input
              id="stream-url"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://stream.example.com/live.mp3"
              className={`${FIELD} font-mono ${url && !urlOk ? 'border-bad' : ''}`}
              aria-invalid={!!url && !urlOk}
            />
            {url && !urlOk && <p className="text-xs text-bad">{t('stream.badUrl')}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="stream-length">{t('stream.length')}</Label>
              <Input
                id="stream-length"
                value={length}
                onChange={e => setLength(e.target.value)}
                className={`${FIELD} font-mono ${length && seconds === null ? 'border-bad' : ''}`}
                aria-invalid={!!length && seconds === null}
              />
              <p className="text-xs text-muted">{t('stream.lengthHelp')}</p>
            </div>
            <div className="space-y-1.5">
              <Label>{t('stream.silence')}</Label>
              <Select value={String(silence)} onValueChange={v => setSilence(Number(v))}>
                <SelectTrigger className={FIELD} aria-label={t('stream.silence')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-rule bg-paper-2">
                  {SILENCE_CHOICES.map(value => (
                    <SelectItem key={value} value={String(value)} className="text-ink hover:bg-raise-2">
                      {value === 0 ? t('stream.silenceOff') : t('stream.silenceAfter', { seconds: value })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted">{t('stream.silenceHelp')}</p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={!valid}>{t('stream.add')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
