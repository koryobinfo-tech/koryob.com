@echo off
setlocal
title BURGER Server + Admin
cd /d "%~dp0"
echo ==================================================
echo             BURGER  -  Local Server
echo ==================================================
echo.
where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js not found. Install Node.js LTS.
  pause
  exit /b 1
)
where npm >nul 2>&1
if errorlevel 1 (
  echo ERROR: npm not found.
  pause
  exit /b 1
)
if not exist "node_modules\express\package.json" (
  echo First start: installing server dependencies...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo npm install failed; check internet and disk space.
    pause
    exit /b 1
  )
)
echo.
echo Open WEB ADMIN on this computer:
echo   http://localhost:5001/admin.html
echo.
echo Local IPv4 addresses to use in Android app settings:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)' } | Select-Object -ExpandProperty IPAddress"
echo.
echo Enter in BURGER Android: http://YOUR-PC-IP:5001
echo Phone + PC must be on the same Wi-Fi.
echo If Windows Firewall asks, allow Node.js only on Private networks.
echo.
echo Starting backend. Keep this window OPEN while testing.
echo.
call npm start
echo.
echo Server exited. Review errors above.
pause
