import type { DeliveryFeeSuggestion } from './types';

export type DeliveryFeeSuggestionHint = {
  id: 'missing_shop_address' | 'invalid_distance';
  tone: 'warning' | 'hint';
  message: string;
};

/** Reception copy when distance-based tele suggestion cannot run (distinct shop vs tutor cases). */
export function getDeliveryFeeSuggestionHint(
  suggestion: DeliveryFeeSuggestion | null,
): DeliveryFeeSuggestionHint | null {
  if (!suggestion) return null;
  if (suggestion.status === 'missing_shop_address') {
    return {
      id: 'missing_shop_address',
      tone: 'warning',
      message:
        'Cadastre o endereço da loja em Configurações para estimar a distância e sugerir o valor da tele.',
    };
  }
  if (suggestion.status === 'invalid_distance') {
    return {
      id: 'invalid_distance',
      tone: 'hint',
      message:
        'Não foi possível localizar este endereço para estimar a distância. Informe o valor da tele manualmente.',
    };
  }
  return null;
}