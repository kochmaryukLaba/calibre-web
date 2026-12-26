import type { Client, OrderView, Watch } from './types.ts';

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Prevent CSV formula injection & quote special characters per RFC 4180
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildOrdersCsv(orders: readonly OrderView[]): string {
  const headers = [
    'Order Number',
    'Status',
    'Client Name',
    'Client Phone',
    'Watch Brand',
    'Watch Model',
    'Reference',
    'Watch Class',
    'Watchmaker',
    'Handoff',
    'Starts At (UTC)',
    'Ends At (UTC)',
    'Minutes',
    'Subtotal (USD)',
    'Discount (%)',
    'Total (USD)',
    'Intake Marks',
    'Rate Before (s/d)',
    'Rate After (s/d)',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const o of orders) {
    const before = o.timingReadings.find((r) => r.stage === 'before');
    const after = o.timingReadings.find((r) => r.stage === 'after');
    const row = [
      o.number,
      o.status,
      o.client.name,
      o.client.phone,
      o.watch.brand,
      o.watch.model,
      o.watch.reference,
      o.watch.watchClass,
      o.watchmaker.name,
      o.handoffMode,
      o.startsAt,
      o.endsAt,
      o.totalMinutes,
      o.subtotal,
      o.discountPct,
      o.total,
      o.intakeMarks.length,
      before ? before.rateSpd : '',
      after ? after.rateSpd : '',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}

export function buildClientsCsv(
  rows: ReadonlyArray<{
    client: Client;
    watches: readonly Watch[];
    orderCount: number;
    totalSpend: number;
  }>,
): string {
  const headers = [
    'Client Name',
    'Phone',
    'Registered Timepieces',
    'Orders Count',
    'Total Spend (USD)',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    const watchesText = r.watches
      .map((w) => `${w.brand} ${w.model}${w.reference ? ` (${w.reference})` : ''}`)
      .join('; ');
    lines.push(
      [
        r.client.name,
        r.client.phone,
        watchesText,
        r.orderCount,
        r.totalSpend,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return lines.join('\r\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
