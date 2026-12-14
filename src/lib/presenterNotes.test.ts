import { describe, expect, it } from 'vitest';
import { currentNotes, EMPTY_NOTES, hourNotes, hoursWithNotes, readNotes, setHourNote } from './presenterNotes';

// Monday 14 December 2026
const monday = new Date(2026, 11, 14, 10, 25);

describe('presenter notes', () => {
  it('keeps a weekly note for the same weekday and hour', () => {
    const notes = setHourNote(EMPTY_NOTES, 'weekly', monday, 10, 'Traffic at :20', monday);
    expect(hourNotes(notes, new Date(2026, 11, 21), 10).weekly).toBe('Traffic at :20');
    expect(hourNotes(notes, new Date(2026, 11, 15), 10).weekly).toBe('');
  });

  it('keeps a dated note for that date only, and removes an emptied one', () => {
    let notes = setHourNote(EMPTY_NOTES, 'dated', monday, 10, 'Interview', monday);
    expect(hourNotes(notes, monday, 10).dated).toBe('Interview');
    expect(hourNotes(notes, new Date(2026, 11, 21), 10).dated).toBe('');
    notes = setHourNote(notes, 'dated', monday, 10, '  ', monday);
    expect(notes.dated).toEqual({});
  });

  it('drops dated notes long past', () => {
    const old = setHourNote(EMPTY_NOTES, 'dated', new Date(2026, 6, 1), 9, 'Summer', new Date(2026, 6, 1));
    expect(Object.keys(setHourNote(old, 'weekly', monday, 9, 'x', monday).dated)).toEqual([]);
  });

  it('shows the pinned note and this hour on the dashboard, the date first', () => {
    let notes = setHourNote(EMPTY_NOTES, 'weekly', monday, 10, 'Every Monday', monday);
    notes = setHourNote(notes, 'dated', monday, 10, 'Today only', monday);
    expect(currentNotes(notes, monday)).toEqual({ pinned: '', hour: 'Today only\nEvery Monday' });
    expect(currentNotes({ ...EMPTY_NOTES, pinned: ' Mic 2 broken ' }, monday)).toEqual({ pinned: 'Mic 2 broken', hour: '' });
    expect(currentNotes(EMPTY_NOTES, monday)).toBeNull();
    expect([...hoursWithNotes(notes, monday)]).toEqual([10]);
  });

  it('reads stored notes safely', () => {
    expect(readNotes(null)).toEqual(EMPTY_NOTES);
    expect(readNotes({ pinned: 3, weekly: { '1-10': 'a', '1-11': 4 }, dated: [] })).toEqual({ pinned: '', weekly: { '1-10': 'a' }, dated: {} });
  });
});
