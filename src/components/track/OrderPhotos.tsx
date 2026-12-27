import { useState } from 'react';
import { PHOTO_STAGE_LABELS } from '../../domain/photos.ts';
import type { OrderView } from '../../domain/types.ts';
import { PhotoImage } from '../photos/PhotoImage.tsx';
import { PhotoViewer } from '../photos/PhotoViewer.tsx';

/** What the client sees of the photos taken in the workshop. Render with key={order.id}. */
export function OrderPhotos({ order }: { order: OrderView }) {
  const [open, setOpen] = useState<number | null>(null);
  if (order.photos.length === 0) return null;

  return (
    <section aria-labelledby="order-photos-title" className="mt-16">
      <h3
        id="order-photos-title"
        className="font-display text-3xl font-medium text-text"
      >
        Photos from the workshop
      </h3>
      {order.photos.some((p) => p.asset) && (
        <p className="text-xs text-muted">Demo pictures, rendered from the 3D model.</p>
      )}
      <ul className="-mx-4 mt-5 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 lg:grid-cols-3">
        {order.photos.map((photo, index) => (
          <li key={photo.id} className="w-[78vw] shrink-0 snap-center sm:w-auto">
            <button
              type="button"
              onClick={() => setOpen(index)}
              className="group block w-full cursor-pointer text-left"
            >
              <span className="block overflow-hidden rounded-[10px]">
                <PhotoImage
                  photo={photo}
                  alt=""
                  className="aspect-[4/3] w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
                />
              </span>
              <span className="mt-2.5 block text-sm text-text">
                {PHOTO_STAGE_LABELS[photo.stage]}
              </span>
              {photo.caption && (
                <span className="block text-xs text-muted">{photo.caption}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {open !== null && order.photos[open] && (
        <PhotoViewer
          photos={order.photos}
          index={open}
          onStep={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
