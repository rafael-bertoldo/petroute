import { describe, expect, it } from 'vitest';
import { composeAddress } from './composeAddress';
import {
  isLegacyLogradouroBlob,
  isUnchangedLegacyAddressSeed,
  seedAddressFieldsFromComposed,
} from './seedAddressFieldsFromComposed';
import { formatCepMask } from './cep';
import { EMPTY_ADDRESS_FIELDS } from './types';

describe('seedAddressFieldsFromComposed', () => {
  it('puts legacy free text into logradouro when cep is null', () => {
    const legacy = 'Rua antiga 123, fundos';
    expect(seedAddressFieldsFromComposed(legacy, null)).toMatchObject({
      logradouro: legacy,
      cep: '',
    });
  });

  it('round-trips composed addresses when cep is present', () => {
    const composed = 'Rua das Flores, 123 - Centro, Porto Alegre';
    const fields = seedAddressFieldsFromComposed(composed, '90000000');
    expect(composeAddress(fields)).toBe(composed);
    expect(fields.uf).toBe('');
  });

  it('detects unchanged legacy seed', () => {
    const legacy = 'Texto livre antigo com bairro Porto no meio';
    const fields = seedAddressFieldsFromComposed(legacy, null);
    expect(
      isUnchangedLegacyAddressSeed(legacy, null, fields),
    ).toBe(true);
    expect(
      isUnchangedLegacyAddressSeed(legacy, null, { ...fields, numero: '10' }),
    ).toBe(false);
  });

  it('legacy logradouro blob stays true while CEP is typed before ViaCEP', () => {
    const legacy = 'Rua Antiga Livre, 50 - Centro, Porto Alegre';
    const fields = seedAddressFieldsFromComposed(legacy, null);
    const withCep = { ...fields, cep: formatCepMask('01310100') };
    expect(isLegacyLogradouroBlob(legacy, null, fields)).toBe(true);
    expect(isLegacyLogradouroBlob(legacy, null, withCep)).toBe(true);
    expect(isUnchangedLegacyAddressSeed(legacy, null, withCep)).toBe(false);
  });

  it('parses legacy stored rows with uf suffix for editing', () => {
    const legacy =
      'Rua das Flores, 123 - Centro, Porto Alegre - RS, 90000-000';
    const fields = seedAddressFieldsFromComposed(legacy, '90000000');
    expect(fields.logradouro).toBe('Rua das Flores');
    expect(fields.numero).toBe('123');
    expect(fields.bairro).toBe('Centro');
    expect(fields.cidade).toBe('Porto Alegre');
    expect(composeAddress(fields)).toBe('Rua das Flores, 123 - Centro, Porto Alegre');
  });
});