@echo off
setlocal
cd /d "%~dp0" || exit /b 1
docker compose version >nul 2>nul || goto :missing
docker info >nul 2>nul || goto :missing
echo Open http://127.0.0.1:8000/ after startup. Stop with Ctrl+C.
docker compose up --build
if errorlevel 1 goto :error
exit /b 0

:missing
echo Install or start Docker Desktop with Linux containers and Docker Compose.
:error
echo Startup failed. See the messages above.
pause
exit /b 1
