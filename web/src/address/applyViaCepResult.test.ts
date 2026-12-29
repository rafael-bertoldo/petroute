import { describe, expect, it } from 'vitest';
import { applyViaCepWithProvenance, EMPTY_AUTOFILL_FLAGS } from './autofillProvenance';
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

describe('applyViaCepWithProvenance', () => {
  const viaA = {
    logradouro: 'Rua A',
    bairro: 'Bairro A',
    localidade: 'Cidade A',
    uf: 'RS',
  };
  const viaB = {
    logradouro: 'Rua B',
    bairro: 'Bairro B',
    localidade: 'Cidade B',
    uf: 'RS',
  };

  it('replaces autofilled street on a new CEP while keeping user-edited número', () => {
    let autofilled = { ...EMPTY_AUTOFILL_FLAGS };
    let fields = { ...EMPTY_ADDRESS_FIELDS, numero: '99' };
    ({ fields, autofilled } = applyViaCepWithProvenance(fields, autofilled, viaA));
    expect(fields.logradouro).toBe('Rua A');
    expect(fields.numero).toBe('99');
    expect(autofilled.logradouro).toBe(true);

    ({ fields, autofilled } = applyViaCepWithProvenance(fields, autofilled, viaB));
    expect(fields.logradouro).toBe('Rua B');
    expect(fields.bairro).toBe('Bairro B');
    expect(fields.numero).toBe('99');
  });

  it('restructures legacy blob without duplicating cidade already only in logradouro', () => {
    const legacyBlob =
      'Rua antiga longa, 50, perto do Centro, Porto Alegre';
    const { fields } = applyViaCepWithProvenance(
      { ...EMPTY_ADDRESS_FIELDS, logradouro: legacyBlob },
      EMPTY_AUTOFILL_FLAGS,
      {
        logradouro: 'Rua ViaCEP',
        bairro: 'Centro',
        localidade: 'Porto Alegre',
        uf: 'RS',
      },
      { legacyLogradouroBlob: true },
    );
    expect(fields.logradouro).toBe('Rua ViaCEP');
    expect(fields.bairro).toBe('Centro');
    expect(fields.cidade).toBe('Porto Alegre');
    expect(fields.numero).toBe('50');
  });
});