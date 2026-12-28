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
  {
    to: '/mapa',
    label: 'Mapa em tempo real',
    shortLabel: 'Mapa',
    Icon: MapIcon,
    ariaLabel: 'Mapa em tempo real',
  },
  {
    to: '/configuracoes',
    label: 'Configurações',
    shortLabel: 'Config',
    Icon: SettingsIcon,
    ariaLabel: 'Configurações',
  },
] as const;

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? 'primary-nav-link primary-nav-link-active' : 'primary-nav-link';
}

export default function PrimaryNavigation() {
  return (
    <nav className="primary-nav" aria-label="Navegação principal">
      <ul className="primary-nav-list">
        {DESTINATIONS.filter((destination) => !('hidden' in destination && destination.hidden)).map(
          (destination) => {
            const { to, label, Icon } = destination;
            const shortLabel =
              'shortLabel' in destination && typeof destination.shortLabel === 'string'
                ? destination.shortLabel
                : label;
            const ariaLabel =
              'ariaLabel' in destination && typeof destination.ariaLabel === 'string'
                ? destination.ariaLabel
                : label;
            return (
              <li key={to}>
                <NavLink to={to} className={navLinkClass} aria-label={ariaLabel}>
                  <Icon className="primary-nav-icon" />
                  <span className="primary-nav-label primary-nav-label--long">{label}</span>
                  <span className="primary-nav-label primary-nav-label--short" aria-hidden="true">
                    {shortLabel}
                  </span>
                </NavLink>
              </li>
            );
          },
        )}
      </ul>
    </nav>
  );
}
