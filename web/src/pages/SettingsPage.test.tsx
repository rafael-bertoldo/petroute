// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShopSettings } from '../types';

vi.mock('../api', () => {
  class ApiError extends Error {
    readonly code: string;
    readonly fields: Record<string, string>;

    constructor(code: string, message: string, fields: Record<string, string> = {}) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
      this.fields = fields;
    }
  }

  return {
    ApiError,
    getShopSettings: vi.fn(),
    updateShopAddress: vi.fn(),
    createDeliveryFeeTier: vi.fn(),
    updateDeliveryFeeTier: vi.fn(),
    deleteDeliveryFeeTier: vi.fn(),
  };
});

vi.mock('../hooks/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'recepcao@petshop.exemplo', role: 'reception' },
    logout: vi.fn(),
  }),
}));

import {
  ApiError,
  createDeliveryFeeTier,
  deleteDeliveryFeeTier,
  getShopSettings,
  updateDeliveryFeeTier,
  updateShopAddress,
} from '../api';
import SettingsPage from './SettingsPage';

const baseSettings: ShopSettings = {
  shop: {
    id: 'shop-a',
    name: 'Pet Store é o bicho',
    address: 'Av. Original, 1',
    latitude: -30.03,
    longitude: -51.23,
    geocodedAt: '2026-12-24T10:00:00.000Z',
  },
  deliveryFeeTiers: [
    {
      id: 'tier-1',
      minKm: 1,
      maxKm: 10,
      feeAmount: 15,
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
    },
  ],
  deliveryFeeBoundaryRule: 'half_open_min_inclusive_max_exclusive',
  deliveryFeeResolutionPolicy: {
    belowLowestMinKm: 'use_lowest_tier_fee',
    insideBracket: 'half_open_except_highest_max_inclusive',
    aboveHighestMaxKm: 'out_of_configured_range_manual_fee',
  },
};

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.mocked(getShopSettings).mockResolvedValue(structuredClone(baseSettings));
    vi.mocked(updateShopAddress).mockReset();
    vi.mocked(createDeliveryFeeTier).mockReset();
    vi.mocked(updateDeliveryFeeTier).mockReset();
    vi.mocked(deleteDeliveryFeeTier).mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('loads store address and fee tiers for the authenticated store', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeTruthy();
    expect(screen.getByText(/Pet Store é o bicho/)).toBeTruthy();
    expect(screen.getByText('recepcao@petshop.exemplo')).toBeTruthy();
    expect(screen.getByLabelText('Endereço')).toHaveProperty('value', 'Av. Original, 1');
    expect(screen.getByText(/Coordenadas:/i)).toBeTruthy();

    const disclosure = screen.getByText('Como as faixas de tele são aplicadas');
    await user.click(disclosure);

    expect(screen.getAllByText(/1–10 km/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/faixa mínima/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fora do escopo/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/inclusive no teto/i)).toBeTruthy();
    expect(screen.getByText(/Acima de/i)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Como a taxa será aplicada' })).toBeTruthy();
    expect(getShopSettings).toHaveBeenCalledTimes(1);
  });

  it('saves an updated store address', async () => {
    const user = userEvent.setup();
    vi.mocked(updateShopAddress).mockResolvedValue({
      ...baseSettings,
      shop: {
        ...baseSettings.shop,
        address: 'Av. Nova, 100',
        latitude: -30.05,
        longitude: -51.25,
      },
    });

    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');

    const addressInput = screen.getByLabelText('Endereço');
    await user.clear(addressInput);
    await user.type(addressInput, 'Av. Nova, 100');
    await user.click(screen.getByRole('button', { name: 'Salvar endereço' }));

    await waitFor(() => {
      expect(updateShopAddress).toHaveBeenCalledWith('Av. Nova, 100');
    });
    expect(await screen.findByText('Endereço da loja atualizado.')).toBeTruthy();
  });

  it('shows validation error when address is empty', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');

    await user.clear(screen.getByLabelText('Endereço'));
    await user.click(screen.getByRole('button', { name: 'Salvar endereço' }));

    expect(await screen.findByText('Informe o endereço da loja.')).toBeTruthy();
    expect(updateShopAddress).not.toHaveBeenCalled();
  });

  it('adds a delivery fee tier', async () => {
    const user = userEvent.setup();
    vi.mocked(createDeliveryFeeTier).mockResolvedValue({
      id: 'tier-2',
      minKm: 10,
      maxKm: 15,
      feeAmount: 20,
      createdAt: '2026-12-24T11:00:00.000Z',
      updatedAt: '2026-12-24T11:00:00.000Z',
    });

    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');

    await user.type(screen.getByLabelText('De (km)', { selector: '#new-tier-min' }), '10');
    await user.type(screen.getByLabelText('Até (km)', { selector: '#new-tier-max' }), '15');
    await user.type(screen.getByLabelText('Taxa (R$)', { selector: '#new-tier-fee' }), '20');
    await user.click(screen.getByRole('button', { name: 'Adicionar faixa' }));

    await waitFor(() => {
      expect(createDeliveryFeeTier).toHaveBeenCalledWith({ minKm: 10, maxKm: 15, feeAmount: 20 });
    });
    expect(await screen.findByText('Faixa de taxa adicionada.')).toBeTruthy();
    expect(screen.getAllByText(/10–15 km/).length).toBeGreaterThan(0);
  });

  it('shows overlap validation from the API', async () => {
    const user = userEvent.setup();
    vi.mocked(createDeliveryFeeTier).mockRejectedValue(
      new ApiError('VALIDATION_ERROR', 'Não foi possível cadastrar a faixa de taxa.', {
        tiers: 'A faixa se sobrepõe a outra faixa existente (1–10 km).',
      }),
    );

    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');

    await user.type(screen.getByLabelText('De (km)', { selector: '#new-tier-min' }), '5');
    await user.type(screen.getByLabelText('Até (km)', { selector: '#new-tier-max' }), '12');
    await user.type(screen.getByLabelText('Taxa (R$)', { selector: '#new-tier-fee' }), '18');
    await user.click(screen.getByRole('button', { name: 'Adicionar faixa' }));

    expect(await screen.findByText(/sobrepõe/i)).toBeTruthy();
  });

  it('edits and removes an existing tier', async () => {
    const user = userEvent.setup();
    vi.mocked(updateDeliveryFeeTier).mockResolvedValue({
      ...baseSettings.deliveryFeeTiers[0],
      feeAmount: 18,
      updatedAt: '2026-12-24T12:00:00.000Z',
    });
    vi.mocked(deleteDeliveryFeeTier).mockResolvedValue(undefined);

    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');

    const feeInput = screen.getByLabelText('Taxa (R$)', { selector: '#tier-fee-tier-1' });
    await user.clear(feeInput);
    await user.type(feeInput, '18');
    await user.click(screen.getByRole('button', { name: 'Salvar faixa' }));

    await waitFor(() => {
      expect(updateDeliveryFeeTier).toHaveBeenCalledWith('tier-1', {
        minKm: 1,
        maxKm: 10,
        feeAmount: 18,
      });
    });

    await user.click(screen.getByRole('button', { name: 'Remover' }));
    await waitFor(() => {
      expect(deleteDeliveryFeeTier).toHaveBeenCalledWith('tier-1');
    });
    expect(await screen.findByText('Faixa de taxa removida.')).toBeTruthy();
  });

  it('shows load error and retry', async () => {
    const user = userEvent.setup();
    vi.mocked(getShopSettings)
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 'Não foi possível carregar as configurações.'))
      .mockResolvedValueOnce(structuredClone(baseSettings));

    render(<SettingsPage />);
    expect(await screen.findByText(/Não foi possível carregar as configurações/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByLabelText('Endereço')).toBeTruthy();
  });

  it('does not expose another store id in the UI forms', async () => {
    render(<SettingsPage />);
    await screen.findByLabelText('Endereço');
    expect(screen.queryByDisplayValue('shop-b')).toBeNull();
    expect(within(document.body).queryByText('shop-b')).toBeNull();
  });
});
