import { describe, expect, it } from 'vitest';
import { getReceptionOperationalStatus, getReceptionStatusItems, getStatusMessages } from './status';
import type { AppState, PetRecord } from './types';

function record(overrides: Partial<PetRecord>): PetRecord {
  return {
    id: '1',
    tutor: 'Ana',
    address: 'Rua A',
    cep: null,
    pets: ['Rex'],
    pickupDate: '2026-12-03',
    pickupTime: '14:30',
    paid: true,
    paymentStatus: 'pago',
    outstandingAmount: null,
    createdAt: '2026-12-03T12:00:00.000Z',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    ...overrides,
  };
}

function state(items: PetRecord[], returningToStore = false): AppState {
  return { items, returningToStore };
}

describe('getReceptionOperationalStatus', () => {
  it('shows em_servico for collected pending return', () =>
    expect(
      getReceptionOperationalStatus(
        record({ pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: 'em_servico' }),
      ),
    ).toBe('Em serviço'));

  it('clears em_servico outside its combination', () => {
    expect(getReceptionOperationalStatus(record({ pickupStatus: 'pendente', serviceStatus: 'em_servico' }))).toBe('Pendente');
    expect(
      getReceptionOperationalStatus(
        record({ pickupStatus: 'coletado', returnStatus: 'a_caminho', serviceStatus: 'em_servico' }),
      ),
    ).toBe('Devolução: a caminho');
    expect(
      getReceptionOperationalStatus(
        record({ pickupStatus: 'coletado', returnStatus: 'entregue', serviceStatus: 'em_servico' }),
      ),
    ).toBe('Concluído');
  });
});

describe('getReceptionStatusItems', () => {
  it('returns transit items for active pickup/return trips and returning to store', () => {
    const items = getReceptionStatusItems(
      state(
        [
          record({ id: 'r1', pets: ['Rex'], pickupStatus: 'a_caminho', returnStatus: 'pendente' }),
          record({ id: 'r2', pets: ['Mimi'], pickupStatus: 'coletado', returnStatus: 'a_caminho' }),
        ],
        true,
      ),
    );

    expect(items).toEqual([
      { message: 'motorista a caminho de Rex', tone: 'transit' },
      { message: 'motorista a caminho de Mimi', tone: 'transit' },
      { message: 'motorista retornando a loja', tone: 'transit' },
    ]);
  });

  it('returns a neutral empty-state message when there is no active status', () => {
    expect(getReceptionStatusItems(state([record({ pickupStatus: 'pendente', returnStatus: 'pendente' })]))).toEqual([
      { message: 'Nenhum status ativo no momento.', tone: 'neutral' },
    ]);
  });

  it('keeps getStatusMessages compatible by mapping item messages', () => {
    expect(
      getStatusMessages(state([record({ id: 'r1', pets: ['Rex', 'Mimi'], pickupStatus: 'a_caminho' })], false)),
    ).toEqual(['motorista a caminho de Rex e Mimi']);
  });
});
