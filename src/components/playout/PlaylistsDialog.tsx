import React, { useEffect, useState } from 'react';
import { FileDown, FileUp, FolderOpen, Save, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';
import { locale } from '@/i18n/i18n';
import { PlaylistItem, formatTime } from '@/lib/playout/model';
import { fromSavedItems, toSavedItems } from '@/lib/playout/savedPlaylist';
import { playoutService } from '@/services/playout/playoutService';

const SMALL = 'h-8 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2 hover:text-ink';
const HOW = [['replace', 'playlists.replace'], ['append', 'playlists.append'], ['next', 'playlists.next']] as const;

/**
 * Saved playlists: prepare an hour or a day, save it under a name, and put it in the
 * playlist when it is needed. Also reads and writes M3U files.
 */
export const PlaylistsDialog: React.FC<{ playlist: PlaylistItem[]; className?: string }> = ({ playlist, className }) => {
  const t = useT();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<SavedPlaylistInfo[]>([]);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<{ action: 'overwrite' | 'delete'; name: string } | null>(null);
  const api = window.electronAPI?.playlists;

  useEffect(() => {
    if (!open || !api) return;
    let current = true;
    api.list().then(found => { if (current) setLists(found); }, () => {});
    return () => {
      current = false;
    };
  }, [open, api]);

  if (!api) return null;

  const guard = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      toast({ title: t('playlists.failed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };

  const items = toSavedItems(playlist);
  const trimmed = name.trim();
  const exists = lists.some(list => list.name.toLowerCase() === trimmed.toLowerCase());

  const save = () => guard(async () => {
    await api.save(trimmed, items);
    setLists(await api.list());
    setName('');
    toast({ title: t('playlists.saved', { name: trimmed }) });
  });

  const insert = (raw: unknown[], how: 'replace' | 'append' | 'next') => {
    const found = fromSavedItems(raw);
    playoutService.insertPlaylist(found, how);
    toast(found.length
      ? { title: t('playlists.added', { count: found.length }) }
      : { title: t('playlists.nothing'), variant: 'destructive' });
    if (found.length) setOpen(false);
  };

  const remove = (which: string) => guard(async () => {
    await api.remove(which);
    setLists(await api.list());
  });

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button type="button" className={className} title={t('playlists.buttonTitle')}>
            <FolderOpen size={16} /> {t('playlists.button')}
          </button>
        </DialogTrigger>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto border-rule bg-paper-2 text-ink">
          <DialogHeader>
            <DialogTitle>{t('playlists.title')}</DialogTitle>
            <DialogDescription className="text-ink-2">{t('playlists.description')}</DialogDescription>
          </DialogHeader>

          <form
            className="flex gap-2"
            onSubmit={event => {
              event.preventDefault();
              if (!trimmed || !items.length) return;
              if (exists) setConfirm({ action: 'overwrite', name: trimmed });
              else void save();
            }}
          >
            <Input
              value={name}
              maxLength={80}
              onChange={e => setName(e.target.value)}
              placeholder={t('playlists.namePlaceholder')}
              aria-label={t('playlists.name')}
              className="border-rule bg-raise text-ink"
            />
            <Button type="submit" disabled={!trimmed || !items.length} className="shrink-0 gap-2">
              <Save size={16} /> {t('playlists.save', { count: items.length })}
            </Button>
          </form>

          {lists.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted">{t('playlists.empty')}</p>
          ) : (
            <ul className="divide-y divide-rule rounded-md border border-rule">
              {lists.map(list => (
                <li key={list.name} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{list.name}</div>
                    <div className="text-xs text-muted">
                      {t('playlists.info', { count: list.count, time: formatTime(list.duration), date: new Date(list.savedAt).toLocaleDateString(locale()) })}
                    </div>
                  </div>
                  {HOW.map(([how, label]) => (
                    <Button
                      key={how}
                      type="button"
                      variant="outline"
                      className={SMALL}
                      onClick={() => void guard(async () => insert(await api.load(list.name), how))}
                    >
                      {t(label)}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className={SMALL}
                    onClick={() => setConfirm({ action: 'delete', name: list.name })}
                    aria-label={t('playlists.delete', { name: list.name })}
                    title={t('playlists.delete', { name: list.name })}
                  >
                    <Trash2 size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
            <Button
              type="button"
              variant="outline"
              className={`${SMALL} gap-1`}
              onClick={() => void guard(async () => {
                const file = await api.importM3u();
                if (file) insert(file.items, 'append');
              })}
            >
              <FileUp size={14} /> {t('playlists.import')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className={`${SMALL} gap-1`}
              disabled={!items.length}
              onClick={() => void guard(async () => {
                if (await api.exportM3u(trimmed || 'playlist', items)) toast({ title: t('playlists.exported') });
              })}
            >
              <FileDown size={14} /> {t('playlists.export')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.action === 'delete' ? t('playlists.deleteTitle') : t('playlists.overwriteTitle')}
        description={<p>{t(confirm?.action === 'delete' ? 'playlists.deleteText' : 'playlists.overwriteText', { name: confirm?.name ?? '' })}</p>}
        confirmLabel={confirm?.action === 'delete' ? t('playlists.deleteConfirm') : t('playlists.overwriteConfirm')}
        onConfirm={() => {
          if (confirm?.action === 'delete') void remove(confirm.name);
          else void save();
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
};
