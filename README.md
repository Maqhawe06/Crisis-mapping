# Crisis Mapping — Humanitarian & Municipal Emergency Operations Platform

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![SDG 11](https://img.shields.io/badge/SDG%2011-Sustainable%20Cities-orange)](#sdg-alignment)
[![SDG 13](https://img.shields.io/badge/SDG%2013-Climate%20Action-darkgreen)](#sdg-alignment)

An open-source, offline-first **Crisis Mapping & Emergency Operations Centre (EOC)** platform built to bridge the last-mile gap between **unstructured field reports (WhatsApp / SMS / offline)** and **formal government & donor compliance (3W Coordination, SADD, Executive SitReps, HXL exports, and "Do No Harm" privacy)**.

---

## Why This Exists

During floods, wildfires, infrastructure failures, and public health outbreaks, municipal Civil Protection Units and local NGOs routinely abandon complex GIS software and revert to WhatsApp groups and spreadsheets. **Crisis Mapping** meets responders where they already work—while automating the reporting required by ministries and international donors:

- **Tactical Crisis Map (`/map`):** Dark Ops, Satellite, and Street basemaps; live severity/category filters; pulsing critical incident markers; scaled impact zones; and dynamic density heatmaps.
- **WhatsApp / SMS Quick-Ingest ("Paste-to-Pin") (`/report`):** Paste an unstructured field alert in **English, IsiNdebele, or ChiShona** — powered by **OpenRouter AI** (`/api/v1/responses`, defaulting to `openrouter/free` with `X-OpenRouter-App-Visibility: hidden`) with seamless fallback to a built-in **offline multilingual parser** when disconnected or without an API key. Automatically extracts category, severity, coordinates/location, English translation summary, affected totals, and SADD demographics.
- **Offline-First Reporting Queue:** Works with zero cellular/internet connectivity; queues reports locally and auto-syncs when signal returns.
- **3W Coordination Matrix & Coverage Gap Detection (`/coordination`):** Tracks **Who** is doing **What**, **Where**, and flags active incidents with **zero dispatched responder units**.
- **SADD Vulnerability Tracking:** Captures Sex-, Age-, and Disability-Disaggregated data (Women, Children, Elderly, Persons with Disabilities) aligned with UN humanitarian standards.
- **1-Click Executive SitRep (PDF) & UN OCHA HXL CSV Export:** Turns hours of manual ministerial/donor briefing preparation into a single click.
- **Role-Based "Do No Harm" Privacy Mode:** Toggle between **EOC Commander** (full operational detail) and **Public (Redacted)** (strips reporter PII/contacts, redacts audit trail names, and fuzzes sensitive conflict/displacement coordinates).
- **Privacy-Safe Product Outcomes Telemetry (`/api/telemetry/outcomes`):** Zero-PII operational metrics ready for continuous optimization (e.g., Google Labs Stitch Loop) and donor impact reporting.

---

## SDG Alignment

- **SDG 11 (Sustainable Cities & Communities):** Strengthens municipal disaster risk reduction and local EOC coordination.
- **SDG 13 (Climate Action):** Accelerates anticipatory action and rapid response to climate-driven floods, droughts, and wildfires.

---

## Quick Start (Local Development)

Runs out of the box with **SQLite** (zero database setup required) or **PostgreSQL** (`USE_POSTGRES=true`).

```bash
# 1. Install dependencies & seed Bulawayo/Matabeleland demo incidents
cd backend
npm install
node src/database/seed.js
npm start
```

In a second terminal:

```bash
# 2. Start React frontend
cd frontend
npm install
npm start
```

Open `http://localhost:3000`.

---

## 1-Click Cloud Deployment (Render.com)

This repo includes [render.yaml](render.yaml) and root [package.json](package.json) to deploy both the Express API and the production React frontend as a **single free web service** on **Node.js 20**:

1. Push this repository to GitHub.
2. On [Render.com](https://render.com), select **New → Blueprint** and connect your GitHub repo.
3. Render automatically pins `NODE_VERSION: "20"`, runs `npm run build` (installs locked backend runtime dependencies with `npm --prefix backend ci --omit=dev`, runs idempotent database migrations via `npm --prefix backend run migrate` without inserting demo records, installs locked frontend build dependencies with `npm --prefix frontend ci --include=dev`, and compiles the React bundle), runs `npm start`, and probes `GET /api/health` before routing traffic.

To reproduce the exact Render production build locally before deploying:

```bash
NODE_ENV=production npm run build
NODE_ENV=production npm start
```

Production builds intentionally skip demo data. If you want to populate sample Bulawayo/Matabeleland incidents manually in a local or staging environment, run:

```bash
cd backend && node src/database/seed.js
```

---

## API Highlights

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/incidents` | Filtered incidents (`x-role: public` enables Do No Harm redaction) |
| `POST /api/incidents/parse-message` | Parses unstructured WhatsApp/SMS alerts into structured incident JSON |
| `PATCH /api/incidents/:id/status` | 1-click workflow transition (`reported → verified → responding → resolved`) |
| `POST /api/incidents/:id/responses` | Dispatches a responder unit & logs to activity audit trail |
| `GET /api/incidents/coordination/3w` | Returns 3W deployments, SADD totals, and unserved gap zones |
| `GET /api/incidents/export/sitrep` | Downloads 1-click Executive Situation Report (PDF) |
| `GET /api/incidents/export/hxl` | Downloads UN OCHA / HDX HXL-tagged CSV |
| `GET /api/telemetry/outcomes` | Privacy-safe product adoption metrics (completion rate, exports, syncs) |

---

## License

Released under the [MIT License](LICENSE). Open-source Digital Public Good candidate.
