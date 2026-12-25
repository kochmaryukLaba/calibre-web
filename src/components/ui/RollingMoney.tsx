import { useEffect, useRef, useState } from 'react';
import { formatCurrency } from '../../domain/format.ts';

interface RollingMoneyProps {
  value: number;
  currency?: string;
  className?: string;
}

/**
 * Smoothly rolls integer currency totals over 220ms (respects prefers-reduced-motion).
 */
export function RollingMoney({
  value,
  currency = 'USD',
  className = '',
}: RollingMoneyProps) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const from = currentRef.current;
    if (from === value) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      currentRef.current = value;
      const id = window.requestAnimationFrame(() => setDisplay(value));
      return () => window.cancelAnimationFrame(id);
    }

    const start = performance.now();
    const duration = 220;
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {formatCurrency(display, currency)}
    </span>
  );
}
