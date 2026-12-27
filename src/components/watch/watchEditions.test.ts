import { describe, expect, it } from 'vitest';
import { WATCH_EDITIONS, getDefaultEditionForClass, stepEdition } from './watchEditions.ts';

describe('watch editions', () => {
  it('offers five finishes of every class under unique names', () => {
    for (const watchClass of ['dress', 'diver', 'chronograph'] as const) {
      expect(WATCH_EDITIONS.filter((e) => e.watchClass === watchClass)).toHaveLength(5);
    }
    for (const key of ['id', 'name', 'reference', 'dialTheme'] as const) {
      expect(new Set(WATCH_EDITIONS.map((e) => e[key])).size).toBe(WATCH_EDITIONS.length);
    }
  });

  it('keeps the first look of each class', () => {
    expect(getDefaultEditionForClass('chronograph').id).toBe('chrono_anthracite');
    expect(getDefaultEditionForClass('diver').id).toBe('diver_abyss_blue');
    expect(getDefaultEditionForClass('dress').id).toBe('dress_obsidian');
  });

  it('steps round the whole list, another class every time', () => {
    let current = WATCH_EDITIONS[0];
    const seen = new Set<string>();
    for (let i = 0; i < WATCH_EDITIONS.length; i++) {
      const next = stepEdition(current.id, 1);
      expect(next.watchClass).not.toBe(current.watchClass);
      expect(stepEdition(next.id, -1)).toBe(current);
      seen.add(next.id);
      current = next;
    }
    expect(seen.size).toBe(WATCH_EDITIONS.length);
    expect(current).toBe(WATCH_EDITIONS[0]);
  });
});
