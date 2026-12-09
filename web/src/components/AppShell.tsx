import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAppStateContext } from '../hooks/AppStateProvider';
import type { Theme } from '../theme';
import PetRegistrationModal from './PetRegistrationModal';
import PrimaryNavigation from './PrimaryNavigation';
import ThemeToggle from './ThemeToggle';

type AppShellProps = {
  theme: Theme;
  onToggleTheme: () => void;
  children: ReactNode;
};

export default function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  const { refresh } = useAppStateContext();
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);

  const openRegistration = useCallback(() => setRegistrationOpen(true), []);
  const closeRegistration = useCallback(() => setRegistrationOpen(false), []);

  const handleCreated = useCallback(() => {
    refresh();
    setAnnouncement('Cadastro salvo.');
  }, [refresh]);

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
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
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
