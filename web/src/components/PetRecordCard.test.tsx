// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PetRecordCard from './PetRecordCard';
import type { PetRecord } from '../types';

const record: PetRecord = {
  id: 'record-1',
  tutor: 'Ana',
  address: 'Rua das Flores, 10',
  pets: ['Rex'],
  pickupDate: '2026-12-03',
  pickupTime: '14:30',
  observations: null,
  paid: true,
  paymentStatus: 'pago',
  outstandingAmount: null,
  createdAt: '2026-12-03T12:00:00.000Z',
  pickupStatus: 'coletado',
  returnStatus: 'entregue',
  completed: true,
  estimatedDistanceKm: 12.3,
  estimatedDurationMin: 25,
  estimatedRoundTripDistanceKm: 24.6,
  estimatedRoundTripDurationMin: 50,
  estimatedOriginAddress: 'Loja PetRoute',
  estimatedProvider: 'osrm-nominatim',
};

afterEach(cleanup);

describe('PetRecordCard active trip emphasis', () => {
  it('shows persistent text and visual emphasis while in transit', () => {
    const activeRecord = { ...record, pickupStatus: 'a_caminho' as const, returnStatus: 'pendente' as const, completed: false };
    const { container, rerender } = render(
      <PetRecordCard record={activeRecord} onStatusChange={vi.fn(async () => undefined)} />,
    );

    expect(screen.getByText('Em rota')).not.toBeNull();
    expect(container.querySelector('.record-card-active-trip')).not.toBeNull();

    rerender(
      <PetRecordCard
        record={{ ...activeRecord, pickupStatus: 'coletado', returnStatus: 'pendente', completed: false }}
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText('Em rota')).toBeNull();
    expect(container.querySelector('.record-card-active-trip')).toBeNull();
  });
});

describe('PetRecordCard operational status', () => {
  it('renders em_servico text', () => {
    render(<PetRecordCard record={{ ...record, pickupStatus: 'coletado', returnStatus: 'pendente', completed: false, serviceStatus: 'em_servico' }} editable onStatusChange={vi.fn(async () => undefined)} />);
    expect(screen.getByText('Status: Em serviço')).toBeTruthy();
  });

  it('renders concluded text', () => {
    render(<PetRecordCard record={record} readOnly onStatusChange={vi.fn(async () => undefined)} />);
    expect(screen.getByText('Status: Concluído')).toBeTruthy();
  });
});

describe('PetRecordCard estimates', () => {
  it('keeps estimate fields out of Reception and Driver card UI', () => {
    render(
      <PetRecordCard
        record={record}
        readOnly
        onStatusChange={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.queryByText('Loja PetRoute')).toBeNull();
    expect(screen.queryByText('12.3 km')).toBeNull();
    expect(screen.queryByText('25 min')).toBeNull();
    expect(screen.queryByText('24.6 km')).toBeNull();
    expect(screen.queryByText('50 min')).toBeNull();
    expect(screen.queryByText(/OSRM\/Google Maps|osrm-nominatim|Provedor|Estimativa/)).toBeNull();
  });
});
