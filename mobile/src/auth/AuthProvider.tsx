/**
 * Bootstrap for the driver device session.
 *
 * No password. A stored device token is checked with `GET /auth/driver/me`.
 * A missing token, or a 401 from that check, stays on the binding screen.
 * `reportUnauthorized` (any other REST 401) already cleared the token; the
 * handler registered here only moves the UI back to binding.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as Linking from 'expo-linking';

import { getDriverSession, isRevokedSessionError } from '../api/driverAuth';
import { recordsQueryKey } from '../hooks/recordsQuery';
import { stopLocationSharing } from '../location/shareLocation';
import { queryClient } from '../query/queryClient';
import {
  clearDeviceToken,
  getCachedDeviceToken,
  loadDeviceToken,
} from './deviceToken';
import { extractInviteCode } from './inviteLink';
import { useDriverSessionRevalidation } from './sessionRevalidation';
import { REVOKED_MESSAGE, setUnauthorizedHandler } from './unauthorized';

export type AuthStatus = 'loading' | 'unbound' | 'ready';

type AuthContextValue = {
  status: AuthStatus;
  /** True after `GET /auth/driver/me` accepts the token (or the check could not finish). */
  sessionConfirmed: boolean;
  notice: string | null;
  inviteDraft: string | null;
  autoSubmitId: number;
  acceptInviteCode: (code: string) => void;
  completeBinding: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function dropDriverQueries(): void {
  void queryClient.cancelQueries({ queryKey: recordsQueryKey });
  queryClient.removeQueries({ queryKey: recordsQueryKey });
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return value;
}

/**
 * Screens rendered without the provider (unit tests of the daily list) keep
 * fetching. The real tree always has the provider, and it holds the query
 * until the device session is confirmed.
 */
export function useSessionConfirmed(): boolean {
  const value = useContext(AuthContext);
  return value?.sessionConfirmed ?? true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [sessionConfirmed, setSessionConfirmed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteDraft, setInviteDraft] = useState<string | null>(null);
  const [autoSubmitId, setAutoSubmitId] = useState(0);

  const confirmedRef = useRef(false);
  const queuedCode = useRef<string | null>(null);
  const attemptRef = useRef(0);

  const clearPendingInvite = useCallback(() => {
    queuedCode.current = null;
    setInviteDraft(null);
    setAutoSubmitId(0);
  }, []);

  const enterApp = useCallback(() => {
    confirmedRef.current = true;
    clearPendingInvite();
    setNotice(null);
    dropDriverQueries();
    setSessionConfirmed(true);
    setStatus('ready');
  }, [clearPendingInvite]);

  const showUnbound = useCallback((message: string | null) => {
    confirmedRef.current = false;
    setSessionConfirmed(false);
    setNotice(message);
    setStatus('unbound');
  }, []);

  const acceptInviteCode = useCallback((raw: string) => {
    const code = raw.trim();
    if (!code || confirmedRef.current) return;
    if (queuedCode.current === code) return;
    queuedCode.current = code;
    setInviteDraft(code);
    setAutoSubmitId((current) => current + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const attempt = ++attemptRef.current;

    setUnauthorizedHandler((message) => {
      if (!active) return;
      // The REST client already cleared the token. Do not clear it again.
      attemptRef.current += 1;
      dropDriverQueries();
      confirmedRef.current = false;
      setSessionConfirmed(false);
      setNotice(message);
      setStatus('unbound');
    });

    (async () => {
      const token = await loadDeviceToken();
      if (!active || attemptRef.current !== attempt) return;
      if (!token) {
        showUnbound(null);
        return;
      }

      try {
        await getDriverSession();
        if (!active || attemptRef.current !== attempt) return;
        enterApp();
      } catch (error) {
        if (!active || attemptRef.current !== attempt) return;
        if (isRevokedSessionError(error)) {
          // `GET /auth/driver/me` opts out of reportUnauthorized. Stop GPS,
          // clear once, and only if this check's token is still the current one.
          await stopLocationSharing();
          if (getCachedDeviceToken() === token) {
            await clearDeviceToken();
          }
          if (!active || attemptRef.current !== attempt) return;
          dropDriverQueries();
          showUnbound(REVOKED_MESSAGE);
          return;
        }
        // The token was not rejected. Let the list surface network failures.
        enterApp();
      }
    })();

    return () => {
      active = false;
      attemptRef.current += 1;
      setUnauthorizedHandler(null);
    };
  }, [enterApp, showUnbound]);

  useEffect(() => {
    let active = true;
    const consume = (url: string | null) => {
      if (!active || !url) return;
      const code = extractInviteCode(url);
      if (code) acceptInviteCode(code);
    };

    Linking.getInitialURL().then(consume).catch(() => undefined);
    const subscription = Linking.addEventListener('url', (event) => {
      consume(event.url);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [acceptInviteCode]);

  useDriverSessionRevalidation(status === 'ready', () => {
    showUnbound(REVOKED_MESSAGE);
  });

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      sessionConfirmed,
      notice,
      inviteDraft,
      autoSubmitId,
      acceptInviteCode,
      completeBinding: enterApp,
    }),
    [
      status,
      sessionConfirmed,
      notice,
      inviteDraft,
      autoSubmitId,
      acceptInviteCode,
      enterApp,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
