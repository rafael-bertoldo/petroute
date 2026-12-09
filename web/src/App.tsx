import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { AppStateProvider } from './hooks/AppStateProvider';
import AgendaPage from './pages/AgendaPage';
import DashboardPage from './pages/DashboardPage';
import DriverPage from './pages/DriverPage';
import MapPage from './pages/MapPage';
import PetsDoDiaPage from './pages/PetsDoDiaPage';
import { applyTheme, getInitialTheme, type Theme } from './theme';

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    applyTheme(nextTheme, true);
  };

  return (
    <BrowserRouter>
      <AppStateProvider>
        <AppShell theme={theme} onToggleTheme={toggleTheme}>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/pets-do-dia" element={<PetsDoDiaPage />} />
            <Route path="/agenda" element={<AgendaPage />} />
            <Route path="/motorista" element={<DriverPage />} />
            <Route path="/mapa" element={<MapPage />} />
            <Route path="/recepcao" element={<Navigate to="/pets-do-dia" replace />} />
            <Route path="/futuro" element={<Navigate to="/mapa" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AppShell>
      </AppStateProvider>
    </BrowserRouter>
  );
}
