# Database Setup Guide

## PostgreSQL Installation

### Windows

1. Download PostgreSQL installer from https://www.postgresql.org/download/windows/
2. Run installer, follow wizard
3. **IMPORTANT**: Remember the password you set for `postgres` user
4. Keep port as 5432 (default)

### Mac

```bash
brew install postgresql@15
brew services start postgresql@15
```

### Linux (Ubuntu/Debian)

```bash
sudo apt-get install postgresql postgresql-contrib
sudo service postgresql start
```

## PgAdmin Setup (Optional but Recommended)

1. Download from https://www.pgadmin.org/download/
2. Install and launch
3. Add new server:
   - Host: `localhost`
   - Port: `5432`
   - Username: `postgres`
   - Password: (your password from install)

## Creating the Database

### Method 1: Using PgAdmin (GUI)

1. Right-click "Databases" in left panel
2. Create → Database
3. Name: `crisis_mapping`
4. Click Save

### Method 2: Using Command Line

```bash
psql -U postgres
# Enter your password
CREATE DATABASE crisis_mapping;
\l  # List databases (verify creation)
\q  # Quit
```

## Creating Tables & Schema

### Using PgAdmin

1. Connect to `crisis_mapping` database
2. Tools → Query Tool
3. Copy entire contents from `backend/src/database/schema.sql`
4. Paste in Query Tool
5. Click Execute

### Using Command Line

```bash
psql -U postgres -d crisis_mapping -f backend/src/database/schema.sql
```

### Using Windows Provisioning Scripts

Both `setup_db_admin.ps1` and `setup_database.bat` authenticate against PostgreSQL using your existing password (never modifying `pg_hba.conf` or hardcoding credentials) and resolve `backend/src/database/schema.sql` relative to the repository directory.

**PowerShell (`setup_db_admin.ps1`)** — prompts securely for your password if `PGPASSWORD` is not set:

```powershell
.\setup_db_admin.ps1
```

**Command Prompt (`setup_database.bat`)** — requires `PGPASSWORD` to be set in your environment:

```cmd
set PGPASSWORD=your_postgres_password
setup_database.bat
set PGPASSWORD=
```

## Least-Privilege Application Role (Recommended)

Instead of running the application as the `postgres` superuser, create a dedicated non-superuser role scoped to `crisis_mapping`:

```sql
CREATE ROLE crisis_mapping_app WITH LOGIN PASSWORD 'replace_with_strong_password';
GRANT CONNECT ON DATABASE crisis_mapping TO crisis_mapping_app;
\c crisis_mapping
GRANT USAGE ON SCHEMA public TO crisis_mapping_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crisis_mapping_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crisis_mapping_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crisis_mapping_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO crisis_mapping_app;
```

Then configure `DB_USER=crisis_mapping_app` and `DB_PASSWORD=<strong_password>` in `backend/.env`.

## Verify Installation

```bash
psql -U postgres -d crisis_mapping -c "SELECT COUNT(*) FROM incidents;"
```

Should return: `count: 0` (empty table)

## Connection Configuration

Edit `backend/.env`:

```
USE_POSTGRES=true
DB_HOST=localhost
DB_PORT=5432
DB_NAME=crisis_mapping
DB_USER=crisis_mapping_app
DB_PASSWORD=your_database_password  # <- Your password here
```

## Security Notice: Rotating Previously Provisioned Credentials

If you provisioned PostgreSQL using an earlier revision of `setup_password.sql`, `setup_db_admin.ps1`, or `setup_database.bat`:

1. **Rotate the `postgres` superuser password immediately**:
   ```sql
   ALTER USER postgres WITH PASSWORD 'new_strong_random_password';
   ```
2. **Verify `pg_hba.conf` authentication settings**: Check your PostgreSQL data directory's `pg_hba.conf` to ensure no leftover `trust` rules remain for `local` or `127.0.0.1/32` connections (they should use `scram-sha-256`), and reload PostgreSQL if you make changes.

## Backup & Restore

### Backup

```bash
pg_dump -U postgres crisis_mapping > backup.sql
```

### Restore

```bash
psql -U postgres -d crisis_mapping < backup.sql
```

---

**You're ready to start the Crisis Mapping app!**
