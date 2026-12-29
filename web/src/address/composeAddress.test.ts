import { describe, expect, it } from 'vitest';
import { composeAddress } from './composeAddress';
import type { AddressFieldValues } from './types';

const full: AddressFieldValues = {
  cep: '90000-000',
  logradouro: 'Rua das Flores',
  numero: '123',
  bairro: 'Centro',
  cidade: 'Porto Alegre',
  uf: 'RS',
};

describe('composeAddress', () => {
  it('follows the contract format without cep, uf, or complement', () => {
    expect(composeAddress(full)).toBe('Rua das Flores, 123 - Centro, Porto Alegre');
  });

  it('omits empty optional parts cleanly', () => {
    expect(
      composeAddress({
        ...full,
        numero: '',
        bairro: '',
        uf: '',
        cep: '',
      }),
    ).toBe('Rua das Flores - Porto Alegre');
  });

  it('does not embed cep digits from the cep field', () => {
    expect(composeAddress({ ...full, logradouro: 'Rua A', numero: '1' })).not.toContain('90000');
  });
});