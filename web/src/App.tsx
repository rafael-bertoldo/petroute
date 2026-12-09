import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { AppStateProvider } from './hooks/AppStateProvider';
import DashboardPage from './pages/DashboardPage';
import DriverPage from './pages/DriverPage';
import FuturePage from './pages/FuturePage';
import ReceptionPage from './pages/ReceptionPage';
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
            <Route path="/recepcao" element={<ReceptionPage />} />
            <Route path="/motorista" element={<DriverPage />} />
            <Route path="/futuro" element={<FuturePage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AppShell>
      </AppStateProvider>
    </BrowserRouter>
  );
}
