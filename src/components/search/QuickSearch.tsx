import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Search } from 'lucide-react';
import { useWorkshop } from '../../data/useWorkshop.ts';
import { canOpenPage } from '../../domain/staff.ts';
import { quickSearch } from '../../domain/quickSearch.ts';

/** Workshop search over orders, clients and pages: a button and Ctrl+K. */
export function QuickSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search orders, clients and pages"
        aria-keyshortcuts="Control+K Meta+K"
        title="Search (Ctrl+K)"
        className="inline-flex h-11 w-9 sm:w-11 items-center justify-center text-muted transition-colors hover:text-text cursor-pointer"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && createPortal(<SearchDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { orders, staff } = useWorkshop();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(
    () => quickSearch(orders, query, (page) => canOpenPage(staff, page)),
    [orders, query, staff],
  );
  const current = Math.min(active, hits.length - 1);

  useEffect(() => {
    const opener = document.activeElement;
    inputRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Close only the search, not an order drawer behind it
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length > 0) {
      e.preventDefault();
      const next = (current + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      setActive(next);
      document.getElementById(`search-hit-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && hits[current]) {
      e.preventDefault();
      go(hits[current].to);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      onClick={onClose}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[60] flex items-start justify-center bg-bg/80 px-3 pt-[10vh]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-[10px] border border-line bg-surface shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="search-hits"
            aria-activedescendant={hits.length > 0 ? `search-hit-${current}` : undefined}
            aria-label="Search orders, clients and pages"
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder="Order, client, phone or watch"
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-muted sm:text-sm"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={onClose}
            className="h-11 text-xs text-muted hover:text-text cursor-pointer"
          >
            Close
          </button>
        </div>

        <div id="search-hits" role="listbox" aria-label="Results" className="overflow-y-auto p-2">
          {hits.map((hit, i) => (
            <div key={hit.id}>
              {hit.group !== hits[i - 1]?.group && (
                <div role="presentation" className="px-3 pb-1 pt-2.5 text-[11px] text-muted">
                  {hit.group}
                </div>
              )}
              <div
                id={`search-hit-${i}`}
                role="option"
                aria-selected={i === current}
                onMouseMove={() => setActive(i)}
                onClick={() => go(hit.to)}
                className={`flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-4 rounded-[6px] px-3 py-2 text-sm ${
                  i === current ? 'bg-raised text-text' : 'text-text/90'
                }`}
              >
                <span>{hit.title}</span>
                <span className="text-xs text-muted">{hit.detail}</span>
              </div>
            </div>
          ))}
        </div>
        {hits.length === 0 && (
          <p role="status" className="px-5 pb-6 pt-3 text-sm text-muted">
            Nothing found for &ldquo;{query.trim()}&rdquo;.
          </p>
        )}
      </div>
    </div>
  );
}
