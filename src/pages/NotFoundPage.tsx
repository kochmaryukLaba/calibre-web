import { useLocation } from 'react-router';
import { LinkButton } from '../components/ui/Button.tsx';

export function NotFoundPage() {
  const { pathname } = useLocation();

  return (
    <div className="mx-auto max-w-xl py-16 text-center sm:py-28">
      <h1 className="font-display text-5xl font-semibold text-text sm:text-6xl">
        A missing part.
      </h1>
      <p className="mt-4 text-base text-muted">
        There is no page at{' '}
        <span className="break-all font-mono text-sm text-text">{pathname}</span>.
        The link may be old or mistyped.
      </p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <LinkButton to="/" variant="primary">Go to the home page</LinkButton>
        <LinkButton to="/track" variant="secondary">
          Track an order
        </LinkButton>
      </div>
    </div>
  );
}
