import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { PHOTO_STAGE_LABELS } from '../../domain/photos.ts';
import type { OrderPhoto } from '../../domain/types.ts';
import { PhotoImage } from './PhotoImage.tsx';

const control =
  'inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-raised hover:text-text';

/** Full-size photos of one order. Arrow keys step, Escape closes. */
export function PhotoViewer({
  photos,
  index,
  onStep,
  onClose,
}: {
  photos: OrderPhoto[];
  index: number;
  onStep: (index: number) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const photo = photos[index];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  if (!photo) return null;
  const step = (by: number) => onStep((index + by + photos.length) % photos.length);
  const onKeyDown = (e: KeyboardEvent) => {
    // An order drawer behind the photo listens to the same keys
    e.stopPropagation();
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  };
  const label = photo.caption || PHOTO_STAGE_LABELS[photo.stage];

  return (
    <dialog
      ref={dialogRef}
      aria-label="Photos of the watch"
      onClose={onClose}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto max-h-none w-[min(1080px,calc(100vw-2rem))] max-w-none bg-transparent text-text backdrop:bg-bg/95"
    >
      <figure>
        <PhotoImage
          key={photo.id}
          photo={photo}
          alt={label}
          className="min-h-40 max-h-[calc(100dvh-9rem)] w-full rounded-[10px] object-contain"
        />
        <figcaption className="mt-3 flex items-center justify-between gap-3">
          <span className="min-w-0 text-sm" aria-live="polite">
            <span className="block">{label}</span>
            <span className="block text-xs text-muted">
              {photo.caption ? `${PHOTO_STAGE_LABELS[photo.stage]}, ` : ''}
              {index + 1} of {photos.length}
            </span>
          </span>
          <span className="flex shrink-0">
            {photos.length > 1 && (
              <>
                <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className={control}>
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next photo" onClick={() => step(1)} className={control}>
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}
            <button type="button" aria-label="Close photos" onClick={onClose} className={control}>
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </span>
        </figcaption>
      </figure>
    </dialog>
  );
}
