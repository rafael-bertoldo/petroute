import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import ProtectedRoute from './components/ProtectedRoute';
import { AppStateProvider } from './hooks/AppStateProvider';
import { AuthProvider } from './hooks/AuthProvider';
import AgendaPage from './pages/AgendaPage';
import DashboardPage from './pages/DashboardPage';
import DriverPage from './pages/DriverPage';
import DriversPage from './pages/DriversPage';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import MapPage from './pages/MapPage';
import PetsDoDiaPage from './pages/PetsDoDiaPage';
import SettingsPage from './pages/SettingsPage';
import SignupPage from './pages/SignupPage';
import CepAddressDemoPage from './pages/CepAddressDemoPage';
import { applyTheme, getInitialTheme, type Theme } from './theme';

function ProtectedApp() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    applyTheme(nextTheme, true);
  };

  return (
    <ProtectedRoute>
      <AppStateProvider>
        <AppShell theme={theme} onToggleTheme={toggleTheme}>
          <Routes>
            <Route path="/" element={<Navigate to="/agenda" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/pets-do-dia" element={<PetsDoDiaPage />} />
            <Route path="/agenda" element={<AgendaPage />} />
            <Route path="/motorista" element={<DriverPage />} />
            <Route path="/motoristas" element={<DriversPage />} />
            <Route path="/mapa" element={<MapPage />} />
            <Route path="/configuracoes" element={<SettingsPage />} />
            <Route path="/recepcao" element={<Navigate to="/pets-do-dia" replace />} />
            <Route path="/futuro" element={<Navigate to="/mapa" replace />} />
            <Route path="*" element={<Navigate to="/agenda" replace />} />
          </Routes>
        </AppShell>
      </AppStateProvider>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/cadastro" element={<SignupPage />} />
          {import.meta.env.DEV ? <Route path="/dev/cep-address" element={<CepAddressDemoPage />} /> : null}
          <Route path="/*" element={<ProtectedApp />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
