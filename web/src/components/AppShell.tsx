import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { addressUnlocatedSaveNotice } from '../addressUnlocated';
import { useAppStateContext } from '../hooks/AppStateProvider';
import { useAuth } from '../hooks/AuthProvider';
import type { Theme } from '../theme';
import type { PetRecord } from '../types';
import PetRegistrationModal from './PetRegistrationModal';
import PrimaryNavigation from './PrimaryNavigation';
import RealtimeReconnectModal from './RealtimeReconnectModal';
import ThemeToggle from './ThemeToggle';

type AppShellProps = {
  theme: Theme;
  onToggleTheme: () => void;
  children: ReactNode;
};

export default function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  const { refresh, state } = useAppStateContext();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [announcementWarning, setAnnouncementWarning] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const hideBrandBackdrop = location.pathname.startsWith('/mapa');

  const openRegistration = useCallback(() => {
    // Non-operational screens such as Dashboard do not poll GET /api/records.
    if (state === null) refresh();
    setRegistrationOpen(true);
  }, [refresh, state]);
  const closeRegistration = useCallback(() => setRegistrationOpen(false), []);

  const handleCreated = useCallback((created: PetRecord) => {
    refresh();
    const unlocatedNotice = addressUnlocatedSaveNotice(created);
    if (unlocatedNotice) {
      setAnnouncement(unlocatedNotice);
      setAnnouncementWarning(true);
      return;
    }
    setAnnouncement('Cadastro salvo.');
    setAnnouncementWarning(false);
  }, [refresh]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      navigate('/', { replace: true });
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
      <div className={`app-shell${hideBrandBackdrop ? ' app-shell--no-brand-bg' : ''}`}>
        <aside className="app-sidebar">
          <div className="brand-row">
            <Link className="brand" to="/agenda" aria-label="PetRoute — ir para a Agenda">
              <img
                className="brand-logo"
                src="/brand/logo-mark-128.png"
                width={40}
                height={40}
                alt=""
                decoding="async"
              />
              <span className="brand-name">PetRoute</span>
            </Link>
          </div>

          <PrimaryNavigation />

          <div className="sidebar-footer">
            <button
              type="button"
              className="primary-button global-create-button"
              onClick={openRegistration}
              aria-label="Cadastrar"
            >
              <span aria-hidden="true">+</span>
              <span className="global-create-label" aria-hidden="true">
                Cadastrar
              </span>
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <div className="sidebar-account" aria-label="Conta">
              {user && (
                <details className="sidebar-account-menu">
                  <summary className="sidebar-account-menu-summary">Conta</summary>
                  <p className="sidebar-account-email" title={user.email}>
                    {user.email}
                  </p>
                </details>
              )}
              {user && (
                <p className="sidebar-account-email sidebar-account-email--desktop" title={user.email}>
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

      <RealtimeReconnectModal />

      {announcement && (
        <p
          className={`app-toast ${announcementWarning ? 'field-warning' : 'form-success'}`}
          role="status"
        >
          {announcement}
        </p>
      )}
    </>
  );
}
