import { useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'mbft-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getTheme(): ThemeChoice {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** Apply the saved choice (or the phone's setting) to <html>. */
export function applyTheme(choice: ThemeChoice = getTheme()) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f172a' : '#0284c7');
}

/** Keep following the phone's setting while the choice is "system". */
export function watchSystemTheme() {
  media().addEventListener('change', () => getTheme() === 'system' && applyTheme());
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeChoice>(getTheme);
  useEffect(() => {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
    applyTheme(theme);
  }, [theme]);
  return [theme, setTheme] as const;
}
