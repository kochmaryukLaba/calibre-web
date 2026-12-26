import { openapi } from './openapi.ts';

/** What the database function `api_call` returns. */
export interface ApiResult {
  status: number;
  body?: unknown;
  error?: string;
  message?: string;
  replayed?: boolean;
  rate?: { limit: number; remaining: number; reset: number };
}

export type CallApi = (key: string, operation: string, args: Record<string, unknown>) => Promise<ApiResult>;

interface Route {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  operation: string;
  query?: readonly string[];
}

export const ROUTES: readonly Route[] = [
  { method: 'GET', path: '/v1/catalog', operation: 'catalog.get' },
  { method: 'POST', path: '/v1/quotes', operation: 'quotes.create' },
  { method: 'GET', path: '/v1/slots', operation: 'slots.list', query: ['date', 'minutes', 'watchmaker_id'] },
  { method: 'GET', path: '/v1/orders', operation: 'orders.list', query: ['status', 'limit', 'cursor'] },
  { method: 'POST', path: '/v1/orders', operation: 'orders.create' },
  { method: 'GET', path: '/v1/orders/{number}', operation: 'orders.get' },
  { method: 'PATCH', path: '/v1/orders/{number}', operation: 'orders.update' },
  { method: 'GET', path: '/v1/orders/{number}/events', operation: 'orders.events', query: ['after', 'limit'] },
  { method: 'GET', path: '/v1/events', operation: 'events.list', query: ['after', 'limit'] },
  { method: 'GET', path: '/v1/report', operation: 'report.get' },
];

const MAX_BODY_BYTES = 32_768;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, idempotency-key',
  'Access-Control-Expose-Headers':
    'x-request-id, x-ratelimit-limit, x-ratelimit-remaining, retry-after, idempotency-replayed',
};

const TITLES: Record<number, string> = {
  400: 'Bad request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not found',
  405: 'Method not allowed',
  409: 'Conflict',
  413: 'Request too large',
  415: 'Unsupported media type',
  422: 'Validation failed',
  429: 'Too many requests',
  500: 'Internal error',
};

class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers: Record<string, string>;

  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function matchPath(template: string, path: string): string | true | null {
  const pattern = new RegExp(`^${template.replace('{number}', '([^/]+)')}$`);
  const match = pattern.exec(path);
  if (!match) return null;
  if (match[1] === undefined) return true;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new Refusal(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.');
  }
  // Counted while reading: Content-Length may be missing or wrong
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Refusal(413, 'too_large', 'The request body is limited to 32 KB.');
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  let body: unknown;
  try {
    body = JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new Refusal(400, 'invalid_json', 'The request body is not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Refusal(400, 'invalid_json', 'The request body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

async function route(request: Request, call: CallApi): Promise<Response> {
  const url = new URL(request.url);
  // Supabase keeps the function name in the path
  const path = url.pathname.replace(/^(\/functions\/v1)?\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && path === '/') {
    return Response.json({ name: openapi.info.title, version: openapi.info.version, docs: 'openapi.json' });
  }
  if (request.method === 'GET' && path === '/openapi.json') {
    return Response.json(openapi);
  }

  const candidates = ROUTES.flatMap((r) => {
    const match = matchPath(r.path, path);
    return match === null ? [] : [{ route: r, number: match === true ? undefined : match }];
  });
  if (candidates.length === 0) {
    throw new Refusal(404, 'not_found', 'There is no such address. See /openapi.json.');
  }
  const found = candidates.find((c) => c.route.method === request.method);
  if (!found) {
    throw new Refusal(405, 'method_not_allowed', `${request.method} is not supported here.`, {
      Allow: candidates.map((c) => c.route.method).join(', '),
    });
  }

  const key = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!key) {
    throw new Refusal(401, 'unauthorized', 'Send the API key as Authorization: Bearer clb_…', {
      'WWW-Authenticate': 'Bearer',
    });
  }

  const args: Record<string, unknown> = request.method === 'GET' ? {} : await readBody(request);
  for (const name of found.route.query ?? []) {
    const value = url.searchParams.get(name);
    if (value) args[name] = value;
  }
  if (found.number !== undefined) args.number = found.number;
  if (found.route.operation === 'orders.create') {
    const idempotencyKey = request.headers.get('idempotency-key');
    if (!idempotencyKey) {
      throw new Refusal(400, 'idempotency_key_required', 'Send a unique Idempotency-Key so a retry cannot book twice.');
    }
    args.idempotency_key = idempotencyKey;
  }

  const result = await call(key, found.route.operation, args);
  const headers: Record<string, string> = {};
  if (result.rate) {
    headers['X-RateLimit-Limit'] = String(result.rate.limit);
    headers['X-RateLimit-Remaining'] = String(result.rate.remaining);
    if (result.status === 429) headers['Retry-After'] = String(result.rate.reset);
  }
  if (result.status === 401) headers['WWW-Authenticate'] = 'Bearer';
  if (result.error) {
    throw new Refusal(result.status, result.error, result.message ?? '', headers);
  }
  if (result.replayed) headers['Idempotency-Replayed'] = 'true';
  return Response.json(result.body, { status: result.status, headers });
}

/** The public HTTP API. Prices, permissions and limits are decided in the database, not here. */
export function createGateway(call: CallApi, log: (message: string) => void = console.error) {
  return async (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    let response: Response;
    if (request.method === 'OPTIONS') {
      response = new Response(null, { status: 204 });
    } else {
      try {
        response = await route(request, call);
      } catch (error) {
        let refusal = error;
        if (!(refusal instanceof Refusal)) {
          log(`${requestId} ${error instanceof Error ? error.message : String(error)}`);
          refusal = new Refusal(500, 'internal', 'Something went wrong on our side. Quote the request id.');
        }
        const { status, code, message, headers } = refusal as Refusal;
        response = new Response(
          JSON.stringify({ type: 'about:blank', title: TITLES[status], status, code, detail: message, request_id: requestId }),
          { status, headers: { ...headers, 'Content-Type': 'application/problem+json' } },
        );
      }
    }
    for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
    response.headers.set('X-Request-Id', requestId);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };
}
