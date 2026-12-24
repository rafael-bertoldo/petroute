import { NavLink } from 'react-router-dom';
import { AgendaIcon, DashboardIcon, DriverIcon, MapIcon, PetsIcon, ReceptionIcon, SettingsIcon } from './icons';

const DESTINATIONS = [
  { to: '/dashboard', label: 'Dashboard', Icon: DashboardIcon },
  // Keep the destination entry so /pets-do-dia can be re-enabled in the sidebar later.
  { to: '/pets-do-dia', label: 'Pets do dia', Icon: PetsIcon, hidden: true },
  { to: '/agenda', label: 'Agenda', Icon: AgendaIcon },
  // Keep the destination entry so /motorista can be re-enabled in the sidebar later.
  { to: '/motorista', label: 'Motorista', Icon: DriverIcon, hidden: true },
  { to: '/motoristas', label: 'Motoristas', Icon: ReceptionIcon },
  { to: '/mapa', label: 'Mapa em tempo real', Icon: MapIcon },
  { to: '/configuracoes', label: 'Configurações', Icon: SettingsIcon },
] as const;

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'primary-nav-link primary-nav-link-active' : 'primary-nav-link';
}

export default function PrimaryNavigation() {
  return (
    <nav className="primary-nav" aria-label="Navegação principal">
      <ul className="primary-nav-list">
        {DESTINATIONS.filter((destination) => !('hidden' in destination && destination.hidden)).map(
          ({ to, label, Icon }) => (
            <li key={to}>
              <NavLink to={to} className={navLinkClass}>
                <Icon className="primary-nav-icon" />
                <span className="primary-nav-label">{label}</span>
              </NavLink>
            </li>
          ),
        )}
      </ul>
    </nav>
  );
}
