import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { Check, ChevronDown, Copy, LogOut, RotateCcw, Radio } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { Button } from '../ui/Button.tsx';
import { canOpenPage, staffName } from '../../domain/staff.ts';
import { QuickSearch } from '../search/QuickSearch.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

export function Header() {
  const { source, catalog, snapshot, resetDemo } = useData();
  const location = useLocation();
  const navigate = useNavigate();

  const isWorkshop = location.pathname.startsWith('/workshop');
  const staff = snapshot?.staff ?? null;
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
      await navigator.clipboard.writeText(
        `${window.location.origin}${import.meta.env.BASE_URL}workshop?demo=${pairCode}`,
      );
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

  const workshopTabClass = ({ isActive }: { isActive: boolean }) =>
    `flex h-11 items-center border-b-2 text-sm transition-colors ${
      isActive
        ? 'border-brass text-text font-medium'
        : 'border-transparent text-muted hover:text-text'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.04] bg-bg/75 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-2 px-3 sm:px-8">
          {/* Left: Minimal brand mark */}
          <Link
            to="/"
            className="flex items-center gap-1.5 text-text hover:text-brass transition-colors shrink-0"
            aria-label="Calibre Studio, home"
          >
            <span className="font-display text-lg font-semibold tracking-[0.12em] sm:text-xl sm:tracking-[0.16em]">
              CALIBRE
            </span>
            <span
              className="inline-block h-1.5 w-1.5 rounded-full bg-ruby shrink-0"
              aria-hidden="true"
            />
          </Link>

          {/* Center (Desktop Client Role): Direct navigation to Services, Tracker & Book */}
          {!isWorkshop && (
            <nav
              aria-label="Client navigation"
              className="hidden md:flex items-center gap-6 text-xs font-medium"
            >
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  isActive
                    ? 'text-text'
                    : 'text-muted hover:text-text transition-colors'
                }
              >
                Atelier
              </NavLink>
              <NavLink
                to="/services"
                className={({ isActive }) =>
                  isActive
                    ? 'text-text'
                    : 'text-muted hover:text-text transition-colors'
                }
              >
                Services
              </NavLink>
              <NavLink
                to="/track"
                className={({ isActive }) =>
                  isActive
                    ? 'text-text'
                    : 'text-muted hover:text-text transition-colors'
                }
              >
                Track Order
              </NavLink>
              <NavLink
                to="/book"
                className={({ isActive }) =>
                  isActive
                    ? 'text-text'
                    : 'text-muted hover:text-text transition-colors'
                }
              >
                Book
              </NavLink>
            </nav>
          )}

          {/* Right: Role switch + Demo menu */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Workspace role"
              className="inline-flex rounded-[6px] p-0.5"
            >
              <button
                type="button"
                aria-pressed={!isWorkshop}
                onClick={() => navigate('/')}
                className={`rounded-[4px] px-2 py-1 sm:px-3 text-xs font-medium transition-colors cursor-pointer ${
                  !isWorkshop
                    ? 'bg-raised text-text'
                    : 'text-muted hover:text-text'
                }`}
              >
                Client
              </button>
              <button
                type="button"
                aria-pressed={isWorkshop}
                onClick={() => navigate('/workshop')}
                className={`rounded-[4px] px-2 py-1 sm:px-3 text-xs font-medium transition-colors cursor-pointer ${
                  isWorkshop
                    ? 'bg-raised text-text'
                    : 'text-muted hover:text-text'
                }`}
              >
                Workshop
              </button>
            </div>

            <div className="relative" ref={menuRef}>
              <Button
                variant="ghost"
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
                <ChevronDown
                  className="h-3.5 w-3.5 text-muted"
                  aria-hidden="true"
                />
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
                      <Radio
                        className="h-3 w-3 text-brass"
                        aria-hidden="true"
                      />
                      {isCloud ? 'Cloud' : 'This browser'}
                    </span>
                  </div>

                  {isCloud && (
                    <div className="mt-3 rounded-[6px] border border-line bg-bg p-3">
                      <div className="text-[11px] text-muted">
                        Open on another device
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <code className="font-mono text-base font-medium tracking-[0.18em] text-brass tabular-nums">
                          {pairCode}
                        </code>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleCopyCode}
                          aria-label="Copy a link to this session"
                        >
                          {copied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-status-ready" />
                              <span className="text-status-ready">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy link</span>
                            </>
                          )}
                        </Button>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-muted">
                        Changes appear on both devices at once.
                      </p>
                    </div>
                  )}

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

        {/* Workshop sub-navigation bar (only in Workshop role) */}
        {isWorkshop && !staff ? null : isWorkshop && staff ? (
          <nav
            aria-label="Workshop sections"
            className="mx-auto flex max-w-[1320px] gap-4 border-t border-line/70 px-4 sm:gap-6 sm:px-8"
          >
            <NavLink to="/workshop" end className={workshopTabClass}>
              Orders
            </NavLink>
            <NavLink to="/workshop/schedule" className={workshopTabClass}>
              Schedule
            </NavLink>
            {canOpenPage(staff, 'overview') && (
              <NavLink to="/workshop/overview" className={workshopTabClass}>
                Overview
              </NavLink>
            )}
            {canOpenPage(staff, 'clients') && (
              <NavLink to="/workshop/clients" className={workshopTabClass}>
                Clients
              </NavLink>
            )}
            <div className="-mr-3 ml-auto flex">
              <QuickSearch />
              <button
                type="button"
                onClick={() => void source.signOut()}
                aria-label={`Sign out, ${staffName(staff, catalog.watchmakers)}`}
                title="Sign out"
                className="inline-flex h-11 min-w-9 cursor-pointer items-center justify-center gap-2 text-xs text-muted transition-colors hover:text-text sm:px-3"
              >
                <span className="hidden sm:inline">
                  {staffName(staff, catalog.watchmakers)}
                </span>
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </nav>
        ) : (
          <nav
            aria-label="Mobile client sections"
            className="mx-auto flex md:hidden max-w-[1320px] gap-5 overflow-x-auto border-t border-line/60 px-4"
          >
            <NavLink to="/" end className={workshopTabClass}>
              Atelier
            </NavLink>
            <NavLink to="/services" className={workshopTabClass}>
              Services
            </NavLink>
            <NavLink to="/track" className={workshopTabClass}>
              Track Order
            </NavLink>
            <NavLink to="/book" className={workshopTabClass}>
              Book
            </NavLink>
          </nav>
        )}
      </header>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset demo session?"
        description="This will restore the initial sample orders, clients, and timegrapher readings in this session. Any custom bookings you created will be cleared."
        confirmLabel="Reset demo"
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </>
  );
}
