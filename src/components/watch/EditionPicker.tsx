import type { WatchClassId } from '../../domain/types.ts';
import { WATCH_EDITIONS, type WatchEditionId } from './watchEditions.ts';
import { CASE_METALS } from './watchThemes.ts';

/** Finishes of one watch class: the dial colour in a ring of the case metal. */
export function EditionPicker({
  watchClass,
  value,
  onChange,
}: {
  watchClass: WatchClassId;
  value: WatchEditionId;
  onChange: (id: WatchEditionId) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Finish" className="flex items-center">
      {WATCH_EDITIONS.filter((ed) => ed.watchClass === watchClass).map((ed) => (
        <button
          key={ed.id}
          type="button"
          role="radio"
          aria-checked={value === ed.id}
          aria-label={ed.name}
          title={ed.name}
          onClick={() => onChange(ed.id)}
          className="grid h-11 w-9 cursor-pointer place-items-center rounded-full first:-ml-2"
        >
          <span
            className={`h-[18px] w-[18px] rounded-full border-2 outline outline-1 outline-offset-[3px] ${
              value === ed.id ? 'outline-brass' : 'outline-transparent'
            }`}
            style={{
              backgroundColor: ed.swatchHex,
              borderColor: CASE_METALS[ed.caseMetal].brushed,
            }}
            aria-hidden="true"
          />
        </button>
      ))}
      <span className="ml-2 text-xs text-muted">
        {WATCH_EDITIONS.find((ed) => ed.id === value)?.name}
      </span>
    </div>
  );
}
