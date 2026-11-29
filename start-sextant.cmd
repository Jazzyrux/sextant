@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

echo.
echo ==========================================
echo   SEXTANT - lancement local
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe.
  echo Installe Node.js 24 LTS depuis https://nodejs.org/ puis relance ce fichier.
  pause
  exit /b 1
)

for /f "delims=." %%A in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%A"
if not "%NODE_MAJOR%"=="24" if not "%NODE_MAJOR%"=="26" (
  echo [ERREUR] Node.js 24 ou 26 est requis. Version detectee :
  node -v
  echo Installe Node.js 24 LTS depuis https://nodejs.org/ puis relance ce fichier.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installation des dependances...
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 (
    echo [ERREUR] L'installation des dependances a echoue.
    pause
    exit /b 1
  )
)

set "GEV_OWNER_ACCESS=1"
echo Verification de l'environnement...
call npm.cmd run doctor
if errorlevel 1 echo [ATTENTION] Le diagnostic a signale un probleme, mais le lancement continue.

echo.
echo L'application va s'ouvrir sur http://localhost:4173
echo Garde cette fenetre ouverte pendant le test. Ctrl+C pour arreter.
echo.
call npm.cmd run dev -- --host 127.0.0.1 --port 4173 --open
if errorlevel 1 (
  echo.
  echo [ERREUR] Le serveur s'est arrete. Lis le message ci-dessus.
  pause
)
