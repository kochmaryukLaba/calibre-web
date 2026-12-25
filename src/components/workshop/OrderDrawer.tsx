import { useEffect, useState } from 'react';
import { X, Save, Monitor } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { canTransitionStatus } from '../../domain/kpi.ts';
import { calculateDiscountedTotal } from '../../domain/price.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatRateSpd,
  formatUtcDateTime,
} from '../../domain/format.ts';
import {
  BOARD_STATUSES,
  type OrderStatus,
  type OrderView,
} from '../../domain/types.ts';
import { WatchSchematic2D } from '../watch/WatchSchematic2D.tsx';
import { StatusBadge } from '../ui/StatusBadge.tsx';
import { Button } from '../ui/Button.tsx';

const ALL_STATUSES: readonly OrderStatus[] = [...BOARD_STATUSES, 'cancelled'];

const MARK_KIND_LABELS: Record<string, string> = {
  scratch: 'Scratch',
  dent: 'Dent',
  lume_wear: 'Lume wear',
  moisture: 'Dust / Moisture',
};

interface OrderDrawerProps {
  order: OrderView | null;
  onClose: () => void;
}

export function OrderDrawer({ order, onClose }: OrderDrawerProps) {
  const { source } = useData();
  const [discountPct, setDiscountPct] = useState(order?.discountPct ?? 0);
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [prevOrderId, setPrevOrderId] = useState<string | null>(null);
  if (order && order.id !== prevOrderId) {
    setPrevOrderId(order.id);
    setDiscountPct(order.discountPct);
    setNotes(order.notes);
    setSaveMessage(null);
    setErrorMessage(null);
  } else if (!order && prevOrderId !== null) {
    setPrevOrderId(null);
  }

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const previewTotal = calculateDiscountedTotal(order.subtotal, discountPct);
  const isDirty = discountPct !== order.discountPct || notes !== order.notes;

  const beforeReading = order.timingReadings.find((r) => r.stage === 'before');
  const afterReading = order.timingReadings.find((r) => r.stage === 'after');

  const handleStatusChange = async (nextStatus: OrderStatus) => {
    setStatusBusy(true);
    setErrorMessage(null);
    try {
      await source.setStatus(order.id, nextStatus);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to change status.',
      );
    } finally {
      setStatusBusy(false);
    }
  };

  const handleSaveDetails = async () => {
    setSaving(true);
    setErrorMessage(null);
    setSaveMessage(null);
    try {
      await source.updateOrder(order.id, { discountPct, notes });
      setSaveMessage('Saved');
      window.setTimeout(() => setSaveMessage(null), 1800);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save order changes.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-bg/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-drawer-title"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="order-drawer-title"
                className="font-mono text-lg font-semibold text-brass tabular-nums"
              >
                {order.number}
              </h2>
              <StatusBadge status={order.status} />
            </div>
            <p className="mt-1 text-sm font-medium text-text truncate">
              {order.watch.brand} {order.watch.model}{' '}
              {order.watch.reference && (
                <span className="font-mono text-xs text-muted">
                  · {order.watch.reference}
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close order drawer"
            className="rounded-[6px] p-1.5 text-muted hover:bg-raised hover:text-text cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {errorMessage && (
            <div className="rounded-[6px] border border-status-cancelled/50 bg-status-cancelled/10 px-3 py-2 text-xs text-status-cancelled">
              {errorMessage}
            </div>
          )}

          {/* Status control + Metadata */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Status
              </span>
              <select
                value={order.status}
                disabled={statusBusy || order.status === 'cancelled'}
                onChange={(e) =>
                  handleStatusChange(e.target.value as OrderStatus)
                }
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text disabled:opacity-60"
              >
                {ALL_STATUSES.map((st) => (
                  <option
                    key={st}
                    value={st}
                    disabled={!canTransitionStatus(order.status, st)}
                  >
                    {ORDER_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1 text-xs">
              <div className="font-medium uppercase tracking-wider text-muted">
                Schedule &amp; Master
              </div>
              <div className="text-sm text-text">{order.watchmaker.name}</div>
              <div className="font-mono text-muted tabular-nums">
                {formatUtcDateTime(order.startsAt)} →{' '}
                {formatUtcDateTime(order.endsAt)}
              </div>
            </div>
          </div>

          {/* Client & Watch */}
          <div className="grid gap-3 rounded-[10px] border border-line bg-bg/60 p-4 text-xs sm:grid-cols-2">
            <div>
              <div className="text-muted">Client</div>
              <div className="mt-0.5 text-sm font-medium text-text">
                {order.client.name}
              </div>
              <div className="font-mono text-muted tabular-nums">
                {order.client.phone}
              </div>
            </div>
            <div>
              <div className="text-muted">Handoff &amp; Class</div>
              <div className="mt-0.5 text-sm text-text capitalize">
                {order.watch.watchClass} ·{' '}
                {order.handoffMode === 'studio'
                  ? 'In-studio drop-off'
                  : 'Insured courier'}
              </div>
              <div className="font-mono text-muted tabular-nums">
                {formatDuration(order.totalMinutes)} total bench time
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-muted">
              Service Scope
            </div>
            <ul className="divide-y divide-line rounded-[10px] border border-line bg-bg/60">
              {order.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <span className="text-text">{item.serviceName}</span>
                  <span className="font-mono text-muted tabular-nums shrink-0">
                    {formatCurrency(item.price)} · {formatDuration(item.minutes)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Discount (0-30%) & Internal Notes */}
          <div className="space-y-4 rounded-[10px] border border-line bg-bg/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-3 text-xs">
                <span className="font-medium uppercase tracking-wider text-muted">
                  Discount (0–30%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={1}
                  value={discountPct}
                  onChange={(e) => {
                    const n = Math.max(
                      0,
                      Math.min(30, Math.trunc(Number(e.target.value) || 0)),
                    );
                    setDiscountPct(n);
                  }}
                  className="w-20 rounded-[6px] border border-line bg-raised px-2.5 py-1.5 font-mono text-sm text-text tabular-nums"
                />
                <span className="font-mono text-muted">%</span>
              </label>

              <div className="text-right font-mono tabular-nums">
                {discountPct > 0 && (
                  <div className="text-[11px] text-muted line-through">
                    {formatCurrency(order.subtotal)}
                  </div>
                )}
                <div className="text-lg font-semibold text-brass">
                  {formatCurrency(previewTotal)}
                </div>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Internal Bench Note
              </span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add watchmaker bench notes..."
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-status-ready">
                {saveMessage ?? ''}
              </span>
              <Button
                variant="primary"
                size="sm"
                disabled={!isDirty || saving}
                onClick={handleSaveDetails}
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {saving ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>

          {/* Intake Defect Schematic (Read-only in Web) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Intake Defect Marks ({order.intakeMarks.length})
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted">
                <Monitor className="h-3 w-3 text-brass" aria-hidden="true" />
                Edited in Calibre Desktop
              </span>
            </div>

            <WatchSchematic2D
              watchClass={order.watch.watchClass}
              marks={order.intakeMarks}
              interactive={false}
            />

            {order.intakeMarks.length === 0 ? (
              <p className="text-xs text-muted">
                No intake defects logged for this timepiece yet.
              </p>
            ) : (
              <ol className="space-y-1.5 text-xs">
                {order.intakeMarks.map((mark, idx) => (
                  <li
                    key={mark.id}
                    className="flex items-start gap-2 rounded-[6px] border border-line bg-bg/60 px-3 py-2"
                  >
                    <span className="font-mono text-status-cancelled font-semibold">
                      #{idx + 1}
                    </span>
                    <span className="font-medium text-text shrink-0">
                      {MARK_KIND_LABELS[mark.kind] ?? mark.kind}:
                    </span>
                    <span className="text-muted">{mark.note || 'No note'}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* Timegrapher Readings Before / After (Read-only in Web) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Timegrapher Readings (Before / After)
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted">
                <Monitor className="h-3 w-3 text-brass" aria-hidden="true" />
                Read-only in Web
              </span>
            </div>

            {!beforeReading && !afterReading ? (
              <div className="rounded-[10px] border border-line bg-bg/60 p-4 text-xs text-muted">
                No timegrapher measurements recorded yet. Connect Calibre
                Desktop with your 8-character pair code to log Before/After
                readings.
              </div>
            ) : (
              <div className="overflow-hidden rounded-[10px] border border-line bg-bg/60">
                <table className="w-full text-left font-mono text-xs tabular-nums">
                  <thead className="border-b border-line bg-raised/60 text-[10px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-3 py-2">Stage</th>
                      <th className="px-3 py-2">Rate</th>
                      <th className="px-3 py-2">Amp</th>
                      <th className="px-3 py-2">Beat Err</th>
                      <th className="px-3 py-2">WR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {beforeReading && (
                      <tr>
                        <td className="px-3 py-2 text-muted">Before</td>
                        <td className="px-3 py-2 text-status-cancelled">
                          {formatRateSpd(beforeReading.rateSpd)}
                        </td>
                        <td className="px-3 py-2 text-text">
                          {beforeReading.amplitudeDeg}°
                        </td>
                        <td className="px-3 py-2 text-text">
                          {beforeReading.beatErrorMs.toFixed(1)} ms
                        </td>
                        <td className="px-3 py-2 text-muted">
                          {beforeReading.waterAtm} ATM
                        </td>
                      </tr>
                    )}
                    {afterReading && (
                      <tr>
                        <td className="px-3 py-2 text-brass">After</td>
                        <td className="px-3 py-2 text-status-ready font-medium">
                          {formatRateSpd(afterReading.rateSpd)}
                        </td>
                        <td className="px-3 py-2 text-text">
                          {afterReading.amplitudeDeg}°
                        </td>
                        <td className="px-3 py-2 text-text">
                          {afterReading.beatErrorMs.toFixed(1)} ms
                        </td>
                        <td className="px-3 py-2 text-muted">
                          {afterReading.waterAtm} ATM
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
