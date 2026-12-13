@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where npm.cmd >nul 2>nul || goto :node
if exist ".venv\Scripts\python.exe" goto :install
py -3.12 -m venv .venv 2>nul
if errorlevel 1 python -m venv .venv
if errorlevel 1 goto :python
:install
set "PY=.venv\Scripts\python.exe"
"%PY%" -m pip install -r requirements-stand.txt || goto :error
if not exist "node_modules\.bin\tsc.cmd" goto :deps
if not exist "node_modules\.qitg-lock" goto :deps
fc /b package-lock.json node_modules\.qitg-lock >nul 2>nul
if not errorlevel 1 goto :build
:deps
call npm.cmd ci || goto :error
copy /y package-lock.json node_modules\.qitg-lock >nul || goto :error
:build
call npm.cmd run build || goto :error
echo Open http://127.0.0.1:8000/ after startup. Stop with Ctrl+C.
"%PY%" manage.py runserver 127.0.0.1:8000 --noreload
if errorlevel 1 goto :error
exit /b 0

:python
echo Install Python 3.12 with the Python launcher.
goto :error
:node
echo Install Node.js 22 or 24 with npm.
:error
echo Startup failed. See the messages above.
pause
exit /b 1
