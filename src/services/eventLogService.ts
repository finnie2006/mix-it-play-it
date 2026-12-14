import { useSyncExternalStore } from 'react';
import { LOG_LIMIT, LogEntry, NewLogEntry, readLog } from '@/lib/eventLog';

const STORAGE_KEY = 'event-log';
/** Written at most this often: a busy hour adds many entries. */
const SAVE_DELAY_MS = 3000;

/** The entries of the log window, newest first. Kept on this computer only. */
export class EventLogService {
  private entries: LogEntry[] = [];
  private nextId = 1;
  private listeners = new Set<() => void>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
      this.entries = readLog(JSON.parse(this.storage?.getItem(STORAGE_KEY) || 'null'));
    } catch {
      this.entries = [];
    }
    this.nextId = (this.entries[0]?.id ?? 0) + 1;
  }

  get = () => this.entries;

  add(entry: NewLogEntry, at = Date.now()) {
    this.entries = [{ ...entry, id: this.nextId++, at }, ...this.entries].slice(0, LOG_LIMIT);
    this.changed();
  }

  clear() {
    this.entries = [];
    this.changed();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private changed() {
    for (const listener of this.listeners) listener();
    if (this.saveTimer || !this.storage) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.entries));
      } catch {
        // Only the copy for after a restart is lost
      }
    }, SAVE_DELAY_MS);
  }
}

export const eventLog = new EventLogService();

export const useEventLog = () => useSyncExternalStore(eventLog.subscribe, eventLog.get);
