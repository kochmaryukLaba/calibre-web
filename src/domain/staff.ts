import type { Booking, StaffIdentity, StaffRole, Watchmaker } from './types.ts';

/**
 * desk: dates, prices, clients and cancelling. bench: timing and extra work.
 * order: stages, marks, serial numbers and photos.
 * private.assert_staff in the database holds the same rules.
 */
export type StaffPermission = 'desk' | 'bench' | 'order';
export type WorkshopPage = 'orders' | 'schedule' | 'overview' | 'clients';

export const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  reception: 'Front desk',
  watchmaker: 'Watchmaker',
};

export function canStaff(
  staff: StaffIdentity | null | undefined,
  permission: StaffPermission,
  order: Pick<Booking, 'watchmakerId'>,
): boolean {
  switch (staff?.role) {
    case 'owner':
      return true;
    case 'reception':
      return permission !== 'bench';
    case 'watchmaker':
      return permission !== 'desk' && order.watchmakerId === staff.watchmakerId;
    default:
      return false;
  }
}

export function canOpenPage(
  staff: StaffIdentity | null | undefined,
  page: WorkshopPage,
): boolean {
  if (!staff) return false;
  if (page === 'overview') return staff.role === 'owner';
  if (page === 'clients') return staff.role !== 'watchmaker';
  return true;
}

/** A watchmaker works with their own orders, everybody else with all of them. */
export function ordersFor<T extends Pick<Booking, 'watchmakerId'>>(
  staff: StaffIdentity | null | undefined,
  orders: T[],
): T[] {
  return staff?.role === 'watchmaker'
    ? orders.filter((o) => o.watchmakerId === staff.watchmakerId)
    : orders;
}

export function staffName(staff: StaffIdentity, watchmakers: Watchmaker[]): string {
  return (
    watchmakers.find((w) => w.id === staff.watchmakerId)?.name ?? ROLE_LABELS[staff.role]
  );
}
