import { useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import DriverPage from './pages/DriverPage';
import ReceptionPage from './pages/ReceptionPage';
import { applyTheme, getInitialTheme, type Theme } from './theme';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'nav-link nav-link-active' : 'nav-link';
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    applyTheme(nextTheme, true);
  };

  return (
    <BrowserRouter>
      <div className="app-shell">
        <header className="site-header">
          <div className="header-inner">
            <span className="brand">PetRoute</span>
            <div className="header-actions">
              <nav className="main-nav" aria-label="Navegação principal">
                <NavLink to="/recepcao" className={navLinkClass}>Recepção</NavLink>
                <NavLink to="/motorista" className={navLinkClass}>Motorista</NavLink>
              </nav>
              <button
                type="button"
                className="theme-toggle-button toggle-button"
                aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
                aria-pressed={theme === 'dark'}
                title={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
                onClick={toggleTheme}
              >
                <span aria-hidden="true">{theme === 'dark' ? '☀' : '🌙'}</span>
                <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="main-content">
          <Routes>
            <Route path="/" element={<Navigate to="/recepcao" replace />} />
            <Route path="/recepcao" element={<ReceptionPage />} />
            <Route path="/motorista" element={<DriverPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
