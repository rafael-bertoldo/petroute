export const DEFAULT_BUSINESS_TIME_ZONE = 'America/Sao_Paulo';

export function getBusinessDateYmd(
  now: Date = new Date(),
  timeZone: string = process.env.BUSINESS_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE,
): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Could not resolve business date for timezone ${timeZone}`);
  }

  return `${year}-${month}-${day}`;
}

export function isPickupDateToday(
  pickupDate: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = process.env.BUSINESS_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE,
): boolean {
  if (typeof pickupDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) {
    return false;
  }
  return pickupDate === getBusinessDateYmd(now, timeZone);
}
