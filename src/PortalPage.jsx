import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import './sign-in.css';

const illustrations = import.meta.glob('./assets/illustrations/**/*.webp', {
  eager: true,
  import: 'default',
});

export function PortalArt({ role, portrait = false }) {
  const name = { admin: 'administrator', lab: 'laboratory' }[role.id] || role.id;
  const folder = portrait ? 'people/' : '';
  const src = illustrations['./assets/illustrations/' + folder + name + '.webp'];
  return <img className={portrait ? 'signin-art' : 'portal-art'} src={src}
    alt="" width="1536" height="1024" />;
}

function preferredTheme() {
  try {
    return localStorage.getItem('nexcare.theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(preferredTheme);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('nexcare.theme', next);
    } catch {
      // The current page still supports switching when storage is blocked.
    }
  }
  return [theme, toggleTheme];
}

export function ThemeToggle({theme, onToggle}) {
  const dark = theme === 'dark';
  return <button className="theme-toggle" type="button" onClick={onToggle}
    aria-label={dark ? 'Use light theme' : 'Use dark theme'}>
    {dark ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
  </button>;
}

export function PortalPage({ className, header, children }) {
  const [theme, toggleTheme] = useTheme();
  return (
    <main className={'entry-page ' + className} data-theme={theme}>
      <header>
        {header}
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </header>
      {children}
    </main>
  );
}
