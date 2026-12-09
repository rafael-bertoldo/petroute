import { NavLink } from 'react-router-dom';
import { CompassIcon, DashboardIcon, DriverIcon, ReceptionIcon } from './icons';

const DESTINATIONS = [
  { to: '/dashboard', label: 'Dashboard', Icon: DashboardIcon },
  { to: '/recepcao', label: 'Recepção', Icon: ReceptionIcon },
  { to: '/motorista', label: 'Motorista', Icon: DriverIcon },
  { to: '/futuro', label: 'Em breve', Icon: CompassIcon },
] as const;

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'primary-nav-link primary-nav-link-active' : 'primary-nav-link';
}

export default function PrimaryNavigation() {
  return (
    <nav className="primary-nav" aria-label="Navegação principal">
      <ul className="primary-nav-list">
        {DESTINATIONS.map(({ to, label, Icon }) => (
          <li key={to}>
            <NavLink to={to} className={navLinkClass}>
              <Icon className="primary-nav-icon" />
              <span className="primary-nav-label">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
