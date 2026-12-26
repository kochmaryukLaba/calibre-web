import type { ServiceSelection } from './types.ts';

export interface Symptom {
  id: string;
  label: string;
  detail: string;
  selections: readonly ServiceSelection[];
}

export const SYMPTOMS: readonly Symptom[] = [
  {
    id: 'slow_fast',
    label: 'Gains or loses over 10 seconds a day',
    detail: 'Old oil has thickened and slows the balance',
    selections: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
  },
  {
    id: 'low_reserve',
    label: 'Stops overnight',
    detail: 'A tired mainspring or worn gears',
    selections: [
      { serviceId: 'overhaul', zoneId: 'movement' },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
  },
  {
    id: 'scratched_crystal',
    label: 'The crystal is scratched or chipped',
    detail: 'A damaged crystal can let water in',
    selections: [
      { serviceId: 'crystal_replace', zoneId: 'crystal' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
  },
  {
    id: 'case_scuffs',
    label: 'The case looks scratched or dull',
    detail: 'The case is brushed and polished again',
    selections: [
      { serviceId: 'case_polish', zoneId: 'case_bracelet' },
      { serviceId: 'ultrasonic', zoneId: null },
    ],
  },
  {
    id: 'bezel_crown',
    label: 'The crown is stiff or the bezel is loose',
    detail: 'The bezel is adjusted and the crown gets a new seal',
    selections: [
      { serviceId: 'bezel_service', zoneId: 'bezel' },
      { serviceId: 'pressure_test', zoneId: null },
    ],
  },
  {
    id: 'faded_lume',
    label: 'Dust on the dial, hands no longer glow',
    detail: 'The dial is cleaned and the hands glow again',
    selections: [{ serviceId: 'dial_restore', zoneId: 'dial' }],
  },
];

const key = (s: ServiceSelection) => `${s.serviceId}::${s.zoneId ?? 'watch'}`;

/** Adds work without charging the movement twice: an overhaul already includes regulation. */
export function addWork(
  current: readonly ServiceSelection[],
  added: readonly ServiceSelection[],
): ServiceSelection[] {
  const next = [...current];
  for (const sel of added) {
    if (next.some((s) => key(s) === key(sel))) continue;
    const replaced =
      sel.serviceId === 'overhaul'
        ? 'regulation'
        : sel.serviceId === 'regulation'
          ? 'overhaul'
          : null;
    const idx = next.findIndex((s) => s.serviceId === replaced);
    if (idx >= 0) next.splice(idx, 1);
    next.push(sel);
  }
  return next;
}

/** Drops a symptom's work, except what another symptom that still applies needs. */
export function removeSymptom(
  current: readonly ServiceSelection[],
  symptom: Symptom,
): ServiceSelection[] {
  const kept = new Set(
    SYMPTOMS.filter((s) => s.id !== symptom.id && hasSymptomWork(current, s))
      .flatMap((s) => s.selections)
      .map(key),
  );
  const dropped = new Set(symptom.selections.map(key));
  return current.filter((s) => !dropped.has(key(s)) || kept.has(key(s)));
}

export function hasSymptomWork(
  current: readonly ServiceSelection[],
  symptom: Symptom,
): boolean {
  return symptom.selections.every((sel) =>
    current.some((s) => key(s) === key(sel)),
  );
}
