// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PetRegistrationForm from './PetRegistrationForm';
import type { PetRecord } from '../types';

vi.mock('../hooks/AppStateProvider', () => ({
  useAppStateContext: () => ({ state: { items: [], returningToStore: false } }),
}));

const createRecordMock = vi.fn();
const suggestDeliveryFeeMock = vi.hoisted(() => vi.fn());
vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    createRecord: (...args: unknown[]) => createRecordMock(...args),
    suggestDeliveryFee: (...args: unknown[]) => suggestDeliveryFeeMock(...args),
  };
});

function viaCepResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function fillMinimalForm(
  user: ReturnType<typeof userEvent.setup>,
  address: {
    cep?: string;
    logradouro: string;
    numero?: string;
    bairro?: string;
    cidade?: string;
    uf?: string;
  },
  root: HTMLElement,
): Promise<void> {
  const ui = within(root);
  await user.type(ui.getByLabelText('Nome do tutor'), 'Maria');
  if (address.cep) {
    await user.clear(ui.getByLabelText('CEP'));
    await user.type(ui.getByLabelText('CEP'), address.cep);
  }
  await user.clear(ui.getByLabelText('Logradouro'));
  await user.type(ui.getByLabelText('Logradouro'), address.logradouro);
  if (address.numero) {
    await user.type(ui.getByLabelText('Número'), address.numero);
  }
  if (address.bairro) {
    await user.clear(ui.getByLabelText('Bairro'));
    await user.type(ui.getByLabelText('Bairro'), address.bairro);
  }
  if (address.cidade) {
    await user.clear(ui.getByLabelText('Cidade'));
    await user.type(ui.getByLabelText('Cidade'), address.cidade);
  }
  if (address.uf) {
    await user.clear(ui.getByLabelText('UF'));
    await user.type(ui.getByLabelText('UF'), address.uf);
  }
  await user.type(ui.getByLabelText(/Pet 1/), 'Rex');
  await user.type(ui.getByLabelText('Data da coleta'), '2026-12-03');
  await user.type(ui.getByLabelText('Horário da coleta'), '14:30');
}

describe('PetRegistrationForm CEP address', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    createRecordMock.mockReset();
    suggestDeliveryFeeMock.mockReset();
    suggestDeliveryFeeMock.mockResolvedValue({
      address: '',
      estimatedDistanceKm: null,
      estimatedRoundTripDistanceKm: null,
      hasDeliveryFeeTiers: false,
      feeAmount: null,
      status: 'no_tiers' as const,
      outOfConfiguredRange: false,
      lowestMinKm: null,
      highestMaxKm: null,
      createOmitsFeeUsesSuggestion: true as const,
    });
    createRecordMock.mockResolvedValue({
      id: 'r1',
      tutor: 'Maria',
      address: 'Rua A, 10 - Centro, Porto Alegre',
      cep: '90000000',
      pets: ['Rex'],
      pickupDate: '2026-12-03',
      pickupTime: '14:30',
      paid: true,
      paymentStatus: 'pago',
      pickupStatus: 'pendente',
      returnStatus: 'pendente',
      createdAt: new Date().toISOString(),
    } satisfies PetRecord);
  });

  it('fills fields on valid CEP lookup', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('viacep')) {
        return viaCepResponse({
          logradouro: 'Rua das Flores',
          bairro: 'Centro',
          localidade: 'Porto Alegre',
          uf: 'RS',
        });
      }
      return viaCepResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<PetRegistrationForm idPrefix="cep-valid" onCreated={vi.fn()} />);
    await user.type(container.querySelector('#cep-valid-cep') as HTMLInputElement, '90000000');

    await waitFor(() => {
      expect((container.querySelector('#cep-valid-logradouro') as HTMLInputElement).value).toBe('Rua das Flores');
    });
    expect((screen.getByLabelText('Bairro') as HTMLInputElement).value).toBe('Centro');
    expect(screen.queryByRole('status', { name: /não encontrado/i })).toBeNull();
  });

  it('shows not found hint without wiping typed logradouro', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.includes('viacep') ? viaCepResponse({ erro: true }) : viaCepResponse({}))),
    );

    const { container } = render(<PetRegistrationForm idPrefix="cep-miss" onCreated={vi.fn()} />);
    await user.type(container.querySelector('#cep-miss-logradouro') as HTMLInputElement, 'Minha rua');
    await user.type(container.querySelector('#cep-miss-cep') as HTMLInputElement, '90000000');

    await screen.findByText('CEP não encontrado. Preencha o endereço manualmente.');
    expect((container.querySelector('#cep-miss-logradouro') as HTMLInputElement).value).toBe('Minha rua');
  });

  it('persists cep on create payload without cep in address string', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua A',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const { container } = render(<PetRegistrationForm idPrefix="cep-save" onCreated={vi.fn()} />);
    const scope = within(container);
    await fillMinimalForm(
      user,
      {
        cep: '90000000',
        logradouro: 'Rua A',
        numero: '10',
        bairro: 'Centro',
        cidade: 'Porto Alegre',
        uf: 'RS',
      },
      container,
    );
    await user.click(scope.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalled());
    const payload = createRecordMock.mock.calls[0][0];
    expect(payload.cep).toBe('90000000');
    expect(payload.address).toBe('Rua A, 10 - Centro, Porto Alegre');
    expect(payload.address).not.toContain('90000-000');
  });

  it('sends cep null when lookup was not_found', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.includes('viacep') ? viaCepResponse({ erro: true }) : viaCepResponse({}))),
    );

    const { container } = render(<PetRegistrationForm idPrefix="cep-null" onCreated={vi.fn()} />);
    const scope = within(container);
    await fillMinimalForm(
      user,
      {
        cep: '90000000',
        logradouro: 'Rua manual',
        numero: '1',
        bairro: 'Centro',
        cidade: 'Porto Alegre',
      },
      container,
    );
    await screen.findByText('CEP não encontrado. Preencha o endereço manualmente.');
    await user.click(scope.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalled());
    const payload = createRecordMock.mock.calls[0][0];
    expect(payload.cep).toBeNull();
    expect(payload.address).not.toMatch(/\d{5}-?\d{3}/);
  });

  it('may still persist typed cep after timeout lookup', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.signal) {
          return new Promise(() => {
            init.signal?.addEventListener('abort', () => undefined);
          });
        }
        return viaCepResponse({});
      }),
    );

    const { container } = render(<PetRegistrationForm idPrefix="cep-timeout" onCreated={vi.fn()} />);
    const scope = within(container);
    await fillMinimalForm(
      user,
      {
        cep: '90000000',
        logradouro: 'Rua manual',
        numero: '1',
        bairro: 'Centro',
        cidade: 'Porto Alegre',
      },
      container,
    );
    await user.click(scope.getByRole('button', { name: 'Salvar cadastro' }));

    await waitFor(() => expect(createRecordMock).toHaveBeenCalled());
    const payload = createRecordMock.mock.calls[0][0];
    expect(payload.cep).toBe('90000000');
  });

  it('ignores stale ViaCEP responses when CEP changes quickly', async () => {
    const user = userEvent.setup();
    let firstResolve: (() => void) | undefined;
    const fetchMock = vi.fn((url: string) => {
      if (!url.includes('viacep')) return Promise.resolve(viaCepResponse({}));
      if (url.includes('90000000/')) {
        return new Promise<Response>((resolve) => {
          firstResolve = () =>
            resolve(
              viaCepResponse({
                logradouro: 'Rua Velha',
                bairro: 'X',
                localidade: 'Y',
                uf: 'RS',
              }),
            );
        });
      }
      return Promise.resolve(
        viaCepResponse({
          logradouro: 'Rua Nova',
          bairro: 'Centro',
          localidade: 'Porto Alegre',
          uf: 'RS',
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<PetRegistrationForm idPrefix="cep-stale" onCreated={vi.fn()} />);
    const cepInput = container.querySelector('#cep-stale-cep') as HTMLInputElement;
    fireEvent.change(cepInput, { target: { value: '90000-000' } });
    fireEvent.change(cepInput, { target: { value: '91220-000' } });

    await waitFor(() =>
      expect((container.querySelector('#cep-stale-logradouro') as HTMLInputElement).value).toBe('Rua Nova'),
    );

    firstResolve?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((container.querySelector('#cep-stale-logradouro') as HTMLInputElement).value).toBe('Rua Nova');
  });

  it('shows observations field hint', () => {
    render(<PetRegistrationForm idPrefix="obs-hint" onCreated={vi.fn()} />);
    expect(
      screen.getByText('Bloco, apto, ponto de referência e outras orientações para o motorista.'),
    ).toBeTruthy();
  });

  it('appends apto from legacy free text into observations after ViaCEP', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const { container } = render(<PetRegistrationForm idPrefix="legacy-obs" onCreated={vi.fn()} />);
    const ui = within(container);
    const legacyBlob = 'Rua X, 50, apto 302 - Centro, Porto Alegre';
    await user.type(ui.getByLabelText('Logradouro'), legacyBlob);
    await user.type(ui.getByLabelText('CEP'), '90000000');

    await waitFor(() =>
      expect((ui.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Via'),
    );
    expect((ui.getByLabelText('Observações') as HTMLTextAreaElement).value).toBe('apto 302');
    expect((ui.getByLabelText('Número') as HTMLInputElement).value).toBe('50');
  });

  it('appends apto from comma-only legacy blob after ViaCEP', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const { container } = render(<PetRegistrationForm idPrefix="legacy-comma" onCreated={vi.fn()} />);
    const ui = within(container);
    const legacyBlob = 'Rua X, 50 apto 302, Centro, Porto Alegre';
    await user.type(ui.getByLabelText('Logradouro'), legacyBlob);
    await user.type(ui.getByLabelText('CEP'), '90000000');

    await waitFor(() =>
      expect((ui.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Via'),
    );
    expect((ui.getByLabelText('Observações') as HTMLTextAreaElement).value).toBe('apto 302');
    expect((ui.getByLabelText('Número') as HTMLInputElement).value).toBe('50');
  });

  it('shows Configurações warning when shop has no address for tele suggestion', async () => {
    const user = userEvent.setup();
    suggestDeliveryFeeMock.mockResolvedValue({
      address: 'Rua Longe, 99 - Centro, Porto Alegre',
      estimatedDistanceKm: null,
      estimatedRoundTripDistanceKm: null,
      hasDeliveryFeeTiers: true,
      feeAmount: null,
      status: 'missing_shop_address' as const,
      outOfConfiguredRange: false,
      lowestMinKm: 0,
      highestMaxKm: 10,
      createOmitsFeeUsesSuggestion: true as const,
    });

    const { container } = render(<PetRegistrationForm idPrefix="shop-addr" onCreated={vi.fn()} />);
    const ui = within(container);
    await fillMinimalForm(
      user,
      {
        logradouro: 'Rua Longe',
        numero: '99',
        bairro: 'Centro',
        cidade: 'Porto Alegre',
      },
      container,
    );

    expect(
      await ui.findByText(
        /Cadastre o endereço da loja em Configurações para estimar a distância e sugerir o valor da tele\./,
      ),
    ).toBeTruthy();
    expect(ui.queryByText(/localizar este endereço/i)).toBeNull();
    expect((ui.getByLabelText('Valor da tele') as HTMLInputElement).value).toBe('');
  });

  it('shows tutor address hint when distance cannot be estimated', async () => {
    const user = userEvent.setup();
    suggestDeliveryFeeMock.mockResolvedValue({
      address: 'Rua X, 1 - Centro, Porto Alegre',
      estimatedDistanceKm: null,
      estimatedRoundTripDistanceKm: null,
      hasDeliveryFeeTiers: true,
      feeAmount: null,
      status: 'invalid_distance' as const,
      outOfConfiguredRange: false,
      lowestMinKm: 0,
      highestMaxKm: 10,
      createOmitsFeeUsesSuggestion: true as const,
    });

    const { container } = render(<PetRegistrationForm idPrefix="tutor-geo" onCreated={vi.fn()} />);
    const ui = within(container);
    await fillMinimalForm(
      user,
      {
        logradouro: 'Rua X',
        numero: '1',
        bairro: 'Centro',
        cidade: 'Porto Alegre',
      },
      container,
    );

    expect(
      await ui.findByText(
        /Não foi possível localizar este endereço para estimar a distância\. Informe o valor da tele manualmente\./,
      ),
    ).toBeTruthy();
    expect(ui.queryByText(/endereço da loja em Configurações/i)).toBeNull();
  });

  it.each([
    'Rua X, 50 - apto 302',
    'Rua X, 50 - apto 302 - Centro',
    'Rua X 50, apto 302, Centro',
    'Rua X n 50 apto 302',
  ] as const)('appends apto leftovers from legacy dash/comma blob %#', async (legacyBlob) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const id = `legacy-left-${legacyBlob.length}`;
    const { container } = render(<PetRegistrationForm idPrefix={id} onCreated={vi.fn()} />);
    const ui = within(container);
    await user.type(ui.getByLabelText('Logradouro'), legacyBlob);
    await user.type(ui.getByLabelText('CEP'), '90000000');

    await waitFor(() =>
      expect((ui.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Via'),
    );
    expect((ui.getByLabelText('Número') as HTMLInputElement).value).toBe('50');
    expect((ui.getByLabelText('Observações') as HTMLTextAreaElement).value).toBe('apto 302');
  });

  it('keeps número from inline legacy street segment after ViaCEP', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('viacep')) {
          return viaCepResponse({
            logradouro: 'Rua Via',
            bairro: 'Centro',
            localidade: 'Porto Alegre',
            uf: 'RS',
          });
        }
        return viaCepResponse({});
      }),
    );

    const { container } = render(<PetRegistrationForm idPrefix="legacy-inline-num" onCreated={vi.fn()} />);
    const ui = within(container);
    await user.type(ui.getByLabelText('Logradouro'), 'Rua X 50, Centro, Porto Alegre');
    await user.type(ui.getByLabelText('CEP'), '90000000');

    await waitFor(() =>
      expect((ui.getByLabelText('Logradouro') as HTMLInputElement).value).toBe('Rua Via'),
    );
    expect((ui.getByLabelText('Número') as HTMLInputElement).value).toBe('50');
    expect((ui.getByLabelText('Observações') as HTMLTextAreaElement).value).toBe('');
  });
});