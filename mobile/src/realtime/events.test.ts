import {
  isDuplicateEvent,
  isPetRealtimeEnvelope,
  isRecordsChangedRealtimeEnvelope,
  type RecordsChangedRealtimeEnvelope,
} from './events';

function envelope(overrides: Partial<RecordsChangedRealtimeEnvelope> = {}): RecordsChangedRealtimeEnvelope {
  return {
    event: 'records.changed',
    eventId: `evt-${Math.random()}`,
    occurredAt: '2026-12-18T12:00:00.000Z',
    version: 1,
    payload: {},
    ...overrides,
  };
}

describe('records.changed envelope', () => {
  it('accepts the standard envelope with an object payload', () => {
    expect(isRecordsChangedRealtimeEnvelope(envelope())).toBe(true);
    expect(isRecordsChangedRealtimeEnvelope(envelope({ payload: { recordId: 'rec-1' } }))).toBe(true);
  });

  it('does not treat mutation events as pet notification events', () => {
    const value = envelope();
    expect(isPetRealtimeEnvelope(value)).toBe(false);
  });

  it.each([
    ['unknown event', envelope({ event: 'unknown.event' })],
    ['missing event id', { ...envelope(), eventId: '' }],
    ['invalid timestamp', envelope({ occurredAt: 'not-a-date' })],
    ['invalid version', envelope({ version: 0 })],
    ['array payload', envelope({ payload: [] as never })],
    ['missing payload', { event: 'records.changed' }],
  ])('rejects %s gracefully', (_label, value) => {
    expect(isRecordsChangedRealtimeEnvelope(value)).toBe(false);
  });

  it('deduplicates mutation events by eventId', () => {
    const value = envelope({ eventId: 'records-changed-dedupe' });
    expect(isDuplicateEvent(value.eventId)).toBe(false);
    expect(isDuplicateEvent(value.eventId)).toBe(true);
  });
});
