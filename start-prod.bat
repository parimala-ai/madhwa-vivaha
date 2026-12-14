@echo off
title Madhwa Vivaha — Production Stack (Postgres + Fastify API + Next.js)
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%LOCALAPPDATA%\Programs\pgsql\bin;%PATH%"

echo [1/3] Ensuring PostgreSQL 17 is running on 127.0.0.1:5432...
pg_ctl -D "%LOCALAPPDATA%\Programs\pgsql-data" status >nul 2>&1
if errorlevel 1 (
  pg_ctl -D "%LOCALAPPDATA%\Programs\pgsql-data" -l "%LOCALAPPDATA%\Programs\pgsql-data\postgres.log" -o "-p 5432" start
)

echo [2/3] Starting Fastify API on http://127.0.0.1:4000 ...
start "Madhwa Vivaha API (4000)" /D "%~dp0apps\api" cmd /k "set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH% && node dist\server.js"

echo [3/3] Starting Next.js PWA on http://127.0.0.1:3000 ...
start "Madhwa Vivaha Web (3000)" /D "%~dp0apps\web" cmd /k "set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH% && npx next start -H 0.0.0.0 -p 3000"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:3000/"
echo Done! Local: http://127.0.0.1:3000/
