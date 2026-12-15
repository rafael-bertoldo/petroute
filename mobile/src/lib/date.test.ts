import {
  formatPickupDate,
  getRecordDates,
  getTodayIsoDate,
  reconcileRecordDate,
} from './date';

describe('getRecordDates', () => {
  it('deduplicates and sorts only YYYY-MM-DD values ascending', () => {
    const records = [
      { pickupDate: '2026-12-03' },
      { pickupDate: '2026-11-10' },
      { pickupDate: '2026-12-03' },
      { pickupDate: '2027-01-15' },
      { pickupDate: '2026-11-10' },
    ];

    expect(getRecordDates(records)).toEqual([
      '2026-11-10',
      '2026-12-03',
      '2027-01-15',
    ]);
  });

  it('ignores missing, null and non-ISO values', () => {
    const records = [
      { pickupDate: '2026-12-03' },
      { pickupDate: null },
      { pickupDate: undefined },
      { pickupDate: '03/12/2026' },
      { pickupDate: 'amanhã' },
      { pickupDate: '2026-12-3' },
    ];

    expect(getRecordDates(records)).toEqual(['2026-12-03']);
  });

  it('returns an empty list when there are no valid dates', () => {
    expect(getRecordDates([])).toEqual([]);
    expect(getRecordDates([{ pickupDate: 'invalida' }])).toEqual([]);
  });
});

describe('reconcileRecordDate', () => {
  it('defaults to the first date provided by getRecordDates', () => {
    expect(reconcileRecordDate(null, ['2026-11-10', '2026-12-03'])).toBe(
      '2026-11-10',
    );
  });

  it('preserves the active date while it remains available', () => {
    expect(
      reconcileRecordDate('2026-12-03', ['2026-11-10', '2026-12-03']),
    ).toBe('2026-12-03');
  });

  it('falls back without retaining stale navigation', () => {
    expect(
      reconcileRecordDate('2026-10-01', ['2026-11-10', '2026-12-03']),
    ).toBe('2026-11-10');
  });

  it('prefers a provided date when the active date is unavailable', () => {
    expect(
      reconcileRecordDate(null, ['2026-11-10', '2026-12-09'], '2026-12-09'),
    ).toBe('2026-12-09');
    expect(
      reconcileRecordDate('2026-10-01', ['2026-11-10'], '2026-12-09'),
    ).toBe('2026-11-10');
  });

  it('returns null when there are no dates', () => {
    expect(reconcileRecordDate('2026-12-03', [])).toBeNull();
  });
});

describe('getTodayIsoDate', () => {
  it('returns the device local calendar date in YYYY-MM-DD format', () => {
    expect(getTodayIsoDate(new Date(2026, 11, 15, 23, 59, 59))).toBe('2026-12-15');
    expect(getTodayIsoDate(new Date(2026, 0, 5, 0, 0, 0))).toBe('2026-01-05');
  });

  it('uses the provided "now" value deterministically (local clock)', () => {
    const morning = new Date(2026, 11, 15, 8, 0, 0);
    const lateNight = new Date(2026, 11, 15, 23, 30, 0);

    expect(getTodayIsoDate(morning)).toBe('2026-12-15');
    expect(getTodayIsoDate(lateNight)).toBe('2026-12-15');
  });
});

describe('formatPickupDate', () => {
  it('formats ISO dates as dd/mm/aa', () => {
    expect(formatPickupDate('2026-12-03')).toBe('03/12/26');
    expect(formatPickupDate('2027-01-15')).toBe('15/01/27');
  });

  it('returns the empty-state copy for empty or placeholder values', () => {
    expect(formatPickupDate('')).toBe('Não informada');
    expect(formatPickupDate('Sem data')).toBe('Sem data');
    expect(formatPickupDate('Não informada')).toBe('Não informada');
  });

  it('keeps unparseable values instead of throwing', () => {
    expect(formatPickupDate('invalida')).toBe('invalida');
  });
});
