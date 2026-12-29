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

/** Mark structured locality fields as ViaCEP-sourced when reopening a saved row or tutor suggestion with CEP. */
export function localityAutofillFlagsFromSeed(
  fields: AddressFieldValues,
  seededWithPersistedCep: boolean,
): LocalityAutofillFlags {
  if (!seededWithPersistedCep) return EMPTY_AUTOFILL_FLAGS;
  return {
    logradouro: Boolean(fields.logradouro.trim()),
    bairro: Boolean(fields.bairro.trim()),
    cidade: Boolean(fields.cidade.trim()),
    uf: Boolean(fields.uf.trim()),
  };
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
  if (/^s\/n$/i.test(s) || /^sn$/i.test(s)) return 's/n';
  if (/^\d+[A-Za-z]?$/.test(s)) return s;
  const leading = s.match(/^(\d+[A-Za-z]?)(?:\s|-|$)/);
  return leading ? leading[1] : null;
}

/** Pull a trailing street number from legacy free-text logradouro when possible. */
export function extractLegacyNumero(logradouro: string): { logradouro: string; numero: string } {
  const parsed = parseLegacyBlobStreetParts(logradouro);
  if (parsed.numeroUncertain) {
    return { logradouro: logradouro.trim(), numero: '' };
  }
  return { logradouro: parsed.streetName, numero: parsed.numero };
}

export type LegacyBlobStreetParts = {
  streetName: string;
  numero: string;
  complement: string;
  numeroUncertain: boolean;
};

/**
 * Parses comma segments before " - bairro, cidade" in a legacy logradouro blob.
 * Confident number only; otherwise marks numeroUncertain and leaves parsing shallow.
 */
export function parseLegacyBlobStreetParts(blob: string): LegacyBlobStreetParts {
  const trimmed = blob.trim();
  let streetBlock = trimmed;
  const dashIdx = trimmed.indexOf(' - ');
  if (dashIdx >= 0) {
    streetBlock = trimmed.slice(0, dashIdx).trim();
  }

  const parts = streetBlock.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) {
    return { streetName: trimmed, numero: '', complement: '', numeroUncertain: true };
  }

  if (parts.length === 1) {
    const tailMatch = streetBlock.match(/^(.*\D)\s+(\d+[A-Za-z]?)\s*$/);
    if (tailMatch) {
      return {
        streetName: tailMatch[1].trim(),
        numero: tailMatch[2],
        complement: '',
        numeroUncertain: false,
      };
    }
    return { streetName: streetBlock, numero: '', complement: '', numeroUncertain: true };
  }

  let streetName = parts[0];
  const second = parts[1];
  const trailingNumeroOnStreet = streetName.match(/^(.*\S)\s+(\d+[A-Za-z]?)\s*$/);
  if (trailingNumeroOnStreet && parts.length >= 2 && !extractNumeroFromSegment(second)) {
    return {
      streetName: trailingNumeroOnStreet[1].trim(),
      numero: trailingNumeroOnStreet[2],
      complement: '',
      numeroUncertain: false,
    };
  }

  const numeroInline = second.match(/^(\d+[A-Za-z]?|s\/n|sn)\s+(.+)$/i);
  if (numeroInline) {
    const numero = /^sn$/i.test(numeroInline[1]) ? 's/n' : numeroInline[1];
    return {
      streetName,
      numero,
      complement: numeroInline[2].trim(),
      numeroUncertain: false,
    };
  }

  const numeroOnly = extractNumeroFromSegment(second);
  if (numeroOnly && parts.length >= 2) {
    const complementParts = parts.slice(2);
    return {
      streetName,
      numero: numeroOnly,
      complement: complementParts.join(', ').trim(),
      numeroUncertain: false,
    };
  }

  if (parts.length === 2 && extractNumeroFromSegment(parts[1])) {
    return {
      streetName,
      numero: extractNumeroFromSegment(parts[1])!,
      complement: '',
      numeroUncertain: false,
    };
  }

  return { streetName: streetBlock, numero: '', complement: '', numeroUncertain: true };
}

export type ApplyViaCepLegacyMeta = {
  observationsAppend?: string;
  showNumeroUncertainHint?: boolean;
};

export type ApplyViaCepOptions = {
  legacyLogradouroBlob?: boolean;
};

export type ApplyViaCepWithProvenanceResult = {
  fields: AddressFieldValues;
  autofilled: LocalityAutofillFlags;
  legacyMeta?: ApplyViaCepLegacyMeta;
};

/**
 * City-wide CEP: fill city/UF, clear only previously autofilled street/neighborhood.
 */
export function applyViaCepCityWide(
  fields: AddressFieldValues,
  autofilled: LocalityAutofillFlags,
  data: ViaCepData,
): { fields: AddressFieldValues; autofilled: LocalityAutofillFlags } {
  let nextFields = { ...fields };
  const nextAutofilled: LocalityAutofillFlags = { ...autofilled };

  if (autofilled.logradouro) {
    nextFields.logradouro = '';
    nextAutofilled.logradouro = false;
  }
  if (autofilled.bairro) {
    nextFields.bairro = '';
    nextAutofilled.bairro = false;
  }

  for (const key of ['cidade', 'uf'] as const) {
    const viaValue = key === 'cidade' ? data.localidade : data.uf;
    const applied = applyViaCepLocalityField(nextFields[key], viaValue, autofilled[key]);
    if (applied !== nextFields[key]) {
      nextFields[key] = applied;
      nextAutofilled[key] = Boolean(applied.trim());
    } else if (applied.trim() && autofilled[key]) {
      nextAutofilled[key] = true;
    }
  }

  return { fields: nextFields, autofilled: nextAutofilled };
}

/**
 * Applies a successful ViaCEP payload using autofill provenance.
 * Autofilled-or-empty fields are replaced; user-edited fields are kept.
 */
export function applyViaCepWithProvenance(
  fields: AddressFieldValues,
  autofilled: LocalityAutofillFlags,
  data: ViaCepData,
  options?: ApplyViaCepOptions,
): ApplyViaCepWithProvenanceResult {
  let nextFields = { ...fields };
  let numero = fields.numero;
  let legacyMeta: ApplyViaCepLegacyMeta | undefined;
  let preserveLegacyLogradouro = false;

  let workingAutofilled = { ...autofilled };

  if (options?.legacyLogradouroBlob && fields.logradouro.trim()) {
    const legacyBlob = fields.logradouro.trim();
    const parsed = parseLegacyBlobStreetParts(legacyBlob);
    if (parsed.numeroUncertain) {
      preserveLegacyLogradouro = true;
      legacyMeta = { ...legacyMeta, showNumeroUncertainHint: true };
    } else {
      numero = numero.trim() ? numero : parsed.numero;
      if (parsed.complement) {
        legacyMeta = { ...legacyMeta, observationsAppend: parsed.complement };
      }
      workingAutofilled = { ...workingAutofilled, logradouro: true };
      nextFields = { ...nextFields, logradouro: '' };
    }
  }

  const nextAutofilled: LocalityAutofillFlags = { ...workingAutofilled };

  for (const key of LOCALITY_KEYS) {
    const viaValue =
      key === 'cidade' ? data.localidade : key === 'logradouro' ? data.logradouro : data[key];
    if (preserveLegacyLogradouro && key === 'logradouro') {
      continue;
    }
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

  return { fields: nextFields, autofilled: nextAutofilled, legacyMeta };
}

export function markLocalityUserEdited(
  autofilled: LocalityAutofillFlags,
  key: LocalityAutofillKey,
): LocalityAutofillFlags {
  if (!autofilled[key]) return autofilled;
  return { ...autofilled, [key]: false };
}