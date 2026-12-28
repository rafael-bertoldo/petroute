// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardMetrics } from '../types';

vi.mock('../api', () => {
  class ApiError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
      super(message);
      this.name = 'ApiError';
      this.code = code;
    }
  }

  return {
    ApiError,
    getDashboardMetrics: vi.fn(),
  };
});

import { ApiError, getDashboardMetrics } from '../api';
import DashboardPage from './DashboardPage';

function emptyDay(date: string, weekdayLabel: string, isToday = false) {
  return {
    date,
    weekdayLabel,
    isToday,
    petsCount: 0,
    kmDriven: 0,
    deliveryFeesTotal: 0,
    petsMissingDistance: 0,
    petsOutOfFeeRange: 0,
    petsUnresolvedFee: 0,
  };
}

const baseMetrics: DashboardMetrics = {
  timeZone: 'America/Sao_Paulo',
  weekDefinition: 'monday_sunday',
  today: '2026-12-24',
  weekStart: '2026-12-21',
  weekEnd: '2026-12-27',
  hasDeliveryFeeTiers: true,
  kmBasis: 'estimated_round_trip',
  feeDistanceBasis: 'estimated_one_way',
  todayTotals: {
    petsCount: 2,
    kmDriven: 24.6,
    deliveryFeesTotal: 40,
    petsMissingDistance: 0,
    petsOutOfFeeRange: 0,
    petsUnresolvedFee: 0,
  },
  weekTotals: {
    petsCount: 5,
    kmDriven: 60,
    deliveryFeesTotal: 85,
    petsMissingDistance: 1,
    petsOutOfFeeRange: 0,
    petsUnresolvedFee: 1,
  },
  daily: [
    { ...emptyDay('2026-12-21', 'seg'), petsCount: 1, kmDriven: 10, deliveryFeesTotal: 15 },
    emptyDay('2026-12-22', 'ter'),
    emptyDay('2026-12-23', 'qua'),
    {
      ...emptyDay('2026-12-24', 'qui', true),
      petsCount: 2,
      kmDriven: 24.6,
      deliveryFeesTotal: 40,
    },
    emptyDay('2026-12-25', 'sex'),
    { ...emptyDay('2026-12-26', 'sáb'), petsCount: 2, kmDriven: 25.4, deliveryFeesTotal: 30 },
    emptyDay('2026-12-27', 'dom'),
  ],
};

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.mocked(getDashboardMetrics).mockReset();
    vi.mocked(getDashboardMetrics).mockResolvedValue(structuredClone(baseMetrics));
  });

  afterEach(() => {
    cleanup();
  });

  it('renders KPI summary and three weekly bar charts', async () => {
    render(<DashboardPage />);

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pets no dia' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pets na semana' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Km rodados no dia' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Km rodados na semana' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Valor das teles no dia' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Valor das teles na semana' })).toBeTruthy();

    const kpis = screen.getByLabelText('Indicadores do dia e da semana');
    expect(within(kpis).getByRole('heading', { name: 'Pets no dia' }).closest('article')?.textContent).toContain('2');
    expect(within(kpis).getByRole('heading', { name: 'Pets na semana' }).closest('article')?.textContent).toContain('5');
    expect(within(kpis).getByRole('heading', { name: 'Km rodados no dia' }).closest('article')?.textContent).toMatch(/24,6 km/);
    expect(within(kpis).getByRole('heading', { name: 'Valor das teles no dia' }).closest('article')?.textContent).toMatch(/R\$\s*40,00/);

    const charts = screen.getByLabelText('Gráficos diários da semana');
    expect(within(charts).getByText('Pets')).toBeTruthy();
    expect(within(charts).getByText('Km rodados')).toBeTruthy();
    expect(within(charts).getByText('Valor das teles (R$)')).toBeTruthy();
    expect(within(charts).getAllByText('qui').length).toBeGreaterThan(0);
  });

  it('shows coverage note when distances are missing and allows retry on error', async () => {
    const user = userEvent.setup();
    vi.mocked(getDashboardMetrics)
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 'Falha temporária'))
      .mockResolvedValueOnce(structuredClone(baseMetrics));

    render(<DashboardPage />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Falha temporária')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Pets no dia' })).toBeTruthy());
    const weekKm = screen.getByRole('heading', { name: 'Km rodados na semana' }).closest('article');
    expect(weekKm?.textContent).toMatch(/1 sem distância/);
  });

  it('mentions missing fee tiers without inventing tele values', async () => {
    vi.mocked(getDashboardMetrics).mockResolvedValue({
      ...structuredClone(baseMetrics),
      hasDeliveryFeeTiers: false,
      todayTotals: { ...baseMetrics.todayTotals, deliveryFeesTotal: 0, petsUnresolvedFee: 2 },
      weekTotals: { ...baseMetrics.weekTotals, deliveryFeesTotal: 0, petsUnresolvedFee: 5 },
    });

    render(<DashboardPage />);

    expect(
      await screen.findByText(
        /Configure as faixas de tele em Configurações para sugerir o valor ao cadastrar/,
      ),
    ).toBeTruthy();
    expect(screen.getAllByText(/R\$\s*0,00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/2 sem valor de tele no card/)).toBeTruthy();
  });
});
