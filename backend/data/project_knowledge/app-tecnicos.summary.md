# app-tecnicos (services-blinds) — knowledge snapshot 2026-11-20

Source: local services-blinds checkout, commits through `d70ded7` (README states CRM and the sibling quoting app). Public GitHub copy is `alyekseyenko/services-blinds`.

## What it is

Production field PWA for blinds installation. It is the operations system of record: day agenda, millimetre measurements, warehouse prep, visit close, CEO metrics, HMAC customer rating or cancel. UI copy is Portuguese (Portugal). Public GitHub copy is sanitized (`services-blinds`).

It does **not** price blinds. The sibling quoting app (`orcamentos-ia`) writes proposals into the same Twenty CRM. n8n sends WhatsApp, PDF, and email. The two products meet at CRM + n8n and do not import each other's code.

## Scale

Quote **~40 daily users** (Vadym, Dec 2026). Sibling **orcamentos-ia** also ~40 daily. Do not quote the older ~20 from public README 2026-11-20 unless the README is updated.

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

## Admin note summary (Dec 2026)

Admin-only panel on a service with more than 3 notes. One Gemini 3.5 Flash Lite call through LiteLLM to Vertex in the EU. The summary (synthesis, literal technician materials, next steps) is stored once per opportunity in `opportunity_note_summary`. Later admins read that row and do not call the model again until notes are added or edited. Prompts are not stored in the LiteLLM spend log.

Measured on one dense service: reading the timeline 75 s, first structured summary 45 s, compact prompt 20 s. Model latency about 1.2–1.4 s. About 0.0004–0.0009 USD per generation (one full case was 628 input + 249 output tokens). About 12 services are reviewed this way on a normal day. Do not multiply 12 by the model price: most opens are cache hits.

Guards, not an HTTP timeout: 10 min before regenerating the same service, 20 s between new summaries of different services, 15 s after a failure, one retry after 2 s on 429/5xx. The fetch itself has no deadline. Stale summaries stay visible and say the notes changed. Technicians and the CEO do not see this panel.

## Already true before this snapshot (keep)

Offline Dexie queue, versioned measurement sheets, admin revision, PDF/XLSX export, RTS and skylight field UX, on-site repair payments, fair on-site duration benchmarks, in-app agenda bell (not browser push for ops).
