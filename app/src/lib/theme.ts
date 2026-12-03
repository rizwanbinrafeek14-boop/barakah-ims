import { useEffect, useState } from 'react';
import { safeLocal } from './utils';

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    safeLocal('bims_theme', dark ? 'dark' : 'light');
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0a1325' : '#0f1f3d');
  }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}
