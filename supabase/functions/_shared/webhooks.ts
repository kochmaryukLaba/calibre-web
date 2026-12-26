export interface Delivery {
  delivery_id: number;
  attempt: number;
  url: string;
  secret: string;
  event: { id: number; type: string };
}

export interface DispatcherDeps {
  claim: () => Promise<Delivery[]>;
  finish: (delivery: Delivery, delivered: boolean, result: string) => Promise<void>;
  /** Receivers this installation may call. Empty: nothing is sent. */
  allowedHosts: readonly string[];
  send?: typeof fetch;
  now?: () => number;
}

const TOLERANCE_SECONDS = 300;

async function hmacKey(secret: string, usage: 'sign' | 'verify') {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">` */
export async function sign(secret: string, body: string, timestamp: number): Promise<string> {
  const mac = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret, 'sign'),
    new TextEncoder().encode(`${timestamp}.${body}`),
  );
  const hex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  return `t=${timestamp},v1=${hex}`;
}

/** For the receiver: checks the signature and refuses requests older than five minutes. */
export async function verify(secret: string, body: string, header: string, nowSeconds: number): Promise<boolean> {
  const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header);
  if (!match || Math.abs(nowSeconds - Number(match[1])) > TOLERANCE_SECONDS) return false;
  const mac = Uint8Array.from(match[2].match(/../g) ?? [], (pair) => parseInt(pair, 16));
  // crypto.subtle.verify compares in constant time
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret, 'verify'),
    mac,
    new TextEncoder().encode(`${match[1]}.${body}`),
  );
}

async function deliver(delivery: Delivery, deps: DispatcherDeps): Promise<[boolean, string]> {
  if (!deps.allowedHosts.includes(new URL(delivery.url).hostname)) {
    return [false, 'host is not allowed'];
  }
  const body = JSON.stringify(delivery.event);
  const timestamp = Math.floor((deps.now?.() ?? Date.now()) / 1000);
  try {
    const response = await (deps.send ?? fetch)(delivery.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Calibre-Event-Id': String(delivery.event.id),
        'Calibre-Signature': await sign(delivery.secret, body, timestamp),
      },
      body,
      // A redirect could lead to a host nobody approved
      redirect: 'manual',
      signal: AbortSignal.timeout(5_000),
    });
    await response.body?.cancel();
    return [response.ok, `HTTP ${response.status}`];
  } catch (error) {
    return [false, error instanceof Error ? error.name : 'network error'];
  }
}

/** Sends one batch. A crash is safe: unfinished deliveries come back when their lease ends. */
export async function dispatch(deps: DispatcherDeps): Promise<{ delivered: number; failed: number }> {
  const batch = await deps.claim();
  const results = await Promise.all(
    batch.map(async (delivery) => {
      const [ok, result] = await deliver(delivery, deps);
      await deps.finish(delivery, ok, result);
      return ok;
    }),
  );
  const delivered = results.filter(Boolean).length;
  return { delivered, failed: results.length - delivered };
}
