import type { DataSnapshot } from '../domain/types.ts';

/** Full address of the client's order page, for use outside the site. */
export function buildTrackUrl(
  orderNumber: string,
  snapshot: DataSnapshot | null,
): string {
  const url = new URL(`${import.meta.env.BASE_URL}track`, window.location.origin);
  url.searchParams.set('order', orderNumber);
  // Without the code, another device would open a demo session of its own
  if (snapshot?.mode === 'cloud') {
    url.searchParams.set('demo', snapshot.session.pairCode);
  }
  return url.href;
}
