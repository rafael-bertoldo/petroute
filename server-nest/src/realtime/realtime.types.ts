export type RealtimeClientRole = 'driver' | 'reception';

export type RealtimeEventName =
  | 'realtime.connected'
  | 'realtime.error'
  | 'pet.created'
  | 'pet.return.ready'
  | 'records.changed'
  | 'driver.device.changed'
  | 'driver.location.updated'
  | 'driver.tracking.started'
  | 'driver.tracking.stopped';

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
  reason: 'created' | 'updated' | 'status' | 'deleted' | 'state' | 'notify' | 'route';
  recordId?: string;
};

export type DriverDeviceChangedPayload = {
  reason: 'claimed' | 'revoked';
  deviceId: string;
};

export type DriverLocationUpdatedPayload = {
  driverId: string;
  lat: number;
  lng: number;
  accuracyM: number | null;
  heading: number | null;
  speedMps: number | null;
  timestamp: string;
  updatedAt: string;
};

export type DriverTrackingPayload = {
  driverId: string;
  phase: 'pickup' | 'return' | 'returning';
  reason?: 'completed' | 'cancelled' | 'manual' | 'idle';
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
