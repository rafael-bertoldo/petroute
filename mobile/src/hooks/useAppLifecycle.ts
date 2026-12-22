/**
 * Mounts the app lifecycle wiring exactly once.
 *
 * Rendered by `app/_layout.tsx` inside `QueryClientProvider`, so the query
 * client is available for the foreground refetch listener. Keeping this in a
 * hook (instead of module side effects) makes the subscriptions testable and
 * lets React Native Fast Refresh tear them down without leaking listeners.
 *
 * It wires:
 * - TanStack Query `onlineManager` <- NetInfo connectivity;
 * - TanStack Query `focusManager` <- React Native `AppState`;
 * - a single records refetch when the app returns to the foreground;
 * - realtime (Socket.IO) while app is active + push notification setup/register.
 *
 * Realtime is the primary refresh trigger; REST remains the source of truth,
 * with an active-only 5-minute fallback poll and resync on resume/reconnect.
 */

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { recordsQueryKey } from './recordsQuery';
import { setupFocusManager, setupForegroundRefetch } from '../query/focusManager';
import { setupOnlineManager } from '../query/onlineManager';
import {
  isDuplicateEvent,
  isPetRealtimeEnvelope,
  isRecordsChangedRealtimeEnvelope,
  type PetRealtimeEventName,
  type PetRealtimeEnvelope,
} from '../realtime/events';
import {
  connectRealtime,
  disconnectRealtime,
  subscribeRealtime,
} from '../realtime/realtimeClient';
import {
  ensureNotificationSetup,
  registerPushDevice,
  showLocalEventNotification,
} from '../notifications/notifications';

let pushRegistrationInFlight = false;
let pushRegisteredThisSession = false;

async function setupNotificationsAndRegisterPush() {
  const granted = await ensureNotificationSetup();
  if (!granted || pushRegisteredThisSession || pushRegistrationInFlight) return;
  pushRegistrationInFlight = true;
  try {
    const ok = await registerPushDevice();
    if (ok) pushRegisteredThisSession = true;
  } finally {
    pushRegistrationInFlight = false;
  }
}

function handleRealtimeEvent(
  event: PetRealtimeEventName,
  envelope: unknown,
  invalidate: () => void,
) {
  if (!isPetRealtimeEnvelope(envelope) || envelope.event !== event) return;
  if (isDuplicateEvent(envelope.eventId)) return;
  // REST polling/refetch remains the state source of truth; realtime only
  // accelerates the refresh and gives immediate foreground feedback.
  invalidate();

  if (AppState.currentState !== 'active') return;

  // Show local feedback when app is active (foreground). This makes WS delivery
  // visible/audible without depending on remote push delivery timing.
  void showLocalEventNotification(event, envelope.payload, envelope.eventId).catch((err) => {
    console.warn('[realtime] local notification failed', (err as Error)?.message ?? err);
  });
}

function handleRecordsChangedEvent(envelope: unknown, invalidate: () => void) {
  // Mutation events carry only the standard envelope: no local notification,
  // just an immediate REST refetch. Malformed/unknown payloads are ignored.
  if (!isRecordsChangedRealtimeEnvelope(envelope)) return;
  if (isDuplicateEvent(envelope.eventId)) return;
  invalidate();
}

export function useAppLifecycle(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const invalidateRecords = () => {
      void queryClient.invalidateQueries({ queryKey: recordsQueryKey, refetchType: 'active' });
    };

    const unsubscribeOnline = setupOnlineManager();
    const unsubscribeFocus = setupFocusManager();
    const unsubscribeRefetch = setupForegroundRefetch(queryClient);

    const unsubscribeCreated = subscribeRealtime('pet.created', (envelope) => {
      handleRealtimeEvent('pet.created', envelope, invalidateRecords);
    });
    const unsubscribeReturnReady = subscribeRealtime('pet.return.ready', (envelope) => {
      handleRealtimeEvent('pet.return.ready', envelope, invalidateRecords);
    });
    const unsubscribeRecordsChanged = subscribeRealtime('records.changed', (envelope) => {
      handleRecordsChangedEvent(envelope, invalidateRecords);
    });

    const connectIfActive = () => {
      connectRealtime({
        onReconnect: () => {
          // REST remains source of truth; resync after reconnect.
          invalidateRecords();
        },
      });
    };

    const handleAppState = (next: AppStateStatus) => {
      if (next === 'active') {
        void setupNotificationsAndRegisterPush().catch((err) => {
          console.warn('[push] setup failed', (err as Error)?.message ?? err);
        });
        connectIfActive();
      } else {
        // Stop WS when background/inactive; polling is also paused by focus/interval config.
        disconnectRealtime();
      }
    };

    const appStateSub = AppState.addEventListener('change', handleAppState);

    // Initial mount: apply current state.
    if (AppState.currentState === 'active') {
      void setupNotificationsAndRegisterPush().catch((err) => {
        console.warn('[push] setup failed', (err as Error)?.message ?? err);
      });
      connectIfActive();
    }

    return () => {
      appStateSub.remove();
      unsubscribeCreated();
      unsubscribeReturnReady();
      unsubscribeRecordsChanged();
      disconnectRealtime();
      unsubscribeRefetch();
      unsubscribeFocus();
      unsubscribeOnline();
      // A later bind must register push again with the new device token.
      pushRegisteredThisSession = false;
    };
  }, [queryClient]);
}

