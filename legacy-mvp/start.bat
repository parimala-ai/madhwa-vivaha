@echo off
title Madhwa Vivaha - MVP Server
echo Starting Madhwa Vivaha MVP at http://127.0.0.1:8787/
start "" "http://127.0.0.1:8787/"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8787
