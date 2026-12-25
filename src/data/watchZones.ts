import rawZones from './watch-zones.json';
import type { WatchClassId, ZoneId } from '../domain/types.ts';

export interface WatchZoneShape {
  paths: string[];
  details: string[];
  labelAnchor: { x: number; y: number };
}

export interface WatchClassSchematic {
  id: WatchClassId;
  viewBox: string;
  guides: string[];
  zones: Record<ZoneId, WatchZoneShape>;
}

export interface WatchZonesDocument {
  version: string;
  viewBox: string;
  classes: Record<WatchClassId, WatchClassSchematic>;
}

export const WATCH_ZONES: WatchZonesDocument = rawZones as WatchZonesDocument;
