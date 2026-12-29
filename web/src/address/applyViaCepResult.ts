import type { AddressFieldValues, ViaCepData } from './types';

function applyViaCepField(current: string, next: string): string {
  const trimmedNext = next.trim();
  if (!trimmedNext) return current;
  if (!current.trim()) return trimmedNext;
  return current;
}

/** Fills structured fields from ViaCEP without wiping typed values or applying blanks. */
export function applyViaCepResult(fields: AddressFieldValues, data: ViaCepData): AddressFieldValues {
  return {
    ...fields,
    logradouro: applyViaCepField(fields.logradouro, data.logradouro),
    bairro: applyViaCepField(fields.bairro, data.bairro),
    cidade: applyViaCepField(fields.cidade, data.localidade),
    uf: applyViaCepField(fields.uf, data.uf),
  };
}