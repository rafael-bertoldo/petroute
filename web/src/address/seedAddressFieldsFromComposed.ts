import { formatCepMask } from './cep';
import { composeAddress } from './composeAddress';
import type { AddressFieldValues } from './types';
import { EMPTY_ADDRESS_FIELDS } from './types';

const CEP_SUFFIX_RE = /,\s*(\d{5}-\d{3})\s*$/;

function fallbackLogradouro(address: string): AddressFieldValues {
  return {
    ...EMPTY_ADDRESS_FIELDS,
    logradouro: address.trim(),
  };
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

  let work = trimmed;
  let parsedCep = maskedCep;
  const cepMatch = work.match(CEP_SUFFIX_RE);
  if (cepMatch) {
    parsedCep = cepMatch[1];
    work = work.slice(0, cepMatch.index).trimEnd();
  }

  const dashIdx = work.indexOf(' - ');
  if (dashIdx === -1) {
    return { ...EMPTY_ADDRESS_FIELDS, cep: parsedCep, logradouro: trimmed };
  }

  const streetBlock = work.slice(0, dashIdx).trim();
  const localityBlock = work.slice(dashIdx + 3).trim();

  const ufMatch = localityBlock.match(/\s-\s([A-Za-z]{2})\s*$/);
  if (!ufMatch || ufMatch.index === undefined) {
    return { ...EMPTY_ADDRESS_FIELDS, cep: parsedCep, logradouro: trimmed };
  }

  const uf = ufMatch[1].toUpperCase();
  const beforeUf = localityBlock.slice(0, ufMatch.index).trim();
  let bairro = '';
  let cidade = '';
  const commaIdx = beforeUf.indexOf(',');
  if (commaIdx >= 0) {
    bairro = beforeUf.slice(0, commaIdx).trim();
    cidade = beforeUf.slice(commaIdx + 1).trim();
  } else {
    cidade = beforeUf;
  }

  const parts = streetBlock.split(',').map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return { ...EMPTY_ADDRESS_FIELDS, cep: parsedCep, logradouro: trimmed };
  }

  let logradouro = parts[0];
  let numero = '';
  let complemento = '';
  if (parts.length === 2) {
    numero = parts[1];
  } else if (parts.length >= 3) {
    numero = parts[1];
    complemento = parts.slice(2).join(', ');
  }

  const candidate: AddressFieldValues = {
    cep: parsedCep,
    logradouro,
    numero,
    complemento,
    bairro,
    cidade,
    uf,
  };

  // If round-trip does not match, treat as legacy free text.
  if (composeAddress(candidate).trim() !== trimmed) {
    return { ...EMPTY_ADDRESS_FIELDS, cep: maskedCep, logradouro: trimmed };
  }

  return candidate;
}