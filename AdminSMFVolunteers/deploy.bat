@echo off
chcp 65001 >nul
title SMF Admin — Deploy / AI Auto-Translate

echo ============================================
echo   SMF Volunteer Admin — Deploy Menu
echo ============================================
echo.
echo  1. Deploy to Firebase Hosting + Database
echo  2. Run local dev server (port 3001)
echo  3. Deploy + Open Translation Dashboard
echo  4. Exit
echo.

set /p choice="Select option (1-4): "

if "%choice%"=="1" goto deploy
if "%choice%"=="2" goto local
if "%choice%"=="3" goto deploy_open
if "%choice%"=="4" goto end

echo Invalid option.
goto end

:deploy
echo.
echo [1/3] Bumping version...
powershell -ExecutionPolicy Bypass -File scripts\bump-version.ps1
if %errorlevel% neq 0 exit /b %errorlevel%

echo [2/3] Deploying to Firebase...
call npx firebase deploy --only hosting,database
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] Deploy failed. Check Firebase CLI is installed.
  echo   Run: npm install -g firebase-tools
  pause
  goto end
)

echo [3/3] Pushing version to Firebase RTDB...
powershell -ExecutionPolicy Bypass -File scripts\push-version.ps1

echo.
echo ✓ Deploy complete!
echo.
echo   https://admin-smf-volunteers.web.app/translationDashboard.html
pause
goto end

:local
echo.
echo Starting local server at http://localhost:3001
echo Open the dashboard and use "AI Translate" button
echo.
node server.js
pause
goto end

:deploy_open
echo.
echo [1/3] Bumping version...
powershell -ExecutionPolicy Bypass -File scripts\bump-version.ps1
if %errorlevel% neq 0 exit /b %errorlevel%

echo [2/3] Deploying to Firebase...
call npx firebase deploy --only hosting,database
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] Deploy failed.
  pause
  goto end
)

echo [3/3] Pushing version to Firebase RTDB...
powershell -ExecutionPolicy Bypass -File scripts\push-version.ps1

echo.
echo ✓ Deploy complete! Opening Translation Dashboard...
start https://admin-smf-volunteers.web.app/translationDashboard.html
pause
goto end

:end
echo.
echo Done.
