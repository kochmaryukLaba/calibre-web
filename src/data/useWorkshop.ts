import { useMemo } from 'react';
import { useData } from './DataContext.tsx';
import { canStaff, ordersFor, type StaffPermission } from '../domain/staff.ts';
import type { Booking } from '../domain/types.ts';

/** Who is signed in to the workshop, the orders they see and what they may do. */
export function useWorkshop() {
  const { snapshot, orders } = useData();
  const staff = snapshot?.staff ?? null;
  const visible = useMemo(() => ordersFor(staff, orders), [staff, orders]);
  return {
    staff,
    orders: visible,
    can: (permission: StaffPermission, order: Pick<Booking, 'watchmakerId'>) =>
      canStaff(staff, permission, order),
  };
}
