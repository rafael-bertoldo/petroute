import type { AppState } from './types';

/**
 * Formats pet names for status messages:
 * 1 -> "Rex"; 2 -> "Rex e Mimi"; 3+ -> "Rex, Mimi e Bidu".
 */
export function formatPetNames(pets: string[]): string {
  if (pets.length === 0) return '';
  if (pets.length === 1) return pets[0];
  if (pets.length === 2) return `${pets[0]} e ${pets[1]}`;

  return `${pets.slice(0, -1).join(', ')} e ${pets[pets.length - 1]}`;
}

/**
 * Builds the reception status panel messages from the current app state.
 */
export function getReceptionOperationalStatus(record: AppState['items'][number]): string {
  if (record.pickupStatus === 'coletado' && record.returnStatus === 'entregue') return 'Concluído';
  if (record.serviceStatus === 'em_servico' && record.pickupStatus === 'coletado' && record.returnStatus === 'pendente') return 'Em serviço';
  if (record.returnStatus === 'a_caminho') return 'Devolução: a caminho';
  if (record.pickupStatus === 'a_caminho') return 'Retirada: a caminho';
  if (record.pickupStatus === 'coletado') return 'Coletado';
  return 'Pendente';
}

export function getStatusMessages(state: AppState): string[] {
  const messages = state.items
    .filter((record) =>
      !(record.pickupStatus === 'coletado' && record.returnStatus === 'entregue'),
    )
    .filter(
      (record) => record.pickupStatus === 'a_caminho' || record.returnStatus === 'a_caminho',
    )
    .map((record) => `motorista a caminho de ${formatPetNames(record.pets)}`);

  if (state.returningToStore) {
    messages.push('motorista retornando a loja');
  }

  if (messages.length === 0) {
    return ['Nenhum status ativo no momento.'];
  }

  return messages;
}
