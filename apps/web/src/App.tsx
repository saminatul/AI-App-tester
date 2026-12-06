import { useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { LogoMark, MoonIcon, SunIcon } from './components/ui';
import { ConnectPage } from './pages/ConnectPage';
import { RunPage } from './pages/RunPage';

export function App() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-4 px-4 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5 text-[17px] font-bold tracking-tight text-ink">
            <LogoMark className="h-8 w-8" />
            AI App Tester
          </Link>
          <p className="hidden text-sm text-mist md:block">Paste a URL. Get proof, a score, and a ship-or-block decision.</p>
          <nav className="ml-auto flex items-center gap-1">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `rounded-md px-3 py-2 text-sm font-medium hover:bg-sunk ${isActive ? 'text-accent' : 'text-ink'}`
              }
            >
              New test
            </NavLink>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<ConnectPage />} />
        <Route path="/runs/:id" element={<RunPage />} />
      </Routes>
    </div>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

  function toggle() {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      /* storage can be blocked; the toggle still works for this tab */
    }
    setDark(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label={dark ? 'Use light mode' : 'Use dark mode'}
      title={dark ? 'Use light mode' : 'Use dark mode'}
      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-card text-ink hover:bg-sunk"
    >
      {dark ? <SunIcon className="h-4 w-4" /> : <MoonIcon className="h-4 w-4" />}
    </button>
  );
}
