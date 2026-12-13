import { describe, expect, it, vi } from 'vitest';
import { join } from 'path';
// @ts-expect-error plain JavaScript module of the Electron main process
import { migrateUserData } from '../../electron/userDataMigration.js';

const appData = join('/', 'appdata');
const fakeFs = (existing: string[], renameFails = false) => {
  const present = new Set(existing.map(name => join(appData, name)));
  return {
    exists: (path: string) => present.has(path),
    rename: vi.fn((from: string, to: string) => {
      if (renameFails) throw new Error('EBUSY');
      present.delete(from);
      present.add(to);
    }),
    log: () => {},
  };
};

describe('migrateUserData', () => {
  it('moves the old "X-Air Radio Control" folder to the new name', () => {
    const fs = fakeFs(['X-Air Radio Control']);
    expect(migrateUserData(appData, 'Mix It Play It', fs)).toEqual({ path: join(appData, 'Mix It Play It'), moved: true });
    expect(fs.rename).toHaveBeenCalledWith(join(appData, 'X-Air Radio Control'), join(appData, 'Mix It Play It'));
  });

  it('moves the dev folder too', () => {
    const fs = fakeFs(['xair-radio-control']);
    expect(migrateUserData(appData, 'mix-it-play-it', fs).moved).toBe(true);
  });

  it('leaves both alone when the new folder already exists', () => {
    const fs = fakeFs(['X-Air Radio Control', 'Mix It Play It']);
    expect(migrateUserData(appData, 'Mix It Play It', fs)).toEqual({ path: join(appData, 'Mix It Play It'), moved: false });
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('uses the new folder on a fresh install', () => {
    const fs = fakeFs([]);
    expect(migrateUserData(appData, 'Mix It Play It', fs)).toEqual({ path: join(appData, 'Mix It Play It'), moved: false });
  });

  it('keeps using the old folder when it cannot be moved', () => {
    const fs = fakeFs(['X-Air Radio Control'], true);
    expect(migrateUserData(appData, 'Mix It Play It', fs)).toEqual({ path: join(appData, 'X-Air Radio Control'), moved: false });
  });

  it('does nothing for a name it does not know', () => {
    const fs = fakeFs(['X-Air Radio Control']);
    expect(migrateUserData(appData, 'Something Else', fs).path).toBe(join(appData, 'Something Else'));
    expect(fs.rename).not.toHaveBeenCalled();
  });
});
