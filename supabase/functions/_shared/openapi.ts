const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const ok = (description: string, schema: object) => ({ description, ...json(schema) });
const list = (name: string, extra: object = {}) => ({
  type: 'object',
  required: ['data'],
  properties: { data: { type: 'array', items: ref(name) }, ...extra },
});
const problem = (description: string) => ({
  description,
  content: { 'application/problem+json': { schema: ref('Problem') } },
});
const errors = (...codes: ('404' | '409' | '422')[]) => ({
  '401': problem('The key is missing, revoked or expired'),
  '429': problem('More than 60 requests in a minute. See Retry-After'),
  ...(codes.includes('404') && { '404': problem('No such order') }),
  ...(codes.includes('409') && { '409': problem('The time is taken, or the Idempotency-Key was used for another booking') }),
  ...(codes.includes('422') && { '422': problem('A field is missing or not allowed') }),
});
const forbidden = { '403': problem('The key can only read') };
const query = (name: string, schema: object, required = false, description?: string) => ({
  name, in: 'query', required, schema, ...(description && { description }),
});

const number = { name: 'number', in: 'path', required: true, schema: { type: 'string' }, example: 'CS-1035' };
const limit = query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 20 });
const after = query('after', { type: 'integer' }, false, 'Return events with a larger id. Pass the last id you have seen.');
const string = { type: 'string' };
const integer = { type: 'integer' };
const time = { type: 'string', format: 'date-time' };
const status = {
  type: 'string',
  enum: ['received', 'diagnostics', 'in_service', 'timing_test', 'ready', 'delivered', 'cancelled'],
};
const watchClass = { type: 'string', enum: ['dress', 'diver', 'chronograph'] };
const selection = {
  type: 'object',
  required: ['service_id'],
  properties: {
    service_id: { ...string, example: 'overhaul' },
    zone_id: { type: ['string', 'null'], example: 'movement', description: 'Null for a whole-watch service' },
  },
};
const line = {
  type: 'object',
  properties: {
    service_id: string, zone_id: { type: ['string', 'null'] }, name: string,
    price: { ...integer, description: 'Whole US dollars' }, minutes: integer,
  },
};

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Calibre Studio API',
    version: '1.0.0',
    description:
      'Orders, free times and reports of a watch service workshop. Demo project. ' +
      'Money is whole US dollars, time is UTC. Prices are always computed by the server.',
  },
  servers: [{ url: 'https://{project}.supabase.co/functions/v1/api', variables: { project: { default: 'your-project' } } }],
  security: [{ apiKey: [] }],
  paths: {
    '/v1/catalog': {
      get: {
        summary: 'Watch classes, services and watchmakers',
        responses: { '200': ok('Catalog', { type: 'object' }), ...errors() },
      },
    },
    '/v1/quotes': {
      post: {
        summary: 'Price and bench time for a set of services',
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            required: ['watch_class', 'items'],
            properties: { watch_class: watchClass, items: { type: 'array', minItems: 1, items: selection } },
          }),
        },
        responses: {
          '200': ok('Quote', {
            type: 'object',
            properties: { currency: string, total: integer, minutes: integer, items: { type: 'array', items: { type: 'object' } } },
          }),
          ...errors('422'),
        },
      },
    },
    '/v1/slots': {
      get: {
        summary: 'Free start times on one day',
        parameters: [
          query('date', { type: 'string', format: 'date' }, true),
          query('minutes', { type: 'integer', minimum: 1, maximum: 10_000 }, true, 'Bench time from the quote'),
          query('watchmaker_id', { type: 'string', default: 'any' }),
        ],
        responses: { '200': ok('Free times', list('Slot')), ...errors('422') },
      },
    },
    '/v1/orders': {
      get: {
        summary: 'Orders, newest first',
        parameters: [query('status', status), limit, query('cursor', string, false, 'next_cursor of the previous page')],
        responses: {
          '200': ok('One page of orders', list('Order', { next_cursor: { type: ['string', 'null'] } })),
          ...errors('422'),
        },
      },
      post: {
        summary: 'Book a service',
        parameters: [{
          name: 'Idempotency-Key', in: 'header', required: true,
          schema: { type: 'string', minLength: 8, maxLength: 100 },
          description: 'Repeat a request with the same key and you get the same order, never a second one',
        }],
        requestBody: { required: true, ...json(ref('NewOrder')) },
        responses: {
          '201': ok('Booked', ref('Order')),
          '200': ok('Already booked by an earlier request with this key', ref('Order')),
          '400': problem('The Idempotency-Key header is missing'),
          ...forbidden,
          ...errors('409', '422'),
        },
      },
    },
    '/v1/orders/{number}': {
      get: {
        summary: 'One order',
        parameters: [number],
        responses: { '200': ok('Order', ref('Order')), ...errors('404') },
      },
      patch: {
        summary: 'Change status, discount or notes',
        parameters: [number],
        requestBody: {
          required: true,
          ...json({
            type: 'object',
            minProperties: 1,
            properties: { status, discount_pct: { type: 'integer', minimum: 0, maximum: 30 }, notes: string },
          }),
        },
        responses: { '200': ok('Changed order', ref('Order')), ...forbidden, ...errors('404', '422') },
      },
    },
    '/v1/orders/{number}/events': {
      get: {
        summary: 'History of one order, oldest first',
        parameters: [number, after, limit],
        responses: { '200': ok('Events', list('Event')), ...errors('404', '422') },
      },
    },
    '/v1/events': {
      get: {
        summary: 'History of all orders, oldest first',
        parameters: [after, limit],
        responses: { '200': ok('Events', list('Event')), ...errors('422') },
      },
    },
    '/v1/report': {
      get: {
        summary: 'Revenue for 30 days and bench load for 7 days',
        responses: { '200': ok('Report', { type: 'object' }), ...errors() },
      },
    },
  },
  components: {
    securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'A key that starts with clb_' } },
    schemas: {
      Order: {
        type: 'object',
        properties: {
          number: string, status, starts_at: time, ends_at: time,
          handoff_mode: { type: 'string', enum: ['studio', 'courier'] }, watchmaker_id: string,
          client: { type: 'object', properties: { name: string, phone: string } },
          watch: {
            type: 'object',
            properties: { class: watchClass, brand: string, model: string, reference: string, serial: string },
          },
          items: { type: 'array', items: line },
          subtotal: integer, discount_pct: integer, total: integer, notes: string,
          created_at: time, delivered_at: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      NewOrder: {
        type: 'object',
        required: ['watch_class', 'items', 'starts_at', 'client_name', 'client_phone', 'watch_brand', 'watch_model'],
        properties: {
          watch_class: watchClass,
          items: { type: 'array', minItems: 1, items: selection },
          starts_at: { ...time, description: 'A whole hour from 10:00 to 17:00 UTC' },
          watchmaker_id: { type: 'string', default: 'any' },
          handoff_mode: { type: 'string', enum: ['studio', 'courier'], default: 'studio' },
          client_name: string, client_phone: string,
          watch_brand: string, watch_model: string, watch_reference: string, watch_serial: string, notes: string,
        },
      },
      Slot: {
        type: 'object',
        properties: {
          watchmaker_id: string, available_watchmaker_ids: { type: 'array', items: string },
          starts_at: time, ends_at: time,
        },
      },
      Event: {
        type: 'object',
        properties: {
          id: integer,
          type: {
            type: 'string',
            enum: [
              'order.created', 'order.status_changed', 'order.rescheduled', 'order.reassigned', 'order.updated',
              'work.proposed', 'work.approved', 'work.declined', 'work.withdrawn',
              'intake.recorded', 'timing.recorded',
            ],
          },
          order: string,
          actor: { type: 'string', enum: ['client', 'workshop', 'api'] },
          data: { type: 'object' },
          created_at: time,
        },
      },
      Problem: {
        type: 'object',
        description: 'RFC 9457',
        properties: { type: string, title: string, status: integer, code: string, detail: string, request_id: string },
      },
    },
  },
};
