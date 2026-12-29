# AGENTS.md — Developer & Agent Instructions

This repository is a multi-package Crisis Mapping platform consisting of:

- `backend/` — Express + SQLite/PostgreSQL API server (`src/index.js`).
- `frontend/` — React web application (`react-scripts`).
- `desktop/` — Electron desktop wrapper (`public/electron.js`) packaged for Windows (`nsis` and `portable` targets via `electron-builder`).

## Local Setup & Pre-Commit Hooks

Install root development dependencies and activate Husky git hooks automatically:

```bash
npm install
```

This runs the root `prepare` script (`husky`), configuring `.husky/pre-commit`. On every `git commit`, the pre-commit hook:

1. Rejects any staged `*.db` or `*.sqlite*` database binary files with a non-zero exit code.
2. Runs `lint-staged` in strict mode (`eslint --max-warnings=0` and `prettier --check`) on staged files.

## Linting & Formatting

### Repository-Wide Checks (from repository root)

```bash
npm run lint
npm run format:check
```

To auto-format `backend/src`, `desktop/public`, and `frontend/src` with Prettier:

```bash
npm run format
```

### Per-Package Checks

Each package also defines its own `lint` and `format:check` scripts:

```bash
# Backend
cd backend && npm run lint && npm run format:check

# Desktop
cd desktop && npm run lint && npm run format:check

# Frontend (uses react-app ESLint rules)
cd frontend && npm run lint && npm run format:check
```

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
