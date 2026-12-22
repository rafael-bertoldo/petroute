export type RealtimeClientRole = 'driver' | 'reception';

export type RealtimeEventName =
  | 'realtime.connected'
  | 'realtime.error'
  | 'pet.created'
  | 'pet.return.ready'
  | 'records.changed'
  | 'driver.device.changed';

export type RealtimeEnvelope<TPayload = Record<string, unknown>> = {
  event: RealtimeEventName;
  eventId: string;
  occurredAt: string;
  version: 1;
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

export type RecordsChangedPayload = {
  reason: 'created' | 'updated' | 'status' | 'deleted' | 'state' | 'notify';
  recordId?: string;
};

export type DriverDeviceChangedPayload = {
  reason: 'claimed' | 'revoked';
  deviceId: string;
};

export type RealtimeConnectedPayload = {
  client: RealtimeClientRole;
  rooms: string[];
  serverTime: string;
};

export type RealtimeErrorPayload = {
  code: 'UNAUTHORIZED' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';
  message: string;
};
