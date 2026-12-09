import type { Theme } from '../theme';

type ThemeToggleProps = {
  theme: Theme;
  onToggle: () => void;
};

export default function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const label = theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro';

  return (
    <button
      type="button"
      className="theme-toggle-button toggle-button"
      aria-label={label}
      aria-pressed={theme === 'dark'}
      title={label}
      onClick={onToggle}
    >
      <span aria-hidden="true">{theme === 'dark' ? '☀' : '🌙'}</span>
      <span className="theme-toggle-label">{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
    </button>
  );
}
