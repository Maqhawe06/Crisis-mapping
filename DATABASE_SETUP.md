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

## Verify Installation

```bash
psql -U postgres -d crisis_mapping -c "SELECT COUNT(*) FROM incidents;"
```

Should return: `count: 0` (empty table)

## Connection Configuration

Edit `backend/.env`:
```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=crisis_mapping
DB_USER=postgres
DB_PASSWORD=your_postgres_password  # <- Your password here
```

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
