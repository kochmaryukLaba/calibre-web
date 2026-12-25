import rawCatalog from './catalog.json';
import type { Catalog } from '../domain/types.ts';

export const CATALOG: Catalog = rawCatalog as Catalog;
