import { describe, expect, it } from 'vitest';
import { composeAddress } from './composeAddress';
import type { AddressFieldValues } from './types';

const full: AddressFieldValues = {
  cep: '90000-000',
  logradouro: 'Rua das Flores',
  numero: '123',
  complemento: 'apto 45',
  bairro: 'Centro',
  cidade: 'Porto Alegre',
  uf: 'RS',
};

describe('composeAddress', () => {
  it('follows the contract format', () => {
    expect(composeAddress(full)).toBe(
      'Rua das Flores, 123, apto 45 - Centro, Porto Alegre - RS, 90000-000',
    );
  });

  it('omits empty optional parts cleanly', () => {
    expect(
      composeAddress({
        ...full,
        complemento: '',
        cep: '',
      }),
    ).toBe('Rua das Flores, 123 - Centro, Porto Alegre - RS');
  });
});