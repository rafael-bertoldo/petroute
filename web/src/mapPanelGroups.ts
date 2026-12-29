import { formatPetNames } from './status';
import type { PetRecord } from './types';

export type MapPanelGroupId = 'coletas' | 'em_servico' | 'devolucoes';

export type MapPanelGroups = Record<MapPanelGroupId, PetRecord[]>;

export const MAP_PANEL_GROUP_HEADINGS: Record<MapPanelGroupId, string> = {
  coletas: 'Próximas coletas',
  em_servico: 'Em serviço',
  devolucoes: 'Próximas devoluções',
};

export const MAP_PANEL_GROUP_EMPTY_COPY: Record<MapPanelGroupId, string> = {
  coletas: 'Nenhuma coleta pendente para hoje.',
  em_servico: 'Nenhum pet em serviço no momento.',
  devolucoes: 'Nenhuma devolução a caminho no momento.',
};

/**
 * Panel uses today's incomplete records (same date rule as before).
 * Pickup clock time is NOT used for inclusion — in-service / return stay
 * visible after the scheduled pickup hour.
 *
 * Status source of truth (no invented states):
 * - coletas: pickup pendente | a_caminho
 * - em_servico: coletado + return pendente (label Em serviço | A caminho da loja)
 * - devolucoes: return a_caminho (persisted “em devolução” after pet-pronto flow)
 * - entregue / completed: out
 */
export function isMapPanelRecord(record: PetRecord, todayIso: string): boolean {
  if (record.pickupDate !== todayIso) return false;
  if (record.completed === true) return false;
  if (record.pickupStatus === 'coletado' && record.returnStatus === 'entregue') return false;
  return classifyMapPanelGroup(record) !== null;
}

export function classifyMapPanelGroup(record: PetRecord): MapPanelGroupId | null {
  if (record.returnStatus === 'a_caminho') return 'devolucoes';
  if (record.pickupStatus === 'coletado' && record.returnStatus === 'pendente') return 'em_servico';
  if (record.pickupStatus === 'pendente' || record.pickupStatus === 'a_caminho') return 'coletas';
  return null;
}

export function getEmServicoPhaseLabel(record: PetRecord): string {
  return record.serviceStatus === 'em_servico' ? 'Em serviço' : 'A caminho da loja';
}

export function getColetaPhaseLabel(record: PetRecord): string {
  return record.pickupStatus === 'a_caminho' ? 'Retirada a caminho' : 'Aguardando coleta';
}

export function getDevolucaoPhaseLabel(): string {
  return 'Devolução a caminho';
}

export function getMapPanelPhaseLabel(record: PetRecord, group: MapPanelGroupId): string {
  if (group === 'em_servico') return getEmServicoPhaseLabel(record);
  if (group === 'devolucoes') return getDevolucaoPhaseLabel();
  return getColetaPhaseLabel(record);
}

function comparePickupTime(a: PetRecord, b: PetRecord): number {
  const ta = a.pickupTime || '';
  const tb = b.pickupTime || '';
  if (ta !== tb) return ta.localeCompare(tb);
  return a.id.localeCompare(b.id);
}

export function sortMapPanelRecords(records: PetRecord[]): PetRecord[] {
  return [...records].sort(comparePickupTime);
}

export function groupMapPanelRecords(
  items: readonly PetRecord[],
  todayIso: string,
): {
  groups: MapPanelGroups;
  activeStops: PetRecord[];
} {
  const buckets: MapPanelGroups = {
    coletas: [],
    em_servico: [],
    devolucoes: [],
  };

  for (const item of items) {
    if (!isMapPanelRecord(item, todayIso)) continue;
    const group = classifyMapPanelGroup(item);
    if (group) buckets[group].push(item);
  }

  buckets.coletas = sortMapPanelRecords(buckets.coletas);
  buckets.em_servico = sortMapPanelRecords(buckets.em_servico);
  buckets.devolucoes = sortMapPanelRecords(buckets.devolucoes);

  const activeStops = [
    ...buckets.coletas,
    ...buckets.em_servico,
    ...buckets.devolucoes,
  ];

  return { groups: buckets, activeStops };
}

export function mapPanelPetTitle(record: PetRecord): string {
  return formatPetNames(record.pets) || 'Sem pets';
}
