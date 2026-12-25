import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Header } from './Header.tsx';

export function AppLayout() {
  const { pathname } = useLocation();
  const isFullBleed = pathname === '/';

  useEffect(() => {
    void window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <Header />
      {isFullBleed ? (
        <main className="flex-1">
          <Outlet />
        </main>
      ) : (
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <Outlet />
        </main>
      )}
      <footer className="bg-gradient-to-t from-surface/50 to-transparent">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-1 px-4 py-6 text-xs text-muted/80 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>
            Calibre Studio — Demo project. Fictional mechanical watch atelier;
            bookings stay in your demo session.
          </span>
          <span className="font-mono tabular-nums">
            Studio hours: 10:00–19:00 UTC · USD
          </span>
        </div>
      </footer>
    </div>
  );
}
