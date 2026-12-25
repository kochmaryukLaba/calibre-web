import { Outlet } from 'react-router';
import { Header } from './Header.tsx';

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
      <footer className="border-t border-line bg-surface/60">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            Calibre Studio — Demo project (fictional mechanical watch atelier)
          </span>
          <span className="font-mono tabular-nums">
            Studio hours: 10:00–19:00 UTC · Prices in USD
          </span>
        </div>
      </footer>
    </div>
  );
}
