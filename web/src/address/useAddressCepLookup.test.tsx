// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_AUTOFILL_FLAGS } from './autofillProvenance';
import { EMPTY_ADDRESS_FIELDS } from './types';
import { useAddressCepLookup } from './useAddressCepLookup';

function viaCepResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('useAddressCepLookup', () => {
  it('replaces autofilled fields when CEP changes and keeps edited número', async () => {
    let fields = { ...EMPTY_ADDRESS_FIELDS, cep: '90000-000', numero: '77' };
    let autofilled = { ...EMPTY_AUTOFILL_FLAGS };
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('90000000/')) {
        return viaCepResponse({
          logradouro: 'Rua A',
          bairro: 'Centro A',
          localidade: 'Cidade A',
          uf: 'RS',
        });
      }
      return viaCepResponse({
        logradouro: 'Rua B',
        bairro: 'Centro B',
        localidade: 'Cidade B',
        uf: 'RS',
      });
    });

    const onFieldsChange = vi.fn((next: typeof fields) => {
      fields = next;
    });
    const onAutofilledChange = vi.fn((next: typeof autofilled) => {
      autofilled = next;
    });

    const { rerender } = renderHook(
      (props) => useAddressCepLookup(props),
      {
        initialProps: {
          fields,
          onFieldsChange,
          autofilled,
          onAutofilledChange,
          fetchImpl: fetchImpl as typeof fetch,
        },
      },
    );

    await waitFor(() => expect(onFieldsChange).toHaveBeenCalled());
    expect(fields.logradouro).toBe('Rua A');
    expect(fields.numero).toBe('77');

    await act(async () => {
      rerender({
        fields: { ...fields, cep: '91220-000' },
        onFieldsChange,
        autofilled,
        onAutofilledChange,
        fetchImpl: fetchImpl as typeof fetch,
      });
    });

    await waitFor(() => expect(fields.logradouro).toBe('Rua B'));
    expect(fields.bairro).toBe('Centro B');
    expect(fields.numero).toBe('77');
  });

  it('clears autofilled street on not_found and keeps user logradouro', async () => {
    let fields = {
      ...EMPTY_ADDRESS_FIELDS,
      cep: '90000-000',
      logradouro: 'Minha rua',
    };
    let autofilled = {
      logradouro: false,
      bairro: true,
      cidade: true,
      uf: true,
    };

    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('91220000/')) {
        return viaCepResponse({ erro: true });
      }
      return viaCepResponse({
        logradouro: 'Rua Autofill',
        bairro: 'Bairro X',
        localidade: 'Cidade X',
        uf: 'RS',
      });
    });

    const onFieldsChange = vi.fn((next: typeof fields) => {
      fields = next;
    });
    const onAutofilledChange = vi.fn((next: typeof autofilled) => {
      autofilled = next;
    });

    const { rerender, result } = renderHook(
      (props) => useAddressCepLookup(props),
      {
        initialProps: {
          fields,
          onFieldsChange,
          autofilled,
          onAutofilledChange,
          fetchImpl: fetchImpl as typeof fetch,
        },
      },
    );

    await waitFor(() => expect(fields.bairro).toBe('Bairro X'));

    await act(async () => {
      rerender({
        fields: { ...fields, cep: '91220-000' },
        onFieldsChange,
        autofilled,
        onAutofilledChange,
        fetchImpl: fetchImpl as typeof fetch,
      });
    });

    await waitFor(() => expect(fields.bairro).toBe(''));
    expect(fields.logradouro).toBe('Minha rua');
    expect(result.current.getPersistedCep()).toBeNull();
  });

  it('restructures legacy logradouro blob after successful ViaCEP when CEP was typed', async () => {
    const legacyBlob = 'Rua Antiga Livre, 50 - Centro, Porto Alegre';
    let fields = { ...EMPTY_ADDRESS_FIELDS, logradouro: legacyBlob, cep: '01310-100' };
    let autofilled = { ...EMPTY_AUTOFILL_FLAGS };

    const fetchImpl = vi.fn(async () =>
      viaCepResponse({
        logradouro: 'Avenida Paulista',
        bairro: 'Bela Vista',
        localidade: 'São Paulo',
        uf: 'SP',
      }),
    );

    const onFieldsChange = vi.fn((next: typeof fields) => {
      fields = next;
    });
    const onAutofilledChange = vi.fn((next: typeof autofilled) => {
      autofilled = next;
    });

    renderHook(() =>
      useAddressCepLookup({
        fields,
        onFieldsChange,
        autofilled,
        onAutofilledChange,
        legacyLogradouroBlob: true,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    );

    await waitFor(() => expect(fields.logradouro).toBe('Avenida Paulista'));
    expect(fields.bairro).toBe('Bela Vista');
    expect(fields.cidade).toBe('São Paulo');
    expect(fields.logradouro).not.toContain('Porto Alegre');
    expect(fields.numero.startsWith('50')).toBe(true);
  });

  it('treats city-only ViaCEP as city_wide and keeps persisted cep outcome', async () => {
    let fields = {
      ...EMPTY_ADDRESS_FIELDS,
      cep: '90000-000',
      logradouro: 'Rua salva',
      bairro: 'Bairro salvo',
    };
    let autofilled = {
      logradouro: true,
      bairro: true,
      cidade: false,
      uf: false,
    };

    const fetchImpl = vi.fn(async () =>
      viaCepResponse({
        logradouro: '',
        bairro: '',
        localidade: 'Porto Alegre',
        uf: 'RS',
      }),
    );

    const onFieldsChange = vi.fn((next: typeof fields) => {
      fields = next;
    });
    const onAutofilledChange = vi.fn((next: typeof autofilled) => {
      autofilled = next;
    });

    const { result } = renderHook(() =>
      useAddressCepLookup({
        fields,
        onFieldsChange,
        autofilled,
        onAutofilledChange,
        fetchImpl: fetchImpl as typeof fetch,
      }),
    );

    await waitFor(() => expect(fields.cidade).toBe('Porto Alegre'));
    expect(fields.logradouro).toBe('');
    expect(fields.bairro).toBe('');
    expect(result.current.statusHint).toContain('geral da cidade');
    expect(result.current.getPersistedCep()).toBe('90000000');
  });
});