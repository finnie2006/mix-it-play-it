import { useSyncExternalStore } from 'react';
import { EMPTY_NOTES, PresenterNotes, readNotes, setHourNote } from '@/lib/presenterNotes';

export const NOTES_KEY = 'presenter-notes';

/** The presenter notes of this computer (in the backup, see backupService). */
class PresenterNotesService {
  private notes: PresenterNotes = EMPTY_NOTES;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window === 'undefined') return;
    this.notes = this.load();
    window.addEventListener('storage', event => {
      if (event.key !== NOTES_KEY) return;
      this.notes = this.load();
      this.notify();
    });
  }

  get = () => this.notes;

  setPinned(pinned: string) {
    this.save({ ...this.notes, pinned: pinned.slice(0, 4000) });
  }

  setHour(scope: 'weekly' | 'dated', date: Date, hour: number, text: string) {
    this.save(setHourNote(this.notes, scope, date, hour, text));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private load(): PresenterNotes {
    try {
      return readNotes(JSON.parse(localStorage.getItem(NOTES_KEY) || 'null'));
    } catch {
      return EMPTY_NOTES;
    }
  }

  private save(notes: PresenterNotes) {
    this.notes = notes;
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    } catch (error) {
      console.error('Presenter notes not saved:', error);
    }
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }
}

export const presenterNotesService = new PresenterNotesService();

export const usePresenterNotes = () => useSyncExternalStore(presenterNotesService.subscribe, presenterNotesService.get);
