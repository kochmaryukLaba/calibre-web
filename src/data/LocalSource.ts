import { CATALOG } from './catalog.ts';
import type {
  DataSource,
  GetSlotsRequest,
  IntakeMarkInput,
  TimingReadingInput,
} from './DataSource.ts';
import { createDemoSnapshot } from './seed.ts';
import { createPhotoStore, type PhotoStore } from './photoStore.ts';
import { canStaff, type StaffPermission } from '../domain/staff.ts';
import {
  PHOTOS_PER_ORDER,
  PHOTOS_PER_SESSION,
  PHOTO_CAPTION_MAX,
  canChangePhotos,
  isAcceptedPhoto,
} from '../domain/photos.ts';
import { canTransitionStatus } from '../domain/kpi.ts';
import { diffOrderEvents, reconstructOrderEvents } from '../domain/orderEvents.ts';
import {
  calculateDiscountedTotal,
  calculateLineItem,
  calculateQuote,
} from '../domain/price.ts';
import { isValidSerial } from '../domain/watchHistory.ts';
import {
  canClientChange,
  canWorkshopMove,
  isStudioSlot,
} from '../domain/clientChanges.ts';
import {
  WORK_NOTE_MAX,
  canProposeWork,
  isBlockedByPendingWork,
  previewWorkImpact,
  sameWork,
} from '../domain/workRequests.ts';
import {
  computeEndsAt,
  getAvailableSlots,
  isWatchmakerAvailable,
} from '../domain/schedule.ts';
import {
  DataSourceError,
  type AddPhotoInput,
  type Booking,
  type Catalog,
  type CreateBookingInput,
  type DataSnapshot,
  type OrderStatus,
  type ProposeWorkInput,
  type StaffIdentity,
  type TimeSlot,
  type UpdateOrderInput,
  type WorkDecision,
  type WorkRequest,
} from '../domain/types.ts';

export const LOCAL_STORAGE_KEY = 'calibre_studio_demo_v1';
export const BROADCAST_CHANNEL_NAME = 'calibre-studio-demo-v1';
const SCHEMA_VERSION = 3;

interface StoredPayload {
  schemaVersion: number;
  snapshot: DataSnapshot;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LocalSourceOptions {
  catalog?: Catalog;
  storage?: StorageLike;
  photos?: PhotoStore;
  storageKey?: string;
  channelName?: string;
  now?: () => string;
}

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function isValidSnapshot(value: unknown): value is DataSnapshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<DataSnapshot>;
  return (
    s.mode === 'local' &&
    Boolean(s.session?.pairCode) &&
    Array.isArray(s.clients) &&
    Array.isArray(s.watches) &&
    Array.isArray(s.bookings) &&
    Array.isArray(s.bookingItems) &&
    Array.isArray(s.intakeMarks) &&
    Array.isArray(s.timingReadings)
  );
}

function validateSerial(serial: string): string {
  if (!isValidSerial(serial)) {
    throw new DataSourceError(
      'validation',
      'A serial number has 3 to 24 letters or digits.',
    );
  }
  return serial.trim();
}

function validatePhone(phone: string): void {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    throw new DataSourceError(
      'validation',
      'Phone number must contain between 7 and 15 digits.',
    );
  }
}

export class LocalSource implements DataSource {
  readonly mode = 'local' as const;

  private readonly catalog: Catalog;
  private readonly storage: StorageLike;
  private readonly storageKey: string;
  private readonly photos: PhotoStore;
  private readonly now: () => string;
  private readonly listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private storageListener: ((event: StorageEvent) => void) | null = null;

  constructor(options: LocalSourceOptions = {}) {
    this.catalog = options.catalog ?? CATALOG;
    this.storageKey = options.storageKey ?? LOCAL_STORAGE_KEY;
    this.photos = options.photos ?? createPhotoStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.storage =
      options.storage ??
      (typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : new MemoryStorage());

    const channelName = options.channelName ?? BROADCAST_CHANNEL_NAME;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(channelName);
        this.channel.onmessage = () => {
          this.emit();
        };
      } catch {
        this.channel = null;
      }
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.storageListener = (event: StorageEvent) => {
        if (event.key === this.storageKey) {
          this.emit();
        }
      };
      window.addEventListener('storage', this.storageListener);
    }
  }

  dispose(): void {
    this.channel?.close();
    this.channel = null;
    if (this.storageListener && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.storageListener);
      this.storageListener = null;
    }
    this.listeners.clear();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private broadcast(): void {
    this.emit();
    try {
      this.channel?.postMessage({ type: 'snapshot-updated', ts: Date.now() });
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts
    }
  }

  private readSnapshot(): DataSnapshot {
    const raw = this.storage.getItem(this.storageKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<StoredPayload>;
        if (
          parsed.schemaVersion === SCHEMA_VERSION &&
          isValidSnapshot(parsed.snapshot)
        ) {
          // Sessions saved by earlier versions keep their data
          parsed.snapshot.workRequests ??= [];
          parsed.snapshot.photos ??= [];
          parsed.snapshot.staff ??= null;
          for (const watch of parsed.snapshot.watches) {
            watch.serial ??= '';
            watch.finish ??= '';
          }
          for (const booking of parsed.snapshot.bookings) {
            booking.rescheduledFrom ??= null;
            booking.cancelledByClient ??= false;
          }
          parsed.snapshot.orderEvents ??= reconstructOrderEvents(parsed.snapshot, this.now());
          return parsed.snapshot;
        }
      } catch {
        // Corrupted storage — reseed below
      }
    }

    const fresh = createDemoSnapshot(this.catalog, this.now());
    this.writeSnapshot(fresh, false);
    return fresh;
  }

  /** The same check as private.assert_staff in the database. */
  private assertStaff(
    snapshot: DataSnapshot,
    booking: Booking,
    permission: StaffPermission,
  ): void {
    if (canStaff(snapshot.staff, permission, booking)) return;
    throw new DataSourceError(
      'forbidden',
      snapshot.staff
        ? 'Your role cannot do that.'
        : 'Sign in to the workshop first.',
    );
  }

  /** Saves a change of the current session and adds what changed to the order history. */
  private commit(
    snapshot: DataSnapshot,
    movedBy: 'client' | 'workshop' = 'client',
  ): void {
    snapshot.orderEvents.push(
      ...diffOrderEvents(this.readSnapshot(), snapshot, this.now(), movedBy),
    );
    this.writeSnapshot(snapshot, true);
  }

  private writeSnapshot(snapshot: DataSnapshot, notify = true): void {
    const payload: StoredPayload = {
      schemaVersion: SCHEMA_VERSION,
      snapshot,
    };
    this.storage.setItem(this.storageKey, JSON.stringify(payload));
    if (notify) {
      this.broadcast();
    }
  }

  async getCatalog(): Promise<Catalog> {
    return this.catalog;
  }

  async getSnapshot(): Promise<DataSnapshot> {
    return structuredClone(this.readSnapshot());
  }

  async getSlots(params: GetSlotsRequest): Promise<TimeSlot[]> {
    const snapshot = this.readSnapshot();
    return getAvailableSlots({
      catalog: this.catalog,
      bookings: snapshot.bookings,
      dateUtc: params.dateUtc,
      durationMinutes: params.durationMinutes,
      watchmakerId: params.watchmakerId,
      nowIso: this.now(),
    });
  }

  async createBooking(input: CreateBookingInput): Promise<Booking> {
    if ('price' in (input as unknown as Record<string, unknown>)) {
      throw new DataSourceError(
        'validation',
        'Client-supplied prices are not accepted.',
      );
    }

    const clientName = input.clientName.trim();
    const clientPhone = input.clientPhone.trim();
    const watchBrand = input.watchBrand.trim();
    const watchModel = input.watchModel.trim();
    const watchReference = input.watchReference.trim();
    const watchSerial = validateSerial(input.watchSerial ?? '');
    const watchFinish = input.watchFinish ?? '';
    if (!/^[a-z0-9_]{0,40}$/.test(watchFinish)) {
      throw new DataSourceError('validation', 'Unknown watch finish.');
    }

    if (!clientName) {
      throw new DataSourceError('validation', 'Client name is required.');
    }
    validatePhone(clientPhone);
    if (!watchBrand || !watchModel) {
      throw new DataSourceError('validation', 'Watch brand and model are required.');
    }
    if (input.items.length === 0) {
      throw new DataSourceError(
        'validation',
        'Select at least one service to create a booking.',
      );
    }

    const quote = calculateQuote(this.catalog, input.watchClass, input.items, 0);
    const startsAtMs = Date.parse(input.startsAt);
    const nowIso = this.now();
    if (Number.isNaN(startsAtMs) || startsAtMs <= Date.parse(nowIso)) {
      throw new DataSourceError(
        'validation',
        'Booking start time must be in the future.',
      );
    }
    if (!isStudioSlot(input.startsAt, this.catalog.studioHours)) {
      throw new DataSourceError('validation', 'Please choose a studio slot.');
    }

    const startsAt = new Date(startsAtMs).toISOString();
    const endsAt = computeEndsAt(startsAt, quote.totalMinutes, this.catalog.studioHours);

    const snapshot = this.readSnapshot();

    // Resolve watchmaker
    let resolvedWatchmakerId: string | undefined;
    if (input.watchmakerId === 'any') {
      resolvedWatchmakerId = this.catalog.watchmakers.find((w) =>
        isWatchmakerAvailable(snapshot.bookings, w.id, startsAt, endsAt),
      )?.id;
    } else {
      const exists = this.catalog.watchmakers.some((w) => w.id === input.watchmakerId);
      if (!exists) {
        throw new DataSourceError(
          'validation',
          `Unknown watchmaker: ${input.watchmakerId}`,
        );
      }
      if (isWatchmakerAvailable(snapshot.bookings, input.watchmakerId, startsAt, endsAt)) {
        resolvedWatchmakerId = input.watchmakerId;
      }
    }

    if (!resolvedWatchmakerId) {
      throw new DataSourceError(
        'slot_taken',
        'That time slot is no longer available. Please choose another slot.',
      );
    }

    // Reuse existing client by phone if found, otherwise create new
    const normalizedPhone = clientPhone.replace(/\D/g, '');
    let client = snapshot.clients.find(
      (c) => c.phone.replace(/\D/g, '') === normalizedPhone,
    );
    if (!client) {
      client = {
        id: makeId('cl'),
        name: clientName,
        phone: clientPhone,
      };
      snapshot.clients.push(client);
    }

    const watch = {
      id: makeId('wt'),
      clientId: client.id,
      brand: watchBrand,
      model: watchModel,
      reference: watchReference,
      serial: watchSerial,
      finish: watchFinish,
      watchClass: input.watchClass,
    };
    snapshot.watches.push(watch);

    const orderNumber = `CS-${snapshot.session.nextNumber}`;
    snapshot.session.nextNumber += 1;
    snapshot.session.revision += 1;

    const booking: Booking = {
      id: makeId('bk'),
      number: orderNumber,
      clientId: client.id,
      watchId: watch.id,
      watchmakerId: resolvedWatchmakerId,
      handoffMode: input.handoffMode,
      startsAt,
      endsAt,
      status: 'received',
      discountPct: 0,
      subtotal: quote.subtotal,
      total: quote.total,
      notes: (input.notes ?? '').trim(),
      createdAt: nowIso,
      deliveredAt: null,
      rescheduledFrom: null,
      cancelledByClient: false,
    };

    snapshot.bookings.push(booking);

    quote.items.forEach((item, index) => {
      snapshot.bookingItems.push({
        id: `${booking.id}-item-${index + 1}`,
        bookingId: booking.id,
        serviceId: item.serviceId,
        zoneId: item.zoneId,
        serviceName: item.serviceName,
        price: item.price,
        minutes: item.minutes,
      });
    });

    this.commit(snapshot);
    return structuredClone(booking);
  }

  private findChangeableBooking(snapshot: DataSnapshot, bookingId: string) {
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    if (!canClientChange(booking, this.now())) {
      throw new DataSourceError(
        'validation',
        'This booking can no longer be changed online. Please contact the workshop.',
      );
    }
    return booking;
  }

  async rescheduleBooking(
    bookingId: string,
    startsAt: string,
  ): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const booking = this.findChangeableBooking(snapshot, bookingId);
    return this.moveBooking(snapshot, booking, startsAt, booking.watchmakerId, 'client');
  }

  async moveOrder(
    bookingId: string,
    startsAt: string,
    watchmakerId: string,
  ): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'desk');
    if (!canWorkshopMove(booking)) {
      throw new DataSourceError(
        'validation',
        'Only an order that has not been started can be moved.',
      );
    }
    if (!this.catalog.watchmakers.some((w) => w.id === watchmakerId)) {
      throw new DataSourceError('validation', 'Choose a watchmaker from the list.');
    }
    return this.moveBooking(snapshot, booking, startsAt, watchmakerId, 'workshop');
  }

  private moveBooking(
    snapshot: DataSnapshot,
    booking: Booking,
    startsAt: string,
    watchmakerId: string,
    movedBy: 'client' | 'workshop',
  ): Booking {
    const startMs = Date.parse(startsAt);
    const sameStart = startMs === Date.parse(booking.startsAt);
    if (
      Number.isNaN(startMs) ||
      startMs <= Date.parse(this.now()) ||
      (sameStart && watchmakerId === booking.watchmakerId) ||
      !isStudioSlot(startsAt, this.catalog.studioHours)
    ) {
      throw new DataSourceError(
        'validation',
        'Please choose another studio slot in the future.',
      );
    }

    const nextStart = new Date(startMs).toISOString();
    const minutes = snapshot.bookingItems
      .filter((i) => i.bookingId === booking.id)
      .reduce((sum, i) => sum + i.minutes, 0);
    const nextEnd = computeEndsAt(nextStart, minutes, this.catalog.studioHours);
    if (
      !isWatchmakerAvailable(
        snapshot.bookings,
        watchmakerId,
        nextStart,
        nextEnd,
        booking.id,
      )
    ) {
      throw new DataSourceError(
        'slot_taken',
        'That time slot is no longer available. Please choose another slot.',
      );
    }

    // This field is the "moved by client" notice; a time set by the workshop settles it
    if (!sameStart) {
      booking.rescheduledFrom = movedBy === 'client' ? booking.startsAt : null;
    }
    booking.watchmakerId = watchmakerId;
    booking.startsAt = nextStart;
    booking.endsAt = nextEnd;
    snapshot.session.revision += 1;
    this.commit(snapshot, movedBy);
    return structuredClone(booking);
  }

  async cancelBooking(bookingId: string): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const booking = this.findChangeableBooking(snapshot, bookingId);
    booking.cancelledByClient = true;
    return this.applyStatus(snapshot, booking, 'cancelled');
  }

  async setStatus(bookingId: string, status: OrderStatus): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, status === 'cancelled' ? 'desk' : 'order');
    return this.applyStatus(snapshot, booking, status);
  }

  private applyStatus(
    snapshot: DataSnapshot,
    booking: Booking,
    status: OrderStatus,
  ): Booking {
    if (!canTransitionStatus(booking.status, status)) {
      throw new DataSourceError(
        'validation',
        `Cannot transition order from "${booking.status}" to "${status}".`,
      );
    }

    const requests = snapshot.workRequests.filter(
      (r) => r.bookingId === booking.id,
    );
    if (isBlockedByPendingWork(status, requests)) {
      throw new DataSourceError(
        'validation',
        'The client has not answered the additional work request yet. Withdraw it or wait for the answer.',
      );
    }
    if (status === 'cancelled') {
      for (const request of requests) {
        if (request.status !== 'pending') continue;
        request.status = 'withdrawn';
        request.decidedAt = this.now();
      }
    }

    booking.status = status;
    booking.deliveredAt = status === 'delivered' ? this.now() : null;
    snapshot.session.revision += 1;

    this.commit(snapshot);
    return structuredClone(booking);
  }

  async updateOrder(bookingId: string, input: UpdateOrderInput): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'desk');

    const nextDiscount =
      input.discountPct !== undefined ? input.discountPct : booking.discountPct;

    if (input.items !== undefined) {
      if (input.items.length === 0) {
        throw new DataSourceError(
          'validation',
          'An order must contain at least one service.',
        );
      }
      const watch = snapshot.watches.find((w) => w.id === booking.watchId);
      if (!watch) {
        throw new DataSourceError('not_found', 'Associated watch not found.');
      }
      const quote = calculateQuote(
        this.catalog,
        watch.watchClass,
        input.items,
        nextDiscount,
      );
      const nextEndsAt = computeEndsAt(
        booking.startsAt,
        quote.totalMinutes,
        this.catalog.studioHours,
      );

      if (
        booking.status !== 'cancelled' &&
        !isWatchmakerAvailable(
          snapshot.bookings,
          booking.watchmakerId,
          booking.startsAt,
          nextEndsAt,
          booking.id,
        )
      ) {
        throw new DataSourceError(
          'slot_taken',
          'Adding those services overlaps the watchmaker’s next appointment.',
        );
      }

      snapshot.bookingItems = snapshot.bookingItems.filter(
        (item) => item.bookingId !== booking.id,
      );
      quote.items.forEach((item, index) => {
        snapshot.bookingItems.push({
          id: `${booking.id}-item-${index + 1}`,
          bookingId: booking.id,
          serviceId: item.serviceId,
          zoneId: item.zoneId,
          serviceName: item.serviceName,
          price: item.price,
          minutes: item.minutes,
        });
      });

      booking.subtotal = quote.subtotal;
      booking.discountPct = quote.discountPct;
      booking.total = quote.total;
      booking.endsAt = nextEndsAt;
    } else if (input.discountPct !== undefined) {
      booking.total = calculateDiscountedTotal(booking.subtotal, nextDiscount);
      booking.discountPct = nextDiscount;
    }

    if (input.notes !== undefined) {
      booking.notes = input.notes.trim();
    }

    snapshot.session.revision += 1;
    this.commit(snapshot);
    return structuredClone(booking);
  }

  async saveIntakeMarks(
    bookingId: string,
    marks: IntakeMarkInput[],
  ): Promise<void> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'order');

    snapshot.intakeMarks = snapshot.intakeMarks.filter(
      (m) => m.bookingId !== bookingId,
    );
    marks.forEach((mark, idx) => {
      snapshot.intakeMarks.push({
        id: `${bookingId}-mark-${Date.now()}-${idx}`,
        bookingId,
        x: Math.max(0, Math.min(1, Number(mark.x.toFixed(4)))),
        y: Math.max(0, Math.min(1, Number(mark.y.toFixed(4)))),
        kind: mark.kind,
        note: mark.note.trim(),
      });
    });

    snapshot.session.revision += 1;
    this.commit(snapshot);
  }

  async saveTimingReadings(
    bookingId: string,
    readings: TimingReadingInput[],
  ): Promise<void> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'bench');

    const nowIso = this.now();
    for (const r of readings) {
      const existingIdx = snapshot.timingReadings.findIndex(
        (t) => t.bookingId === bookingId && t.stage === r.stage,
      );
      const next = {
        id:
          existingIdx >= 0
            ? snapshot.timingReadings[existingIdx].id
            : `${bookingId}-timing-${r.stage}`,
        bookingId,
        stage: r.stage,
        rateSpd: Number(r.rateSpd.toFixed(1)),
        amplitudeDeg: Math.max(0, Math.min(400, Math.round(r.amplitudeDeg))),
        beatErrorMs: Math.max(0, Number(r.beatErrorMs.toFixed(1))),
        waterAtm: Math.max(0, Math.round(r.waterAtm)),
        measuredAt: nowIso,
      };
      if (existingIdx >= 0) {
        snapshot.timingReadings[existingIdx] = next;
      } else {
        snapshot.timingReadings.push(next);
      }
    }

    snapshot.session.revision += 1;
    this.commit(snapshot);
  }

  async proposeWork(
    bookingId: string,
    input: ProposeWorkInput,
  ): Promise<WorkRequest> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    const watch = snapshot.watches.find((w) => w.id === booking?.watchId);
    if (!booking || !watch) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'bench');
    if (!canProposeWork(booking.status)) {
      throw new DataSourceError(
        'validation',
        'Additional work can only be proposed while the watch is on the bench.',
      );
    }
    const note = input.note.trim();
    if (!note || note.length > WORK_NOTE_MAX) {
      throw new DataSourceError(
        'validation',
        `Describe the finding in 1 to ${WORK_NOTE_MAX} characters.`,
      );
    }
    const pending = snapshot.workRequests.filter(
      (r) => r.bookingId === bookingId && r.status === 'pending',
    );
    const items = snapshot.bookingItems.filter((i) => i.bookingId === bookingId);
    if ([...items, ...pending].some((w) => sameWork(w, input))) {
      throw new DataSourceError(
        'validation',
        'This work is already in the order or waiting for an answer.',
      );
    }

    const line = calculateLineItem(this.catalog, watch.watchClass, input);
    const nowIso = this.now();
    // The owner may approve everything, so all open requests must fit together
    const { endsAt } = previewWorkImpact(
      booking,
      {
        price: line.price,
        minutes: pending.reduce((sum, r) => sum + r.minutes, line.minutes),
      },
      nowIso,
      this.catalog.studioHours,
    );
    if (
      !isWatchmakerAvailable(
        snapshot.bookings,
        booking.watchmakerId,
        booking.startsAt,
        endsAt,
        booking.id,
      )
    ) {
      throw new DataSourceError(
        'slot_taken',
        'This work would run into the watchmaker’s next appointment.',
      );
    }

    const request: WorkRequest = {
      id: makeId('wr'),
      bookingId,
      serviceId: line.serviceId,
      zoneId: line.zoneId,
      serviceName: line.serviceName,
      price: line.price,
      minutes: line.minutes,
      note,
      status: 'pending',
      createdAt: nowIso,
      decidedAt: null,
    };
    snapshot.workRequests.push(request);
    snapshot.session.revision += 1;
    this.commit(snapshot);
    return structuredClone(request);
  }

  private findPendingWork(snapshot: DataSnapshot, requestId: string) {
    const request = snapshot.workRequests.find((r) => r.id === requestId);
    const booking = snapshot.bookings.find((b) => b.id === request?.bookingId);
    if (!request || !booking) {
      throw new DataSourceError('not_found', 'Work request not found.');
    }
    if (request.status !== 'pending') {
      throw new DataSourceError(
        'validation',
        'This request has already been answered or withdrawn.',
      );
    }
    return { request, booking };
  }

  async decideWork(
    requestId: string,
    decision: WorkDecision,
  ): Promise<Booking> {
    const snapshot = this.readSnapshot();
    const { request, booking } = this.findPendingWork(snapshot, requestId);
    const nowIso = this.now();

    if (decision === 'approved') {
      const already = snapshot.bookingItems.some(
        (i) => i.bookingId === booking.id && sameWork(i, request),
      );
      if (already) {
        throw new DataSourceError(
          'validation',
          'This work is already in the order.',
        );
      }
      const impact = previewWorkImpact(
        booking,
        request,
        nowIso,
        this.catalog.studioHours,
      );
      if (
        !isWatchmakerAvailable(
          snapshot.bookings,
          booking.watchmakerId,
          booking.startsAt,
          impact.endsAt,
          booking.id,
        )
      ) {
        throw new DataSourceError(
          'slot_taken',
          'Another appointment was booked in the meantime. Nothing was changed; the workshop has to free the time first.',
        );
      }
      snapshot.bookingItems.push({
        id: `${request.id}-item`,
        bookingId: booking.id,
        serviceId: request.serviceId,
        zoneId: request.zoneId,
        serviceName: request.serviceName,
        price: request.price,
        minutes: request.minutes,
      });
      booking.subtotal = impact.subtotal;
      booking.total = impact.total;
      booking.endsAt = impact.endsAt;
    }

    request.status = decision;
    request.decidedAt = nowIso;
    snapshot.session.revision += 1;
    this.commit(snapshot);
    return structuredClone(booking);
  }

  async withdrawWork(requestId: string): Promise<void> {
    const snapshot = this.readSnapshot();
    const { request, booking } = this.findPendingWork(snapshot, requestId);
    this.assertStaff(snapshot, booking, 'bench');
    request.status = 'withdrawn';
    request.decidedAt = this.now();
    snapshot.session.revision += 1;
    this.commit(snapshot);
  }

  async setWatchSerial(bookingId: string, serial: string): Promise<void> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    const watch = snapshot.watches.find((w) => w.id === booking?.watchId);
    if (!booking || !watch) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'order');
    watch.serial = validateSerial(serial);
    snapshot.session.revision += 1;
    this.commit(snapshot);
  }

  async addPhoto(bookingId: string, input: AddPhotoInput): Promise<void> {
    const snapshot = this.readSnapshot();
    const booking = snapshot.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      throw new DataSourceError('not_found', `Order ${bookingId} not found.`);
    }
    this.assertStaff(snapshot, booking, 'order');
    if (!canChangePhotos(booking.status)) {
      throw new DataSourceError('validation', 'Photos of a closed order cannot be changed.');
    }
    const caption = input.caption.trim();
    if (caption.length > PHOTO_CAPTION_MAX || !isAcceptedPhoto(input.image)) {
      throw new DataSourceError('validation', 'The photo must be a JPEG of up to 200 KB.');
    }
    if (
      snapshot.photos.filter((p) => p.bookingId === bookingId).length >= PHOTOS_PER_ORDER ||
      snapshot.photos.filter((p) => p.asset === null).length >= PHOTOS_PER_SESSION
    ) {
      throw new DataSourceError(
        'validation',
        `A demo keeps up to ${PHOTOS_PER_ORDER} photos per order and ${PHOTOS_PER_SESSION} in total.`,
      );
    }

    const id = makeId('photo');
    await this.photos.set(id, input.image);
    // Saving the picture took a moment, so take the session as it is now
    const latest = this.readSnapshot();
    latest.photos.push({
      id,
      bookingId,
      stage: input.stage,
      caption,
      asset: null,
      createdAt: this.now(),
    });
    latest.session.revision += 1;
    this.commit(latest);
  }

  async removePhoto(photoId: string): Promise<void> {
    const snapshot = this.readSnapshot();
    const photo = snapshot.photos.find((p) => p.id === photoId);
    const booking = snapshot.bookings.find((b) => b.id === photo?.bookingId);
    if (!photo || !booking) {
      throw new DataSourceError('not_found', 'Photo not found.');
    }
    this.assertStaff(snapshot, booking, 'order');
    if (!canChangePhotos(booking.status)) {
      throw new DataSourceError('validation', 'Photos of a closed order cannot be changed.');
    }
    snapshot.photos = snapshot.photos.filter((p) => p.id !== photoId);
    snapshot.session.revision += 1;
    this.commit(snapshot);
    await this.photos.remove(photoId);
  }

  getPhoto(photoId: string): Promise<string | null> {
    return this.photos.get(photoId);
  }

  async signIn(staff: StaffIdentity): Promise<void> {
    const known = this.catalog.watchmakers.some((w) => w.id === staff.watchmakerId);
    if (staff.role === 'watchmaker' ? !known : staff.watchmakerId !== null) {
      throw new DataSourceError('validation', 'Choose a person from the list.');
    }
    this.writeSnapshot({ ...this.readSnapshot(), staff }, true);
  }

  async signOut(): Promise<void> {
    this.writeSnapshot({ ...this.readSnapshot(), staff: null }, true);
  }

  async resetDemo(): Promise<DataSnapshot> {
    const { staff } = this.readSnapshot();
    const fresh = { ...createDemoSnapshot(this.catalog, this.now()), staff };
    await this.photos.clear().catch(() => undefined);
    this.writeSnapshot(fresh, true);
    return structuredClone(fresh);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
