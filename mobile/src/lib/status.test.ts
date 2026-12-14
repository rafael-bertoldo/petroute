import type { PetRecord } from '../api/types';
import { getOperationalStatus, isCompletedRecord } from './status';

type StatusInput = Pick<
  PetRecord,
  'pickupStatus' | 'returnStatus' | 'serviceStatus'
>;

function record(overrides: Partial<StatusInput> = {}): StatusInput {
  return {
    pickupStatus: 'pendente',
    returnStatus: 'pendente',
    serviceStatus: null,
    ...overrides,
  };
}

describe('isCompletedRecord', () => {
  it('is true only for collected records with a delivered return', () => {
    expect(
      isCompletedRecord(record({ pickupStatus: 'coletado', returnStatus: 'entregue' })),
    ).toBe(true);
    expect(
      isCompletedRecord(record({ pickupStatus: 'coletado', returnStatus: 'pendente' })),
    ).toBe(false);
    expect(
      isCompletedRecord(record({ pickupStatus: 'a_caminho', returnStatus: 'entregue' })),
    ).toBe(false);
  });
});

describe('getOperationalStatus', () => {
  it('Concluído for collected + delivered', () => {
    expect(
      getOperationalStatus(record({ pickupStatus: 'coletado', returnStatus: 'entregue' })),
    ).toEqual({ label: 'Concluído', tone: 'success' });
  });

  it('Em serviço for collected + pending return with serviceStatus em_servico', () => {
    expect(
      getOperationalStatus(
        record({
          pickupStatus: 'coletado',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toEqual({ label: 'Em serviço', tone: 'success' });
  });

  it('does not use em_servico outside collected + pending return', () => {
    expect(
      getOperationalStatus(
        record({
          pickupStatus: 'pendente',
          returnStatus: 'pendente',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toEqual({ label: 'Pendente', tone: 'neutral' });
    expect(
      getOperationalStatus(
        record({
          pickupStatus: 'coletado',
          returnStatus: 'a_caminho',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toEqual({ label: 'Devolução: a caminho', tone: 'info' });
    expect(
      getOperationalStatus(
        record({
          pickupStatus: 'coletado',
          returnStatus: 'entregue',
          serviceStatus: 'em_servico',
        }),
      ),
    ).toEqual({ label: 'Concluído', tone: 'success' });
  });

  it('Devolução: a caminho for a return in transit', () => {
    expect(
      getOperationalStatus(record({ pickupStatus: 'coletado', returnStatus: 'a_caminho' })),
    ).toEqual({ label: 'Devolução: a caminho', tone: 'info' });
  });

  it('Retirada: a caminho for a pickup in transit', () => {
    expect(
      getOperationalStatus(record({ pickupStatus: 'a_caminho', returnStatus: 'pendente' })),
    ).toEqual({ label: 'Retirada: a caminho', tone: 'info' });
  });

  it('Coletado when picked up and still waiting for the return', () => {
    expect(
      getOperationalStatus(record({ pickupStatus: 'coletado', returnStatus: 'pendente' })),
    ).toEqual({ label: 'Coletado', tone: 'success' });
  });

  it('Pendente otherwise', () => {
    expect(getOperationalStatus(record())).toEqual({
      label: 'Pendente',
      tone: 'neutral',
    });
  });
});
