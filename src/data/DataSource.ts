import type {
  Booking,
  Catalog,
  CreateBookingInput,
  DataSnapshot,
  IntakeMarkKind,
  OrderStatus,
  TimeSlot,
  TimingStage,
  UpdateOrderInput,
} from '../domain/types.ts';

export interface GetSlotsRequest {
  dateUtc: string;
  durationMinutes: number;
  watchmakerId: string;
}

export interface IntakeMarkInput {
  x: number;
  y: number;
  kind: IntakeMarkKind;
  note: string;
}

export interface TimingReadingInput {
  stage: TimingStage;
  rateSpd: number;
  amplitudeDeg: number;
  beatErrorMs: number;
  waterAtm: number;
}

export interface DataSource {
  readonly mode: 'local' | 'cloud';
  getCatalog(): Promise<Catalog>;
  getSnapshot(): Promise<DataSnapshot>;
  getSlots(params: GetSlotsRequest): Promise<TimeSlot[]>;
  createBooking(input: CreateBookingInput): Promise<Booking>;
  setStatus(bookingId: string, status: OrderStatus): Promise<Booking>;
  updateOrder(bookingId: string, input: UpdateOrderInput): Promise<Booking>;
  saveIntakeMarks(bookingId: string, marks: IntakeMarkInput[]): Promise<void>;
  saveTimingReadings(
    bookingId: string,
    readings: TimingReadingInput[],
  ): Promise<void>;
  resetDemo(): Promise<DataSnapshot>;
  subscribe(listener: () => void): () => void;
}
