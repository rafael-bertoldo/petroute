export type RealtimeEnvelope<TPayload = Record<string, unknown>> = {
  event: string;
  eventId: string;
  occurredAt: string;
  version: number;
  payload: TPayload;
};

export type PetRealtimePayload = {
  recordId: string;
  tutor: string;
  pets: string[];
  pickupDate: string;
  pickupTime: string;
  address: string;
};

export type PetRealtimeEventName = 'pet.created' | 'pet.return.ready';
export type PetRealtimeEnvelope = RealtimeEnvelope<PetRealtimePayload>;

const PET_EVENT_NAMES: readonly PetRealtimeEventName[] = ['pet.created', 'pet.return.ready'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPetRealtimeEnvelope(value: unknown): value is PetRealtimeEnvelope {
  if (!isRecord(value)) return false;
  if (!PET_EVENT_NAMES.includes(value.event as PetRealtimeEventName)) return false;
  if (typeof value.eventId !== 'string' || value.eventId.trim().length === 0) return false;
  if (typeof value.occurredAt !== 'string' || Number.isNaN(Date.parse(value.occurredAt))) return false;
  if (typeof value.version !== 'number' || !Number.isInteger(value.version) || value.version < 1) return false;
  if (!isRecord(value.payload)) return false;

  const payload = value.payload;
  return (
    typeof payload.recordId === 'string' &&
    typeof payload.tutor === 'string' &&
    Array.isArray(payload.pets) &&
    payload.pets.every((pet) => typeof pet === 'string') &&
    typeof payload.pickupDate === 'string' &&
    typeof payload.pickupTime === 'string' &&
    typeof payload.address === 'string'
  );
}

const seenEventIds: string[] = [];
const MAX_SEEN = 200;

export function isDuplicateEvent(eventId: string | undefined): boolean {
  if (!eventId) return false;
  if (seenEventIds.includes(eventId)) return true;
  seenEventIds.push(eventId);
  if (seenEventIds.length > MAX_SEEN) seenEventIds.shift();
  return false;
}

