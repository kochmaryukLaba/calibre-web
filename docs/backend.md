# Backend

Postgres owns the rules. The website, the HTTP API and any later client call the same functions, so a price or a free time cannot differ between them.

```mermaid
flowchart LR
  Web[Website] -->|user token, RLS| DB[(Postgres functions)]
  Client[Your system] -->|API key| API[HTTP gateway] --> DB
  DB -->|same transaction| History[Order history] --> Queue[Webhook queue]
  Queue --> Worker[Dispatcher] -->|signed POST| Hook[Your endpoint]
```

## Try it without an account

```bash
npm ci
npm run api
```

This starts Postgres inside the Node process, applies every migration, fills in demo orders and prints a ready `curl` command with a key. `/openapi.json` describes all addresses.

| Address | Purpose |
| --- | --- |
| `GET /v1/catalog` | Watch classes, services, watchmakers |
| `POST /v1/quotes` | Price and bench time |
| `GET /v1/slots` | Free start times on one day |
| `GET /v1/orders`, `POST /v1/orders` | List with a cursor, book |
| `GET /v1/orders/{number}`, `PATCH …` | Read, change status, discount or notes |
| `GET /v1/orders/{number}/events`, `GET /v1/events` | History of one order or of all |
| `GET /v1/report` | Revenue for 30 days, bench load for 7 days |

## What it guards against

| Problem | Answer |
| --- | --- |
| Two people book the same time | An exclusion constraint on watchmaker and time range. The second one gets `409 slot_taken` |
| The response is lost and the client retries | `Idempotency-Key`. The same request returns the same order; a different one gets `409` |
| A client sends its own price | Refused. Price, minutes and completion time are computed from the catalog |
| Somebody disputes what was agreed | Triggers write every change to an append-only history. Even the table owner cannot edit it |
| A stolen database dump | API keys are stored as SHA-256 hashes and shown once |
| A runaway integration | 60 requests a minute per key, counted in the database, including refused ones |
| The gateway is compromised | It holds no privileged key. It can only call `api_call`, which checks the caller's own key |
| The receiver of a webhook is down | Up to 8 attempts with pauses from 1 to 64 minutes |
| A worker crashes halfway | Its deliveries return to the queue after two minutes. Several workers can run side by side |
| A webhook aimed at an internal address | Public `https` names only, no redirects, and the host must be in `WEBHOOK_ALLOWED_HOSTS` |

## Webhooks

An event is queued in the transaction that caused it: a change that is rolled back sends nothing, a saved one is never forgotten. Delivery is at least once, so use `Calibre-Event-Id` to skip repeats.

`Calibre-Signature: t=<unix time>,v1=<hex>` is an HMAC-SHA256 of `<t>.<body>` with the endpoint's secret. `verify()` in [`webhooks.ts`](../supabase/functions/_shared/webhooks.ts) is a ready check for the receiving side.

## Deploy to Supabase

1. Run `supabase/apply_all.sql` in an empty project and enable anonymous sign-ins.
2. Deploy the functions `api` and `webhooks` (`supabase functions deploy`).
3. For webhooks: enable `pg_cron` and `pg_net` before step 1, set `WEBHOOK_ALLOWED_HOSTS`, and add `project_url` and `secret_key` to Vault.

Keys and webhooks are created by a signed-in session with `create_api_key` and `create_webhook`. There is no screen for them yet.

## Tests

`npm test` runs the migrations in PGlite and sends real HTTP requests through the gateway. SQL slots and reports are compared with the TypeScript versions the browser uses, and the OpenAPI description with the routes actually served.

`supabase/tests/contract.test.ts` plays one 22-step scenario, from booking to delivery and refusals, against browser data and against the database, and compares every screen's data after each step.

PGlite has a single connection, so behaviour under truly parallel requests rests on Postgres constraints and locks and is not covered by these tests.
