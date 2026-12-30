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
CI=true npm test -- --watchAll=false
```

### Backend (`backend/`)

```bash
cd backend
npm ci
SQLITE_DB_PATH="${RUNNER_TEMP:-/tmp}/crisis_mapping.db" npm run migrate
SQLITE_DB_PATH="${RUNNER_TEMP:-/tmp}/crisis_mapping.db" npm run migrate
find src -type f -name '*.js' -print0 | xargs -0 -n 1 node --check
```

#### Database Migrations (`backend/`)

- **Default (SQLite mode)**: `npm run migrate` applies the SQLite tables, column migrations, and indexes to `backend/crisis_mapping.db` (or `SQLITE_DB_PATH`). Safe to run repeatedly.
- **PostgreSQL mode**: Set `USE_POSTGRES=true` along with `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to apply `backend/src/database/schema.sql` inside a transaction.

### Desktop (`desktop/`)

```bash
cd desktop
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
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
