import {
  addDaysYmd,
  getBusinessWeek,
  weekdayMondayZero,
  weekdayShortLabelPt,
} from '../src/dashboard/business-week';

describe('business-week', () => {
  const originalTz = process.env.BUSINESS_TIME_ZONE;

  beforeEach(() => {
    process.env.BUSINESS_TIME_ZONE = 'America/Sao_Paulo';
  });

  afterEach(() => {
    if (originalTz === undefined) delete process.env.BUSINESS_TIME_ZONE;
    else process.env.BUSINESS_TIME_ZONE = originalTz;
  });

  it('maps weekdays with Monday = 0', () => {
    // 2026-12-21 is Monday
    expect(weekdayMondayZero('2026-12-21')).toBe(0);
    expect(weekdayMondayZero('2026-12-27')).toBe(6);
    expect(weekdayShortLabelPt('2026-12-21')).toBe('seg');
    expect(weekdayShortLabelPt('2026-12-27')).toBe('dom');
  });

  it('builds Monday–Sunday week containing today in America/Sao_Paulo', () => {
    // Wednesday 2026-12-23 15:00 UTC = 12:00 in Sao Paulo
    const week = getBusinessWeek(new Date('2026-12-23T15:00:00.000Z'));
    expect(week.todayYmd).toBe('2026-12-23');
    expect(week.weekStartYmd).toBe('2026-12-21');
    expect(week.weekEndYmd).toBe('2026-12-27');
    expect(week.days).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    expect(week.timeZone).toBe('America/Sao_Paulo');
  });

  it('keeps late-evening UTC on previous calendar day in Sao Paulo', () => {
    // 2026-12-24 02:30 UTC = 2026-12-23 23:30 in Sao Paulo
    const week = getBusinessWeek(new Date('2026-12-24T02:30:00.000Z'));
    expect(week.todayYmd).toBe('2026-12-23');
    expect(week.weekStartYmd).toBe('2026-12-21');
  });

  it('addDaysYmd crosses month boundaries', () => {
    expect(addDaysYmd('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysYmd('2026-12-21', -1)).toBe('2026-12-20');
  });
});
