import { calculateLineItem, calculateQuote } from '../domain/price.ts';
import { reconstructOrderEvents } from '../domain/orderEvents.ts';
import { computeEndsAt } from '../domain/schedule.ts';
import type {
  Booking,
  BookingItem,
  Catalog,
  Client,
  DataSnapshot,
  HandoffMode,
  IntakeMark,
  OrderPhoto,
  PhotoStage,
  IntakeMarkKind,
  OrderStatus,
  ServiceSelection,
  TimingReading,
  Watch,
  WatchClassId,
  WorkRequest,
} from '../domain/types.ts';

import { HISTORY_CLIENTS, HISTORY_VISITS, HISTORY_WATCHES } from './demoHistory.ts';

const MS_PER_DAY = 86_400_000;
const PAIR_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export function generatePairCode(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (const byte of bytes) {
    code += PAIR_CODE_ALPHABET[byte % PAIR_CODE_ALPHABET.length];
  }
  return code;
}

interface SeedSpec {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  watchId: string;
  brand: string;
  model: string;
  reference: string;
  serial?: string;
  watchClass: WatchClassId;
  watchmakerId: string;
  handoffMode: HandoffMode;
  /** Offset in whole days relative to today 00:00 UTC */
  dayOffset: number;
  startHourUtc: number;
  status: OrderStatus;
  discountPct: number;
  notes: string;
  items: ServiceSelection[];
  deliveredDayOffset?: number;
  /** Day the visit was booked; by default the day before it */
  bookedDayOffset?: number;
  /** Extra work waiting for the owner's answer */
  proposal?: ServiceSelection & { note: string };
  marks?: Array<{ x: number; y: number; kind: IntakeMarkKind; note: string }>;
  timing?: Array<{
    stage: 'before' | 'after';
    rateSpd: number;
    amplitudeDeg: number;
    beatErrorMs: number;
    waterAtm: number;
  }>;
}

/** The SQL seed (migration 10) carries the same orders; the contract test compares them. */
export const SEED_SPECS: readonly SeedSpec[] = [
  // Active orders (today & upcoming days — non-overlapping per watchmaker)
  {
    id: 'bk-1035',
    number: 'CS-1035',
    clientId: 'cl-1',
    clientName: 'Arthur Pendelton',
    clientPhone: '+1 (415) 555-0142',
    watchId: 'wt-1',
    brand: 'Aldermoor',
    model: 'Orbit Chronograph',
    reference: 'AO.4210.01',
    serial: 'DX-7741 2905',
    watchClass: 'chronograph',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    dayOffset: 0,
    startHourUtc: 10,
    status: 'in_service',
    discountPct: 0,
    notes: 'Chronograph reset slightly off-center; client prefers original unpolished bevels.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    marks: [
      { x: 0.24, y: 0.31, kind: 'scratch', note: 'Hairline mark near 11 o-clock crystal edge' },
      { x: 0.38, y: 0.62, kind: 'dent', note: 'Light ding on lower right lug' },
    ],
    timing: [
      { stage: 'before', rateSpd: -18.4, amplitudeDeg: 232, beatErrorMs: 1.8, waterAtm: 5 },
    ],
    proposal: {
      serviceId: 'crystal_replace',
      zoneId: 'crystal',
      note: 'With the bezel off, the hairline at 11 o’clock turns out to reach the gasket seat. The watch will not hold 10 ATM until the crystal is replaced.',
    },
  },
  {
    id: 'bk-1036',
    number: 'CS-1036',
    clientId: 'cl-2',
    clientName: 'Elena Rostova',
    clientPhone: '+1 (212) 555-0188',
    watchId: 'wt-2',
    brand: 'Vaurelle',
    model: 'Slimline Thirty-Eight',
    reference: 'VS-3801',
    serial: 'DX-3108 6642',
    watchClass: 'dress',
    watchmakerId: 'claire',
    handoffMode: 'courier',
    dayOffset: 0,
    startHourUtc: 11,
    status: 'timing_test',
    discountPct: 10,
    notes: 'Running 5-position chronometer stability check overnight.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'dial_restore', zoneId: 'dial' },
    ],
    timing: [
      { stage: 'before', rateSpd: -11.2, amplitudeDeg: 248, beatErrorMs: 1.1, waterAtm: 3 },
      { stage: 'after', rateSpd: 0.6, amplitudeDeg: 296, beatErrorMs: 0.1, waterAtm: 5 },
    ],
  },
  {
    id: 'bk-1037',
    number: 'CS-1037',
    clientId: 'cl-3',
    clientName: 'Marcus Vance',
    clientPhone: '+1 (312) 555-0194',
    watchId: 'wt-3',
    brand: 'Corwick',
    model: 'Harbour 39',
    reference: 'CH-3901N',
    serial: 'DX-5526 0917',
    watchClass: 'diver',
    watchmakerId: 'kenji',
    handoffMode: 'studio',
    dayOffset: 1,
    startHourUtc: 10,
    status: 'diagnostics',
    discountPct: 0,
    notes: 'Bezel action feels gritty after saltwater dive; inspect click spring.',
    items: [
      { serviceId: 'bezel_service', zoneId: 'bezel' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    marks: [
      { x: 0.31, y: 0.22, kind: 'scratch', note: 'Bezel insert scuff at 12 pip' },
    ],
  },
  {
    id: 'bk-1038',
    number: 'CS-1038',
    clientId: 'cl-4',
    clientName: 'Nadia Al-Mansoor',
    clientPhone: '+1 (646) 555-0123',
    watchId: 'wt-4',
    brand: 'Hoshimura',
    model: 'Winter Field',
    reference: 'HW-211',
    watchClass: 'dress',
    watchmakerId: 'marco',
    handoffMode: 'studio',
    dayOffset: 1,
    startHourUtc: 13,
    status: 'received',
    discountPct: 0,
    notes: 'Light mirror-polish touch-up on bezel and bracelet clasp.',
    items: [
      { serviceId: 'case_polish', zoneId: 'case_bracelet' },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
  },
  {
    id: 'bk-1039',
    number: 'CS-1039',
    clientId: 'cl-5',
    clientName: 'David Chen',
    clientPhone: '+1 (206) 555-0177',
    watchId: 'wt-5',
    brand: 'Marrowby',
    model: 'Deepwater Date',
    reference: 'MD-4120',
    serial: 'DX-6647 1130',
    watchClass: 'diver',
    watchmakerId: 'kenji',
    handoffMode: 'studio',
    dayOffset: 2,
    startHourUtc: 11,
    status: 'ready',
    discountPct: 0,
    notes: 'Passed 10 ATM wet/dry test. Ready for client pickup.',
    items: [
      { serviceId: 'regulation', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: 9.4, amplitudeDeg: 262, beatErrorMs: 0.7, waterAtm: 10 },
      { stage: 'after', rateSpd: 0.4, amplitudeDeg: 301, beatErrorMs: 0.1, waterAtm: 10 },
    ],
  },
  {
    id: 'bk-1040',
    number: 'CS-1040',
    clientId: 'cl-6',
    clientName: 'Sofia Lindqvist',
    clientPhone: '+1 (617) 555-0156',
    watchId: 'wt-6',
    brand: 'Kestrane',
    model: 'Meridian Chronograph',
    reference: 'KM.3600',
    watchClass: 'chronograph',
    watchmakerId: 'henrik',
    handoffMode: 'courier',
    dayOffset: 3,
    startHourUtc: 10,
    status: 'received',
    discountPct: 5,
    notes: 'Insured courier scheduled; client requested sapphire crystal swap.',
    items: [
      { serviceId: 'crystal_replace', zoneId: 'crystal' },
      { serviceId: 'regulation', zoneId: 'movement' },
    ],
  },

  // Delivered orders within last 30 days (drives Overview KPIs & daily chart)
  {
    id: 'bk-1030',
    number: 'CS-1030',
    clientId: 'cl-1',
    clientName: 'Arthur Pendelton',
    clientPhone: '+1 (415) 555-0142',
    watchId: 'wt-7',
    brand: 'Delaurine',
    model: 'Carré Louis',
    reference: 'DC-0011',
    watchClass: 'dress',
    watchmakerId: 'claire',
    handoffMode: 'studio',
    dayOffset: -22,
    startHourUtc: 10,
    status: 'delivered',
    deliveredDayOffset: -20,
    discountPct: 0,
    notes: 'Delivered in velvet travel pouch.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
  },
  {
    id: 'bk-1031',
    number: 'CS-1031',
    clientId: 'cl-7',
    clientName: 'Lucas Meyer',
    clientPhone: '+1 (305) 555-0131',
    watchId: 'wt-8',
    brand: 'Brisane',
    model: 'Abyssal Automatic',
    reference: 'BA-5015',
    serial: 'DX-2093 4418',
    watchClass: 'diver',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    dayOffset: -15,
    startHourUtc: 10,
    status: 'delivered',
    deliveredDayOffset: -13,
    discountPct: 10,
    notes: 'Full collector restoration completed.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'crystal_replace', zoneId: 'crystal' },
      { serviceId: 'case_polish', zoneId: 'case_bracelet' },
      { serviceId: 'dial_restore', zoneId: 'dial' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: -14.7, amplitudeDeg: 238, beatErrorMs: 1.4, waterAtm: 3 },
      { stage: 'after', rateSpd: 0.9, amplitudeDeg: 298, beatErrorMs: 0.1, waterAtm: 30 },
    ],
  },
  {
    id: 'bk-1032',
    number: 'CS-1032',
    clientId: 'cl-8',
    clientName: 'Hannah Brooks',
    clientPhone: '+1 (512) 555-0165',
    watchId: 'wt-9',
    brand: 'Rheinfelt',
    model: 'Navigator Chronograph',
    reference: 'RN-3716',
    serial: 'DX-8815 0263',
    watchClass: 'chronograph',
    watchmakerId: 'marco',
    handoffMode: 'courier',
    dayOffset: -8,
    startHourUtc: 11,
    status: 'delivered',
    deliveredDayOffset: -6,
    discountPct: 0,
    notes: 'Returned via insured express courier.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: -9.6, amplitudeDeg: 251, beatErrorMs: 1.2, waterAtm: 5 },
      { stage: 'after', rateSpd: 1.2, amplitudeDeg: 294, beatErrorMs: 0.2, waterAtm: 10 },
    ],
  },
  {
    id: 'bk-1033',
    number: 'CS-1033',
    clientId: 'cl-2',
    clientName: 'Elena Rostova',
    clientPhone: '+1 (212) 555-0188',
    watchId: 'wt-10',
    brand: 'Estmere',
    model: 'Classic Sector',
    reference: 'ES-2828',
    watchClass: 'dress',
    watchmakerId: 'kenji',
    handoffMode: 'studio',
    dayOffset: -3,
    startHourUtc: 12,
    status: 'delivered',
    deliveredDayOffset: -2,
    discountPct: 0,
    notes: 'Demagnetized and regulated to +0.8 s/day.',
    items: [
      { serviceId: 'regulation', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: 16.3, amplitudeDeg: 262, beatErrorMs: 0.8, waterAtm: 3 },
      { stage: 'after', rateSpd: 0.8, amplitudeDeg: 288, beatErrorMs: 0.2, waterAtm: 5 },
    ],
  },

  // Earlier visits of the CS-1035 watch (feed its service history, outside the KPI window)
  {
    id: 'bk-0412',
    number: 'CS-0412',
    clientId: 'cl-1',
    clientName: 'Arthur Pendelton',
    clientPhone: '+1 (415) 555-0142',
    watchId: 'wt-1',
    brand: 'Aldermoor',
    model: 'Orbit Chronograph',
    reference: 'AO.4210.01',
    serial: 'DX-7741 2905',
    watchClass: 'chronograph',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    dayOffset: -1840,
    startHourUtc: 10,
    status: 'delivered',
    deliveredDayOffset: -1836,
    discountPct: 0,
    notes: 'First full service. Mainspring and gaskets replaced.',
    items: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: -24.6, amplitudeDeg: 218, beatErrorMs: 2.1, waterAtm: 3 },
      { stage: 'after', rateSpd: 1.4, amplitudeDeg: 302, beatErrorMs: 0.1, waterAtm: 10 },
    ],
  },
  {
    id: 'bk-0768',
    number: 'CS-0768',
    clientId: 'cl-1',
    clientName: 'Arthur Pendelton',
    clientPhone: '+1 (415) 555-0142',
    watchId: 'wt-1',
    brand: 'Aldermoor',
    model: 'Orbit Chronograph',
    reference: 'AO.4210.01',
    serial: 'DX-7741 2905',
    watchClass: 'chronograph',
    watchmakerId: 'henrik',
    handoffMode: 'studio',
    dayOffset: -760,
    startHourUtc: 10,
    status: 'delivered',
    deliveredDayOffset: -759,
    discountPct: 0,
    notes: 'Magnetised by a phone case. Regulated in five positions.',
    items: [
      { serviceId: 'regulation', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
    timing: [
      { stage: 'before', rateSpd: -9.8, amplitudeDeg: 264, beatErrorMs: 0.9, waterAtm: 8 },
      { stage: 'after', rateSpd: 0.8, amplitudeDeg: 291, beatErrorMs: 0.2, waterAtm: 10 },
    ],
  },

  // Cancelled order (hidden behind filter toggle in Workshop)
  {
    id: 'bk-1034',
    number: 'CS-1034',
    clientId: 'cl-3',
    clientName: 'Marcus Vance',
    clientPhone: '+1 (312) 555-0194',
    watchId: 'wt-3',
    brand: 'Corwick',
    model: 'Harbour 39',
    reference: 'CH-3901N',
    serial: 'DX-5526 0917',
    watchClass: 'diver',
    watchmakerId: 'marco',
    handoffMode: 'studio',
    dayOffset: -5,
    startHourUtc: 14,
    status: 'cancelled',
    discountPct: 0,
    notes: 'Rescheduled by client.',
    items: [{ serviceId: 'ultrasonic', zoneId: null }],
  },
];

/** The half year before today, in the same form as the orders above. */
function historySpecs(catalog: Catalog): SeedSpec[] {
  const zoneOf = new Map(catalog.services.map((s) => [s.id, s.zones[0] ?? null]));
  return HISTORY_VISITS.map((visit): SeedSpec => {
    const [
      number,
      watch,
      watchmakerId,
      handoffMode,
      dayOffset,
      startHourUtc,
      status,
      discountPct,
      deliveredDay,
      bookedDay,
      work,
      notes,
      timing,
    ] = visit;
    const [client, brand, model, reference, serial, watchClass] = HISTORY_WATCHES[watch];
    const [clientName, clientPhone] = HISTORY_CLIENTS[client];
    const digits = String(number).padStart(4, '0');
    return {
      id: `bk-${digits}`,
      number: `CS-${digits}`,
      clientId: `cl-h${client + 1}`,
      clientName,
      clientPhone,
      watchId: `wt-h${watch + 1}`,
      brand,
      model,
      reference,
      serial,
      watchClass,
      watchmakerId,
      handoffMode,
      dayOffset,
      startHourUtc,
      status,
      discountPct,
      notes,
      items: work
        .split(',')
        .map((serviceId) => ({ serviceId, zoneId: zoneOf.get(serviceId) ?? null })),
      deliveredDayOffset: deliveredDay ?? undefined,
      bookedDayOffset: bookedDay,
      timing: timing
        ? (['before', 'after'] as const).slice(0, timing.length / 4).map((stage, i) => {
            const [rateSpd, amplitudeDeg, beatErrorMs, waterAtm] = timing.slice(i * 4);
            return { stage, rateSpd, amplitudeDeg, beatErrorMs, waterAtm };
          })
        : undefined,
    };
  });
}

/** Pictures in public/photos. private.seed_demo_photos in the database has the same list. */
const SEED_PHOTOS: ReadonlyArray<{
  number: string;
  stage: PhotoStage;
  asset: string;
  caption: string;
  /** After the start of the work */
  minute: number;
}> = [
  { number: 'CS-1035', stage: 'intake', asset: 'orbit-arrival', caption: 'Front, on arrival', minute: 10 },
  { number: 'CS-1035', stage: 'intake', asset: 'orbit-back', caption: 'Case back before opening', minute: 12 },
  { number: 'CS-1035', stage: 'bench', asset: 'orbit-open', caption: 'Case open, movement out', minute: 95 },
  { number: 'CS-1036', stage: 'intake', asset: 'slimline-arrival', caption: 'Front, on arrival', minute: 10 },
  { number: 'CS-1036', stage: 'bench', asset: 'slimline-open', caption: 'Dial off, movement ready for cleaning', minute: 70 },
  { number: 'CS-1039', stage: 'intake', asset: 'deepwater-arrival', caption: 'Front, on arrival', minute: 10 },
  { number: 'CS-1039', stage: 'bench', asset: 'deepwater-open', caption: 'New gaskets before closing', minute: 60 },
  { number: 'CS-1039', stage: 'finished', asset: 'deepwater-finished', caption: 'After the pressure test', minute: 130 },
  { number: 'CS-1031', stage: 'intake', asset: 'abyssal-arrival', caption: 'Front, on arrival', minute: 10 },
  { number: 'CS-1031', stage: 'finished', asset: 'abyssal-finished', caption: 'Ready for handover', minute: 400 },
];

function seedPhotos(bookings: Booking[], nowIso: string): OrderPhoto[] {
  return SEED_PHOTOS.flatMap(({ number, stage, asset, caption, minute }) => {
    const booking = bookings.find((b) => b.number === number);
    if (!booking) return [];
    const taken = Math.min(
      Date.parse(booking.startsAt) + minute * 60_000,
      Date.parse(nowIso) - 3_600_000 + minute * 1000,
    );
    return [
      {
        id: `photo-${asset}`,
        bookingId: booking.id,
        stage,
        caption,
        asset,
        createdAt: new Date(taken).toISOString(),
      },
    ];
  });
}

export function createDemoSnapshot(
  catalog: Catalog,
  nowIso = new Date().toISOString(),
): DataSnapshot {
  const nowDate = new Date(nowIso);
  const todayUtcStart = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate(),
  );

  const clientMap = new Map<string, Client>();
  const watchMap = new Map<string, Watch>();
  const bookings: Booking[] = [];
  const bookingItems: BookingItem[] = [];
  const intakeMarks: IntakeMark[] = [];
  const timingReadings: TimingReading[] = [];
  const workRequests: WorkRequest[] = [];

  for (const spec of [...SEED_SPECS, ...historySpecs(catalog)]) {
    if (!clientMap.has(spec.clientId)) {
      clientMap.set(spec.clientId, {
        id: spec.clientId,
        name: spec.clientName,
        phone: spec.clientPhone,
      });
    }

    if (!watchMap.has(spec.watchId)) {
      watchMap.set(spec.watchId, {
        id: spec.watchId,
        clientId: spec.clientId,
        brand: spec.brand,
        model: spec.model,
        reference: spec.reference,
        serial: spec.serial ?? '',
        finish: '',
        watchClass: spec.watchClass,
      });
    }

    const quote = calculateQuote(
      catalog,
      spec.watchClass,
      spec.items,
      spec.discountPct,
    );

    const startsAt = new Date(
      todayUtcStart + spec.dayOffset * MS_PER_DAY + spec.startHourUtc * 3_600_000,
    ).toISOString();
    const endsAt = computeEndsAt(startsAt, quote.totalMinutes, catalog.studioHours);

    // Upcoming visits were booked earlier, never in the future
    const createdAt = new Date(
      Math.min(
        todayUtcStart +
          (spec.bookedDayOffset ?? spec.dayOffset - 1) * MS_PER_DAY +
          11 * 3_600_000,
        nowDate.getTime(),
      ),
    ).toISOString();

    const deliveredAt =
      spec.status === 'delivered' && spec.deliveredDayOffset !== undefined
        ? new Date(
            todayUtcStart + spec.deliveredDayOffset * MS_PER_DAY + 16 * 3_600_000,
          ).toISOString()
        : null;

    bookings.push({
      id: spec.id,
      number: spec.number,
      clientId: spec.clientId,
      watchId: spec.watchId,
      watchmakerId: spec.watchmakerId,
      handoffMode: spec.handoffMode,
      startsAt,
      endsAt,
      status: spec.status,
      discountPct: spec.discountPct,
      subtotal: quote.subtotal,
      total: quote.total,
      notes: spec.notes,
      createdAt,
      deliveredAt,
      rescheduledFrom: null,
      cancelledByClient: false,
    });

    quote.items.forEach((item, index) => {
      bookingItems.push({
        id: `${spec.id}-item-${index + 1}`,
        bookingId: spec.id,
        serviceId: item.serviceId,
        zoneId: item.zoneId,
        serviceName: item.serviceName,
        price: item.price,
        minutes: item.minutes,
      });
    });

    spec.marks?.forEach((mark, index) => {
      intakeMarks.push({
        id: `${spec.id}-mark-${index + 1}`,
        bookingId: spec.id,
        x: mark.x,
        y: mark.y,
        kind: mark.kind,
        note: mark.note,
      });
    });

    if (spec.proposal) {
      const { note, ...selection } = spec.proposal;
      workRequests.push({
        id: `${spec.id}-work-1`,
        bookingId: spec.id,
        ...calculateLineItem(catalog, spec.watchClass, selection),
        note,
        status: 'pending',
        createdAt: nowIso,
        decidedAt: null,
      });
    }

    spec.timing?.forEach((reading, index) => {
      timingReadings.push({
        id: `${spec.id}-timing-${index + 1}`,
        bookingId: spec.id,
        stage: reading.stage,
        rateSpd: reading.rateSpd,
        amplitudeDeg: reading.amplitudeDeg,
        beatErrorMs: reading.beatErrorMs,
        waterAtm: reading.waterAtm,
        measuredAt: new Date(
          Date.parse(startsAt) + (reading.stage === 'before' ? 1_800_000 : 7_200_000),
        ).toISOString(),
      });
    });
  }

  const snapshot: DataSnapshot = {
    mode: 'local',
    session: {
      id: `local-${generatePairCode().toLowerCase()}`,
      pairCode: generatePairCode(),
      nextNumber: 1041,
      revision: 1,
      createdAt: nowIso,
      expiresAt: new Date(Date.parse(nowIso) + MS_PER_DAY).toISOString(),
    },
    clients: Array.from(clientMap.values()),
    watches: Array.from(watchMap.values()),
    bookings,
    bookingItems,
    intakeMarks,
    timingReadings,
    workRequests,
    orderEvents: [],
    photos: seedPhotos(bookings, nowIso),
    staff: null,
  };
  snapshot.orderEvents = reconstructOrderEvents(snapshot, nowIso);
  return snapshot;
}
