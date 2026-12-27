import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Link } from 'react-router';
import { Check, Copy, FileText, Radar, X, Save, Trash2 } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { useWorkshop } from '../../data/useWorkshop.ts';
import { PhotosSection } from './PhotosSection.tsx';
import { buildTrackUrl } from '../../data/trackUrl.ts';
import { buildClientMessage } from '../../domain/clientMessage.ts';
import { canWorkshopMove } from '../../domain/clientChanges.ts';
import { canTransitionStatus } from '../../domain/kpi.ts';
import { calculateDiscountedTotal } from '../../domain/price.ts';
import {
  changedTimingReadings,
  isRateWithinTarget,
  type TimingDraft,
} from '../../domain/timingDraft.ts';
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
import { MoveOrderPanel } from './MoveOrderPanel.tsx';
import { OrderHistorySection } from './OrderHistorySection.tsx';
import { WatchSerialSection } from './WatchSerialSection.tsx';
import { WorkRequestsSection } from './WorkRequestsSection.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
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
  // Not measured yet: leave the fields empty, a sample value would look like a result
  return { rateSpd: '', amplitudeDeg: '', beatErrorMs: '', waterAtm: '' };
}

function rateColor(rate: string): string {
  if (rate.trim() === '') return 'text-text';
  return isRateWithinTarget(Number(rate)) ? 'text-status-ready' : 'text-status-cancelled';
}

interface OrderDrawerProps {
  order: OrderView | null;
  onClose: () => void;
}

export function OrderDrawer({ order, onClose }: OrderDrawerProps) {
  const { source, snapshot } = useData();
  const { can } = useWorkshop();
  const [moving, setMoving] = useState(false);
  const moveButtonRef = useRef<HTMLButtonElement>(null);
  const [messageCopied, setMessageCopied] = useState(false);
  const [messageToCopy, setMessageToCopy] = useState<string | null>(null);
  const [discountPct, setDiscountPct] = useState(order?.discountPct ?? 0);
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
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
  const [timingError, setTimingError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const [prevOrderId, setPrevOrderId] = useState<string | null>(null);
  if (order && order.id !== prevOrderId) {
    setPrevOrderId(order.id);
    setDiscountPct(order.discountPct);
    setNotes(order.notes);
    setBeforeDraft(makeTimingDraft(order, 'before'));
    setAfterDraft(makeTimingDraft(order, 'after'));
    setSaveMessage(null);
    setTimingMessage(null);
    setTimingError(null);
    setErrorMessage(null);
    setMessageCopied(false);
    setMessageToCopy(null);
    setMoving(false);
  } else if (!order && prevOrderId !== null) {
    setPrevOrderId(null);
  }

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmCancel) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, onClose, confirmCancel]);

  // Keep the keyboard inside the open drawer and give focus back on close
  const openId = order?.id;
  useEffect(() => {
    if (!openId) return;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [openId]);

  if (!order) return null;

  const keepFocusInside = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
      ),
    ];
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === e.currentTarget)) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first?.focus();
    }
  };

  const canDesk = can('desk', order);
  const canBench = can('bench', order);
  const canEdit = can('order', order);
  const canMove = canDesk && canWorkshopMove(order);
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

  const handleCopyMessage = async () => {
    const url = buildTrackUrl(order.number, snapshot);
    const text = buildClientMessage(order, url, Date.now());
    try {
      await navigator.clipboard.writeText(text);
      setMessageToCopy(null);
      setMessageCopied(true);
      window.setTimeout(() => setMessageCopied(false), 2500);
    } catch {
      setMessageToCopy(text);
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
    setTimingMessage(null);
    setTimingError(null);
    const { readings, incomplete } = changedTimingReadings(order.timingReadings, {
      before: beforeDraft,
      after: afterDraft,
    });
    if (incomplete) {
      setTimingError(
        `Fill in all four readings ${incomplete === 'before' ? 'before' : 'after'} service.`,
      );
      return;
    }
    if (readings.length === 0) return;
    setTimingSaving(true);
    try {
      await source.saveTimingReadings(order.id, readings);
      setTimingMessage('Timing saved');
      window.setTimeout(() => setTimingMessage(null), 1800);
    } catch (err) {
      setTimingError(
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
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={keepFocusInside}
        className="flex h-full w-full max-w-xl flex-col border-l border-white/[0.08] bg-surface shadow-2xl outline-none"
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
              className="-mr-2 -mt-2 rounded-[6px] p-2.5 text-muted hover:bg-raised hover:text-text cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 text-xs text-muted">
            <Link
              to={`/passport/${order.id}`}
              className="inline-flex items-center gap-1.5 py-2.5 underline-offset-4 hover:text-text hover:underline lg:py-1"
            >
              <FileText className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
              Passport
            </Link>
            <Link
              to={`/track?order=${order.number}`}
              className="inline-flex items-center gap-1.5 py-2.5 underline-offset-4 hover:text-text hover:underline lg:py-1"
            >
              <Radar className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
              Client view
            </Link>
            <button
              type="button"
              onClick={() => void handleCopyMessage()}
              className="inline-flex cursor-pointer items-center gap-1.5 py-2.5 underline-offset-4 hover:text-text hover:underline lg:py-1"
            >
              {messageCopied ? (
                <Check className="h-3.5 w-3.5 text-status-ready" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-brass" aria-hidden="true" />
              )}
              <span aria-live="polite">
                {messageCopied ? 'Message copied' : 'Copy message'}
              </span>
            </button>
          </div>
          {messageToCopy && (
            <label className="block space-y-1.5 text-xs text-muted">
              <span>The browser blocked copying. Select the text and copy it:</span>
              <textarea
                readOnly
                rows={6}
                value={messageToCopy}
                onFocus={(e) => e.target.select()}
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text"
              />
            </label>
          )}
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
              <span className="block text-xs font-medium uppercase tracking-wider text-muted">
                Status
              </span>
              <select
                value={order.status}
                disabled={statusBusy || !canEdit || order.status === 'cancelled'}
                onChange={(e) =>
                  e.target.value === 'cancelled'
                    ? setConfirmCancel(true)
                    : void handleStatusChange(e.target.value as OrderStatus)
                }
                className="w-full rounded-[6px] border border-line bg-raised px-3 py-2 text-sm text-text disabled:opacity-60"
              >
                {ALL_STATUSES.map((st) => (
                  <option
                    key={st}
                    value={st}
                    disabled={
                      !canTransitionStatus(order.status, st) ||
                      (st === 'cancelled' && !canDesk)
                    }
                  >
                    {ORDER_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1.5 text-xs">
              <div className="font-medium uppercase tracking-wider text-muted">
                Watchmaker and time
              </div>
              <div className="flex items-baseline justify-between gap-3 text-sm text-text">
                {order.watchmaker.name}
                {canMove && (
                  <button
                    ref={moveButtonRef}
                    type="button"
                    aria-expanded={moving}
                    onClick={() => setMoving(!moving)}
                    className="-my-2 cursor-pointer py-2 text-xs text-brass underline-offset-4 hover:underline"
                  >
                    {moving ? 'Keep this time' : 'Move'}
                  </button>
                )}
              </div>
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

          {moving && canMove && (
            <MoveOrderPanel
              // Siblings need keys of their own, or React keeps the closed panel on screen
              key={`move-${order.id}`}
              order={order}
              onMoved={() => {
                setMoving(false);
                moveButtonRef.current?.focus();
              }}
            />
          )}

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
              <div className="text-muted">Watch and drop-off</div>
              <div className="mt-0.5 text-sm text-text capitalize">
                {order.watch.watchClass} ·{' '}
                {order.handoffMode === 'studio'
                  ? 'In-studio drop-off'
                  : 'Insured courier'}
              </div>
              <div className="font-mono text-muted tabular-nums">
                {formatDuration(order.totalMinutes)} of work
              </div>
            </div>
          </div>

          <WatchSerialSection key={`serial-${order.id}`} order={order} />

          {/* Line items */}
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-muted">
              Agreed work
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

          <WorkRequestsSection key={order.id} order={order} editable={canBench} />

          <PhotosSection
            key={`photos-${order.id}`}
            order={order}
            editable={canEdit}
          />

          {/* Discount (0-30%) & Internal Notes */}
          {!canDesk && order.notes && (
            <div className="space-y-1.5 text-sm">
              <div className="text-xs font-medium uppercase tracking-wider text-muted">
                Note for the team
              </div>
              <p className="text-text">{order.notes}</p>
            </div>
          )}
          {canDesk && (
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
                  Note for the team
                </span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="The client does not see this"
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
          )}

          {/* Interactive Intake Defect Schematic */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Marks on arrival ({order.intakeMarks.length})
              </span>
              <span className="font-mono text-[11px] text-brass">
                Click the drawing to add a mark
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
                placeholder="Note for the next mark"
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
          <fieldset
            disabled={!canBench}
            className="min-w-0 space-y-3 rounded-[10px] border border-white/[0.06] bg-bg/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Timing test, before and after
              </span>
              <span className="text-xs text-status-ready">
                {timingMessage ?? ''}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="py-2 pr-2">Stage</th>
                    <th className="py-2 px-1">Rate (s/d)</th>
                    <th className="py-2 px-1">Amp (°)</th>
                    <th className="py-2 px-1">Beat (ms)</th>
                    <th className="py-2 pl-1">Water (ATM)</th>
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
                        className={`w-16 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 ${rateColor(beforeDraft.rateSpd)}`}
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
                        className="w-14 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-text"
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
                        className="w-14 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-text"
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
                        className="w-12 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-muted"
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
                        className={`w-16 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 ${rateColor(afterDraft.rateSpd)}`}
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
                        className="w-14 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-text"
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
                        className="w-14 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-text"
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
                        className="w-12 rounded border border-line bg-raised px-1.5 py-2 lg:py-1 text-muted"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-3">
              <p
                role={timingError ? 'alert' : undefined}
                className={`text-xs ${timingError ? 'text-status-cancelled' : 'text-muted'}`}
              >
                {timingError ??
                  (order.timingReadings.some((r) => r.stage === 'after')
                    ? ''
                    : 'Not tested after service yet.')}
              </p>
              {canBench && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={timingSaving}
                  onClick={handleSaveTiming}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  {timingSaving ? 'Saving…' : 'Save timing'}
                </Button>
              )}
            </div>
          </fieldset>

          <OrderHistorySection key={`history-${order.id}`} order={order} />
        </div>
      </div>
      {/* Clicks here must not reach the backdrop, which closes the drawer */}
      <div onClick={(e) => e.stopPropagation()}>
        <ConfirmDialog
          open={confirmCancel}
          title={`Cancel order ${order.number}?`}
          description="The booked time becomes free. A cancelled order cannot be opened again."
          confirmLabel="Cancel order"
          cancelLabel="Keep it"
          onConfirm={() => {
            setConfirmCancel(false);
            void handleStatusChange('cancelled');
          }}
          onCancel={() => setConfirmCancel(false)}
        />
      </div>
    </div>
  );
}
