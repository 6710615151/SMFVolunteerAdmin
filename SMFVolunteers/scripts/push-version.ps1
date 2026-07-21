# push-version.ps1
# Pushes the current CACHE_VERSION from sw.js to the Firebase Data Center
# Realtime Database at /appMeta/volunteerLatestVersion so the client-side version-check
# can detect when a new deploy is available.
#
# Uses Firebase Auth REST API (anonymous sign-in) to obtain an ID token,
# then writes to the Realtime Database REST API. No service account needed.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/push-version.ps1
# Called manually after `npm run deploy`, or add to your deploy workflow.

$publicDir  = Join-Path $PSScriptRoot "..\public"
$swPath     = Join-Path $publicDir "sw.js"
$swContent  = Get-Content $swPath -Raw

# Extract CACHE_VERSION from sw.js
if ($swContent -match 'const CACHE_VERSION = "([^"]+)"') {
  $version = $Matches[1]
} else {
  Write-Host "[error] Could not read CACHE_VERSION from sw.js"
  exit 1
}

Write-Host "[info] Pushing version v$version to Firebase..."

# Firebase Data Center project config
$apiKey      = "YOUR_FIREBASE_API_KEY"
$projectId   = "YOUR_PROJECT_ID"
$databaseURL = "https://YOUR_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app"

# Step 1: Anonymous sign-in to get an ID token
$authBody = @{ returnSecureToken = $true } | ConvertTo-Json
try {
  $authResp = Invoke-RestMethod -Uri "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=$apiKey" -Method Post -Body $authBody -ContentType "application/json"
  $idToken = $authResp.idToken
} catch {
  Write-Host "[error] Anonymous auth failed: $_"
  exit 1
}

# Step 2: Write version to /appMeta/latestVersion
$writeBody = ConvertTo-Json "v$version"
try {
  $null = Invoke-RestMethod -Uri "$databaseURL/appMeta/volunteerLatestVersion.json?auth=$idToken" -Method Put -Body $writeBody -ContentType "application/json"
  Write-Host "[done] Firebase /appMeta/volunteerLatestVersion = v$version"
} catch {
  Write-Host "[error] Database write failed: $_"
  exit 1
}
