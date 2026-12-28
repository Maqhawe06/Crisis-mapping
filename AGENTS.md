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

#### Database Migrations (`backend/`)

Run database migrations from the `backend/` directory:

```bash
cd backend
npm run migrate
```

- **Default (SQLite mode)**: Runs without extra environment variables and applies the SQLite tables, column migrations, and indexes to `backend/crisis_mapping.db`. Safe to run repeatedly.
- **PostgreSQL mode**: Set `USE_POSTGRES=true` along with the PostgreSQL connection variables from `backend/src/database/db.js` (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) to apply `backend/src/database/schema.sql` inside a transaction:

```bash
cd backend
USE_POSTGRES=true DB_HOST=localhost DB_PORT=5432 DB_NAME=crisis_mapping DB_USER=postgres DB_PASSWORD=your_password npm run migrate
```

### Desktop (`desktop/`)

```bash
cd desktop
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))"
node --check public/electron.js
node --check public/preload.js
```

> Note: Do not run `npm ci` or `electron-builder` in `desktop/` because `desktop/package-lock.json` and `desktop/assets/` are not committed to this repository.
