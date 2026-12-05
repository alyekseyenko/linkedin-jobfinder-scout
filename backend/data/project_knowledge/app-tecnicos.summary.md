# app-tecnicos (services-blinds) — knowledge snapshot 2026-11-20

Source: local services-blinds checkout, commits through `d70ded7` (README states CRM and the sibling quoting app). Public GitHub copy is `alyekseyenko/services-blinds`.

## What it is

Production field PWA for blinds installation. It is the operations system of record: day agenda, millimetre measurements, warehouse prep, visit close, CEO metrics, HMAC customer rating or cancel. UI copy is Portuguese (Portugal). Public GitHub copy is sanitized (`services-blinds`).

It does **not** price blinds. The sibling quoting app (`orcamentos-ia`) writes proposals into the same Twenty CRM. n8n sends WhatsApp, PDF, and email. The two products meet at CRM + n8n and do not import each other's code.

## Scale

Quote **~20 people in production** (public README, 2026-11-20). Do not quote any earlier internal headcount.

## Nov 2026 engineering updates

- **640+** Vitest unit tests (was cited as 450+). Playwright smoke. GitHub Actions. Node 22.
- **600-line CI ratchet** (`fileSizeFitness`): god files split from **7 to 0**. Split surfaces: measurements UI, admin UI, `MapComponent`, technician dashboard.
- Domain entry points called out for reviewers: `contract.ts`, `pipelineTransitions.ts` (EM_CURSO must not move the funnel), `syncQueueEnqueue.ts`, transactional outbox with idempotency, pure CEO aggregators.
- Postgres holds measurement sheets. Redis cache is optional. Docker on Hetzner.

## Roles

| Role | Route | Effect |
|------|--------|--------|
| Technician | `/dashboard` | Agenda, GPS, measurements, close visit offline |
| Warehouse | `/armazem` | Per-item prep into CRM |
| Ops | `/admin` | Map, calendar, mass schedule |
| CEO | `/ceo` | Revenue, weighted forecast, win rate, km, rankings, feedback |
| Customer | HMAC link | Rate or cancel, no account |
| SRE admin | observability | Outbox, CRM circuit breaker, sync telemetry |

## Already true before this snapshot (keep)

Offline Dexie queue, versioned measurement sheets, admin revision, PDF/XLSX export, RTS and skylight field UX, on-site repair payments, fair on-site duration benchmarks, in-app agenda bell (not browser push for ops).
