import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { Check, ChevronDown, Copy, RotateCcw, Radio } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

export function Header() {
  const { snapshot, resetDemo } = useData();
  const location = useLocation();
  const navigate = useNavigate();

  const isWorkshop = location.pathname.startsWith('/workshop');
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const pairCode = snapshot?.session.pairCode ?? '--------';
  const isCloud = snapshot?.mode === 'cloud';

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(pairCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleConfirmReset = async () => {
    setConfirmResetOpen(false);
    setMenuOpen(false);
    await resetDemo();
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-2.5 py-1.5 text-xs font-medium rounded-[6px] transition-colors whitespace-nowrap ${
      isActive
        ? 'text-brass bg-brass-soft'
        : 'text-muted hover:text-text hover:bg-raised/60'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left: Brand + Desktop sub-navigation */}
          <div className="flex items-center gap-4 sm:gap-6 min-w-0">
            <Link
              to="/"
              className="flex items-center gap-1.5 sm:gap-2 text-text hover:text-brass transition-colors shrink-0"
            >
              <span
                className="inline-block h-2 w-2 rounded-full bg-ruby shrink-0"
                aria-hidden="true"
              />
              <span className="font-display text-lg font-semibold tracking-[0.1em] sm:text-xl sm:tracking-[0.14em]">
                CALIBRE
              </span>
            </Link>

            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1"
            >
              {isWorkshop ? (
                <>
                  <NavLink to="/workshop" end className={navLinkClass}>
                    Orders
                  </NavLink>
                  <NavLink to="/workshop/overview" className={navLinkClass}>
                    Overview
                  </NavLink>
                  <NavLink to="/workshop/clients" className={navLinkClass}>
                    Clients
                  </NavLink>
                </>
              ) : (
                <>
                  <NavLink to="/" end className={navLinkClass}>
                    Studio
                  </NavLink>
                  <NavLink to="/book" className={navLinkClass}>
                    Book Service
                  </NavLink>
                </>
              )}
            </nav>
          </div>

          {/* Right: Role switch + Demo menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              role="group"
              aria-label="Workspace role"
              className="inline-flex rounded-[6px] border border-line bg-bg p-0.5"
            >
              <button
                type="button"
                aria-pressed={!isWorkshop}
                onClick={() => navigate('/')}
                className={`rounded-[4px] px-2 py-1 sm:px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  !isWorkshop
                    ? 'bg-brass text-bg'
                    : 'text-muted hover:text-text'
                }`}
              >
                Client
              </button>
              <button
                type="button"
                aria-pressed={isWorkshop}
                onClick={() => navigate('/workshop')}
                className={`rounded-[4px] px-2 py-1 sm:px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  isWorkshop
                    ? 'bg-brass text-bg'
                    : 'text-muted hover:text-text'
                }`}
              >
                Workshop
              </button>
            </div>

            <div className="relative" ref={menuRef}>
              <Button
                variant="secondary"
                size="sm"
                className="px-2 sm:px-3"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isCloud ? 'bg-status-ready' : 'bg-brass'
                  }`}
                  aria-hidden="true"
                />
                <span>Demo</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              </Button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 rounded-[10px] border border-line bg-surface p-4 shadow-2xl"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted">
                      Session Status
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-raised px-2 py-0.5 font-mono text-[11px] text-text">
                      <Radio className="h-3 w-3 text-brass" aria-hidden="true" />
                      {isCloud ? 'Cloud' : 'Local demo'}
                    </span>
                  </div>

                  <div className="mt-3 rounded-[6px] border border-line bg-bg p-3">
                    <div className="text-[11px] text-muted">
                      Desktop Pair Code (8-char)
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <code className="font-mono text-base font-medium tracking-[0.18em] text-brass tabular-nums">
                        {pairCode}
                      </code>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleCopyCode}
                        aria-label="Copy session pair code"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-status-ready" />
                            <span className="text-status-ready">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-muted">
                    <span>Demo project · UTC time</span>
                    <span className="font-mono tabular-nums">
                      rev.{snapshot?.session.revision ?? 0}
                    </span>
                  </div>

                  <div className="mt-4 border-t border-line pt-3">
                    <Button
                      variant="danger"
                      size="sm"
                      className="w-full"
                      onClick={() => setConfirmResetOpen(true)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Reset demo
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile sub-navigation bar (<= md) */}
        <nav
          aria-label="Section navigation"
          className="flex md:hidden items-center gap-1 border-t border-line/70 px-4 py-1.5 overflow-x-auto"
        >
          {isWorkshop ? (
            <>
              <NavLink to="/workshop" end className={navLinkClass}>
                Orders
              </NavLink>
              <NavLink to="/workshop/overview" className={navLinkClass}>
                Overview
              </NavLink>
              <NavLink to="/workshop/clients" className={navLinkClass}>
                Clients
              </NavLink>
            </>
          ) : (
            <>
              <NavLink to="/" end className={navLinkClass}>
                Studio
              </NavLink>
              <NavLink to="/book" className={navLinkClass}>
                Book Service
              </NavLink>
            </>
          )}
        </nav>
      </header>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset demo session?"
        description="This will restore the initial sample orders, clients, and timegrapher readings in this browser session. Any custom bookings you created will be cleared."
        confirmLabel="Reset demo"
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </>
  );
}
