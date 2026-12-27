import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { useData } from '../../data/DataContext.tsx';
import { preparePhoto } from '../../data/preparePhoto.ts';
import {
  PHOTO_CAPTION_MAX,
  PHOTO_STAGES,
  PHOTO_STAGE_LABELS,
  canChangePhotos,
  photoStageFor,
} from '../../domain/photos.ts';
import type { OrderPhoto, OrderView, PhotoStage } from '../../domain/types.ts';
import { PhotoImage } from '../photos/PhotoImage.tsx';
import { PhotoViewer } from '../photos/PhotoViewer.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

/** Photos of the watch for the client. Render with key={order.id}. */
export function PhotosSection({ order, editable }: { order: OrderView; editable: boolean }) {
  const { source } = useData();
  // Follows the order until a person picks a stage
  const [pickedStage, setPickedStage] = useState<PhotoStage | null>(null);
  const stage = pickedStage ?? photoStageFor(order.status);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [removing, setRemoving] = useState<OrderPhoto | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const canEdit = editable && canChangePhotos(order.status);
  if (!canEdit && order.photos.length === 0) return null;

  const handleFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    // The same file can be chosen again after an error
    e.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of files) {
        await source.addPhoto(order.id, { stage, caption, image: await preparePhoto(file) });
      }
      setCaption('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The photo was not saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (photo: OrderPhoto) => {
    setRemoving(null);
    setError(null);
    try {
      await source.removePhoto(photo.id);
      // The pressed button went away together with its photo
      addRef.current?.focus({ preventScroll: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The photo was not removed.');
    }
  };

  return (
    <section aria-labelledby="photos-title" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3
          id="photos-title"
          className="text-xs font-medium uppercase tracking-wider text-muted"
        >
          Photos ({order.photos.length})
        </h3>
        <span className="text-xs text-muted">The client sees them</span>
      </div>

      {order.photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {order.photos.map((photo, index) => {
            const name = photo.caption || PHOTO_STAGE_LABELS[photo.stage];
            return (
              <li key={photo.id} className="relative">
                <button
                  type="button"
                  onClick={() => setOpen(index)}
                  aria-label={`Open photo: ${name}`}
                  className="block w-full cursor-pointer text-left"
                >
                  <PhotoImage
                    photo={photo}
                    alt=""
                    className="aspect-[4/3] w-full rounded-[6px] object-cover"
                  />
                  <span className="mt-1 block truncate text-[11px] text-muted">{name}</span>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Remove photo: ${name}`}
                    onClick={() => setRemoving(photo)}
                    className="absolute right-0 top-0 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-bl-[6px] rounded-tr-[6px] bg-bg/80 text-muted hover:text-status-cancelled"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Stage of the photo"
            value={stage}
            onChange={(e) => setPickedStage(e.target.value as PhotoStage)}
            className="rounded-[6px] border border-line bg-raised px-2.5 py-1.5 text-xs text-text"
          >
            {PHOTO_STAGES.map((s) => (
              <option key={s} value={s}>
                {PHOTO_STAGE_LABELS[s]}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={caption}
            maxLength={PHOTO_CAPTION_MAX}
            onChange={(e) => setCaption(e.target.value)}
            aria-label="Caption of the photo"
            placeholder="Caption for the client"
            className="min-w-[160px] flex-1 rounded-[6px] border border-line bg-raised px-2.5 py-1.5 text-xs text-text placeholder:text-muted"
          />
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Photo files"
            onChange={(e) => void handleFiles(e)}
          />
          <Button ref={addRef} size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? 'Saving…' : 'Add photo'}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-status-cancelled">
          {error}
        </p>
      )}

      {open !== null && order.photos[open] && (
        <PhotoViewer
          photos={order.photos}
          index={open}
          onStep={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this photo?"
        description="It disappears for the client too and cannot be brought back."
        confirmLabel="Remove photo"
        cancelLabel="Keep it"
        onConfirm={() => {
          if (removing) void handleRemove(removing);
        }}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}
