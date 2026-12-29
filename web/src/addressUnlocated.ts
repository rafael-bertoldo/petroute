import type { MapLocationStatus, PetRecord } from './types';

/** Copy when the map answered and could not place the address (permanent miss). */
export const ADDRESS_UNLOCATED_MESSAGE =
  'Endereço não localizado no mapa. Confira o endereço (rua, número, bairro e cidade) e salve de novo.';

/** Copy when coords are missing but the row is still retry-eligible (map outage / pending). */
export const ADDRESS_MAP_PENDING_MESSAGE =
  'Localização no mapa pendente. O endereço será tentado de novo quando o mapa estiver disponível.';

export const ADDRESS_UNLOCATED_SAVE_NOTICE =
  'Cadastro salvo. Endereço não localizado no mapa — confira o endereço.';

export const ADDRESS_MAP_PENDING_SAVE_NOTICE =
  'Cadastro salvo. Mapa indisponível no momento — a localização será tentada de novo depois.';

export const ADDRESS_UNLOCATED_DETAILS_NOTICE =
  'Detalhes salvos. Endereço não localizado no mapa — confira o endereço.';

export const ADDRESS_MAP_PENDING_DETAILS_NOTICE =
  'Detalhes salvos. Mapa indisponível no momento — a localização será tentada de novo depois.';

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

export function resolveMapLocationStatus(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'mapLocationStatus'> | null | undefined,
): MapLocationStatus | null {
  if (!record) return null;
  if (record.latitude != null && record.longitude != null) return 'located';
  if (record.mapLocationStatus === 'not_found' || record.mapLocationStatus === 'pending') {
    return record.mapLocationStatus;
  }
  // Legacy responses without the field: treat missing pin as not_found for reception copy.
  if (record.latitude == null && record.longitude == null) return 'not_found';
  return null;
}

/** Field warning for reception (never shown on driver readOnly). */
export function addressUnlocatedFieldMessage(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'mapLocationStatus'> | null | undefined,
): string | null {
  if (!isAddressUnlocated(record)) return null;
  return resolveMapLocationStatus(record) === 'pending'
    ? ADDRESS_MAP_PENDING_MESSAGE
    : ADDRESS_UNLOCATED_MESSAGE;
}

export function addressUnlocatedSaveNotice(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'mapLocationStatus'> | null | undefined,
): string | null {
  if (!isAddressUnlocated(record)) return null;
  return resolveMapLocationStatus(record) === 'pending'
    ? ADDRESS_MAP_PENDING_SAVE_NOTICE
    : ADDRESS_UNLOCATED_SAVE_NOTICE;
}

export function addressUnlocatedDetailsNotice(
  record: Pick<PetRecord, 'latitude' | 'longitude' | 'mapLocationStatus'> | null | undefined,
): string | null {
  if (!isAddressUnlocated(record)) return null;
  return resolveMapLocationStatus(record) === 'pending'
    ? ADDRESS_MAP_PENDING_DETAILS_NOTICE
    : ADDRESS_UNLOCATED_DETAILS_NOTICE;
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
