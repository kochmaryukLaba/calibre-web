import { CATALOG } from '../../data/catalog.ts';
import type { WatchClassId } from '../../domain/types.ts';

/** Watch type as plain text; the underline marks the choice. */
export function ClassTabs({
  value,
  onChange,
}: {
  value: WatchClassId;
  onChange: (next: WatchClassId) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Watch type" className="flex gap-6">
      {CATALOG.watchClasses.map((wc) => (
        <button
          key={wc.id}
          type="button"
          role="radio"
          aria-checked={wc.id === value}
          onClick={() => onChange(wc.id)}
          className={`h-11 cursor-pointer whitespace-nowrap border-b text-sm transition-colors ${
            wc.id === value
              ? 'border-brass text-text'
              : 'border-transparent text-muted hover:text-text'
          }`}
        >
          {wc.name}
        </button>
      ))}
    </div>
  );
}
