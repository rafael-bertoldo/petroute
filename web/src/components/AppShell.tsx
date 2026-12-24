import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { useAuth } from '../hooks/AuthProvider';
import type { Theme } from '../theme';
import PetRegistrationModal from './PetRegistrationModal';
import PrimaryNavigation from './PrimaryNavigation';
import RealtimeStatusBadge from './RealtimeStatusBadge';
import ThemeToggle from './ThemeToggle';

const OPERATIONAL_ROUTES = new Set(['/pets-do-dia', '/agenda', '/motorista', '/mapa']);

type AppShellProps = {
  theme: Theme;
  onToggleTheme: () => void;
  children: ReactNode;
};

export default function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  const { refresh, state } = useAppStateContext();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const showRealtimeStatus = OPERATIONAL_ROUTES.has(pathname);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const openRegistration = useCallback(() => {
    // Non-operational screens such as Dashboard do not poll GET /api/records.
    if (state === null) refresh();
    setRegistrationOpen(true);
  }, [refresh, state]);
  const closeRegistration = useCallback(() => setRegistrationOpen(false), []);

  const handleCreated = useCallback(() => {
    refresh();
    setAnnouncement('Cadastro salvo.');
  }, [refresh]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }, [loggingOut, logout, navigate]);

  useEffect(() => {
    if (!announcement) return;
    const timeoutId = window.setTimeout(() => setAnnouncement(null), 4000);
    return () => window.clearTimeout(timeoutId);
  }, [announcement]);

  return (
    <>
      <div className="app-shell">
        <aside className="app-sidebar">
          <div className="brand-row">
            <span className="brand">PetRoute</span>
          </div>

          <PrimaryNavigation />

          <div className="sidebar-footer">
            <button
              type="button"
              className="primary-button global-create-button"
              onClick={openRegistration}
            >
              <span aria-hidden="true">+</span>
              <span>Cadastrar</span>
            </button>
            {showRealtimeStatus && <RealtimeStatusBadge />}
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <div className="sidebar-account" aria-label="Conta">
              {user && (
                <p className="sidebar-account-email" title={user.email}>
                  {user.email}
                </p>
              )}
              <button
                type="button"
                className="secondary-button sidebar-logout-button"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
              >
                {loggingOut ? 'Saindo...' : 'Sair'}
              </button>
            </div>
          </div>
        </aside>

        <main className="main-content" id="main-content">
          {children}
        </main>
      </div>

      <PetRegistrationModal
        open={registrationOpen}
        onClose={closeRegistration}
        onCreated={handleCreated}
      />

      {announcement && (
        <p className="app-toast form-success" role="status">
          {announcement}
        </p>
      )}
    </>
  );
}
