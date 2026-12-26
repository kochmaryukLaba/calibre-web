import {
  DataSourceError,
  type Catalog,
  type ServiceSelection,
  type WatchClassId,
  type ZoneId,
} from './types.ts';

export interface PricedLineItem {
  serviceId: string;
  zoneId: ZoneId | null;
  serviceName: string;
  price: number;
  minutes: number;
}

export interface PriceQuote {
  watchClass: WatchClassId;
  items: PricedLineItem[];
  subtotal: number;
  discountPct: number;
  total: number;
  totalMinutes: number;
}

/**
 * Pure integer rounding to the nearest 5 (half-up).
 * Mirrors docs/03-data.md, Supabase SQL RPC, and Desktop C# PricingService.
 */
export function calcWorkValue(
  base: number,
  caliberFactor: number,
  zoneComplexity: number,
): number {
  return Math.floor((base * caliberFactor * zoneComplexity + 25000) / 50000) * 5;
}

export function encodeSelectionsParam(
  selections: readonly ServiceSelection[],
): string {
  return selections
    .map((s) => `${s.serviceId}:${s.zoneId ?? 'watch'}`)
    .join(',');
}

/**
 * Pure integer discount calculation (half-up), discountPct in 0..30.
 */
export function calculateDiscountedTotal(
  subtotal: number,
  discountPct: number,
): number {
  if (!Number.isInteger(discountPct) || discountPct < 0 || discountPct > 30) {
    throw new DataSourceError(
      'validation',
      'Discount must be an integer between 0 and 30.',
    );
  }
  return Math.floor((subtotal * (100 - discountPct) + 50) / 100);
}

export function calculateLineItem(
  catalog: Catalog,
  watchClassId: WatchClassId,
  selection: ServiceSelection,
): PricedLineItem {
  const watchClass = catalog.watchClasses.find((w) => w.id === watchClassId);
  if (!watchClass) {
    throw new DataSourceError('validation', `Unknown watch class: ${watchClassId}`);
  }

  const service = catalog.services.find((s) => s.id === selection.serviceId);
  if (!service) {
    throw new DataSourceError('validation', `Unknown service: ${selection.serviceId}`);
  }

  let zoneComplexity: number;
  let resolvedZoneId: ZoneId | null;

  if (service.scope === 'watch') {
    if (selection.zoneId !== null) {
      throw new DataSourceError(
        'validation',
        `Whole-watch service "${service.id}" must not specify a zone.`,
      );
    }
    zoneComplexity = 100;
    resolvedZoneId = null;
  } else {
    if (selection.zoneId === null) {
      throw new DataSourceError(
        'validation',
        `Zone service "${service.id}" requires a zone.`,
      );
    }
    if (!service.zones.includes(selection.zoneId)) {
      throw new DataSourceError(
        'validation',
        `Service "${service.id}" is not valid for zone "${selection.zoneId}".`,
      );
    }
    const zone = catalog.zones.find((z) => z.id === selection.zoneId);
    if (!zone) {
      throw new DataSourceError('validation', `Unknown zone: ${selection.zoneId}`);
    }
    zoneComplexity = zone.complexity;
    resolvedZoneId = zone.id;
  }

  const rawPrice = calcWorkValue(
    service.basePrice,
    watchClass.caliberFactor,
    zoneComplexity,
  );
  const price = Math.max(service.minPrice, rawPrice);
  const minutes = calcWorkValue(
    service.baseMinutes,
    watchClass.caliberFactor,
    zoneComplexity,
  );

  return {
    serviceId: service.id,
    zoneId: resolvedZoneId,
    serviceName: service.name,
    price,
    minutes,
  };
}

export function calculateQuote(
  catalog: Catalog,
  watchClassId: WatchClassId,
  selections: readonly ServiceSelection[],
  discountPct = 0,
): PriceQuote {
  const seen = new Set<string>();
  const items: PricedLineItem[] = [];

  for (const selection of selections) {
    const key = `${selection.serviceId}::${selection.zoneId ?? 'watch'}`;
    if (seen.has(key)) {
      throw new DataSourceError(
        'validation',
        `Duplicate service selection: ${selection.serviceId} (${selection.zoneId ?? 'watch'}).`,
      );
    }
    seen.add(key);
    items.push(calculateLineItem(catalog, watchClassId, selection));
  }

  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const totalMinutes = items.reduce((sum, item) => sum + item.minutes, 0);
  const total = calculateDiscountedTotal(subtotal, discountPct);

  return {
    watchClass: watchClassId,
    items,
    subtotal,
    discountPct,
    total,
    totalMinutes,
  };
}

export function calculatePackageQuote(
  catalog: Catalog,
  packageId: string,
  watchClassId: WatchClassId,
): PriceQuote {
  const pkg = catalog.packages.find((p) => p.id === packageId);
  if (!pkg) {
    throw new DataSourceError('validation', `Unknown package: ${packageId}`);
  }
  return calculateQuote(catalog, watchClassId, pkg.items, 0);
}
