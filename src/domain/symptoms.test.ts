import { describe, expect, it } from 'vitest';
import { CATALOG } from '../data/catalog.ts';
import { calculateQuote } from './price.ts';
import { SYMPTOMS, addWork, hasSymptomWork, removeSymptom } from './symptoms.ts';

const symptom = (id: string) => SYMPTOMS.find((s) => s.id === id)!;

describe('symptoms', () => {
  it('lead only to work the catalog can price', () => {
    for (const s of SYMPTOMS) {
      expect(
        calculateQuote(CATALOG, 'diver', [...s.selections], 0).total,
      ).toBeGreaterThan(0);
    }
  });

  it('never charge the movement twice', () => {
    const start = [{ serviceId: 'regulation', zoneId: 'movement' as const }];
    const next = addWork(start, symptom('slow_fast').selections);
    expect(next.map((s) => s.serviceId)).toEqual(['overhaul', 'pressure_test']);
    expect(addWork(next, symptom('slow_fast').selections)).toEqual(next);
  });

  it('keep shared work while another symptom needs it', () => {
    const both = addWork(
      addWork([], symptom('slow_fast').selections),
      symptom('scratched_crystal').selections,
    );
    const left = removeSymptom(both, symptom('slow_fast'));
    expect(left.map((s) => s.serviceId).sort()).toEqual([
      'crystal_replace',
      'pressure_test',
    ]);
    expect(hasSymptomWork(left, symptom('scratched_crystal'))).toBe(true);
  });
});
