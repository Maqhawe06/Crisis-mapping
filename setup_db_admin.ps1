# PostgreSQL database setup script for Crisis Mapping (Windows PowerShell)
# Requires an existing PostgreSQL user password via $env:PGPASSWORD or an interactive prompt.

$ErrorActionPreference = "Stop"

Write-Host "Setting up PostgreSQL database..." -ForegroundColor Green

$pgHost = if ($env:PGHOST) { $env:PGHOST } else { "127.0.0.1" }
$pgPort = if ($env:PGPORT) { $env:PGPORT } else { "5432" }
$pgUser = if ($env:PGUSER) { $env:PGUSER } else { "postgres" }
$pgDatabase = if ($env:PGDATABASE) { $env:PGDATABASE } else { "crisis_mapping" }

if ($pgDatabase -notmatch '^[a-zA-Z_][a-zA-Z0-9_]*$') {
    Write-Error "Invalid database name '$pgDatabase'. Only letters, numbers, and underscores are allowed."
    exit 1
}

# Resolve psql.exe path
$psqlPath = $env:PSQL_PATH
if ([string]::IsNullOrWhiteSpace($psqlPath)) {
    $defaultPsql = "C:\Program Files\PostgreSQL\17\bin\psql.exe"
    if (Test-Path -LiteralPath $defaultPsql) {
        $psqlPath = $defaultPsql
    } else {
        $psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
        if ($psqlCmd) {
            $psqlPath = $psqlCmd.Source
        } else {
            Write-Error "psql.exe not found. Install PostgreSQL or set the PSQL_PATH environment variable."
            exit 1
        }
    }
} elseif (-not (Test-Path -LiteralPath $psqlPath)) {
    Write-Error "Configured PSQL_PATH does not exist: $psqlPath"
    exit 1
}

# Resolve schema path relative to this script's directory
$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$schemaPath = Join-Path $scriptDir "backend\src\database\schema.sql"
if (-not (Test-Path -LiteralPath $schemaPath)) {
    Write-Error "Schema file not found at '$schemaPath'."
    exit 1
}

# Require operator-supplied credentials via PGPASSWORD or interactive secure prompt
$clearPgPassword = $false
if ([string]::IsNullOrEmpty($env:PGPASSWORD)) {
    if ([Console]::IsInputRedirected) {
        Write-Error "PGPASSWORD environment variable is not set and input is non-interactive. Set `$env:PGPASSWORD before running this script."
        exit 1
    }

    $securePassword = Read-Host -Prompt "Enter PostgreSQL password for user '$pgUser'" -AsSecureString
    $plainPassword = (New-Object System.Net.NetworkCredential("", $securePassword)).Password
    if ([string]::IsNullOrEmpty($plainPassword)) {
        Write-Error "PostgreSQL password is required. Aborting."
        exit 1
    }

    $env:PGPASSWORD = $plainPassword
    $plainPassword = $null
    $clearPgPassword = $true
}

try {
    # Create database if it does not already exist
    Write-Host "Ensuring '$pgDatabase' database exists..."
    $dbExists = & $psqlPath -v ON_ERROR_STOP=1 -U $pgUser -h $pgHost -p $pgPort -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$pgDatabase'"
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to connect to PostgreSQL (exit code $LASTEXITCODE). Verify your credentials and that PostgreSQL is running."
        exit $LASTEXITCODE
    }

    if ($dbExists.Trim() -ne "1") {
        Write-Host "Creating '$pgDatabase' database..."
        & $psqlPath -v ON_ERROR_STOP=1 -U $pgUser -h $pgHost -p $pgPort -d postgres -c "CREATE DATABASE `"$pgDatabase`";"
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Failed to create database '$pgDatabase' (exit code $LASTEXITCODE)."
            exit $LASTEXITCODE
        }
    } else {
        Write-Host "Database '$pgDatabase' already exists."
    }

    # Run schema
    Write-Host "Running database schema from '$schemaPath'..."
    & $psqlPath -v ON_ERROR_STOP=1 -U $pgUser -h $pgHost -p $pgPort -d $pgDatabase -f $schemaPath
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to apply database schema (exit code $LASTEXITCODE)."
        exit $LASTEXITCODE
    }

    Write-Host "Database setup complete!" -ForegroundColor Green
} finally {
    if ($clearPgPassword) {
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    }
}