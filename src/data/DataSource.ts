import type {
  Booking,
  Catalog,
  CreateBookingInput,
  DataSnapshot,
  OrderStatus,
  TimeSlot,
  UpdateOrderInput,
} from '../domain/types.ts';

export interface GetSlotsRequest {
  dateUtc: string;
  durationMinutes: number;
  watchmakerId: string;
}

export interface DataSource {
  readonly mode: 'local' | 'cloud';
  getCatalog(): Promise<Catalog>;
  getSnapshot(): Promise<DataSnapshot>;
  getSlots(params: GetSlotsRequest): Promise<TimeSlot[]>;
  createBooking(input: CreateBookingInput): Promise<Booking>;
  setStatus(bookingId: string, status: OrderStatus): Promise<Booking>;
  updateOrder(bookingId: string, input: UpdateOrderInput): Promise<Booking>;
  resetDemo(): Promise<DataSnapshot>;
  subscribe(listener: () => void): () => void;
}
