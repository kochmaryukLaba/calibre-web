import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { createDemoSnapshot } from '../data/seed.ts';
import { isAcceptedPhoto, photoStageFor } from './photos.ts';
import { quickSearch } from './quickSearch.ts';
import { canOpenPage, canStaff, ordersFor, staffName } from './staff.ts';
import type { StaffIdentity } from './types.ts';

const owner: StaffIdentity = { role: 'owner', watchmakerId: null };
const desk: StaffIdentity = { role: 'reception', watchmakerId: null };
const henrik: StaffIdentity = { role: 'watchmaker', watchmakerId: 'henrik' };
const own = { watchmakerId: 'henrik' };
const other = { watchmakerId: 'claire' };

describe('staff roles', () => {
  it('gives each role its own work', () => {
    const allowed = (staff: StaffIdentity | null, order = own) =>
      (['desk', 'bench', 'order'] as const).filter((p) => canStaff(staff, p, order));
    expect(allowed(owner)).toEqual(['desk', 'bench', 'order']);
    expect(allowed(desk)).toEqual(['desk', 'order']);
    expect(allowed(henrik)).toEqual(['bench', 'order']);
    expect(allowed(henrik, other)).toEqual([]);
    expect(allowed(null)).toEqual([]);
  });

  it('opens revenue to the owner only and shows a watchmaker their own orders', () => {
    const pages = (staff: StaffIdentity | null) =>
      (['orders', 'schedule', 'overview', 'clients'] as const).filter((p) => canOpenPage(staff, p));
    expect(pages(owner)).toHaveLength(4);
    expect(pages(desk)).toEqual(['orders', 'schedule', 'clients']);
    expect(pages(henrik)).toEqual(['orders', 'schedule']);
    expect(pages(null)).toEqual([]);
    expect(ordersFor(henrik, [own, other])).toEqual([own]);
    expect(ordersFor(desk, [own, other])).toHaveLength(2);
    expect(staffName(henrik, CATALOG.watchmakers)).toBe('Henrik Lindholm');
    const found = quickSearch([], '', (p) => canOpenPage(henrik, p)).map((h) => h.title);
    expect(found).toEqual(['Orders', 'Schedule', 'Week']);
  });
});

describe('photos', () => {
  it('ships every picture of the demo orders', () => {
    const { photos } = createDemoSnapshot(CATALOG, '2026-12-28T12:00:00.000Z');
    expect(photos.length).toBeGreaterThan(5);
    for (const { asset } of photos) {
      expect(existsSync(new URL(`../../public/photos/${asset}.webp`, import.meta.url)), String(asset)).toBe(true);
    }
  });

  it('accepts a small JPEG only and suggests the stage', () => {
    const jpeg = (length: number) => `data:image/jpeg;base64,/9j/${'A'.repeat(length)}`;
    expect(isAcceptedPhoto(jpeg(400))).toBe(true);
    expect(isAcceptedPhoto(jpeg(300_000))).toBe(false);
    expect(isAcceptedPhoto(jpeg(400).replace('jpeg', 'svg+xml'))).toBe(false);
    expect(isAcceptedPhoto(jpeg(400).replace('/9j/', 'PHN2'))).toBe(false);
    expect((['received', 'in_service', 'ready'] as const).map(photoStageFor)).toEqual(['intake', 'bench', 'finished']);
  });
});
