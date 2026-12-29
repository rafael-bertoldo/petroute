import { describe, expect, it } from 'vitest';
import {
  classifyMapPanelGroup,
  getEmServicoPhaseLabel,
  getMapPanelPhaseLabel,
  groupMapPanelRecords,
  isMapPanelRecord,
} from './mapPanelGroups';
import type { PetRecord } from './types';

const today = '2026-12-29';

function record(overrides: Partial<PetRecord> = {}): PetRecord {
  return {
    id: 'r1',
    tutor: 'Ana',
    address: 'Rua A, 1',
    cep: null,
    pets: ['Rex'],
    pickupDate: today,
    pickupTime: '10:00',
    observations: null,
    paid: true,
    paymentStatus: 'pago',
    outstandingAmount: null,
    createdAt: '2026-12-29T12:00:00.000Z',
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    completed: false,
    latitude: null,
    longitude: null,
    ...overrides,
  };
}

describe('mapPanelGroups classification', () => {
  it('maps every real non-completed status to exactly one group', () => {
    expect(classifyMapPanelGroup(record({ pickupStatus: 'pendente' }))).toBe('coletas');
    expect(classifyMapPanelGroup(record({ pickupStatus: 'a_caminho' }))).toBe('coletas');
    expect(
      classifyMapPanelGroup(
        record({ pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: null }),
      ),
    ).toBe('em_servico');
    expect(
      classifyMapPanelGroup(
        record({
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toBe('em_servico');
    expect(
      classifyMapPanelGroup(
        record({ pickupStatus: 'coletado', returnStatus: 'a_caminho' }),
      ),
    ).toBe('devolucoes');
  });

  it('labels coletado without em_servico as A caminho da loja', () => {
    expect(
      getEmServicoPhaseLabel(
        record({ pickupStatus: 'coletado', returnStatus: 'pendente', serviceStatus: null }),
      ),
    ).toBe('A caminho da loja');
    expect(
      getEmServicoPhaseLabel(
        record({
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toBe('Em serviço');
  });

  it('excludes completed; keeps prior-day em serviço/devolução; today-only for coletas', () => {
    expect(
      isMapPanelRecord(
        record({ pickupStatus: 'coletado', returnStatus: 'entregue', completed: true }),
        today,
      ),
    ).toBe(false);
    expect(
      isMapPanelRecord(
        record({
          pickupDate: '2026-12-28',
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
        today,
      ),
    ).toBe(true);
    expect(
      isMapPanelRecord(
        record({
          pickupDate: '2026-12-28',
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
        }),
        today,
      ),
    ).toBe(true);
    expect(
      isMapPanelRecord(
        record({ pickupDate: '2026-12-28', pickupStatus: 'pendente' }),
        today,
      ),
    ).toBe(false);
    expect(
      isMapPanelRecord(
        record({
          pickupTime: '00:01',
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
        today,
      ),
    ).toBe(true);
  });

  it('keeps uncollected pets in coletas even if returnStatus is a_caminho', () => {
    expect(
      classifyMapPanelGroup(
        record({ pickupStatus: 'pendente', returnStatus: 'a_caminho' }),
      ),
    ).toBe('coletas');
  });

  it('moves coletado + returnReadyAt to devoluções as Pronto para devolução', () => {
    const ready = record({
      pickupStatus: 'coletado',
      returnStatus: 'pendente',
      returnReadyAt: '2026-12-29T15:00:00.000Z',
      serviceStatus: 'em_servico',
    });
    expect(classifyMapPanelGroup(ready)).toBe('devolucoes');
    expect(getMapPanelPhaseLabel(ready, 'devolucoes')).toBe('Pronto para devolução');
    expect(
      getMapPanelPhaseLabel(
        record({ pickupStatus: 'coletado', returnStatus: 'a_caminho' }),
        'devolucoes',
      ),
    ).toBe('Devolução a caminho');
  });
});

describe('groupMapPanelRecords transitions', () => {
  it('moves coleta → a caminho loja → em serviço → devolução → out without duplicates', () => {
    const id = 'flow-1';
    const steps: Array<{ record: PetRecord; group: string | null; label?: string }> = [
      {
        record: record({ id, pickupStatus: 'pendente' }),
        group: 'coletas',
        label: 'Aguardando coleta',
      },
      {
        record: record({ id, pickupStatus: 'a_caminho' }),
        group: 'coletas',
        label: 'Retirada a caminho',
      },
      {
        record: record({
          id,
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: null,
        }),
        group: 'em_servico',
        label: 'A caminho da loja',
      },
      {
        record: record({
          id,
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
        group: 'em_servico',
        label: 'Em serviço',
      },
      {
        record: record({
          id,
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
          returnReadyAt: '2026-12-29T15:00:00.000Z',
        }),
        group: 'devolucoes',
        label: 'Pronto para devolução',
      },
      {
        record: record({
          id,
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
          returnReadyAt: null,
        }),
        group: 'devolucoes',
        label: 'Devolução a caminho',
      },
      {
        record: record({
          id,
          pickupStatus: 'coletado',
          returnStatus: 'entregue',
          completed: true,
        }),
        group: null,
      },
    ];

    for (const step of steps) {
      const { groups, activeStops } = groupMapPanelRecords([step.record], today);
      const all = [...groups.coletas, ...groups.em_servico, ...groups.devolucoes];
      if (step.group == null) {
        expect(all).toHaveLength(0);
        expect(activeStops).toHaveLength(0);
        continue;
      }
      expect(all).toHaveLength(1);
      expect(classifyMapPanelGroup(step.record)).toBe(step.group);
      expect(getMapPanelPhaseLabel(step.record, step.group as never)).toBe(step.label);
      expect(new Set(activeStops.map((r) => r.id)).size).toBe(1);
    }
  });

  it('sorts by pickupTime and keeps multi-pet records as one row', () => {
    const { groups, activeStops } = groupMapPanelRecords(
      [
        record({ id: 'late', pickupStatus: 'pendente', pickupTime: '16:00', pets: ['Lua'] }),
        record({ id: 'early', pickupStatus: 'pendente', pickupTime: '07:30', pets: ['Rex', 'Bob'] }),
        record({
          id: 'svc',
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
          pickupTime: '08:00',
          pets: ['Mimi'],
        }),
        record({
          id: 'ret',
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
          pickupTime: '11:00',
          pets: ['Nina'],
        }),
      ],
      today,
    );

    expect(groups.coletas.map((r) => r.id)).toEqual(['early', 'late']);
    expect(groups.em_servico.map((r) => r.id)).toEqual(['svc']);
    expect(groups.devolucoes.map((r) => r.id)).toEqual(['ret']);
    expect(activeStops.map((r) => r.id).sort()).toEqual(['early', 'late', 'ret', 'svc']);
  });
});
