import { describe, expect, it } from 'vitest';
import {
  applyViaCepCityWide,
  applyViaCepWithProvenance,
  clearAutofilledLocalityFields,
  EMPTY_AUTOFILL_FLAGS,
  extractLegacyNumero,
  isViaCepLocalityPartial,
  localityAutofillFlagsFromSeed,
  parseLegacyBlobStreetParts,
} from './autofillProvenance';
import { resolvePersistedCep } from './resolvePersistedCep';
import { EMPTY_ADDRESS_FIELDS } from './types';

describe('clearAutofilledLocalityFields', () => {
  it('clears only fields previously filled by ViaCEP', () => {
    const fields = {
      ...EMPTY_ADDRESS_FIELDS,
      logradouro: 'Autofill',
      bairro: 'Também',
      numero: '10',
    };
    const autofilled = {
      logradouro: true,
      bairro: true,
      cidade: false,
      uf: false,
    };
    const cleared = clearAutofilledLocalityFields(fields, autofilled);
    expect(cleared.logradouro).toBe('');
    expect(cleared.bairro).toBe('');
    expect(cleared.numero).toBe('10');
  });
});

describe('extractLegacyNumero', () => {
  it('extracts only the street number when neighborhood follows after dash', () => {
    expect(extractLegacyNumero('Rua Antiga Livre, 50 - Centro, Porto Alegre')).toEqual({
      logradouro: 'Rua Antiga Livre',
      numero: '50',
    });
  });

  it('accepts a lone number in the second comma segment', () => {
    expect(extractLegacyNumero('Rua antiga longa, 50, perto do Centro, Porto Alegre')).toEqual({
      logradouro: 'Rua antiga longa',
      numero: '50',
    });
  });

  it('extracts número from the first segment when city follows', () => {
    expect(extractLegacyNumero('Rua X 50, Centro, Porto Alegre')).toEqual({
      logradouro: 'Rua X',
      numero: '50',
    });
  });

  it('keeps an optional letter suffix on the number', () => {
    expect(extractLegacyNumero('Av. Brasil, 12A - Jardim')).toEqual({
      logradouro: 'Av. Brasil',
      numero: '12A',
    });
  });
});

describe('isViaCepLocalityPartial', () => {
  it('detects city-only partial payloads', () => {
    expect(
      isViaCepLocalityPartial({
        logradouro: '',
        bairro: '',
        localidade: 'Porto Alegre',
        uf: 'RS',
      }),
    ).toBe(true);
    expect(
      isViaCepLocalityPartial({
        logradouro: 'Rua X',
        bairro: '',
        localidade: 'Y',
        uf: 'RS',
      }),
    ).toBe(false);
  });
});

describe('parseLegacyBlobStreetParts', () => {
  it('splits apto complement after confident número', () => {
    expect(parseLegacyBlobStreetParts('Rua X, 50, apto 302 - Centro, Porto Alegre')).toEqual({
      streetName: 'Rua X',
      numero: '50',
      complement: 'apto 302',
      numeroUncertain: false,
    });
  });

  it('reads número glued to complement in one segment', () => {
    expect(parseLegacyBlobStreetParts('Rua X, 50 apto 302, Centro, Porto Alegre')).toEqual({
      streetName: 'Rua X',
      numero: '50',
      complement: 'apto 302',
      numeroUncertain: false,
    });
  });
});

describe('localityAutofillFlagsFromSeed', () => {
  it('marks non-empty locality fields when reopening with cep', () => {
    const fields = {
      ...EMPTY_ADDRESS_FIELDS,
      logradouro: 'Rua A',
      bairro: 'Centro',
      cidade: 'Porto Alegre',
      uf: 'RS',
    };
    expect(localityAutofillFlagsFromSeed(fields, true)).toEqual({
      logradouro: true,
      bairro: true,
      cidade: true,
      uf: true,
    });
    expect(localityAutofillFlagsFromSeed(fields, false)).toEqual(EMPTY_AUTOFILL_FLAGS);
  });
});

describe('applyViaCepCityWide', () => {
  it('clears only autofilled street and neighborhood while filling city', () => {
    const fields = {
      ...EMPTY_ADDRESS_FIELDS,
      logradouro: 'Via Autofill',
      bairro: 'Bairro Autofill',
      numero: '10',
      cidade: 'Outra',
    };
    const autofilled = {
      logradouro: true,
      bairro: true,
      cidade: true,
      uf: false,
    };
    const { fields: next, autofilled: nextAutofill } = applyViaCepCityWide(fields, autofilled, {
      logradouro: '',
      bairro: '',
      localidade: 'Porto Alegre',
      uf: 'RS',
    });
    expect(next.logradouro).toBe('');
    expect(next.bairro).toBe('');
    expect(next.cidade).toBe('Porto Alegre');
    expect(next.numero).toBe('10');
    expect(nextAutofill.logradouro).toBe(false);
    expect(nextAutofill.cidade).toBe(true);
  });
});

const VIA_FIXTURE = {
  logradouro: 'Rua Via',
  bairro: 'Centro',
  localidade: 'Porto Alegre',
  uf: 'RS',
};

describe('applyViaCepWithProvenance legacy leftovers', () => {
  it('returns observations append fragment for legacy blob', () => {
    const { fields, legacyMeta } = applyViaCepWithProvenance(
      { ...EMPTY_ADDRESS_FIELDS, logradouro: 'Rua X, 50, apto 302 - Centro, Porto Alegre' },
      EMPTY_AUTOFILL_FLAGS,
      VIA_FIXTURE,
      { legacyLogradouroBlob: true },
    );
    expect(fields.numero).toBe('50');
    expect(legacyMeta?.observationsAppend).toBe('apto 302');
  });

  it.each([
    ['Rua X, 50 - apto 302', 'apto 302'],
    ['Rua X, 50 - apto 302 - Centro', 'apto 302'],
    ['Rua X 50, apto 302, Centro', 'apto 302'],
    ['Rua X n 50 apto 302', 'apto 302'],
  ] as const)('preserves leftover %j in observations as %j', (legacyBlob, expectedObs) => {
    const { fields, legacyMeta } = applyViaCepWithProvenance(
      { ...EMPTY_ADDRESS_FIELDS, logradouro: legacyBlob },
      EMPTY_AUTOFILL_FLAGS,
      VIA_FIXTURE,
      { legacyLogradouroBlob: true },
    );
    expect(fields.numero).toBe('50');
    expect(fields.logradouro).toBe('Rua Via');
    expect(legacyMeta?.observationsAppend).toBe(expectedObs);
    expect(legacyMeta?.showNumeroUncertainHint).toBeFalsy();
  });
});

describe('resolvePersistedCep', () => {
  it('returns null only for confirmed not_found', () => {
    const outcomes = new Map<string, 'success' | 'not_found' | 'timeout'>([
      ['90000000', 'not_found'],
      ['91220000', 'timeout'],
    ]);
    expect(resolvePersistedCep('90000-000', outcomes)).toBeNull();
    expect(resolvePersistedCep('91220-000', outcomes)).toBe('91220000');
  });
});