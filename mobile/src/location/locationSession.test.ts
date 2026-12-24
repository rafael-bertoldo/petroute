import * as SecureStore from 'expo-secure-store';

import { API_BASE_URL } from '../config/env';
import {
  loadLocationSession,
  LOCATION_SESSION_KEY,
  markLocationSharingActive,
  markLocationSharingInactive,
  persistLastEmittedGpsMs,
  saveLocationSession,
} from './locationSession';

describe('locationSession', () => {
  beforeEach(async () => {
    await SecureStore.deleteItemAsync(LOCATION_SESSION_KEY);
  });

  it('returns an inactive default session when nothing is stored', async () => {
    await expect(loadLocationSession()).resolves.toEqual({
      active: false,
      apiBaseUrl: API_BASE_URL,
      lastEmittedGpsMs: 0,
    });
  });

  it('marks sharing active with the current API base URL', async () => {
    const session = await markLocationSharingActive();
    expect(session.active).toBe(true);
    expect(session.apiBaseUrl).toBe(API_BASE_URL);

    const stored = await SecureStore.getItemAsync(LOCATION_SESSION_KEY);
    expect(stored).toContain('"active":true');
  });

  it('persists monotonic last emitted GPS timestamps', async () => {
    await markLocationSharingActive();
    await persistLastEmittedGpsMs(1_000);
    await persistLastEmittedGpsMs(500);
    await persistLastEmittedGpsMs(2_000);

    await expect(loadLocationSession()).resolves.toMatchObject({
      active: true,
      lastEmittedGpsMs: 2_000,
    });
  });

  it('clears the emit cursor when sharing becomes inactive', async () => {
    await saveLocationSession({
      active: true,
      apiBaseUrl: API_BASE_URL,
      lastEmittedGpsMs: 9_000,
    });
    await markLocationSharingInactive();
    await expect(loadLocationSession()).resolves.toEqual({
      active: false,
      apiBaseUrl: API_BASE_URL,
      lastEmittedGpsMs: 0,
    });
  });
});
