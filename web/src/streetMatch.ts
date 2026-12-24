import type { PetRecord } from './types';

export function normalizeStreetText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('pt-BR');
}

/** Street name: text before the comma, otherwise text before the first number. */
export function extractStreetName(address: string): string {
  const trimmed = address.trim();
  if (!trimmed) return '';

  const commaIndex = trimmed.indexOf(',');
  const streetPart = commaIndex >= 0 ? trimmed.slice(0, commaIndex) : trimmed.replace(/\d.*$/, '');
  return normalizeStreetText(streetPart);
}

export function isActivePickup(record: Pick<PetRecord, 'pickupDate' | 'pickupStatus'>, today: string): boolean {
  return record.pickupDate >= today && record.pickupStatus !== 'coletado';
}

export function findActiveSameStreetRecords(
  records: readonly PetRecord[],
  address: string,
  today: string,
): PetRecord[] {
  const street = extractStreetName(address);
  if (!street) return [];

  return records.filter(
    (record) => isActivePickup(record, today) && extractStreetName(record.address) === street,
  );
}
