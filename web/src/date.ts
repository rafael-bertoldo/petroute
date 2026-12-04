export function getRecordDates(records: readonly { pickupDate?: string | null }[]): string[] {
  const dates = new Set<string>();

  for (const record of records) {
    if (typeof record.pickupDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.pickupDate)) {
      dates.add(record.pickupDate);
    }
  }

  return Array.from(dates).sort((left, right) => left.localeCompare(right));
}

export function reconcileRecordDate(current: string | null, dates: readonly string[]): string | null {
  if (dates.length === 0) return null;
  return current && dates.includes(current) ? current : dates[0];
}

export function formatPickupDate(value: string): string {
  if (!value || value === 'Sem data' || value === 'Não informada') return value || 'Não informada';

  const isoMatch = /^\d{4}-\d{2}-\d{2}$/.exec(value);
  if (isoMatch) {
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
