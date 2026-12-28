@echo off
setlocal EnableExtensions

echo Setting up Crisis Mapping database...
echo.

if not defined PGPASSWORD (
    echo ERROR: PGPASSWORD environment variable is not set.
    echo Set PGPASSWORD to your existing PostgreSQL password before running this script:
    echo   set PGPASSWORD=your_postgres_password
    echo   setup_database.bat
    exit /b 1
)

set "PG_HOST=%PGHOST%"
if not defined PG_HOST set "PG_HOST=127.0.0.1"

set "PG_PORT=%PGPORT%"
if not defined PG_PORT set "PG_PORT=5432"

set "PG_USER=%PGUSER%"
if not defined PG_USER set "PG_USER=postgres"

set "SCRIPT_DIR=%~dp0"
set "SCHEMA_PATH=%SCRIPT_DIR%backend\src\database\schema.sql"

if not exist "%SCHEMA_PATH%" (
    echo ERROR: Schema file not found at "%SCHEMA_PATH%".
    exit /b 1
)

set "PSQL_EXE=%PSQL_PATH%"
if not defined PSQL_EXE (
    if exist "C:\Program Files\PostgreSQL\17\bin\psql.exe" (
        set "PSQL_EXE=C:\Program Files\PostgreSQL\17\bin\psql.exe"
    ) else (
        where psql >nul 2>&1
        if errorlevel 1 (
            echo ERROR: psql.exe not found. Install PostgreSQL or set PSQL_PATH.
            exit /b 1
        )
        set "PSQL_EXE=psql"
    )
) else if not exist "%PSQL_EXE%" (
    echo ERROR: Configured PSQL_PATH does not exist: "%PSQL_EXE%".
    exit /b 1
)

echo Ensuring crisis_mapping database exists...
echo SELECT 'CREATE DATABASE crisis_mapping' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'crisis_mapping')\gexec | "%PSQL_EXE%" -v ON_ERROR_STOP=1 -U "%PG_USER%" -h "%PG_HOST%" -p "%PG_PORT%" -d postgres
if errorlevel 1 (
    echo ERROR: Failed to create or verify crisis_mapping database.
    exit /b %ERRORLEVEL%
)

echo Applying database schema from "%SCHEMA_PATH%"...
"%PSQL_EXE%" -v ON_ERROR_STOP=1 -U "%PG_USER%" -h "%PG_HOST%" -p "%PG_PORT%" -d crisis_mapping -f "%SCHEMA_PATH%"
if errorlevel 1 (
    echo ERROR: Failed to apply database schema.
    exit /b %ERRORLEVEL%
)

echo.
echo Database setup complete!
echo You can now run the application.
endlocal