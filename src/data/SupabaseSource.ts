import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { CATALOG } from './catalog.ts';
import type {
  DataSource,
  GetSlotsRequest,
  IntakeMarkInput,
  TimingReadingInput,
} from './DataSource.ts';
import { getAvailableSlots } from '../domain/schedule.ts';
import {
  DataSourceError,
  type Booking,
  type BookingItem,
  type Catalog,
  type Client,
  type CreateBookingInput,
  type DataSnapshot,
  type DemoSession,
  type HandoffMode,
  type IntakeMark,
  type IntakeMarkKind,
  type OrderStatus,
  type ProposeWorkInput,
  type TimeSlot,
  type TimingReading,
  type TimingStage,
  type UpdateOrderInput,
  type Watch,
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
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    status: row.status as OrderStatus,
    discountPct: row.discount_pct,
    subtotal: row.subtotal,
    total: row.total,
    notes: row.notes,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    rescheduledFrom: row.rescheduled_from,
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
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export class SupabaseSource implements DataSource {
  readonly mode = 'cloud' as const;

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
      .subscribe();
  }

  static async connect(
    url: string,
    publishableKey: string,
    timeoutMs = 4000,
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

    const timeout = new Promise<never>((_, reject) => {
      window.setTimeout(
        () => reject(new DataSourceError('offline', 'Supabase timed out')),
        timeoutMs,
      );
    });

    return Promise.race([boot, timeout]);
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
    const [
      demoRes,
      clientsRes,
      watchesRes,
      bookingsRes,
      itemsRes,
      marksRes,
      timingRes,
      workRes,
    ] = await Promise.all([
      this.client
        .from('demos')
        .select('*')
        .eq('id', this.demoId)
        .single<DbDemo>(),
      this.client
        .from('clients')
        .select('id, name, phone')
        .eq('demo_id', this.demoId),
      this.client
        .from('watches')
        .select('id, client_id, brand, model, reference, serial, watch_class')
        .eq('demo_id', this.demoId),
      this.client
        .from('bookings')
        .select('*')
        .eq('demo_id', this.demoId),
      this.client
        .from('booking_items')
        .select('id, booking_id, service_id, zone_id, service_name, price, minutes')
        .eq('demo_id', this.demoId),
      this.client
        .from('intake_marks')
        .select('id, booking_id, x, y, kind, note')
        .eq('demo_id', this.demoId),
      this.client
        .from('timing_readings')
        .select('id, booking_id, stage, rate_spd, amplitude_deg, beat_error_ms, water_atm, measured_at')
        .eq('demo_id', this.demoId),
      this.client
        .from('work_requests')
        .select('*')
        .eq('demo_id', this.demoId),
    ]);

    if (
      demoRes.error ||
      !demoRes.data ||
      clientsRes.error ||
      watchesRes.error ||
      bookingsRes.error ||
      itemsRes.error ||
      marksRes.error ||
      timingRes.error ||
      workRes.error
    ) {
      const firstErr =
        demoRes.error ??
        clientsRes.error ??
        watchesRes.error ??
        bookingsRes.error ??
        itemsRes.error ??
        marksRes.error ??
        timingRes.error ??
        workRes.error;
      throw mapRpcError(firstErr ?? { message: 'Demo session missing' });
    }

    const session: DemoSession = {
      id: demoRes.data.id,
      pairCode: demoRes.data.pair_code,
      nextNumber: demoRes.data.next_number,
      revision: demoRes.data.revision,
      createdAt: demoRes.data.created_at,
      expiresAt: demoRes.data.expires_at,
    };

    const clients: Client[] = (clientsRes.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      phone: c.phone as string,
    }));

    const watches: Watch[] = (watchesRes.data ?? []).map((w) => ({
      id: w.id as string,
      clientId: w.client_id as string,
      brand: w.brand as string,
      model: w.model as string,
      reference: w.reference as string,
      serial: w.serial as string,
      watchClass: w.watch_class as WatchClassId,
    }));

    const bookings: Booking[] = (
      (bookingsRes.data ?? []) as DbBooking[]
    ).map(mapBooking);

    const bookingItems: BookingItem[] = (itemsRes.data ?? []).map((i) => ({
      id: i.id as string,
      bookingId: i.booking_id as string,
      serviceId: i.service_id as string,
      zoneId: (i.zone_id as ZoneId | null) ?? null,
      serviceName: i.service_name as string,
      price: Number(i.price),
      minutes: Number(i.minutes),
    }));

    const intakeMarks: IntakeMark[] = (marksRes.data ?? []).map((m) => ({
      id: m.id as string,
      bookingId: m.booking_id as string,
      x: Number(m.x),
      y: Number(m.y),
      kind: m.kind as IntakeMarkKind,
      note: m.note as string,
    }));

    const timingReadings: TimingReading[] = (timingRes.data ?? []).map((t) => ({
      id: t.id as string,
      bookingId: t.booking_id as string,
      stage: t.stage as TimingStage,
      rateSpd: Number(t.rate_spd),
      amplitudeDeg: Number(t.amplitude_deg),
      beatErrorMs: Number(t.beat_error_ms),
      waterAtm: Number(t.water_atm),
      measuredAt: t.measured_at as string,
    }));

    return {
      mode: 'cloud',
      session,
      clients,
      watches,
      bookings,
      bookingItems,
      intakeMarks,
      timingReadings,
      workRequests: ((workRes.data ?? []) as DbWorkRequest[]).map(
        mapWorkRequest,
      ),
    };
  }

  async getSlots(params: GetSlotsRequest): Promise<TimeSlot[]> {
    const snap = await this.getSnapshot();
    return getAvailableSlots({
      catalog: CATALOG,
      bookings: snap.bookings,
      dateUtc: params.dateUtc,
      durationMinutes: params.durationMinutes,
      watchmakerId: params.watchmakerId,
      nowIso: new Date().toISOString(),
    });
  }

  async createBooking(input: CreateBookingInput): Promise<Booking> {
    const { data, error } = await this.client
      .rpc('create_booking', {
        p_demo_id: this.demoId,
        p_payload: {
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
          notes: input.notes ?? '',
          items: input.items.map((item) => ({
            service_id: item.serviceId,
            zone_id: item.zoneId,
          })),
        },
      })
      .single<DbBooking>();

    if (error || !data) {
      throw mapRpcError(error ?? { message: 'Failed to create booking' });
    }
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
