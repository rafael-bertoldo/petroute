import { DEFAULT_BUSINESS_TIME_ZONE, getBusinessDateYmd } from '../records/notification-date';

/** Monday–Sunday week in calendar YMD space (business dates). */
export type BusinessWeek = {
  timeZone: string;
  todayYmd: string;
  weekStartYmd: string;
  weekEndYmd: string;
  days: string[];
};

function utcNoon(ymd: string): Date {
  return new Date(`${ymd}T12:00:00.000Z`);
}

/** Monday = 0 … Sunday = 6 for a calendar YMD (UTC noon avoids DST edge cases). */
export function weekdayMondayZero(ymd: string): number {
  const day = utcNoon(ymd).getUTCDay(); // 0=Sun … 6=Sat
  return day === 0 ? 6 : day - 1;
}

export function addDaysYmd(ymd: string, days: number): string {
  const date = utcNoon(ymd);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Current business week for dashboard metrics.
 * Week window: Monday 00:00 through Sunday (inclusive) in calendar YMD,
 * where "today" is resolved via BUSINESS_TIME_ZONE (default America/Sao_Paulo).
 */
export function getBusinessWeek(
  now: Date = new Date(),
  timeZone: string = process.env.BUSINESS_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE,
): BusinessWeek {
  const todayYmd = getBusinessDateYmd(now, timeZone);
  const weekStartYmd = addDaysYmd(todayYmd, -weekdayMondayZero(todayYmd));
  const days = Array.from({ length: 7 }, (_, index) => addDaysYmd(weekStartYmd, index));
  return {
    timeZone,
    todayYmd,
    weekStartYmd,
    weekEndYmd: days[6],
    days,
  };
}

const WEEKDAY_LABELS_PT = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;

export function weekdayShortLabelPt(ymd: string): string {
  return WEEKDAY_LABELS_PT[weekdayMondayZero(ymd)];
}
