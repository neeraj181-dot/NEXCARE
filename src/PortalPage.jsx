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

export function PortalPage({ className, header, children }) {
  const [theme, setTheme] = useState(preferredTheme);
  const dark = theme === 'dark';

  function toggleTheme() {
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('nexcare.theme', next);
    } catch {
      // The current page still supports switching when storage is blocked.
    }
  }

  return (
    <main className={'entry-page ' + className} data-theme={theme}>
      <header>
        {header}
        <button type="button" onClick={toggleTheme} aria-label={dark ? 'Use light theme' : 'Use dark theme'}>
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      {children}
    </main>
  );
}
