import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { ComputedNodeMetrics, ParsedDataset } from '../types/domain.ts';
import { cn } from '../utils/formatters.ts';

interface SearchAutocompleteProps {
  dataset: ParsedDataset;
  nodeMetricsById: Record<string, ComputedNodeMetrics>;
  includedNodeIds: Set<string>;
  onJumpToNode: (nodeId: string) => void;
  activeInFullscreen?: boolean;
  size?: 'default' | 'compact' | 'tv';
}

interface SearchHit {
  id: string;
  displayName: string;
  level: string;
  lines: string[];
  isVacant: boolean;
  isNewHire: boolean;
  score: number;
}

export function SearchAutocomplete({
  dataset,
  nodeMetricsById,
  includedNodeIds,
  onJumpToNode,
  activeInFullscreen = false,
  size = 'default',
}: SearchAutocompleteProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleSlashShortcut = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const isFullscreenActive = Boolean(
        document.querySelector('[data-org-fullscreen="true"]'),
      );
      if (isFullscreenActive !== activeInFullscreen) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleSlashShortcut);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleSlashShortcut);
    };
  }, [activeInFullscreen]);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const hits: SearchHit[] = [];
    for (const id of includedNodeIds) {
      const node = dataset.positionsById[id];
      const metrics = nodeMetricsById[id];
      if (!node || !metrics) continue;

      const displayLower = metrics.displayName.toLowerCase();
      const origLower = metrics.originalName.toLowerCase();
      const userLower = node.username.toLowerCase();
      const codeLower = (node.emp1Code ?? '').toLowerCase();

      let score = 0;
      if (displayLower.startsWith(q)) score = 100;
      else if (displayLower.includes(q)) score = 70;
      else if (origLower.includes(q)) score = 50;
      else if (userLower.includes(q)) score = 40;
      else if (codeLower && codeLower.includes(q)) score = 35;

      if (score > 0) {
        hits.push({
          id,
          displayName: metrics.displayName,
          level: node.level,
          lines: metrics.lines,
          isVacant: metrics.isVacant,
          isNewHire: metrics.isNewHire,
          score,
        });
      }
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.displayName.localeCompare(b.displayName);
    });

    return hits.slice(0, 12);
  }, [query, dataset, nodeMetricsById, includedNodeIds]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (hit: SearchHit) => {
    onJumpToNode(hit.id);
    setQuery(hit.displayName);
    setOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative',
        size === 'compact'
          ? 'w-48 lg:w-56 shrink-0'
          : size === 'tv'
            ? 'w-64 lg:w-72 shrink-0'
            : 'flex-1 min-w-[200px] max-w-xs',
      )}
    >
      <div className="relative">
        <Search
          className={cn(
            'text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
            size === 'tv' ? 'h-4 w-4' : 'h-3.5 w-3.5',
          )}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open && e.key === 'ArrowDown') {
              setOpen(true);
              return;
            }
            if (e.key === 'Escape') {
              if (open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            } else if (e.key === 'ArrowDown' && results.length > 0) {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % results.length);
            } else if (e.key === 'ArrowUp' && results.length > 0) {
              e.preventDefault();
              setActiveIndex(
                (prev) => (prev - 1 + results.length) % results.length,
              );
            } else if (e.key === 'Enter' && results.length > 0) {
              e.preventDefault();
              const chosen = results[activeIndex] ?? results[0];
              if (chosen) handleSelect(chosen);
            }
          }}
          placeholder="Search name, username, or code..."
          aria-label="Search position by name"
          className={cn(
            'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pr-8 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20',
            size === 'compact'
              ? 'h-7 pl-8 text-xs'
              : size === 'tv'
                ? 'h-10 pl-9 text-sm'
                : 'h-8 pl-8 text-xs',
          )}
        />
        {!query ? (
          <kbd className="hidden sm:inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
            /
          </kbd>
        ) : (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute right-0 left-0 top-full mt-1.5 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
          {results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
              No positions match "{query.trim()}"
            </div>
          ) : (
            <ul role="listbox" className="max-h-72 overflow-y-auto py-1">
              {results.map((hit, idx) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(hit)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer',
                      idx === activeIndex
                        ? 'bg-indigo-50 dark:bg-indigo-950/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {hit.displayName}
                        </span>
                        <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          {hit.level}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {hit.lines.slice(0, 2).join(', ')}
                        {hit.lines.length > 2 ? ` +${hit.lines.length - 2}` : ''}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                        hit.isVacant
                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-dashed border-amber-400 dark:border-amber-600'
                          : hit.isNewHire
                            ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
                      )}
                    >
                      {hit.isVacant
                        ? 'Vacant'
                        : hit.isNewHire
                          ? 'New hire'
                          : 'Active'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
