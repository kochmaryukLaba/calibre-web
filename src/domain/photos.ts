import type { OrderPhoto, OrderStatus, PhotoStage } from './types.ts';

export const PHOTO_STAGES: readonly PhotoStage[] = ['intake', 'bench', 'finished'];
export const PHOTO_STAGE_LABELS: Record<PhotoStage, string> = {
  intake: 'On arrival',
  bench: 'On the bench',
  finished: 'Finished',
};

export const PHOTO_CAPTION_MAX = 120;
export const PHOTO_MAX_BYTES = 200 * 1024;
export const PHOTOS_PER_ORDER = 12;
export const PHOTOS_PER_SESSION = 24;
export const JPEG_PREFIX = 'data:image/jpeg;base64,';

/** Pictures of a closed order are a record and stay as they are. */
export function canChangePhotos(status: OrderStatus): boolean {
  return status !== 'delivered' && status !== 'cancelled';
}

/** The stage a new picture most likely belongs to. */
export function photoStageFor(status: OrderStatus): PhotoStage {
  if (status === 'received') return 'intake';
  return status === 'ready' || status === 'delivered' ? 'finished' : 'bench';
}

export function sortPhotos(photos: OrderPhoto[]): OrderPhoto[] {
  return [...photos].sort(
    (a, b) =>
      PHOTO_STAGES.indexOf(a.stage) - PHOTO_STAGES.indexOf(b.stage) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}

export function photoBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(JPEG_PREFIX.length);
  return Math.floor((base64.length * 3) / 4) - (base64.match(/=+$/)?.[0].length ?? 0);
}

/** "/9j/" is how the first three bytes of every JPEG look in base64. */
export function isAcceptedPhoto(dataUrl: string): boolean {
  const bytes = photoBytes(dataUrl);
  return (
    dataUrl.startsWith(`${JPEG_PREFIX}/9j/`) &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(dataUrl.slice(JPEG_PREFIX.length)) &&
    bytes >= 100 &&
    bytes <= PHOTO_MAX_BYTES
  );
}
