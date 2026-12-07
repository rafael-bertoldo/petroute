// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, getInitialTheme, THEME_STORAGE_KEY } from './theme';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.classList.remove('dark');
  document.documentElement.style.removeProperty('color-scheme');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('theme initialization', () => {
  it('uses a persisted theme before the system preference', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));

    expect(getInitialTheme()).toBe('dark');
  });

  it('uses prefers-color-scheme when there is no persisted theme', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));

    expect(getInitialTheme()).toBe('dark');
  });

  it('applies and persists a selected theme on documentElement', () => {
    applyTheme('dark', true);

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});
