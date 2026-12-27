import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { CATALOG } from './catalog.ts';
import { JPEG_PREFIX, isAcceptedPhoto } from '../domain/photos.ts';
import type {
  DataSource,
  GetSlotsRequest,
  IntakeMarkInput,
  TimingReadingInput,
} from './DataSource.ts';
import {
  DataSourceError,
  type AddPhotoInput,
  type Booking,
  type Catalog,
  type Client,
  type CreateBookingInput,
  type DataSnapshot,
  type HandoffMode,
  type IntakeMarkKind,
  type OrderEvent,
  type OrderEventKind,
  type OrderStatus,
  type PhotoStage,
  type ProposeWorkInput,
  type StaffIdentity,
  type StaffRole,
  type TimeSlot,
  type TimingStage,
  type UpdateOrderInput,
  type WatchClassId,
  type WorkDecision,
  type WorkRequest,
  type WorkRequestStatus,
  type ZoneId,
} from '../domain/types.ts';

function mapRpcError(err: { message?: string; code?: string }): DataSourceError {
  const msg = err.message ?? 'Unexpected cloud error.';
  if (msg.includes('slot_taken')) {
    return new DataSourceError(
      'slot_taken',
      'That time slot is no longer available. Please choose another slot.',
    );
  }
  if (msg.includes('forbidden')) {
    return new DataSourceError(
      'forbidden',
      msg.includes('sign in')
        ? 'Sign in to the workshop first.'
        : 'Your role cannot do that.',
    );
  }
  if (msg.includes('not_found')) {
    return new DataSourceError('not_found', msg);
  }
  if (msg.includes('validation')) {
    return new DataSourceError('validation', msg);
  }
  return new DataSourceError('offline', msg);
}

/** Same codes as mapRpcError, but nobody is choosing a slot here. */
function mapWorkError(err: { message?: string }): DataSourceError {
  const mapped = mapRpcError(err);
  return mapped.code === 'slot_taken'
    ? new DataSourceError(
        'slot_taken',
        'This work would run into the watchmaker’s next appointment. Nothing was changed.',
      )
    : mapped;
}

/** Postgres sends +00:00, the rest of the app compares and sorts ...Z strings. */
const iso = (value: string): string => new Date(value).toISOString();
const isoOrNull = (value: string | null): string | null =>
  value === null ? null : iso(value);

interface DbDemo {
  id: string;
  pair_code: string;
  next_number: number;
  revision: number;
  created_at: string;
  expires_at: string;
}

interface DbBooking {
  id: string;
  number: string;
  client_id: string;
  watch_id: string;
  watchmaker_id: string;
  handoff_mode: string;
  starts_at: string;
  ends_at: string;
  status: string;
  discount_pct: number;
  subtotal: number;
  total: number;
  notes: string;
  created_at: string;
  delivered_at: string | null;
  rescheduled_from: string | null;
  cancelled_by_client: boolean;
}

function mapBooking(row: DbBooking): Booking {
  return {
    id: row.id,
    number: row.number,
    clientId: row.client_id,
    watchId: row.watch_id,
    watchmakerId: row.watchmaker_id,
    handoffMode: row.handoff_mode as HandoffMode,
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    status: row.status as OrderStatus,
    discountPct: row.discount_pct,
    subtotal: row.subtotal,
    total: row.total,
    notes: row.notes,
    createdAt: iso(row.created_at),
    deliveredAt: isoOrNull(row.delivered_at),
    rescheduledFrom: isoOrNull(row.rescheduled_from),
    cancelledByClient: row.cancelled_by_client,
  };
}

interface DbWorkRequest {
  id: string;
  booking_id: string;
  service_id: string;
  zone_id: string | null;
  service_name: string;
  price: number;
  minutes: number;
  note: string;
  status: string;
  created_at: string;
  decided_at: string | null;
}

function mapWorkRequest(row: DbWorkRequest): WorkRequest {
  return {
    id: row.id,
    bookingId: row.booking_id,
    serviceId: row.service_id,
    zoneId: row.zone_id as ZoneId | null,
    serviceName: row.service_name,
    price: row.price,
    minutes: row.minutes,
    note: row.note,
    status: row.status as WorkRequestStatus,
    createdAt: iso(row.created_at),
    decidedAt: isoOrNull(row.decided_at),
  };
}

interface DbSnapshot {
  demo: DbDemo;
  clients: Client[];
  watches: {
    id: string;
    client_id: string;
    brand: string;
    model: string;
    reference: string;
    serial: string;
    finish: string;
    watch_class: string;
  }[];
  bookings: DbBooking[];
  booking_items: {
    id: string;
    booking_id: string;
    service_id: string;
    zone_id: string | null;
    service_name: string;
    price: number;
    minutes: number;
  }[];
  intake_marks: {
    id: string;
    booking_id: string;
    x: number;
    y: number;
    kind: string;
    note: string;
  }[];
  timing_readings: {
    id: string;
    booking_id: string;
    stage: string;
    rate_spd: number;
    amplitude_deg: number;
    beat_error_ms: number;
    water_atm: number;
    measured_at: string;
  }[];
  work_requests: DbWorkRequest[];
  order_events: {
    id: number;
    booking_id: string;
    kind: string;
    actor: string;
    data: OrderEvent['data'];
    created_at: string;
  }[];
  photos: {
    id: string;
    booking_id: string;
    stage: string;
    caption: string;
    asset: string | null;
    created_at: string;
  }[];
  staff: { role: string; watchmaker_id: string | null } | null;
}

export function mapSnapshot(db: DbSnapshot): DataSnapshot {
  return {
    mode: 'cloud',
    session: {
      id: db.demo.id,
      pairCode: db.demo.pair_code,
      nextNumber: db.demo.next_number,
      revision: db.demo.revision,
      createdAt: iso(db.demo.created_at),
      expiresAt: iso(db.demo.expires_at),
    },
    clients: db.clients.map(({ id, name, phone }) => ({ id, name, phone })),
    watches: db.watches.map((w) => ({
      id: w.id,
      clientId: w.client_id,
      brand: w.brand,
      model: w.model,
      reference: w.reference,
      serial: w.serial,
      finish: w.finish,
      watchClass: w.watch_class as WatchClassId,
    })),
    bookings: db.bookings.map(mapBooking),
    bookingItems: db.booking_items.map((i) => ({
      id: i.id,
      bookingId: i.booking_id,
      serviceId: i.service_id,
      zoneId: i.zone_id as ZoneId | null,
      serviceName: i.service_name,
      price: i.price,
      minutes: i.minutes,
    })),
    intakeMarks: db.intake_marks.map((m) => ({
      id: m.id,
      bookingId: m.booking_id,
      x: m.x,
      y: m.y,
      kind: m.kind as IntakeMarkKind,
      note: m.note,
    })),
    timingReadings: db.timing_readings.map((t) => ({
      id: t.id,
      bookingId: t.booking_id,
      stage: t.stage as TimingStage,
      rateSpd: t.rate_spd,
      amplitudeDeg: t.amplitude_deg,
      beatErrorMs: t.beat_error_ms,
      waterAtm: t.water_atm,
      measuredAt: iso(t.measured_at),
    })),
    workRequests: db.work_requests.map(mapWorkRequest),
    orderEvents: db.order_events.map((e) => ({
      id: String(e.id),
      bookingId: e.booking_id,
      kind: e.kind as OrderEventKind,
      actor: e.actor as OrderEvent['actor'],
      data: e.data,
      createdAt: iso(e.created_at),
    })),
    photos: db.photos.map((p) => ({
      id: p.id,
      bookingId: p.booking_id,
      stage: p.stage as PhotoStage,
      caption: p.caption,
      asset: p.asset,
      createdAt: iso(p.created_at),
    })),
    staff: db.staff && {
      role: db.staff.role as StaffRole,
      watchmakerId: db.staff.watchmaker_id,
    },
  };
}

export class SupabaseSource implements DataSource {
  readonly mode = 'cloud' as const;

  /** A booking whose answer never arrived. Sending it again must not book twice. */
  private unanswered: { payload: string; key: string } | null = null;

  private readonly client: SupabaseClient;
  private readonly demoId: string;
  private readonly listeners = new Set<() => void>();
  private realtimeChannel: RealtimeChannel | null = null;

  private constructor(client: SupabaseClient, demoId: string) {
    this.client = client;
    this.demoId = demoId;

    // Subscribe Realtime ONLY to public.demos (revision counter triggers snapshot reload)
    this.realtimeChannel = this.client
      .channel(`calibre-demo-${demoId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'demos',
          filter: `id=eq.${demoId}`,
        },
        () => {
          this.emit();
        },
      )
      .on('system', {}, (message: { status?: string }) => {
        // Changes made while the channel was connecting or asleep are not replayed
        if (message.status === 'ok') this.emit();
      })
      .subscribe();
  }

  static async connect(
    url: string,
    publishableKey: string,
    timeoutMs = 4000,
    /** Session code from a link opened on another device */
    pairCode: string | null = null,
  ): Promise<SupabaseSource> {
    const client = createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });

    const boot = (async () => {
      const { data: sessionData } = await client.auth.getSession();
      if (!sessionData.session) {
        const { error: authErr } = await client.auth.signInAnonymously();
        if (authErr) throw mapRpcError(authErr);
      }

      if (pairCode) {
        // An unknown or expired code is not fatal: the visitor gets a session of their own
        await client.rpc('join_demo', { p_pair_code: pairCode });
      }
      const { data: rawDemo, error: demoErr } = await client.rpc('start_demo');
      const demo = (Array.isArray(rawDemo) ? rawDemo[0] : rawDemo) as
        | Partial<DbDemo>
        | null
        | undefined;
      if (
        demoErr ||
        !demo ||
        typeof demo.id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          demo.id,
        )
      ) {
        throw mapRpcError(
          demoErr ?? { message: 'Cloud demo schema is not initialized' },
        );
      }

      const source = new SupabaseSource(client, demo.id);
      try {
        await source.getSnapshot();
      } catch (snapErr) {
        source.dispose();
        throw snapErr;
      }
      return source;
    })();

    return new Promise((resolve, reject) => {
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        reject(new DataSourceError('offline', 'Supabase timed out'));
      }, timeoutMs);
      boot.then(
        (source) => {
          clearTimeout(timer);
          if (late) source.dispose();
          else resolve(source);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  dispose(): void {
    if (this.realtimeChannel) {
      void this.client.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }
    this.listeners.clear();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  async getCatalog(): Promise<Catalog> {
    return CATALOG;
  }

  async getSnapshot(): Promise<DataSnapshot> {
    const { data, error } = await this.client.rpc('get_snapshot', {
      p_demo_id: this.demoId,
    });
    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Demo session missing' });
    }
    return mapSnapshot(data as DbSnapshot);
  }

  async getSlots(params: GetSlotsRequest): Promise<TimeSlot[]> {
    const { data, error } = await this.client.rpc('get_slots', {
      p_demo_id: this.demoId,
      p_date: params.dateUtc,
      p_minutes: params.durationMinutes,
      p_watchmaker_id: params.watchmakerId,
    });
    if (error) throw mapRpcError(error);
    const rows = (data ?? []) as {
      watchmaker_id: string;
      available_watchmaker_ids: string[];
      starts_at: string;
      ends_at: string;
    }[];
    return rows.map((slot) => ({
      watchmakerId: slot.watchmaker_id,
      availableWatchmakerIds: slot.available_watchmaker_ids,
      startsAt: new Date(slot.starts_at).toISOString(),
      endsAt: new Date(slot.ends_at).toISOString(),
    }));
  }

  async createBooking(input: CreateBookingInput): Promise<Booking> {
    const payload = {
      watch_class: input.watchClass,
      watchmaker_id: input.watchmakerId,
      starts_at: input.startsAt,
      handoff_mode: input.handoffMode,
      client_name: input.clientName,
      client_phone: input.clientPhone,
      watch_brand: input.watchBrand,
      watch_model: input.watchModel,
      watch_reference: input.watchReference,
      watch_serial: input.watchSerial ?? '',
      watch_finish: input.watchFinish ?? '',
      notes: input.notes ?? '',
      items: input.items.map((item) => ({
        service_id: item.serviceId,
        zone_id: item.zoneId,
      })),
    };
    const fingerprint = JSON.stringify(payload);
    if (this.unanswered?.payload !== fingerprint) {
      this.unanswered = { payload: fingerprint, key: crypto.randomUUID() };
    }

    const { data, error } = await this.client
      .rpc('create_booking', {
        p_demo_id: this.demoId,
        p_payload: { ...payload, idempotency_key: this.unanswered.key },
      })
      .single<DbBooking>();

    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to create booking' });
    }
    this.unanswered = null;
    this.emit();
    return mapBooking(data);
  }

  async rescheduleBooking(
    bookingId: string,
    startsAt: string,
  ): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('reschedule_booking', {
        p_booking_id: bookingId,
        p_starts_at: startsAt,
      })
      .single<DbBooking>();
    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to move the booking' });
    }
    this.emit();
    return mapBooking(data);
  }

  async moveOrder(
    bookingId: string,
    startsAt: string,
    watchmakerId: string,
  ): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('move_order', {
        p_booking_id: bookingId,
        p_starts_at: startsAt,
        p_watchmaker_id: watchmakerId,
      })
      .single<DbBooking>();
    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to move the order' });
    }
    this.emit();
    return mapBooking(data);
  }

  async cancelBooking(bookingId: string): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('cancel_booking', { p_booking_id: bookingId })
      .single<DbBooking>();
    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to cancel the booking' });
    }
    this.emit();
    return mapBooking(data);
  }

  async setStatus(bookingId: string, status: OrderStatus): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('set_status', {
        p_booking_id: bookingId,
        p_status: status,
      })
      .single<DbBooking>();

    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to update status' });
    }
    this.emit();
    return mapBooking(data);
  }

  async updateOrder(
    bookingId: string,
    input: UpdateOrderInput,
  ): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('update_order', {
        p_booking_id: bookingId,
        p_discount_pct: input.discountPct ?? null,
        p_notes: input.notes ?? null,
        p_items: input.items
          ? input.items.map((item) => ({
              service_id: item.serviceId,
              zone_id: item.zoneId,
            }))
          : null,
      })
      .single<DbBooking>();

    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to update order' });
    }
    this.emit();
    return mapBooking(data);
  }

  async saveIntakeMarks(
    bookingId: string,
    marks: IntakeMarkInput[],
  ): Promise<void> {
    const { error } = await this.client.rpc('save_intake_marks', {
      p_booking_id: bookingId,
      p_marks: marks.map((m) => ({
        x: m.x,
        y: m.y,
        kind: m.kind,
        note: m.note,
      })),
    });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async saveTimingReadings(
    bookingId: string,
    readings: TimingReadingInput[],
  ): Promise<void> {
    const { error } = await this.client.rpc('save_timing_readings', {
      p_booking_id: bookingId,
      p_readings: readings.map((r) => ({
        stage: r.stage,
        rate_spd: r.rateSpd,
        amplitude_deg: r.amplitudeDeg,
        beat_error_ms: r.beatErrorMs,
        water_atm: r.waterAtm,
      })),
    });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async proposeWork(
    bookingId: string,
    input: ProposeWorkInput,
  ): Promise<WorkRequest> {
    const { data, error } = await this.client
      .rpc('propose_work', {
        p_booking_id: bookingId,
        p_service_id: input.serviceId,
        p_zone_id: input.zoneId,
        p_note: input.note,
      })
      .single<DbWorkRequest>();
    if (error || !data) {
      throw mapWorkError(error ?? { message: 'Failed to send the request' });
    }
    this.emit();
    return mapWorkRequest(data);
  }

  async decideWork(
    requestId: string,
    decision: WorkDecision,
  ): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('decide_work', { p_request_id: requestId, p_decision: decision })
      .single<DbBooking>();
    if (error || !data) {
      throw mapWorkError(error ?? { message: 'Failed to save the answer' });
    }
    this.emit();
    return mapBooking(data);
  }

  async withdrawWork(requestId: string): Promise<void> {
    const { error } = await this.client.rpc('withdraw_work', {
      p_request_id: requestId,
    });
    if (error) throw mapWorkError(error);
    this.emit();
  }

  async setWatchSerial(bookingId: string, serial: string): Promise<void> {
    const { error } = await this.client.rpc('set_watch_serial', {
      p_booking_id: bookingId,
      p_serial: serial,
    });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async addPhoto(bookingId: string, input: AddPhotoInput): Promise<void> {
    if (!isAcceptedPhoto(input.image)) {
      throw new DataSourceError('validation', 'The photo must be a JPEG of up to 200 KB.');
    }
    const { error } = await this.client.rpc('add_photo', {
      p_booking_id: bookingId,
      p_stage: input.stage,
      p_caption: input.caption,
      p_image: input.image.slice(JPEG_PREFIX.length),
    });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async removePhoto(photoId: string): Promise<void> {
    const { error } = await this.client.rpc('remove_photo', { p_photo_id: photoId });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async getPhoto(photoId: string): Promise<string | null> {
    const { data, error } = await this.client.rpc('get_photo', { p_photo_id: photoId });
    if (error) throw mapRpcError(error);
    return typeof data === 'string' ? JPEG_PREFIX + data : null;
  }

  async signIn(staff: StaffIdentity): Promise<void> {
    const { error } = await this.client.rpc('sign_in_staff', {
      p_demo_id: this.demoId,
      p_role: staff.role,
      p_watchmaker_id: staff.watchmakerId,
    });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.rpc('sign_out_staff', { p_demo_id: this.demoId });
    if (error) throw mapRpcError(error);
    this.emit();
  }

  async resetDemo(): Promise<DataSnapshot> {
    const { error } = await this.client.rpc('reset_demo', {
      p_demo_id: this.demoId,
    });
    if (error) {
      throw mapRpcError(error);
    }
    const snap = await this.getSnapshot();
    this.emit();
    return snap;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
