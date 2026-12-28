# AGENTS.md

This repository is a multi-package Crisis Mapping platform consisting of `frontend/`, `backend/`, and `desktop/`.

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
