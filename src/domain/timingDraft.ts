import type { TimingReadingInput } from '../data/DataSource.ts';
import { RATE_TARGET } from './passport.ts';

export type TimingStage = TimingReadingInput['stage'];

/** Readings as typed into the form: an empty string means "not measured". */
export interface TimingDraft {
  rateSpd: string;
  amplitudeDeg: string;
  beatErrorMs: string;
  waterAtm: string;
}

/** Same target as in the service passport. */
export function isRateWithinTarget(rateSpd: number): boolean {
  return rateSpd >= RATE_TARGET.min && rateSpd <= RATE_TARGET.max;
}

/**
 * Turns the form into readings to save. Untouched and empty rows are left out, so
 * a test that never happened is not recorded; a half-filled row is reported.
 */
export function changedTimingReadings(
  saved: ReadonlyArray<TimingReadingInput>,
  drafts: Record<TimingStage, TimingDraft>,
): { readings: TimingReadingInput[]; incomplete: TimingStage | null } {
  const readings: TimingReadingInput[] = [];
  for (const stage of ['before', 'after'] as const) {
    const draft = drafts[stage];
    const cells = [draft.rateSpd, draft.amplitudeDeg, draft.beatErrorMs, draft.waterAtm];
    const found = saved.find((r) => r.stage === stage);
    if (!found && cells.every((c) => c.trim() === '')) continue;
    if (cells.some((c) => c.trim() === '' || !Number.isFinite(Number(c)))) {
      return { readings: [], incomplete: stage };
    }
    const [rateSpd, amplitudeDeg, beatErrorMs, waterAtm] = cells.map(Number);
    if (
      found &&
      found.rateSpd === rateSpd &&
      found.amplitudeDeg === amplitudeDeg &&
      found.beatErrorMs === beatErrorMs &&
      found.waterAtm === waterAtm
    ) {
      continue;
    }
    readings.push({ stage, rateSpd, amplitudeDeg, beatErrorMs, waterAtm });
  }
  return { readings, incomplete: null };
}
