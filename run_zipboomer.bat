@echo off
setlocal
cd /d "%~dp0"

set "PORT=8000"
if not "%~1"=="" set "PORT=%~1"

set "PYTHON_EXE="
if exist "%~dp0.venv\Scripts\python.exe" (
    set "PYTHON_EXE=%~dp0.venv\Scripts\python.exe"
) else (
    where python >nul 2>&1 && set "PYTHON_EXE=python"
)

if "%PYTHON_EXE%"=="" (
    where py >nul 2>&1 && set "PYTHON_EXE=py"
)

if "%PYTHON_EXE%"=="" (
    echo Error: Python was not found. Install Python or activate .venv and try again.
    pause
    exit /b 1
)

echo Starting ZipBoomer at http://127.0.0.1:%PORT%
echo Press Ctrl+C to stop the server.
echo.

start "" /b cmd /c "ping -n 2 127.0.0.1 >nul & start http://127.0.0.1:%PORT%"
"%PYTHON_EXE%" -m http.server %PORT% --bind 127.0.0.1
