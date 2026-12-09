import { createContext, useContext, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAppState } from './useAppState';

type AppStateValue = ReturnType<typeof useAppState>;

const AppStateContext = createContext<AppStateValue | null>(null);

/** Routes that load and poll the operational data. */
const POLLING_ROUTES = new Set(['/pets-do-dia', '/agenda', '/motorista', '/mapa']);

/**
 * Keeps the shared operational state mounted for the whole app session.
 * Polling only runs while an operational screen is active, so provisional
 * screens never issue API requests. Data already loaded survives route
 * changes, including a stop by a non-operational screen such as Dashboard.
 */
export function AppStateProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const value = useAppState({ enabled: POLLING_ROUTES.has(pathname) });

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppStateContext(): AppStateValue {
  const value = useContext(AppStateContext);
  if (value === null) {
    throw new Error('useAppStateContext must be used within AppStateProvider.');
  }
  return value;
}
