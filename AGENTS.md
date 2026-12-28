# Crisis Mapping — Developer & Agent Instructions

This repository contains three Node.js packages:

- `backend/` — Express + SQLite/PostgreSQL API server (`src/index.js`).
- `frontend/` — React web application (`react-scripts`).
- `desktop/` — Electron desktop wrapper (`public/electron.js`) packaged for Windows (`nsis` and `portable` targets via `electron-builder`).

## Dependency Installation (CI Parity)

All three packages commit their `package-lock.json`. Use `npm ci` to reproduce the exact dependency tree installed by GitHub Actions:

```bash
# Install production backend dependencies for desktop packaging (matches CI)
npm --prefix backend ci --omit=dev

# Or install all backend dependencies (including nodemon for local dev)
npm --prefix backend ci

# Install frontend and desktop dependencies
npm --prefix frontend ci
npm --prefix desktop ci
```

## Local Desktop Build & Packaging

To build the React frontend and package the Windows Electron app locally (same command as `.github/workflows/desktop-release.yml`):

```bash
# Ensure backend production dependencies are installed first so extraResources bundles them
npm --prefix backend ci --omit=dev

# Build frontend/build/ and package desktop installers into desktop/dist/
cd desktop && npm run build
```

To build Windows installers explicitly (e.g. from Windows or with a specific version override):

```bash
npm --prefix desktop run build -- --win
```

### Packaging Guardrails

- `desktop/package.json` bundles `../backend` into `resources/backend` via `extraResources` and excludes `crisis_mapping.db`, `*.db`, `.env`, `.env.*`, and `uploads/**/*`. Never bundle local SQLite databases or `.env` secrets into release artifacts.
- `desktop/public/electron.js` starts the bundled backend from `process.resourcesPath` using Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`) and stores the SQLite database in Electron's `userData` directory via `SQLITE_DB_PATH`.

## Checksum Generation & Verification

### Generate `SHA256SUMS.txt`

On Linux / macOS:

```bash
cd desktop/dist
sha256sum Crisis-Mapping-Setup-*.exe Crisis-Mapping-Portable-*.exe > SHA256SUMS.txt
```

On Windows (PowerShell):

```powershell
$files = Get-ChildItem -Path "desktop\dist" -Include "Crisis-Mapping-Setup-*.exe","Crisis-Mapping-Portable-*.exe" -File | Sort-Object Name
$lines = foreach ($f in $files) {
  "$((Get-FileHash -Path $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant())  $($f.Name)"
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path (Resolve-Path "desktop\dist").Path "SHA256SUMS.txt"), ($lines -join "`n") + "`n", $utf8NoBom)
```

### Verify `SHA256SUMS.txt`

On Linux / macOS:

```bash
cd desktop/dist
sha256sum -c SHA256SUMS.txt
```

On Windows (PowerShell):

```powershell
Get-Content -Path "desktop\dist\SHA256SUMS.txt" | ForEach-Object {
  if ($_ -notmatch '^([0-9a-f]{64})  (.+)$') { throw "Malformed line: $_" }
  $expected = $Matches[1]
  $file = Join-Path "desktop\dist" $Matches[2]
  $actual = (Get-FileHash -Path $file -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $expected) { throw "Checksum mismatch for $file" }
  Write-Host "OK: $($Matches[2])"
}
```

### Verify GitHub Build Provenance Attestations

For published releases, verify artifact provenance with the GitHub CLI:

```bash
gh attestation verify Crisis-Mapping-Setup-<version>-x64.exe --repo Maqhawe06/Crisis-mapping
gh attestation verify Crisis-Mapping-Portable-<version>-x64.exe --repo Maqhawe06/Crisis-mapping
```

## Release Workflow

- Pushing a semantic version tag matching `v*.*.*` triggers `.github/workflows/desktop-release.yml`, which builds NSIS and portable Windows installers on `windows-latest`, verifies `SHA256SUMS.txt`, generates build provenance attestations, and publishes the GitHub release.
- Running the workflow manually via `workflow_dispatch` performs a dry-run build and uploads the verified workflow artifacts without publishing a GitHub release.
