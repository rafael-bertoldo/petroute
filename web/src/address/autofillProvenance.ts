import { cepDigitsFromMasked } from './cep';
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
    const nMarkerMatch = streetBlock.match(/\bn\.?\s*(\d+[A-Za-z]?|s\/n)\b/i);
    if (nMarkerMatch && nMarkerMatch.index !== undefined) {
      const rawNum = nMarkerMatch[1];
      const numero = /^s\/n$/i.test(rawNum) ? 's/n' : rawNum;
      return {
        streetName: streetBlock.slice(0, nMarkerMatch.index).trim(),
        numero,
        complement: streetBlock.slice(nMarkerMatch.index + nMarkerMatch[0].length).trim(),
        numeroUncertain: false,
      };
    }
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
    const complementParts = parts.slice(1);
    return {
      streetName: trailingNumeroOnStreet[1].trim(),
      numero: trailingNumeroOnStreet[2],
      complement: complementParts.join(', ').trim(),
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

function normalizeLeftoverText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitLegacyBlobFragments(blob: string): string[] {
  const fragments: string[] = [];
  for (const dashSegment of blob.split(/\s+-\s+/)) {
    for (const commaSegment of dashSegment.split(',')) {
      const trimmed = commaSegment.trim();
      if (trimmed) fragments.push(trimmed);
    }
  }
  return fragments;
}

function localityNormsFromResult(fields: AddressFieldValues, via: ViaCepData): string[] {
  return [fields.bairro, fields.cidade, fields.uf, via.bairro, via.localidade, via.uf]
    .map((value) => normalizeLeftoverText(value))
    .filter(Boolean);
}

function fragmentMatchesLocality(fragment: string, localityNorms: string[]): boolean {
  const normalized = normalizeLeftoverText(fragment);
  if (!normalized) return true;
  return localityNorms.some((locality) => normalized === locality);
}

function fragmentMatchesCep(fragment: string, cepDigits: string | undefined): boolean {
  if (!cepDigits) return false;
  const digits = fragment.replace(/\D/g, '');
  return digits.length === 8 && digits === cepDigits;
}

function fragmentMatchesStreetOrNumero(
  fragment: string,
  fields: AddressFieldValues,
  via: ViaCepData,
  parsed: LegacyBlobStreetParts,
): boolean {
  const normalized = normalizeLeftoverText(fragment);
  if (!normalized) return true;

  const numeroCandidates = [fields.numero, parsed.numero].filter(Boolean).map(normalizeLeftoverText);
  for (const numero of numeroCandidates) {
    if (normalized === numero) return true;
    if (
      normalized === `n ${numero}` ||
      normalized === `n. ${numero}` ||
      normalized === `no ${numero}` ||
      normalized === `nº ${numero}`
    ) {
      return true;
    }
  }

  const streetCandidates = [parsed.streetName, fields.logradouro, via.logradouro]
    .filter(Boolean)
    .map(normalizeLeftoverText);
  for (const street of streetCandidates) {
    if (normalized === street) return true;
  }

  if (!parsed.numeroUncertain && parsed.streetName && parsed.numero) {
    const streetNorm = normalizeLeftoverText(parsed.streetName);
    const numeroNorm = normalizeLeftoverText(parsed.numero);
    const combined = [`${streetNorm} ${numeroNorm}`, `${streetNorm} n ${numeroNorm}`];
    if (combined.some((value) => normalized === value)) return true;
  }

  return false;
}

/**
 * Collects text from a legacy logradouro blob that is not covered by structured fields after ViaCEP.
 * Skips fragments that only repeat bairro, cidade, UF or CEP.
 */
export function computeLegacyObservationsLeftovers(
  legacyBlob: string,
  fields: AddressFieldValues,
  via: ViaCepData,
  parsed: LegacyBlobStreetParts,
  cepDigits?: string | null,
): string {
  const localityNorms = localityNormsFromResult(fields, via);
  const cep = cepDigits ?? cepDigitsFromMasked(fields.cep) ?? undefined;
  const kept: string[] = [];
  const seen = new Set<string>();

  const fragments = splitLegacyBlobFragments(legacyBlob);
  const legacyNorm = normalizeLeftoverText(legacyBlob);

  for (const fragment of fragments) {
    if (fragmentMatchesCep(fragment, cep)) continue;
    if (fragmentMatchesLocality(fragment, localityNorms)) continue;
    if (fragmentMatchesStreetOrNumero(fragment, fields, via, parsed)) continue;

    if (!parsed.numeroUncertain && parsed.numero.trim()) {
      const inlineTail = fragment.match(
        new RegExp(`^${escapeRegex(parsed.numero)}\\s+(.+)$`, 'i'),
      );
      if (inlineTail) {
        const tail = inlineTail[1].trim();
        if (tail && !fragmentMatchesLocality(tail, localityNorms)) {
          const tailNorm = normalizeLeftoverText(tail);
          if (!seen.has(tailNorm)) {
            seen.add(tailNorm);
            kept.push(tail);
          }
        }
        continue;
      }
    }

    if (
      fragments.length === 1 &&
      normalizeLeftoverText(fragment) === legacyNorm &&
      !parsed.numeroUncertain &&
      parsed.complement.trim()
    ) {
      const complementNorm = normalizeLeftoverText(parsed.complement);
      if (!seen.has(complementNorm)) {
        seen.add(complementNorm);
        kept.push(parsed.complement.trim());
      }
      continue;
    }

    const normalized = normalizeLeftoverText(fragment);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    kept.push(fragment.trim());
  }

  return kept.join(', ');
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
  let legacyBlob: string | undefined;
  let parsedLegacy: LegacyBlobStreetParts | undefined;

  if (options?.legacyLogradouroBlob && fields.logradouro.trim()) {
    legacyBlob = fields.logradouro.trim();
    parsedLegacy = parseLegacyBlobStreetParts(legacyBlob);
    if (parsedLegacy.numeroUncertain) {
      preserveLegacyLogradouro = true;
      legacyMeta = { ...legacyMeta, showNumeroUncertainHint: true };
    } else {
      numero = numero.trim() ? numero : parsedLegacy.numero;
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

  if (legacyBlob && parsedLegacy && !preserveLegacyLogradouro) {
    const leftovers = computeLegacyObservationsLeftovers(
      legacyBlob,
      nextFields,
      data,
      parsedLegacy,
      cepDigitsFromMasked(fields.cep),
    );
    if (leftovers.trim()) {
      legacyMeta = { ...legacyMeta, observationsAppend: leftovers.trim() };
    }
  }

  return { fields: nextFields, autofilled: nextAutofilled, legacyMeta };
}

export function markLocalityUserEdited(
  autofilled: LocalityAutofillFlags,
  key: LocalityAutofillKey,
): LocalityAutofillFlags {
  if (!autofilled[key]) return autofilled;
  return { ...autofilled, [key]: false };
}