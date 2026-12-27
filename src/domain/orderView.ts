import { sortPhotos } from './photos.ts';
import type { Catalog, DataSnapshot, OrderView } from './types.ts';

export function buildOrderViews(
  snapshot: DataSnapshot,
  catalog: Catalog,
): OrderView[] {
  const clientById = new Map(snapshot.clients.map((c) => [c.id, c]));
  const watchById = new Map(snapshot.watches.map((w) => [w.id, w]));
  const watchmakerById = new Map(catalog.watchmakers.map((m) => [m.id, m]));

  const itemsByBooking = new Map<string, DataSnapshot['bookingItems']>();
  for (const item of snapshot.bookingItems) {
    const list = itemsByBooking.get(item.bookingId);
    if (list) {
      list.push(item);
    } else {
      itemsByBooking.set(item.bookingId, [item]);
    }
  }

  const marksByBooking = new Map<string, DataSnapshot['intakeMarks']>();
  for (const mark of snapshot.intakeMarks) {
    const list = marksByBooking.get(mark.bookingId);
    if (list) {
      list.push(mark);
    } else {
      marksByBooking.set(mark.bookingId, [mark]);
    }
  }

  const readingsByBooking = new Map<string, DataSnapshot['timingReadings']>();
  for (const reading of snapshot.timingReadings) {
    const list = readingsByBooking.get(reading.bookingId);
    if (list) {
      list.push(reading);
    } else {
      readingsByBooking.set(reading.bookingId, [reading]);
    }
  }

  const requestsByBooking = new Map<string, DataSnapshot['workRequests']>();
  for (const request of snapshot.workRequests) {
    const list = requestsByBooking.get(request.bookingId);
    if (list) {
      list.push(request);
    } else {
      requestsByBooking.set(request.bookingId, [request]);
    }
  }
  for (const list of requestsByBooking.values()) {
    list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  const photosByBooking = new Map<string, DataSnapshot['photos']>();
  for (const photo of sortPhotos(snapshot.photos)) {
    const list = photosByBooking.get(photo.bookingId);
    if (list) list.push(photo);
    else photosByBooking.set(photo.bookingId, [photo]);
  }

  const eventsByBooking = new Map<string, DataSnapshot['orderEvents']>();
  for (const event of snapshot.orderEvents) {
    const list = eventsByBooking.get(event.bookingId);
    if (list) {
      list.unshift(event);
    } else {
      eventsByBooking.set(event.bookingId, [event]);
    }
  }

  const fallbackWatchmaker = catalog.watchmakers[0];

  return snapshot.bookings
    .map((booking) => {
      const client = clientById.get(booking.clientId) ?? {
        id: booking.clientId,
        name: 'Unknown Client',
        phone: '',
      };
      const watch = watchById.get(booking.watchId) ?? {
        id: booking.watchId,
        clientId: booking.clientId,
        brand: 'Unknown',
        model: 'Mechanical',
        reference: '',
        serial: '',
        finish: '',
        watchClass: 'dress' as const,
      };
      const watchmaker =
        watchmakerById.get(booking.watchmakerId) ?? fallbackWatchmaker;
      const items = itemsByBooking.get(booking.id) ?? [];
      const totalMinutes = items.reduce((sum, i) => sum + i.minutes, 0);

      return {
        ...booking,
        client,
        watch,
        watchmaker,
        items,
        intakeMarks: marksByBooking.get(booking.id) ?? [],
        timingReadings: readingsByBooking.get(booking.id) ?? [],
        workRequests: requestsByBooking.get(booking.id) ?? [],
        events: eventsByBooking.get(booking.id) ?? [],
        photos: photosByBooking.get(booking.id) ?? [],
        totalMinutes,
      };
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
