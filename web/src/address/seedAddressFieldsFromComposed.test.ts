import { describe, expect, it } from 'vitest';
import { composeAddress } from './composeAddress';
import { seedAddressFieldsFromComposed } from './seedAddressFieldsFromComposed';

describe('seedAddressFieldsFromComposed', () => {
  it('puts legacy free text into logradouro when cep is null', () => {
    const legacy = 'Rua antiga 123, fundos';
    expect(seedAddressFieldsFromComposed(legacy, null)).toMatchObject({
      logradouro: legacy,
      cep: '',
    });
  });

  it('round-trips composed addresses when cep is present', () => {
    const composed =
      'Rua das Flores, 123, apto 45 - Centro, Porto Alegre - RS, 90000-000';
    const fields = seedAddressFieldsFromComposed(composed, '90000000');
    expect(composeAddress(fields)).toBe(composed);
  });
});