import { describe, expect, it } from 'vitest';
import { applyViaCepResult } from './applyViaCepResult';
import { EMPTY_ADDRESS_FIELDS } from './types';

describe('applyViaCepResult', () => {
  it('fills empty fields from via cep without applying blanks', () => {
    const next = applyViaCepResult(
      { ...EMPTY_ADDRESS_FIELDS, logradouro: 'Já digitado', numero: '10' },
      { logradouro: 'Rua Nova', bairro: 'Centro', localidade: 'Porto Alegre', uf: 'RS' },
    );
    expect(next.logradouro).toBe('Já digitado');
    expect(next.bairro).toBe('Centro');
    expect(next.numero).toBe('10');
  });

  it('keeps typed values when via cep returns blanks', () => {
    const next = applyViaCepResult(
      { ...EMPTY_ADDRESS_FIELDS, bairro: 'Meu bairro', cidade: 'Minha cidade' },
      { logradouro: '', bairro: '', localidade: '', uf: 'RS' },
    );
    expect(next.bairro).toBe('Meu bairro');
    expect(next.cidade).toBe('Minha cidade');
    expect(next.uf).toBe('RS');
  });
});