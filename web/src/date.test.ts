import { describe, expect, it } from 'vitest';
import { getRecordDates, getTodayIsoDate, reconcileRecordDate } from './date';

describe('record date tabs', () => {
  it('includes persisted dates outside the current week and removes duplicates', () => {
    const records = [
      { pickupDate: '2026-11-10' },
      { pickupDate: '2026-12-03' },
      { pickupDate: '2026-11-10' },
      { pickupDate: '2027-01-15' },
    ];

    expect(getRecordDates(records)).toEqual(['2026-11-10', '2026-12-03', '2027-01-15']);
  });

  it('preserves the active date while it remains available', () => {
    expect(reconcileRecordDate('2026-12-03', ['2026-11-10', '2026-12-03'])).toBe('2026-12-03');
  });

  it('falls back without retaining stale navigation', () => {
    expect(reconcileRecordDate('2026-10-01', ['2026-11-10', '2026-12-03'])).toBe('2026-11-10');
  });

  it('prefers a provided date when no active date is available', () => {
    expect(reconcileRecordDate(null, ['2026-11-10', '2026-12-09'], '2026-12-09')).toBe('2026-12-09');
    expect(reconcileRecordDate('2026-10-01', ['2026-11-10'], '2026-12-09')).toBe('2026-11-10');
  });

  it('formats the local calendar date as ISO', () => {
    expect(getTodayIsoDate(new Date(2026, 11, 9))).toBe('2026-12-09');
  });
});
