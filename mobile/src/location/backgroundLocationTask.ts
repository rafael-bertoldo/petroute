/**
 * Background GPS task for PetRoute Motorista.
 *
 * `TaskManager.defineTask` MUST run at module scope so Expo can invoke it when
 * the OS wakes the app without mounting React. Import this file from the root
 * layout so the task is registered before navigation.
 */

import * as TaskManager from 'expo-task-manager';
import type * as Location from 'expo-location';

import { postDriverLocationSafe } from '../api/driverLocation';
import { loadLocationSession } from './locationSession';
import {
  buildDriverLocationPayload,
  hydrateLocationEmitGuard,
  shouldEmitDriverLocation,
} from './shareLocation';
import { BACKGROUND_LOCATION_TASK } from './taskName';

export { BACKGROUND_LOCATION_TASK } from './taskName';

type BackgroundLocationData = {
  locations?: Location.LocationObject[];
};

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[location] background task error', error.message);
    return;
  }

  const session = await loadLocationSession();
  if (!session.active) return;

  await hydrateLocationEmitGuard();

  const locations = (data as BackgroundLocationData | undefined)?.locations;
  if (!Array.isArray(locations) || locations.length === 0) return;

  // Prefer chronological order; older fixes are skipped by the monotonic guard.
  const ordered = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  for (const position of ordered) {
    if (!shouldEmitDriverLocation(position.timestamp)) continue;
    const payload = buildDriverLocationPayload(position.coords, position.timestamp);
    await postDriverLocationSafe(payload);
  }
});

export async function isBackgroundLocationTaskRegistered(): Promise<boolean> {
  try {
    return await TaskManager.isTaskRegisteredAsync(BACKGROUND_LOCATION_TASK);
  } catch {
    return false;
  }
}
