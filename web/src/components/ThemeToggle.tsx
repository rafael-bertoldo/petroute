import type { Theme } from '../theme';
import { MoonIcon, SunIcon } from './icons';

type ThemeToggleProps = {
  theme: Theme;
  onToggle: () => void;
};

export default function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const label = theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro';
  const Icon = theme === 'dark' ? SunIcon : MoonIcon;

  return (
    <button
      type="button"
      className="theme-toggle-button toggle-button"
      aria-label={label}
      aria-pressed={theme === 'dark'}
      title={label}
      onClick={onToggle}
    >
      <Icon className="theme-toggle-icon" />
      <span className="theme-toggle-label">{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
    </button>
  );
}
