import { describe, expect, it } from 'vitest';
import {
  clearAutofilledLocalityFields,
  EMPTY_AUTOFILL_FLAGS,
  extractLegacyNumero,
  isViaCepLocalityPartial,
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