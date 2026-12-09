import type { ReactNode } from 'react';
import type { Theme } from '../theme';
import PrimaryNavigation from './PrimaryNavigation';
import ThemeToggle from './ThemeToggle';

type AppShellProps = {
  theme: Theme;
  onToggleTheme: () => void;
  children: ReactNode;
};

export default function AppShell({ theme, onToggleTheme, children }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="app-sidebar">
        <div className="brand-row">
          <span className="brand">PetRoute</span>
        </div>

        <PrimaryNavigation />

        <div className="sidebar-footer">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </aside>

      <main className="main-content" id="main-content">
        {children}
      </main>
    </div>
  );
}
