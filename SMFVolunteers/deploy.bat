@echo off
cd /d "%~dp0"
echo [1/3] Bumping version...
powershell -ExecutionPolicy Bypass -File scripts/bump-sw-version.ps1
if %errorlevel% neq 0 exit /b %errorlevel%

echo [2/3] Deploying to Firebase...
call firebase deploy --only hosting,database
if %errorlevel% neq 0 exit /b %errorlevel%

echo [3/3] Pushing version to Firebase RTDB...
powershell -ExecutionPolicy Bypass -File scripts/push-version.ps1

echo.
echo Done!
pause
