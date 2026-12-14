/**
 * Operational status labels and tones for the driver cards.
 *
 * The label table is copied verbatim from `MOBILE.md` §3.7 and
 * `web/src/status.ts` (`getReceptionOperationalStatus`). Status communication
 * never relies on color alone: the label is always rendered as text, and the
 * tone only reinforces it.
 */

import type { PetRecord } from '../api/types';

export type OperationalStatusTone = 'success' | 'info' | 'neutral';

export type OperationalStatus = {
  label: string;
  tone: OperationalStatusTone;
};

/** A record is completed when pickup is collected and return is delivered. */
export function isCompletedRecord(
  record: Pick<PetRecord, 'pickupStatus' | 'returnStatus'>,
): boolean {
  return record.pickupStatus === 'coletado' && record.returnStatus === 'entregue';
}

/**
 * Resolves the reception operational status and its tone. `em_servico` only
 * counts when the record is collected and its return is still pending; any
 * other combination falls through to the plain status labels.
 */
export function getOperationalStatus(
  record: Pick<
    PetRecord,
    'pickupStatus' | 'returnStatus' | 'serviceStatus'
  >,
): OperationalStatus {
  if (isCompletedRecord(record)) {
    return { label: 'Concluído', tone: 'success' };
  }
  if (
    record.serviceStatus === 'em_servico' &&
    record.pickupStatus === 'coletado' &&
    record.returnStatus === 'pendente'
  ) {
    return { label: 'Em serviço', tone: 'success' };
  }
  if (record.returnStatus === 'a_caminho') {
    return { label: 'Devolução: a caminho', tone: 'info' };
  }
  if (record.pickupStatus === 'a_caminho') {
    return { label: 'Retirada: a caminho', tone: 'info' };
  }
  if (record.pickupStatus === 'coletado') {
    return { label: 'Coletado', tone: 'success' };
  }
  return { label: 'Pendente', tone: 'neutral' };
}
