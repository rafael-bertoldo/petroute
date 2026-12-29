import type { AddressFieldValues, ViaCepData } from './types';

export type LocalityAutofillKey = 'logradouro' | 'bairro' | 'cidade' | 'uf';

export type LocalityAutofillFlags = Record<LocalityAutofillKey, boolean>;

export const EMPTY_AUTOFILL_FLAGS: LocalityAutofillFlags = {
  logradouro: false,
  bairro: false,
  cidade: false,
  uf: false,
};

const LOCALITY_KEYS: LocalityAutofillKey[] = ['logradouro', 'bairro', 'cidade', 'uf'];

/** ViaCEP returned HTTP 200 without usable street or neighborhood (city-only partial). */
export function isViaCepLocalityPartial(data: ViaCepData): boolean {
  return !data.logradouro.trim() && !data.bairro.trim();
}

export function clearAutofilledLocalityFields(
  fields: AddressFieldValues,
  autofilled: LocalityAutofillFlags,
): AddressFieldValues {
  const next = { ...fields };
  for (const key of LOCALITY_KEYS) {
    if (autofilled[key]) next[key] = '';
  }
  return next;
}

function applyViaCepLocalityField(
  current: string,
  next: string,
  wasAutofilled: boolean,
): string {
  const trimmedNext = next.trim();
  if (!trimmedNext) return current;
  if (wasAutofilled || !current.trim()) return trimmedNext;
  return current;
}

/** Street number token: digits with optional single letter suffix (e.g. 50, 12A). */
function extractNumeroFromSegment(segment: string): string | null {
  const s = segment.trim();
  if (/^\d+[A-Za-z]?$/.test(s)) return s;
  const leading = s.match(/^(\d+[A-Za-z]?)(?:\s|-|$)/);
  return leading ? leading[1] : null;
}

/** Pull a trailing street number from legacy free-text logradouro when possible. */
export function extractLegacyNumero(logradouro: string): { logradouro: string; numero: string } {
  const trimmed = logradouro.trim();
  const parts = trimmed.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const numero = extractNumeroFromSegment(parts[1]);
    if (numero) {
      return { logradouro: parts[0], numero };
    }
  }
  const commaMatch = trimmed.match(/^(.*),\s*(\S+)\s*$/);
  if (commaMatch) {
    const numero = extractNumeroFromSegment(commaMatch[2]);
    if (numero) {
      return { logradouro: commaMatch[1].trim(), numero };
    }
  }
  const tailMatch = trimmed.match(/^(.*\D)\s+(\d+[A-Za-z]?)\s*$/);
  if (tailMatch) {
    return { logradouro: tailMatch[1].trim(), numero: tailMatch[2] };
  }
  return { logradouro: trimmed, numero: '' };
}

export type ApplyViaCepOptions = {
  legacyLogradouroBlob?: boolean;
};

/**
 * Applies a successful ViaCEP payload using autofill provenance.
 * Autofilled-or-empty fields are replaced; user-edited fields are kept.
 */
export function applyViaCepWithProvenance(
  fields: AddressFieldValues,
  autofilled: LocalityAutofillFlags,
  data: ViaCepData,
  options?: ApplyViaCepOptions,
): { fields: AddressFieldValues; autofilled: LocalityAutofillFlags } {
  let nextFields = { ...fields };
  let numero = fields.numero;

  let workingAutofilled = { ...autofilled };

  if (options?.legacyLogradouroBlob && fields.logradouro.trim()) {
    const extracted = extractLegacyNumero(fields.logradouro);
    numero = numero.trim() ? numero : extracted.numero;
    // Replace the legacy blob with ViaCEP street on success.
    workingAutofilled = { ...workingAutofilled, logradouro: true };
    nextFields = { ...nextFields, logradouro: '' };
  }

  const nextAutofilled: LocalityAutofillFlags = { ...workingAutofilled };

  for (const key of LOCALITY_KEYS) {
    const viaValue =
      key === 'cidade' ? data.localidade : key === 'logradouro' ? data.logradouro : data[key];
    const applied = applyViaCepLocalityField(nextFields[key], viaValue, workingAutofilled[key]);
    if (applied !== nextFields[key]) {
      nextFields[key] = applied;
      nextAutofilled[key] = Boolean(applied.trim());
    } else if (applied.trim() && autofilled[key]) {
      nextAutofilled[key] = true;
    }
  }

  if (!numero.trim() && fields.numero.trim()) {
    numero = fields.numero;
  }
  nextFields.numero = numero;

  return { fields: nextFields, autofilled: nextAutofilled };
}

export function markLocalityUserEdited(
  autofilled: LocalityAutofillFlags,
  key: LocalityAutofillKey,
): LocalityAutofillFlags {
  if (!autofilled[key]) return autofilled;
  return { ...autofilled, [key]: false };
}