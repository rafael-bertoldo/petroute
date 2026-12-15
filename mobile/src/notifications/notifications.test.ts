import type { PetRealtimePayload } from '../realtime/events';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('expo-constants', () => ({ __esModule: true, default: {} }));
jest.mock('../config/env', () => ({ API_BASE_URL: 'https://example.test' }));

import { shouldShowLocalEventNotification } from './notifications';

const basePayload: PetRealtimePayload = {
  recordId: 'rec-1',
  tutor: 'Ana',
  pets: ['Rex'],
  pickupDate: '2026-12-15',
  pickupTime: '09:00',
  address: 'Rua A, 123',
};

describe('shouldShowLocalEventNotification', () => {
  it('schedules local notification for pet.created when pickupDate is today', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0); // local device time

    expect(shouldShowLocalEventNotification('pet.created', basePayload, now)).toBe(true);
  });

  it('does not schedule local notification for pet.created when pickupDate is in the future', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.created',
        { ...basePayload, pickupDate: '2026-12-16' },
        now,
      ),
    ).toBe(false);
  });

  it('does not schedule local notification for pet.created when pickupDate is in the past', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.created',
        { ...basePayload, pickupDate: '2026-12-14' },
        now,
      ),
    ).toBe(false);
  });

  it('keeps pet.return.ready notification unchanged regardless of pickupDate', () => {
    const now = new Date(2026, 11, 15, 10, 30, 0);

    expect(
      shouldShowLocalEventNotification(
        'pet.return.ready',
        { ...basePayload, pickupDate: '2026-12-20' },
        now,
      ),
    ).toBe(true);
    expect(
      shouldShowLocalEventNotification(
        'pet.return.ready',
        { ...basePayload, pickupDate: '2026-12-10' },
        now,
      ),
    ).toBe(true);
  });
});
