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
  devolucoes: 'Nenhuma devolução pronta ou a caminho no momento.',
};

/**
 * Panel rules:
 * - coletas: pickup still pending/a_caminho (today only)
 * - em_servico: coletado + return pendente + not marked return-ready
 * - devolucoes: return a_caminho OR returnReadyAt (pronto) with coletado + return pendente
 * - em_servico / devolucoes keep previous days visible; pending pickups stay today-only
 */
export function isMapPanelRecord(record: PetRecord, todayIso: string): boolean {
  if (record.completed === true) return false;
  if (record.pickupStatus === 'coletado' && record.returnStatus === 'entregue') return false;
  const group = classifyMapPanelGroup(record);
  if (!group) return false;
  if (group === 'coletas') {
    return record.pickupDate === todayIso;
  }
  // In service / return: do not drop when pickupDate is a previous day.
  return true;
}

export function classifyMapPanelGroup(record: PetRecord): MapPanelGroupId | null {
  // Uncollected always stays in coletas — even if returnStatus was set incorrectly.
  if (record.pickupStatus === 'pendente' || record.pickupStatus === 'a_caminho') {
    return 'coletas';
  }
  if (record.pickupStatus !== 'coletado') return null;

  if (record.returnStatus === 'a_caminho') return 'devolucoes';
  if (record.returnStatus === 'pendente' && record.returnReadyAt) return 'devolucoes';
  if (record.returnStatus === 'pendente') return 'em_servico';
  return null;
}

export function getEmServicoPhaseLabel(record: PetRecord): string {
  return record.serviceStatus === 'em_servico' ? 'Em serviço' : 'A caminho da loja';
}

export function getColetaPhaseLabel(record: PetRecord): string {
  return record.pickupStatus === 'a_caminho' ? 'Retirada a caminho' : 'Aguardando coleta';
}

export function getDevolucaoPhaseLabel(record: PetRecord): string {
  return record.returnStatus === 'a_caminho' ? 'Devolução a caminho' : 'Pronto para devolução';
}

export function getMapPanelPhaseLabel(record: PetRecord, group: MapPanelGroupId): string {
  if (group === 'em_servico') return getEmServicoPhaseLabel(record);
  if (group === 'devolucoes') return getDevolucaoPhaseLabel(record);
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
