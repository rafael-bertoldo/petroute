import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import DriverPage from './pages/DriverPage';
import ReceptionPage from './pages/ReceptionPage';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'nav-link nav-link-active' : 'nav-link';
}

export default function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <header className="site-header">
          <div className="header-inner">
            <span className="brand">PetRoute</span>
            <nav className="main-nav" aria-label="Navegação principal">
              <NavLink to="/recepcao" className={navLinkClass}>Recepção</NavLink>
              <NavLink to="/motorista" className={navLinkClass}>Motorista</NavLink>
            </nav>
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
