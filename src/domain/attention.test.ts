import { describe, expect, it } from 'vitest';
import { attentionKinds } from './attention.ts';
import type { OrderView } from './types.ts';

const now = Date.parse('2026-12-27T12:00:00.000Z');
const order = (over: Partial<OrderView>) =>
  ({
    status: 'in_service',
    startsAt: '2026-12-27T10:00:00.000Z',
    endsAt: '2026-12-27T15:00:00.000Z',
    workRequests: [],
    ...over,
  }) as unknown as OrderView;
const pending = [{ status: 'pending' }] as unknown as OrderView['workRequests'];

describe('attentionKinds', () => {
  it('is quiet while work is on time', () => {
    expect(attentionKinds(order({}), now)).toEqual([]);
  });

  it('flags unfinished work past its promised time', () => {
    const late = { endsAt: '2026-12-27T11:59:00.000Z' };
    expect(attentionKinds(order(late), now)).toEqual(['overdue']);
    expect(attentionKinds(order({ ...late, status: 'ready' }), now)).toEqual(['to_collect']);
    expect(attentionKinds(order({ ...late, status: 'delivered' }), now)).toEqual([]);
  });

  it('counts a drop-off only on its own UTC day and before work starts', () => {
    expect(attentionKinds(order({ status: 'received' }), now)).toEqual(['drop_off_today']);
    expect(
      attentionKinds(
        order({
          status: 'received',
          startsAt: '2026-12-28T00:00:00.000Z',
          endsAt: '2026-12-28T15:00:00.000Z',
        }),
        now,
      ),
    ).toEqual([]);
  });

  it('gives every reason, most urgent first, and skips cancelled orders', () => {
    const both = { endsAt: '2026-12-27T11:00:00.000Z', workRequests: pending };
    expect(attentionKinds(order(both), now)).toEqual(['overdue', 'waiting_client']);
    expect(attentionKinds(order({ ...both, status: 'cancelled' }), now)).toEqual([]);
  });
});
