import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { canOpenPage, type WorkshopPage } from '../../domain/staff.ts';
import type { StaffIdentity } from '../../domain/types.ts';
import { Button } from '../ui/Button.tsx';

/** The workshop opens after a visitor has chosen who they are. */
export function WorkshopGate() {
  const { snapshot } = useData();
  const staff = snapshot?.staff ?? null;
  const contentRef = useRef<HTMLDivElement>(null);
  const signedIn = snapshot ? staff !== null : null;
  const wasSignedIn = useRef(signedIn);

  // The pressed button is gone after signing in or out, so start at the new heading.
  // An order opened by a link takes the focus itself.
  useEffect(() => {
    const before = wasSignedIn.current;
    wasSignedIn.current = signedIn;
    if (before === null || signedIn === null || before === signedIn) return;
    const heading = contentRef.current?.querySelector('h1');
    if (!heading || document.activeElement !== document.body) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [signedIn]);

  return (
    <div ref={contentRef} className="[&_h1]:outline-none">
      <GateContent />
    </div>
  );
}

function GateContent() {
  const { source, snapshot, connecting, loading } = useData();
  const { pathname } = useLocation();
  const staff = snapshot?.staff ?? null;

  if (!staff) {
    if (loading || connecting) {
      return <div className="py-12 text-sm text-muted">Opening the workshop…</div>;
    }
    return snapshot ? <SignIn /> : <Outlet />;
  }

  const page = (pathname.split('/')[2] || 'orders') as WorkshopPage;
  if (!canOpenPage(staff, page)) {
    return (
      <div className="max-w-xl space-y-5 py-10">
        <h1 className="font-display text-4xl font-medium text-text">
          {page === 'overview' ? 'Only the owner sees this page' : 'The front desk keeps the client list'}
        </h1>
        <p className="text-sm text-muted">
          {page === 'overview'
            ? 'It shows revenue and the workload of the whole team.'
            : 'A watchmaker finds the client of each order in the order itself.'}
        </p>
        <Button onClick={() => void source.signOut()}>Sign in as someone else</Button>
      </div>
    );
  }
  return <Outlet />;
}

function SignIn() {
  const { source, catalog } = useData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const people: { name: string; detail: string; staff: StaffIdentity }[] = [
    {
      name: 'Owner',
      detail: 'Revenue, every order and the whole team',
      staff: { role: 'owner', watchmakerId: null },
    },
    {
      name: 'Front desk',
      detail: 'Bookings, prices, clients and handover',
      staff: { role: 'reception', watchmakerId: null },
    },
    ...catalog.watchmakers.map((w) => ({
      name: w.name,
      detail: w.title,
      staff: { role: 'watchmaker' as const, watchmakerId: w.id },
    })),
  ];

  const enter = async (staff: StaffIdentity) => {
    setBusy(true);
    setError(null);
    try {
      await source.signIn(staff);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signing in did not work.');
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-x-20 gap-y-10 py-6 lg:grid-cols-[1fr_1.1fr] lg:py-16">
      <div>
        <h1 className="font-display text-5xl font-medium leading-none text-text sm:text-6xl">
          Who is at work?
        </h1>
        <p className="mt-5 max-w-[42ch] text-sm leading-relaxed text-muted">
          Everyone sees their own workshop. The owner sees the numbers, a watchmaker
          sees their bench.
        </p>
        <p className="mt-3 max-w-[42ch] text-sm leading-relaxed text-muted">
          This is a demo, so there is no password.
        </p>
        {error && (
          <p role="alert" className="mt-4 text-sm text-status-cancelled">
            {error}
          </p>
        )}
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {people.map((person) => (
          <li key={person.name}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void enter(person.staff)}
              className="group flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left disabled:cursor-default disabled:opacity-60"
            >
              <span>
                <span className="block font-display text-2xl font-medium text-text transition-colors group-hover:text-brass">
                  {person.name}
                </span>
                <span className="mt-0.5 block text-sm text-muted">{person.detail}</span>
              </span>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-brass"
                aria-hidden="true"
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
