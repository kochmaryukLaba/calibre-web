import type {
  AddPhotoInput,
  Booking,
  Catalog,
  CreateBookingInput,
  DataSnapshot,
  IntakeMarkKind,
  OrderStatus,
  ProposeWorkInput,
  StaffIdentity,
  TimeSlot,
  TimingStage,
  UpdateOrderInput,
  WorkDecision,
  WorkRequest,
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
  /** Client: only while the order is received and its start is still ahead. */
  rescheduleBooking(bookingId: string, startsAt: string): Promise<Booking>;
  cancelBooking(bookingId: string): Promise<Booking>;
  /** Workshop: another time, another watchmaker or both, until the bench work starts. */
  moveOrder(
    bookingId: string,
    startsAt: string,
    watchmakerId: string,
  ): Promise<Booking>;
  setStatus(bookingId: string, status: OrderStatus): Promise<Booking>;
  updateOrder(bookingId: string, input: UpdateOrderInput): Promise<Booking>;
  saveIntakeMarks(bookingId: string, marks: IntakeMarkInput[]): Promise<void>;
  saveTimingReadings(
    bookingId: string,
    readings: TimingReadingInput[],
  ): Promise<void>;
  /** Workshop: ask the owner to agree to extra work. Price and time come from the catalog. */
  proposeWork(bookingId: string, input: ProposeWorkInput): Promise<WorkRequest>;
  /** Owner: approving adds the work to the order and moves its completion time. */
  decideWork(requestId: string, decision: WorkDecision): Promise<Booking>;
  withdrawWork(requestId: string): Promise<void>;
  /** Workshop: record the serial number of the watch in this order. Empty clears it. */
  setWatchSerial(bookingId: string, serial: string): Promise<void>;
  addPhoto(bookingId: string, input: AddPhotoInput): Promise<void>;
  removePhoto(photoId: string): Promise<void>;
  /** Data URL of an uploaded picture, null when it is gone */
  getPhoto(photoId: string): Promise<string | null>;
  /** The demo has no passwords: a visitor chooses who they are in the workshop. */
  signIn(staff: StaffIdentity): Promise<void>;
  signOut(): Promise<void>;
  resetDemo(): Promise<DataSnapshot>;
  subscribe(listener: () => void): () => void;
}
