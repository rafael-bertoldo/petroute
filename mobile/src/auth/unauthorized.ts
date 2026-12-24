/**
 * Global 401 handling for the driver app.
 *
 * The REST client is the single place that detects a 401; it calls
 * `reportUnauthorized()` so the token is cleared even if no screen is mounted
 * yet. `AuthProvider` registers a UI handler that moves the user back to the
 * binding screen with a clear pt-BR message.
 */

import { stopLocationSharing } from '../location/shareLocation';
import { haltReconnect } from '../realtime/socket';
import { clearDeviceToken } from './deviceToken';

export const REVOKED_MESSAGE = 'Acesso revogado. Vincule o aparelho novamente.';

type UnauthorizedHandler = (message: string) => void;

let handler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(next: UnauthorizedHandler | null): void {
  handler = next;
}

export async function reportUnauthorized(
  message: string = REVOKED_MESSAGE,
): Promise<void> {
  // Tear down GPS without blocking the UI handler (realtime tests / 401 path
  // expect the revoke callback in the same tick as token clear).
  void stopLocationSharing();
  await clearDeviceToken();
  // Drop the dead handshake immediately so Socket.IO cannot retry with it.
  haltReconnect();
  handler?.(message);
}
