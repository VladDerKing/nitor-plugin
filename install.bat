@echo off
REM Double-click wrapper for install.ps1. Bypasses the execution policy for this run only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
