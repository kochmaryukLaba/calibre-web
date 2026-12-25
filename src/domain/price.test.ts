import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import {
  calculateDiscountedTotal,
  calculateLineItem,
  calculatePackageQuote,
  calculateQuote,
} from './price.ts';
import { DataSourceError } from './types.ts';

describe('Pricing & duration formula (docs/03-data.md verification table)', () => {
  it.each([
    ['overhaul', 'movement', 'dress', 420, 240],
    ['overhaul', 'movement', 'diver', 505, 290],
    ['overhaul', 'movement', 'chronograph', 610, 350],
    ['crystal_replace', 'crystal', 'diver', 215, 70],
    ['case_polish', 'case_bracelet', 'chronograph', 245, 135],
    ['bezel_service', 'bezel', 'dress', 130, 55],
    ['dial_restore', 'dial', 'chronograph', 255, 145],
    ['regulation', 'movement', 'dress', 95, 55], // triggers minPrice ($90 -> $95)
    ['pressure_test', null, 'diver', 100, 50],
    ['ultrasonic', null, 'chronograph', 95, 45],
  ] as const)(
    '%s (%s) on %s -> $%i, %i min',
    (serviceId, zoneId, watchClass, expectedPrice, expectedMinutes) => {
      const item = calculateLineItem(CATALOG, watchClass, {
        serviceId,
        zoneId,
      });
      expect(item.price).toBe(expectedPrice);
      expect(item.minutes).toBe(expectedMinutes);
    },
  );

  it('enforces minPrice when raw calculated price is lower (regulation on dress: $90 -> $95)', () => {
    const item = calculateLineItem(CATALOG, 'dress', {
      serviceId: 'regulation',
      zoneId: 'movement',
    });
    expect(item.price).toBe(95);
    expect(item.minutes).toBe(55);
  });

  it.each([
    ['refresh', 'dress', 245, 125],
    ['refresh', 'diver', 290, 150],
    ['refresh', 'chronograph', 350, 180],
    ['full_overhaul', 'dress', 570, 310],
    ['full_overhaul', 'diver', 685, 375],
    ['full_overhaul', 'chronograph', 830, 455],
    ['restoration', 'dress', 1030, 535],
    ['restoration', 'diver', 1230, 645],
    ['restoration', 'chronograph', 1495, 775],
  ] as const)(
    'package %s on %s -> $%i, %i min',
    (packageId, watchClass, expectedTotal, expectedMinutes) => {
      const quote = calculatePackageQuote(CATALOG, packageId, watchClass);
      expect(quote.subtotal).toBe(expectedTotal);
      expect(quote.total).toBe(expectedTotal);
      expect(quote.totalMinutes).toBe(expectedMinutes);
    },
  );

  it('applies 15% integer discount on $1,030 -> $876 (half-up)', () => {
    expect(calculateDiscountedTotal(1030, 15)).toBe(876);
  });

  it('rejects duplicate (serviceId, zoneId) pairs in the same order', () => {
    expect(() =>
      calculateQuote(CATALOG, 'dress', [
        { serviceId: 'overhaul', zoneId: 'movement' },
        { serviceId: 'overhaul', zoneId: 'movement' },
      ]),
    ).toThrow(DataSourceError);
  });

  it('rejects out-of-range or non-integer discounts', () => {
    expect(() => calculateDiscountedTotal(500, -1)).toThrow(DataSourceError);
    expect(() => calculateDiscountedTotal(500, 31)).toThrow(DataSourceError);
    expect(() => calculateDiscountedTotal(500, 12.5)).toThrow(DataSourceError);
  });

  it('rejects mismatched scope/zone selections', () => {
    expect(() =>
      calculateLineItem(CATALOG, 'dress', {
        serviceId: 'pressure_test',
        zoneId: 'crystal',
      }),
    ).toThrow(DataSourceError);

    expect(() =>
      calculateLineItem(CATALOG, 'dress', {
        serviceId: 'overhaul',
        zoneId: null,
      }),
    ).toThrow(DataSourceError);

    expect(() =>
      calculateLineItem(CATALOG, 'dress', {
        serviceId: 'overhaul',
        zoneId: 'bezel',
      }),
    ).toThrow(DataSourceError);
  });
});
