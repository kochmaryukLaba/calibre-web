import { describe, expect, it } from 'vitest';
import { buildClientMessage } from './clientMessage.ts';
import type { OrderStatus, OrderView } from './types.ts';

const now = Date.parse('2026-12-27T12:00:00.000Z');
const url = 'https://example.test/track?order=CS-1036';
const order = (over: Record<string, unknown> = {}) =>
  ({
    number: 'CS-1036',
    status: 'in_service',
    startsAt: '2026-12-27T10:00:00.000Z',
    endsAt: '2026-12-27T15:00:00.000Z',
    handoffMode: 'studio',
    client: { name: 'Elena Rostova' },
    watch: { brand: 'Vaurelle', model: 'Slimline Thirty-Eight' },
    workRequests: [],
    ...over,
  }) as unknown as OrderView;
const text = (over?: Record<string, unknown>) => buildClientMessage(order(over), url, now);

describe('buildClientMessage', () => {
  it('names the client, the watch and the order and ends with the link', () => {
    expect(text()).toBe(
      'Hello Elena, about your Vaurelle Slimline Thirty-Eight (CS-1036): the work is under way. ' +
        'We expect to finish by Dec 27, 15:00 UTC.\n' +
        `${url}\nCalibre Studio`,
    );
  });

  it('never promises a time that has passed', () => {
    const late = { endsAt: '2026-12-27T11:00:00.000Z' };
    expect(text(late)).toContain('longer than planned');
    expect(text(late)).not.toContain('11:00');
    expect(text({ ...late, status: 'received' })).toContain('waiting for its turn');
    expect(text({ ...late, status: 'ready' })).toContain('it is ready');
  });

  it('asks for a decision before anything else', () => {
    const workRequests = [
      { status: 'declined', serviceName: 'Old', price: 1 },
      { status: 'pending', serviceName: 'Sapphire Crystal Replacement', price: 1260 },
    ];
    const asked = text({ workRequests, endsAt: '2026-12-27T11:00:00.000Z' });
    expect(asked).toContain('Sapphire Crystal Replacement, $1,260. Please approve or decline');
    expect(text({ workRequests, status: 'cancelled' })).toContain('was cancelled');
  });

  it('has a sentence for every status', () => {
    const all: OrderStatus[] = [
      'received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered', 'cancelled',
    ];
    expect(new Set(all.map((status) => text({ status }))).size).toBe(all.length);
    expect(text({ status: 'ready', handoffMode: 'courier' })).toContain('insured courier');
  });
});
