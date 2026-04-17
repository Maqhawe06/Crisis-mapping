@echo off
echo Setting up Crisis Mapping database...
echo.

REM Temporarily change authentication to trust
powershell -Command "& { $hbaPath = 'C:\Program Files\PostgreSQL\17\data\pg_hba.conf'; $content = Get-Content $hbaPath; $content = $content -replace 'local\s+all\s+all\s+scram-sha-256', 'local   all             all                                     trust'; $content = $content -replace 'host\s+all\s+all\s+127\.0\.0\.1/32\s+scram-sha-256', 'host    all             all             127.0.0.1/32            trust'; Set-Content -Path $hbaPath -Value $content; Write-Host 'Modified pg_hba.conf to trust' }"

REM Reload PostgreSQL configuration
"C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D "C:\Program Files\PostgreSQL\17\data" reload

REM Create database and tables
"C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE DATABASE IF NOT EXISTS crisis_mapping;"
"C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -d crisis_mapping -f "C:\Users\Mzuku\OneDrive\Documents\Crisis mapping\backend\src\database\schema.sql"

REM Set password for postgres user
"C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "ALTER USER postgres WITH PASSWORD 'wayne99';"

REM Revert authentication back to scram-sha-256
powershell -Command "& { $hbaPath = 'C:\Program Files\PostgreSQL\17\data\pg_hba.conf'; $content = Get-Content $hbaPath; $content = $content -replace 'local\s+all\s+all\s+trust', 'local   all             all                                     scram-sha-256'; $content = $content -replace 'host\s+all\s+all\s+127\.0\.0\.1/32\s+trust', 'host    all             all             127.0.0.1/32            scram-sha-256'; Set-Content -Path $hbaPath -Value $content; Write-Host 'Reverted pg_hba.conf' }"

REM Reload configuration again
"C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" -D "C:\Program Files\PostgreSQL\17\data" reload

echo.
echo Database setup complete!
echo You can now run the application.
pause