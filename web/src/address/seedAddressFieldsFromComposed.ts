import { formatCepMask } from './cep';
import { composeAddress } from './composeAddress';
import type { AddressFieldValues } from './types';
import { EMPTY_ADDRESS_FIELDS } from './types';

const CEP_SUFFIX_RE = /,\s*(\d{5}-\d{3})\s*$/;

function parseStructuredBody(trimmed: string): Omit<AddressFieldValues, 'cep'> | null {
  let work = trimmed;
  const cepMatch = work.match(CEP_SUFFIX_RE);
  if (cepMatch) {
    work = work.slice(0, cepMatch.index).trimEnd();
  }

  const dashIdx = work.indexOf(' - ');
  if (dashIdx === -1) return null;

  const streetBlock = work.slice(0, dashIdx).trim();
  let localityBlock = work.slice(dashIdx + 3).trim();
  if (!streetBlock) return null;

  const ufMatch = localityBlock.match(/\s-\s([A-Za-z]{2})\s*$/);
  let uf = '';
  if (ufMatch && ufMatch.index !== undefined) {
    uf = ufMatch[1].toUpperCase();
    localityBlock = localityBlock.slice(0, ufMatch.index).trim();
  }

  let bairro = '';
  let cidade = '';
  const commaIdx = localityBlock.indexOf(',');
  if (commaIdx >= 0) {
    bairro = localityBlock.slice(0, commaIdx).trim();
    cidade = localityBlock.slice(commaIdx + 1).trim();
  } else {
    cidade = localityBlock;
  }

  const parts = streetBlock.split(',').map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0) return null;

  const logradouro = parts[0];
  const numero = parts.length >= 2 ? parts[1] : '';

  return { logradouro, numero, bairro, cidade, uf };
}

/** Seeds structured UI fields from persisted `address` + optional `cep`. */
export function seedAddressFieldsFromComposed(address: string, cep: string | null): AddressFieldValues {
  const trimmed = address.trim();
  const maskedCep = cep ? formatCepMask(cep) : '';

  if (!trimmed) {
    return { ...EMPTY_ADDRESS_FIELDS, cep: maskedCep };
  }

  if (!cep) {
    return { ...EMPTY_ADDRESS_FIELDS, logradouro: trimmed };
  }

  const parsed = parseStructuredBody(trimmed);
  if (parsed) {
    const candidate: AddressFieldValues = { ...parsed, cep: maskedCep };
    if (composeAddress(candidate).trim() === trimmed) {
      return candidate;
    }
    // Stored row may use legacy suffix (UF / CEP in the string); still split fields for editing.
    return candidate;
  }

  return { ...EMPTY_ADDRESS_FIELDS, cep: maskedCep, logradouro: trimmed };
}

/**
 * Whether the UI still holds a legacy free-text blob in logradouro (no structured locality yet).
 * Stays true while the user types a CEP before ViaCEP returns; use for ViaCEP restructure only.
 */
export function isLegacyLogradouroBlob(
  recordAddress: string,
  recordCep: string | null,
  fields: AddressFieldValues,
): boolean {
  if (recordCep !== null) return false;
  const trimmed = recordAddress.trim();
  return (
    trimmed.length > 0 &&
    fields.logradouro.trim() === trimmed &&
    !fields.numero.trim() &&
    !fields.bairro.trim() &&
    !fields.cidade.trim() &&
    !fields.uf.trim()
  );
}

/** Whether the record is unchanged legacy free-text (`cep` null, whole string in logradouro). */
export function isUnchangedLegacyAddressSeed(
  recordAddress: string,
  recordCep: string | null,
  fields: AddressFieldValues,
): boolean {
  return isLegacyLogradouroBlob(recordAddress, recordCep, fields) && !fields.cep.trim();
}