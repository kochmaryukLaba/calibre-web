const currencyFormatters = new Map<string, Intl.NumberFormat>();

function getCurrencyFormatter(currency: string): Intl.NumberFormat {
  let formatter = currencyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    currencyFormatters.set(currency, formatter);
  }
  return formatter;
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  return getCurrencyFormatter(currency).format(Math.trunc(amount));
}

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.trunc(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) {
    return `${mins} min`;
  }
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

const utcDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const utcShortDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

const utcTimeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

export function formatUtcDate(iso: string): string {
  return utcDateFormatter.format(new Date(iso));
}

export function formatUtcDateTime(iso: string): string {
  return `${utcShortDateTimeFormatter.format(new Date(iso))} UTC`;
}

export function formatUtcTime(iso: string): string {
  return `${utcTimeFormatter.format(new Date(iso))} UTC`;
}

export function formatRateSpd(rate: number): string {
  const sign = rate > 0 ? '+' : '';
  return `${sign}${rate.toFixed(1)} s/day`;
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  received: 'Received',
  diagnostics: 'Diagnostics',
  in_service: 'In Service',
  timing_test: 'Timing Test',
  ready: 'Ready',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
