# Run this as Administrator in PowerShell
# This will reset the postgres password and create the database

Write-Host "Setting up PostgreSQL database..." -ForegroundColor Green

# Stop PostgreSQL service
Write-Host "Stopping PostgreSQL service..."
Stop-Service postgresql-x64-17 -Force

# Start PostgreSQL in single-user mode to reset password
Write-Host "Starting PostgreSQL in single-user mode..."
& "C:\Program Files\PostgreSQL\17\bin\postgres.exe" --single -D "C:\Program Files\PostgreSQL\17\data" postgres < setup_password.sql

# Wait a moment
Start-Sleep -Seconds 2

# Start PostgreSQL service normally
Write-Host "Starting PostgreSQL service..."
Start-Service postgresql-x64-17

# Wait for service to start
Start-Sleep -Seconds 5

# Set environment variable for password
$env:PGPASSWORD = 'wayne99'

# Create database
Write-Host "Creating crisis_mapping database..."
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE DATABASE IF NOT EXISTS crisis_mapping;"

# Run schema
Write-Host "Running database schema..."
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -d crisis_mapping -f "C:\Users\Mzuku\OneDrive\Documents\Crisis mapping\backend\src\database\schema.sql"

Write-Host "Database setup complete!" -ForegroundColor Green