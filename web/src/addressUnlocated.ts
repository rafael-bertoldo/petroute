import type { PetRecord } from './types';

/** Copy shown when a customer address has no saved map coordinates. */
export const ADDRESS_UNLOCATED_MESSAGE =
  'Endereço não localizado no mapa. Confira o endereço (rua, número, bairro e cidade) e salve de novo.';

export const ADDRESS_UNLOCATED_SAVE_NOTICE =
  'Cadastro salvo. Endereço não localizado no mapa — confira o endereço.';

export const ADDRESS_UNLOCATED_DETAILS_NOTICE =
  'Detalhes salvos. Endereço não localizado no mapa — confira o endereço.';

/** Route/OSRM gap while the customer pin exists — not an “endereço não localizado” case. */
export const ESTIMATE_UNAVAILABLE_MESSAGE =
  'Estimativa de deslocamento indisponível no momento.';

/** True when the customer pin is missing (legacy gap or geocode miss). Coords present ⇒ never unlocated. */
export function isAddressUnlocated(
  record: Pick<PetRecord, 'latitude' | 'longitude'> | null | undefined,
): boolean {
  if (!record) return false;
  return record.latitude == null && record.longitude == null;
}

/** Estimate missing while coords exist — route/OSRM issue, not “endereço não localizado”. */
export function isEstimateUnavailableWithCoords(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'estimatedRoundTripDistanceKm'> | null | undefined,
): boolean {
  if (!record) return false;
  return (
    record.latitude != null &&
    record.longitude != null &&
    record.estimatedRoundTripDistanceKm == null
  );
}
