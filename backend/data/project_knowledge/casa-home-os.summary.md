# Casa — self-hosted home OS (knowledge for Neural Scout)

Personal lab on a 24/7 Linux host (Docker Compose). Not a gadget pile: a **control plane** (Home Assistant) plus **family products** with real adoption. Use on IoT, energy, platform, SRE, self-hosted, and “measure before you claim €” roles. Do **not** dump this into PHC/CRM CVs as if it were HabitArmos production.

**Never index:** LAN IPs, GPS, family names, shop SKUs, disk paths, secrets, camera exposure, torrent pipeline details.

## What is senior (keep)

- **Instrument before optimise.** PV produced for ~2 years with no kWh in the control plane. Contracted power and €/kWh were paid without a curve. The first engineering move is current transformers + named loads, not a dashboard.
- **One control bus.** Home Assistant is the BMS/SCADA of the house: measure → decide → act. Apps (meals, documents, photos, cinema) sit beside it on the same host; HA is not the trophy.
- **Closed loops, not devices.** Surplus PV × tank temperature × sky × hour × safety → DHW (300 L). Garage: door state → light. Pets/calendar: state in the bus, not a guess. Paper: photo/PDF → search. If nobody in the household uses the app, the service does not exist.
- **LAN-first trust boundary.** HA, photos, documents, cameras stay off the public internet. Remote access is VPN, not router port-forward.
- **Ops on a constrained box.** Compose, healthchecks, restart after power cut, RAM quotas. More containers ≠ more senior; closing the energy loop and proving it on bills is.
- **One Linux server is the platform.** HA, AdGuard, Mealie, Paperless, Immich, Jellyfin all run on the same 24/7 Linux host (Docker Compose; HA uses host network). That colocation is the design: shared RAM, shared blast radius, no Kubernetes, no SaaS control plane. **Not** the HabitArmos/Hetzner Linux fleet (Risk Radar, LFG, field PWA). Same Compose discipline, different machine — never merge the two in a CV.

## Energy loop (architecture, no euros invented)

`PV (no factory meter) + grid` → dual-channel energy monitor in the panel → HA Energy.

`PV − house load = surplus`. Surplus > 0 → heat DHW instead of dumping cheap export. Import or ~0 surplus → do not heat from the grid. Weather (Open-Meteo / IPMA) is a planning signal; watts from the meter decide. Tank probe + hysteresis: do not boil blindly.

Named plug-level kWh (office PC, TV, DHW circuit, fridge where available) exist so the Energy dashboard can be crossed with the invoice **after** the panel meter is live. Do not quote €/month until that loop is proven.

## Family OS (adoption, not hobby)

| Product | Job |
|---|---|
| Meal planner (Mealie) | Recipes, dinner plan, stock, shopping — calendars in HA |
| Documents (Paperless-ngx) | Invoice/PDF → OCR PT → search; IMAP consume |
| Photos (Immich) | Local phone backup; no Google Photos as SoT |
| Cinema (Jellyfin + request UI) | One request, ready notification, PT subtitles as a product attribute |
| DNS (AdGuard Home) | LAN resolver |

Voice Assist in Portuguese on a wall tablet. Calendar digest + lead-time reminders so operations leave one person’s head.

## Stack (CV-safe)

Linux, Docker Compose, Home Assistant (host network on Linux), Shelly energy monitor / relays, temperature probe on DHW, Xiaomi named plugs, Reolink on LAN, Open-Meteo/IPMA, Mealie, Paperless-ngx, Immich, Jellyfin, AdGuard Home.

Honest lab debt: secrets on disk, privileged containers, IPs in compose — typical single-owner ops. Do not present as enterprise IAM.

## Transfer onto specific CV projects (reuse the *discipline*, not the house)

Same ideas already in production work. When a job mentions observability, ERP instrumentation, adoption, or LAN/trust:

| Pattern from Casa | Apply on |
|---|---|
| Measure the blind asset before claiming savings | **PHC cloud read replica** — allowlisted rows, reconciliation, then KPIs; no invented revenue from the replica |
| One control plane for measure→decide→act | **HABITAI** — cockpit over ERP/CRM/field, not a pile of tools |
| Health of the fleet on one surface; restart/healthchecks | **Container Risk Radar** — risk_score + Slack/Telegram instead of hopping UIs |
| If users do not adopt, the service does not exist | **app-tecnicos** — field PWA in daily use; paper left the van |
| Portfolio triage: lab vs closed loop | **Innovation Hub** — score by impact; more apps ≠ more senior |
| Local-first memory for matching | **LinkedIn Jobfinder Scout** — candidate_memory is curated facts, not a runbook dump |

## How to talk on a CV / letter

One line: *Self-hosted home control plane: instrumented previously unmetered PV, surplus→DHW loop, Docker 24/7, family-adopted ops apps, LAN-only trust boundary.* Impact on the bill: **to validate** after Energy + invoices. Human impact: household uses the apps. Do not mix this host with Hetzner/HabitArmos.
