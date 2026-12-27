import { useEffect, useState } from 'react';
import { useData } from '../../data/DataContext.tsx';
import type { DataSource } from '../../data/DataSource.ts';
import type { OrderPhoto } from '../../domain/types.ts';

/** A picture never changes, so it is loaded once. */
const loaded = new Map<string, Promise<string | null>>();

function loadPhoto(source: DataSource, id: string): Promise<string | null> {
  const known = loaded.get(id);
  if (known) return known;
  const request = source.getPhoto(id);
  loaded.set(id, request);
  request.catch(() => loaded.delete(id));
  return request;
}

export function PhotoImage({
  photo,
  alt,
  className = '',
}: {
  photo: OrderPhoto;
  alt: string;
  className?: string;
}) {
  const { source } = useData();
  const [uploaded, setUploaded] = useState<{ id: string; url: string | null } | null>(null);

  useEffect(() => {
    if (photo.asset) return;
    let active = true;
    loadPhoto(source, photo.id).then(
      (url) => active && setUploaded({ id: photo.id, url }),
      () => active && setUploaded({ id: photo.id, url: null }),
    );
    return () => {
      active = false;
    };
  }, [source, photo.id, photo.asset]);

  const current = uploaded?.id === photo.id ? uploaded : null;
  const src = photo.asset
    ? `${import.meta.env.BASE_URL}photos/${photo.asset}.webp`
    : current?.url;
  if (!src) {
    return (
      <span className={`flex items-center justify-center bg-raised text-xs text-muted ${className}`}>
        {current ? 'The photo did not load' : 'Loading…'}
      </span>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} />;
}
