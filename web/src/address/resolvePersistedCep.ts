import type { ViaCepLookupFailureReason } from './types';
import { cepDigitsFromMasked, normalizeCepDigits } from './cep';

export type CepLookupOutcome = 'success' | ViaCepLookupFailureReason;

/** Last completed lookup outcome per 8-digit CEP (current typing session). */
export type CepLookupOutcomeMap = Map<string, CepLookupOutcome>;

/**
 * CEP sent on create/update: `null` only when the last completed lookup for the
 * current digits was ViaCEP not-found; otherwise 8 digits when present.
 */
export function resolvePersistedCep(
  maskedCep: string,
  outcomes: CepLookupOutcomeMap,
): string | null | undefined {
  const digits = cepDigitsFromMasked(maskedCep);
  if (!digits) return undefined;
  if (digits.length !== 8) return undefined;
  const outcome = outcomes.get(digits);
  if (outcome === 'not_found') return null;
  return normalizeCepDigits(digits);
}