# Calibre Studio

A watch service studio in the browser: clients take a mechanical watch apart in 3D, pick the work, book a watchmaker and follow the order. The workshop runs the same orders from its own CRM.

**[Open the live demo](https://kochmaryuklaba.github.io/calibre-web/)**

> Demo project. The studio, its clients and all orders are fictional. Every visitor gets a separate demo session that lasts 24 hours; `Demo → Reset demo` restores it.

![Home page with an interactive 3D chronograph](docs/home.jpg)

## Try it in a minute

1. [Book a service](https://kochmaryuklaba.github.io/calibre-web/book): take the case apart, choose the work, pick a free time.
2. [Track order CS-1035](https://kochmaryuklaba.github.io/calibre-web/track): approve or decline the extra work the watchmaker proposes.
3. [Service history](https://kochmaryuklaba.github.io/calibre-web/history?serial=DX-7741%202905): five years of one watch, with its daily rate and next service date.
4. [Workshop](https://kochmaryuklaba.github.io/calibre-web/workshop): sign in as the owner, the front desk or a watchmaker, then move orders across the board.

![Watchmaker schedule for the next seven days](docs/schedule.jpg)

## What is inside

**For clients**
- 3D watches in three classes and fifteen editions, with an exploded view and a 2D fallback
- Three-step booking with live price, bench time and free slots
- Order tracker with photos from the bench, work approval, rescheduling and cancelling
- Service history by serial number and a printable service passport

**For the workshop**
- Three roles: the owner, the front desk, and watchmakers who see their own bench
- Kanban board and order card with photos, intake marks and timegrapher readings
- Watchmaker schedule by day and week
- Revenue and workload overview, client list, CSV export
- History of every order: what changed, when and who did it

**For other systems**
- HTTP API with keys, limits, safe retries and an OpenAPI description
- Signed webhooks with a queue and retries

`npm run api` starts the whole backend on your computer, no account needed. How it is built: [docs/backend.md](docs/backend.md). The live demo runs on the same database in Supabase. The HTTP API and webhooks are not deployed there.

## How it works

- **One rule set, two data sources.** The interface talks to a `DataSource`. `LocalSource` keeps everything in the browser and syncs open tabs; `SupabaseSource` uses Postgres. If the cloud does not answer within 4 seconds, the site starts on local data.
- **The client never sets the price.** In cloud mode price, duration and completion time are computed by SQL functions, and row level security separates demo sessions.
- **Roles are checked by the server.** Every workshop change goes through an SQL function that knows who is signed in. Reading is separated by session, not by role: the interface hides what a role does not need.
- **Photos are shrunk in the browser.** This also removes hidden data such as the place where a photo was taken. They expire together with the demo session.
- **One session, several devices.** `Demo → Copy link` opens the same orders on a phone, and changes appear on both.
- **Money is whole US dollars and time is UTC**, so results do not depend on the visitor's computer.
- **3D renders only when something moves**, and `prefers-reduced-motion` is respected.

Stack: React 19, TypeScript, Vite, Tailwind CSS 4, Three.js, Recharts, dnd-kit, Supabase, Vitest, PGlite.

## Run it locally

Requires Node.js 24.

```bash
npm ci
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run api` | Backend with demo orders on `localhost:8787` |
| `npm test` | Business rules, SQL migrations (in PGlite), HTTP API and webhooks |
| `npm run test:e2e` | Main path in your installed Chrome, on desktop and phone sizes |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

Supabase is optional. Run `supabase/apply_all.sql` in an empty project, enable anonymous sign-ins, then copy `.env.example` to `.env.local` and fill in the project URL and the publishable key.
