import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { FileText, Radar, X, Save, Trash2 } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { canTransitionStatus } from '../../domain/kpi.ts';
import { calculateDiscountedTotal } from '../../domain/price.ts';
import {
  ORDER_STATUS_LABELS,
  formatCurrency,
  formatDuration,
  formatUtcDateTime,
} from '../../domain/format.ts';
import {
  BOARD_STATUSES,
  type IntakeMarkKind,
  type OrderStatus,
  type OrderView,
} from '../../domain/types.ts';
import { WatchSchematic2D } from '../watch/WatchSchematic2D.tsx';
import { OrderHistorySection } from './OrderHistorySection.tsx';
import { WatchSerialSection } from './WatchSerialSection.tsx';
import { WorkRequestsSection } from './WorkRequestsSection.tsx';
import { StatusBadge } from '../ui/StatusBadge.tsx';
import { Button } from '../ui/Button.tsx';
import { RollingMoney } from '../ui/RollingMoney.tsx';

const ALL_STATUSES: readonly OrderStatus[] = [...BOARD_STATUSES, 'cancelled'];

const MARK_KINDS: ReadonlyArray<{ id: IntakeMarkKind; label: string }> = [
  { id: 'scratch', label: 'Scratch' },
  { id: 'dent', label: 'Dent' },
  { id: 'lume_wear', label: 'Lume wear' },
  { id: 'moisture', label: 'Dust / Moisture' },
];

const MARK_KIND_LABELS: Record<string, string> = {
  scratch: 'Scratch',
  dent: 'Dent',
  lume_wear: 'Lume wear',
  moisture: 'Dust / Moisture',
};

interface TimingDraft {
  rateSpd: string;
  amplitudeDeg: string;
  beatErrorMs: string;
  waterAtm: string;
}

function makeTimingDraft(
  order: OrderView | null,
  stage: 'before' | 'after',
): TimingDraft {
  const found = order?.timingReadings.find((r) => r.stage === stage);
  if (found) {
    return {
      rateSpd: String(found.rateSpd),
      amplitudeDeg: String(found.amplitudeDeg),
      beatErrorMs: String(found.beatErrorMs),
      waterAtm: String(found.waterAtm),
    };
  }
  return stage === 'before'
    ? { rateSpd: '-14.2', amplitudeDeg: '238', beatErrorMs: '1.5', waterAtm: '5' }
    : { rateSpd: '0.6', amplitudeDeg: '296', beatErrorMs: '0.1', waterAtm: '10' };
}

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

  // Interactive Intake Marks state
  const [markKind, setMarkKind] = useState<IntakeMarkKind>('scratch');
  const [markNote, setMarkNote] = useState('');

  // Interactive Timegrapher state
  const [beforeDraft, setBeforeDraft] = useState<TimingDraft>(() =>
    makeTimingDraft(order, 'before'),
  );
  const [afterDraft, setAfterDraft] = useState<TimingDraft>(() =>
    makeTimingDraft(order, 'after'),
  );
  const [timingSaving, setTimingSaving] = useState(false);
  const [timingMessage, setTimingMessage] = useState<string | null>(null);

  const [prevOrderId, setPrevOrderId] = useState<string | null>(null);
  if (order && order.id !== prevOrderId) {
    setPrevOrderId(order.id);
    setDiscountPct(order.discountPct);
    setNotes(order.notes);
    setBeforeDraft(makeTimingDraft(order, 'before'));
    setAfterDraft(makeTimingDraft(order, 'after'));
    setSaveMessage(null);
    setTimingMessage(null);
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

  const handlePlaceMark = async (x: number, y: number) => {
    setErrorMessage(null);
    const nextMarks = [
      ...order.intakeMarks.map((m) => ({
        x: m.x,
        y: m.y,
        kind: m.kind,
        note: m.note,
      })),
      {
        x,
        y,
        kind: markKind,
        note: markNote.trim() || `${MARK_KIND_LABELS[markKind]} logged at intake`,
      },
    ];
    try {
      await source.saveIntakeMarks(order.id, nextMarks);
      setMarkNote('');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save defect mark.',
      );
    }
  };

  const handleRemoveMark = async (markId: string) => {
    setErrorMessage(null);
    const nextMarks = order.intakeMarks
      .filter((m) => m.id !== markId)
      .map((m) => ({ x: m.x, y: m.y, kind: m.kind, note: m.note }));
    try {
      await source.saveIntakeMarks(order.id, nextMarks);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to remove defect mark.',
      );
    }
  };

  const handleSaveTiming = async () => {
    setTimingSaving(true);
    setTimingMessage(null);
    setErrorMessage(null);
    try {
      await source.saveTimingReadings(order.id, [
        {
          stage: 'before',
          rateSpd: Number(beforeDraft.rateSpd) || 0,
          amplitudeDeg: Number(beforeDraft.amplitudeDeg) || 0,
          beatErrorMs: Number(beforeDraft.beatErrorMs) || 0,
          waterAtm: Number(beforeDraft.waterAtm) || 0,
        },
        {
          stage: 'after',
          rateSpd: Number(afterDraft.rateSpd) || 0,
          amplitudeDeg: Number(afterDraft.amplitudeDeg) || 0,
          beatErrorMs: Number(afterDraft.beatErrorMs) || 0,
          waterAtm: Number(afterDraft.waterAtm) || 0,
        },
      ]);
      setTimingMessage('Timing saved');
      window.setTimeout(() => setTimingMessage(null), 1800);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save timing readings.',
      );
    } finally {
      setTimingSaving(false);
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
        className="flex h-full w-full max-w-xl flex-col border-l border-white/[0.08] bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="border-b border-white/[0.08] px-5 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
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

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/passport/${order.id}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-brass/45 bg-brass-soft/25 px-2.5 py-1 text-xs font-medium text-brass hover:bg-brass hover:text-bg transition-colors"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Chronometer Passport / PDF
            </Link>
            <Link
              to={`/track?order=${order.number}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-raised px-2.5 py-1 text-xs text-muted hover:border-brass/45 hover:text-text transition-colors"
            >
              <Radar className="h-3.5 w-3.5" aria-hidden="true" />
              Client Tracker View
            </Link>
          </div>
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
              {order.cancelledByClient ? (
                <div className="text-status-cancelled">Cancelled by client</div>
              ) : (
                order.rescheduledFrom && (
                  <div className="text-brass">
                    Moved by client from{' '}
                    {formatUtcDateTime(order.rescheduledFrom)}
                  </div>
                )
              )}
            </div>
          </div>

          {/* Client & Watch */}
          <div className="grid gap-3 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4 text-xs sm:grid-cols-2">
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

          <WatchSerialSection key={`serial-${order.id}`} order={order} />

          {/* Line items */}
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-muted">
              Service Scope
            </div>
            <ul className="divide-y divide-white/[0.06] rounded-[10px] border border-white/[0.06] bg-bg/60">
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

          <WorkRequestsSection key={order.id} order={order} />

          {/* Discount (0-30%) & Internal Notes */}
          <div className="space-y-4 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4">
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
                  <RollingMoney value={previewTotal} />
                </div>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Internal Bench Note
              </span>
              <textarea
                rows={2}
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

          {/* Interactive Intake Defect Schematic */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Intake Defect Marks ({order.intakeMarks.length})
              </span>
              <span className="font-mono text-[10px] text-brass">
                Click schematic to place pin
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Defect mark type"
                value={markKind}
                onChange={(e) => setMarkKind(e.target.value as IntakeMarkKind)}
                className="rounded-[6px] border border-line bg-raised px-2.5 py-1.5 text-xs text-text"
              >
                {MARK_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={markNote}
                onChange={(e) => setMarkNote(e.target.value)}
                placeholder="Optional note before clicking schematic…"
                className="flex-1 min-w-[160px] rounded-[6px] border border-line bg-raised px-2.5 py-1.5 text-xs text-text placeholder:text-muted"
              />
            </div>

            <WatchSchematic2D
              watchClass={order.watch.watchClass}
              marks={order.intakeMarks}
              interactive={false}
              onPlaceMark={(x, y) => void handlePlaceMark(x, y)}
            />

            {order.intakeMarks.length > 0 && (
              <ol className="space-y-1.5 text-xs">
                {order.intakeMarks.map((mark, idx) => (
                  <li
                    key={mark.id}
                    className="flex items-center justify-between gap-2 rounded-[6px] border border-white/[0.06] bg-bg/60 px-3 py-2"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="font-mono text-status-cancelled font-semibold shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-medium text-text shrink-0">
                        {MARK_KIND_LABELS[mark.kind] ?? mark.kind}:
                      </span>
                      <span className="text-muted truncate">
                        {mark.note || 'No note'}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove defect mark #${idx + 1}`}
                      onClick={() => void handleRemoveMark(mark.id)}
                      className="rounded p-1 text-muted hover:text-status-cancelled cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* Interactive Timegrapher Readings Before / After */}
          <div className="space-y-3 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Timegrapher Telemetry (Before / After)
              </span>
              <span className="text-xs text-status-ready">
                {timingMessage ?? ''}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-2 pr-2">Stage</th>
                    <th className="py-2 px-1">Rate (s/d)</th>
                    <th className="py-2 px-1">Amp (°)</th>
                    <th className="py-2 px-1">Beat (ms)</th>
                    <th className="py-2 pl-1">WR (ATM)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  <tr>
                    <td className="py-2 pr-2 text-muted">Before</td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        step="0.1"
                        aria-label="Before rate s/day"
                        value={beforeDraft.rateSpd}
                        onChange={(e) =>
                          setBeforeDraft((d) => ({ ...d, rateSpd: e.target.value }))
                        }
                        className="w-16 rounded border border-line bg-raised px-1.5 py-1 text-status-cancelled"
                      />
                    </td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        aria-label="Before amplitude degrees"
                        value={beforeDraft.amplitudeDeg}
                        onChange={(e) =>
                          setBeforeDraft((d) => ({
                            ...d,
                            amplitudeDeg: e.target.value,
                          }))
                        }
                        className="w-14 rounded border border-line bg-raised px-1.5 py-1 text-text"
                      />
                    </td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        step="0.1"
                        aria-label="Before beat error ms"
                        value={beforeDraft.beatErrorMs}
                        onChange={(e) =>
                          setBeforeDraft((d) => ({
                            ...d,
                            beatErrorMs: e.target.value,
                          }))
                        }
                        className="w-14 rounded border border-line bg-raised px-1.5 py-1 text-text"
                      />
                    </td>
                    <td className="py-2 pl-1">
                      <input
                        type="number"
                        aria-label="Before water resistance ATM"
                        value={beforeDraft.waterAtm}
                        onChange={(e) =>
                          setBeforeDraft((d) => ({ ...d, waterAtm: e.target.value }))
                        }
                        className="w-12 rounded border border-line bg-raised px-1.5 py-1 text-muted"
                      />
                    </td>
                  </tr>

                  <tr>
                    <td className="py-2 pr-2 text-brass">After</td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        step="0.1"
                        aria-label="After rate s/day"
                        value={afterDraft.rateSpd}
                        onChange={(e) =>
                          setAfterDraft((d) => ({ ...d, rateSpd: e.target.value }))
                        }
                        className="w-16 rounded border border-line bg-raised px-1.5 py-1 text-status-ready"
                      />
                    </td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        aria-label="After amplitude degrees"
                        value={afterDraft.amplitudeDeg}
                        onChange={(e) =>
                          setAfterDraft((d) => ({
                            ...d,
                            amplitudeDeg: e.target.value,
                          }))
                        }
                        className="w-14 rounded border border-line bg-raised px-1.5 py-1 text-text"
                      />
                    </td>
                    <td className="py-2 px-1">
                      <input
                        type="number"
                        step="0.1"
                        aria-label="After beat error ms"
                        value={afterDraft.beatErrorMs}
                        onChange={(e) =>
                          setAfterDraft((d) => ({
                            ...d,
                            beatErrorMs: e.target.value,
                          }))
                        }
                        className="w-14 rounded border border-line bg-raised px-1.5 py-1 text-text"
                      />
                    </td>
                    <td className="py-2 pl-1">
                      <input
                        type="number"
                        aria-label="After water resistance ATM"
                        value={afterDraft.waterAtm}
                        onChange={(e) =>
                          setAfterDraft((d) => ({ ...d, waterAtm: e.target.value }))
                        }
                        className="w-12 rounded border border-line bg-raised px-1.5 py-1 text-muted"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                disabled={timingSaving}
                onClick={handleSaveTiming}
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {timingSaving ? 'Saving…' : 'Save timing'}
              </Button>
            </div>
          </div>

          <OrderHistorySection key={`history-${order.id}`} order={order} />
        </div>
      </div>
    </div>
  );
}
