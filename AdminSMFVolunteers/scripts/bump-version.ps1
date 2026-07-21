# bump-version.ps1
# Generates a new version string from the current timestamp and writes
# it into service-worker.js, all HTML files.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/bump-version.ps1

$publicDir = Join-Path $PSScriptRoot "..\public"

# Build a version from the current date+time: YYYYMMDD-HHMMSS
$version = Get-Date -Format "yyyyMMdd-HHmmss"

# 1. Update service-worker.js — CACHE_VERSION + CACHE_NAME
$swPath = Join-Path $publicDir "service-worker.js"
$swContent = Get-Content $swPath -Raw
$swContent = $swContent -replace 'const CACHE_VERSION = "[^"]*"', "const CACHE_VERSION = `"$version`""
Set-Content -Path $swPath -Value $swContent -NoNewline
Write-Host "[bump] service-worker.js -> v$version"

# 2. Update <meta name="app-version"> and visible #appVersion in ALL HTML files
$htmlFiles = Get-ChildItem -Path $publicDir -Filter "*.html" -Recurse
foreach ($file in $htmlFiles) {
  $content = Get-Content $file.FullName -Raw
  $updated = $false
  if ($content -match 'name="app-version"') {
    $content = $content -replace '(name="app-version"\s+content=")[^"]*"', "`$1v$version`""
    $updated = $true
  }
  if ($content -match 'id="appVersion"') {
    $content = $content -replace '(id="appVersion"[^>]*>)v[^<]*<', "`$1v$version<"
    $updated = $true
  }
  if ($updated) {
    Set-Content -Path $file.FullName -Value $content -NoNewline
    Write-Host "[bump] $($file.Name) -> v$version"
  }
}

Write-Host ""
Write-Host "[done] All local files updated to v$version"
Write-Host "[todo] Push version to Firebase: firebase database:set /appMeta/adminLatestVersion '\"v$version\"' --project admin-smf-volunteers"
