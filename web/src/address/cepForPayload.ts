import { cepDigitsFromMasked } from './cep';

export function cepForCreateOrUpdatePayload(
  maskedCep: string,
  getPersistedCep: (() => string | null | undefined) | undefined,
): string | null | undefined {
  const resolved = getPersistedCep?.();
  if (resolved !== undefined) return resolved;
  return cepDigitsFromMasked(maskedCep);
}