# AGENTS.md

This repository is a multi-package Crisis Mapping platform consisting of `frontend/`, `backend/`, and `desktop/`.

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

Run the following commands locally (Node.js 20+) to reproduce the exact checks executed by `.github/workflows/ci.yml`:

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
find src -type f -name '*.js' -print0 | xargs -0 -n 1 node --check
```

> Note: Do not run `npm run migrate` because `backend/src/database/migrate.js` does not exist in this repository.

### Desktop (`desktop/`)

```bash
cd desktop
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))"
node --check public/electron.js
node --check public/preload.js
```

> Note: Do not run `npm ci` or `electron-builder` in `desktop/` because `desktop/package-lock.json` and `desktop/assets/` are not committed to this repository.
