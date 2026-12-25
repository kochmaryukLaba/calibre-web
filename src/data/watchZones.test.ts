import { describe, expect, it } from 'vitest';
import { WATCH_ZONES } from './watchZones.ts';
import type { WatchClassId, ZoneId } from '../domain/types.ts';

const CLASSES: WatchClassId[] = ['dress', 'diver', 'chronograph'];
const ZONES: ZoneId[] = [
  'crystal',
  'bezel',
  'dial',
  'movement',
  'case_bracelet',
];

// Strictly absolute M L C Q Z commands only (Web SVG + WPF Geometry.Parse compatibility)
const ABSOLUTE_PATH_REGEX = /^[MLCQZ0-9.\-\s]+$/;

describe('watch-zones.json contract (Web SVG + WPF Geometry.Parse)', () => {
  it('contains all 3 watch classes and all 5 zones with 0 0 800 500 viewBox', () => {
    expect(WATCH_ZONES.viewBox).toBe('0 0 800 500');
    for (const cls of CLASSES) {
      const schematic = WATCH_ZONES.classes[cls];
      expect(schematic).toBeDefined();
      expect(schematic.viewBox).toBe('0 0 800 500');
      for (const zone of ZONES) {
        expect(schematic.zones[zone]).toBeDefined();
        expect(schematic.zones[zone].paths.length).toBeGreaterThan(0);
      }
    }
  });

  it('uses strictly absolute M L C Q Z commands on every path', () => {
    for (const cls of CLASSES) {
      const schematic = WATCH_ZONES.classes[cls];
      for (const guide of schematic.guides) {
        expect(guide).toMatch(ABSOLUTE_PATH_REGEX);
      }
      for (const zone of ZONES) {
        const shape = schematic.zones[zone];
        for (const p of [...shape.paths, ...shape.details]) {
          expect(p).toMatch(ABSOLUTE_PATH_REGEX);
        }
      }
    }
  });
});
