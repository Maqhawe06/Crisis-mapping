# AGENTS.md — Developer & Agent Instructions

This repository is a multi-package Crisis Mapping platform consisting of:

- `backend/` — Express + SQLite/PostgreSQL API server (`src/index.js`).
- `frontend/` — React web application (`react-scripts`).
- `desktop/` — Electron desktop wrapper (`public/electron.js`) packaged for Windows (`nsis` and `portable` targets via `electron-builder`).

## CI Verification Commands

Run the following commands locally (Node.js 20+) to reproduce the checks executed by `.github/workflows/ci.yml`:

### Frontend (`frontend/`)

```bash
cd frontend
npm ci
npm run build
CI=true npm test -- --watchAll=false --passWithNoTests
```

### Backend (`backend/`)

```bash
cd backend
npm ci
npm run migrate
find src -type f -name '*.js' -print0 | xargs -0 -n 1 node --check
```

#### Database Migrations (`backend/`)

- **Default (SQLite mode)**: `npm run migrate` applies the SQLite tables, column migrations, and indexes to `backend/crisis_mapping.db` (or `SQLITE_DB_PATH`). Safe to run repeatedly.
- **PostgreSQL mode**: Set `USE_POSTGRES=true` along with `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to apply `backend/src/database/schema.sql` inside a transaction.

### Production / Render Blueprint Build (Root)

To reproduce the exact Render Blueprint (`render.yaml`) Node 20 production build locally:

```bash
NODE_ENV=production npm run build
NODE_ENV=production npm start
```

- `npm run build` installs locked backend runtime dependencies (`npm --prefix backend ci --omit=dev`), runs idempotent database migrations (`npm --prefix backend run migrate`), installs locked frontend build dependencies (`npm --prefix frontend ci --include=dev`), and builds the React bundle (`npm --prefix frontend run build`) served by `backend/src/index.js`.
- Render probes `GET /api/health` (`healthCheckPath: /api/health`) and pins `NODE_VERSION: "20"`.
- Demo seeding is intentionally excluded from production builds; for local development only, optionally populate sample incidents with `cd backend && node src/database/seed.js`.
- When running `npm run build` or `npm start` locally in SQLite mode, set `SQLITE_DB_PATH=/tmp/crisis_mapping.db` (or restore tracked `backend/crisis_mapping.db` before committing) to avoid dirtying the tracked SQLite file.

### Desktop (`desktop/`)

```bash
cd desktop
npm ci
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))"
node --check public/electron.js
node --check public/preload.js
```

## Local Desktop Build & Packaging

To build the React frontend and package the Windows Electron app locally (matching `.github/workflows/desktop-release.yml`):

```bash
npm --prefix backend ci --omit=dev
npm --prefix frontend ci
npm --prefix desktop ci
npm --prefix desktop run build -- --win
```

### Packaging Guardrails

- `desktop/package.json` bundles `../backend` into `resources/backend` via `extraResources` and excludes `crisis_mapping.db`, `*.db`, `.env`, `.env.*`, and `uploads/**/*`. Never bundle local SQLite databases or `.env` secrets into release artifacts.
- `desktop/public/electron.js` starts the bundled backend from `process.resourcesPath` using Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`) and stores the SQLite database in Electron's `userData` directory via `SQLITE_DB_PATH`.

## Release Workflow

- Pushing a semantic version tag matching `v*.*.*` triggers `.github/workflows/desktop-release.yml`, which builds NSIS and portable Windows installers on `windows-latest`, verifies `SHA256SUMS.txt`, generates build provenance attestations, and publishes the GitHub release.
- Running the workflow manually via `workflow_dispatch` performs a dry-run build and uploads verified artifacts without publishing a GitHub release.
