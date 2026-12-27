export type WatchClassId = 'dress' | 'diver' | 'chronograph';

export type ZoneId =
  | 'crystal'
  | 'bezel'
  | 'dial'
  | 'movement'
  | 'case_bracelet';

export type ServiceScope = 'zone' | 'watch';

export type OrderStatus =
  | 'received'
  | 'diagnostics'
  | 'in_service'
  | 'timing_test'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export const BOARD_STATUSES: readonly OrderStatus[] = [
  'received',
  'diagnostics',
  'in_service',
  'timing_test',
  'ready',
  'delivered',
] as const;

export const ACTIVE_STATUSES: readonly OrderStatus[] = [
  'received',
  'diagnostics',
  'in_service',
  'timing_test',
  'ready',
] as const;

export type HandoffMode = 'studio' | 'courier';

export type IntakeMarkKind = 'scratch' | 'dent' | 'lume_wear' | 'moisture';

export type TimingStage = 'before' | 'after';

export interface StudioHours {
  openHourUtc: number;
  closeHourUtc: number;
  lastStartHourUtc: number;
}

export interface WatchClass {
  id: WatchClassId;
  name: string;
  subtitle: string;
  caseMm: number;
  caliberFactor: number;
}

export interface WatchZone {
  id: ZoneId;
  name: string;
  layerOrder: number;
  complexity: number;
}

export interface ServiceDef {
  id: string;
  name: string;
  shortDescription: string;
  scope: ServiceScope;
  zones: ZoneId[];
  basePrice: number;
  baseMinutes: number;
  minPrice: number;
}

export interface ServiceSelection {
  serviceId: string;
  zoneId: ZoneId | null;
}

export interface ServicePackage {
  id: string;
  name: string;
  tagline: string;
  items: ServiceSelection[];
}

export interface Watchmaker {
  id: string;
  name: string;
  title: string;
}

export interface Catalog {
  version: string;
  currency: string;
  studioHours: StudioHours;
  watchClasses: WatchClass[];
  zones: WatchZone[];
  services: ServiceDef[];
  packages: ServicePackage[];
  watchmakers: Watchmaker[];
}

export interface DemoSession {
  id: string;
  pairCode: string;
  nextNumber: number;
  revision: number;
  createdAt: string;
  expiresAt: string;
}

export interface Client {
  id: string;
  name: string;
  phone: string;
}

export interface Watch {
  id: string;
  clientId: string;
  brand: string;
  model: string;
  reference: string;
  /** Empty when not recorded */
  serial: string;
  /** The finish picked in the 3D view, empty when nobody picked one */
  finish: string;
  watchClass: WatchClassId;
}

export interface BookingItem {
  id: string;
  bookingId: string;
  serviceId: string;
  zoneId: ZoneId | null;
  serviceName: string;
  price: number;
  minutes: number;
}

export interface IntakeMark {
  id: string;
  bookingId: string;
  x: number;
  y: number;
  kind: IntakeMarkKind;
  note: string;
}

export interface TimingReading {
  id: string;
  bookingId: string;
  stage: TimingStage;
  rateSpd: number;
  amplitudeDeg: number;
  beatErrorMs: number;
  waterAtm: number;
  measuredAt: string;
}

export type WorkRequestStatus =
  | 'pending'
  | 'approved'
  | 'declined'
  | 'withdrawn';

export type WorkDecision = 'approved' | 'declined';

/** Extra work a watchmaker found on the bench and the owner has to agree to. */
export interface WorkRequest {
  id: string;
  bookingId: string;
  serviceId: string;
  zoneId: ZoneId | null;
  serviceName: string;
  price: number;
  minutes: number;
  note: string;
  status: WorkRequestStatus;
  createdAt: string;
  decidedAt: string | null;
}

export interface ProposeWorkInput extends ServiceSelection {
  note: string;
}

export interface Booking {
  id: string;
  number: string;
  clientId: string;
  watchId: string;
  watchmakerId: string;
  handoffMode: HandoffMode;
  startsAt: string;
  endsAt: string;
  status: OrderStatus;
  discountPct: number;
  subtotal: number;
  total: number;
  notes: string;
  createdAt: string;
  deliveredAt: string | null;
  /** Previous start when the client moved the booking */
  rescheduledFrom: string | null;
  cancelledByClient: boolean;
}

export type OrderEventKind =
  | 'order.created'
  | 'order.status_changed'
  | 'order.rescheduled'
  | 'order.reassigned'
  | 'order.updated'
  | 'work.proposed'
  | 'work.approved'
  | 'work.declined'
  | 'work.withdrawn'
  | 'intake.recorded'
  | 'timing.recorded';

/** One line of the order history. Events are only ever added. */
export interface OrderEvent {
  id: string;
  bookingId: string;
  kind: OrderEventKind;
  actor: 'client' | 'workshop' | 'api';
  data: Record<string, string | number>;
  createdAt: string;
}

export type StaffRole = 'owner' | 'reception' | 'watchmaker';

export interface StaffIdentity {
  role: StaffRole;
  /** Set for a watchmaker only */
  watchmakerId: string | null;
}

export type PhotoStage = 'intake' | 'bench' | 'finished';

/** The picture itself is loaded separately, see DataSource.getPhoto */
export interface OrderPhoto {
  id: string;
  bookingId: string;
  stage: PhotoStage;
  caption: string;
  /** Name of a picture that ships with the site, null for an uploaded one */
  asset: string | null;
  createdAt: string;
}

export interface AddPhotoInput {
  stage: PhotoStage;
  caption: string;
  /** JPEG data URL */
  image: string;
}

export interface DataSnapshot {
  mode: 'local' | 'cloud';
  session: DemoSession;
  clients: Client[];
  watches: Watch[];
  bookings: Booking[];
  bookingItems: BookingItem[];
  intakeMarks: IntakeMark[];
  timingReadings: TimingReading[];
  workRequests: WorkRequest[];
  /** In the order they happened */
  orderEvents: OrderEvent[];
  photos: OrderPhoto[];
  /** Who this browser is signed in as in the workshop, null for a client */
  staff: StaffIdentity | null;
}

export interface OrderView extends Booking {
  client: Client;
  watch: Watch;
  watchmaker: Watchmaker;
  items: BookingItem[];
  intakeMarks: IntakeMark[];
  timingReadings: TimingReading[];
  /** Newest first */
  workRequests: WorkRequest[];
  /** Newest first */
  events: OrderEvent[];
  /** By stage, then by time */
  photos: OrderPhoto[];
  totalMinutes: number;
}

export interface TimeSlot {
  watchmakerId: string;
  availableWatchmakerIds: string[];
  startsAt: string;
  endsAt: string;
}

export interface CreateBookingInput {
  watchClass: WatchClassId;
  items: ServiceSelection[];
  watchmakerId: string;
  startsAt: string;
  handoffMode: HandoffMode;
  clientName: string;
  clientPhone: string;
  watchBrand: string;
  watchModel: string;
  watchReference: string;
  watchSerial?: string;
  watchFinish?: string;
  notes?: string;
}

export interface UpdateOrderInput {
  discountPct?: number;
  notes?: string;
  items?: ServiceSelection[];
}

export type DataSourceErrorCode =
  | 'slot_taken'
  | 'validation'
  | 'not_found'
  | 'forbidden'
  | 'offline';

export class DataSourceError extends Error {
  readonly code: DataSourceErrorCode;

  constructor(code: DataSourceErrorCode, message: string) {
    super(message);
    this.name = 'DataSourceError';
    this.code = code;
  }
}
