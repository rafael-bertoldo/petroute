/**
 * Pickup-date helpers for the driver list.
 *
 * Behavior copied from `web/src/date.ts`: only `YYYY-MM-DD` strings become date
 * tabs, they are sorted ascending, the first date is the default selection, and
 * labels are formatted as `dd/mm/aa`. Non-ISO values are still formatted when
 * parseable so the card never hides a persisted date.
 */

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getRecordDates(
  records: readonly { pickupDate?: string | null }[],
): string[] {
  const dates = new Set<string>();

  for (const record of records) {
    if (
      typeof record.pickupDate === 'string' &&
      ISO_DATE_PATTERN.test(record.pickupDate)
    ) {
      dates.add(record.pickupDate);
    }
  }

  return Array.from(dates).sort((left, right) => left.localeCompare(right));
}

/** Local calendar date in ISO `AAAA-MM-DD` format. */
export function getTodayIsoDate(date: Date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Keeps the current selection while it is still available, otherwise falls
 * back to the preferred date (when provided) or to the earliest date.
 */
export function reconcileRecordDate(
  current: string | null,
  dates: readonly string[],
  preferredDate?: string | null,
): string | null {
  if (dates.length === 0) return null;
  if (current && dates.includes(current)) return current;
  if (preferredDate && dates.includes(preferredDate)) return preferredDate;
  return dates[0];
}

/** Formats `YYYY-MM-DD` (and parseable dates) as `dd/mm/aa`. */
export function formatPickupDate(value: string): string {
  if (!value || value === 'Sem data' || value === 'Não informada') {
    return value || 'Não informada';
  }

  if (ISO_DATE_PATTERN.test(value)) {
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year.slice(-2)}`;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;

  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = String(parsed.getFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
}
