import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearAccessToken,
  getAccessToken,
  login as loginRequest,
  logoutSession,
  onUnauthorized,
  refreshSession,
  setAccessToken,
  signup as signupRequest,
  type SignupInput,
} from '../authSession';
import { disconnectRealtime, setRealtimeAuthTokenGetter, syncRealtimeAuth } from '../realtime';
import type { AuthUser } from '../types';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

let sessionBootstrap: ReturnType<typeof refreshSession> | null = null;

function loadSession(): ReturnType<typeof refreshSession> {
  if (!sessionBootstrap) {
    const pending = refreshSession().finally(() => {
      if (sessionBootstrap === pending) sessionBootstrap = null;
    });
    sessionBootstrap = pending;
  }
  return sessionBootstrap;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    setRealtimeAuthTokenGetter(getAccessToken);
    return () => {
      setRealtimeAuthTokenGetter(null);
    };
  }, []);

  const markAnonymous = useCallback(() => {
    clearAccessToken();
    disconnectRealtime();
    setUser(null);
    setStatus('anonymous');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const refreshed = await loadSession();
      if (cancelled) return;
      if (refreshed) {
        setUser(refreshed.user);
        setStatus('authenticated');
      } else {
        clearAccessToken();
        setUser(null);
        setStatus('anonymous');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return onUnauthorized(() => {
      markAnonymous();
    });
  }, [markAnonymous]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await loginRequest(email, password);
    setAccessToken(result.accessToken);
    setUser(result.user);
    setStatus('authenticated');
    syncRealtimeAuth();
  }, []);

  const signup = useCallback(async (input: SignupInput) => {
    const result = await signupRequest(input);
    setAccessToken(result.accessToken);
    setUser(result.user);
    setStatus('authenticated');
    syncRealtimeAuth();
  }, []);

  const logout = useCallback(async () => {
    await logoutSession();
    markAnonymous();
  }, [markAnonymous]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, signup, logout }),
    [status, user, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used within AuthProvider.');
  }
  return value;
}
