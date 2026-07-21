# bump-sw-version.ps1
# Generates a new version string from the current timestamp and writes
# it into public/sw.js, all HTML files, login.html, and profile.js
# so that:
#   - The service worker clears old caches on every deploy
#   - Users can see the current version on the login and profile screens
#   - version-check.js can compare local vs Firebase remote version
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/bump-sw-version.ps1
# Called automatically by `npm run deploy`.

$publicDir = Join-Path $PSScriptRoot "..\public"

# Build a version from the current date+time: YYYYMMDD-HHMMSS
$version = Get-Date -Format "yyyyMMdd-HHmmss"

# 1. Update sw.js — CACHE_VERSION
$swPath = Join-Path $publicDir "sw.js"
$swContent = Get-Content $swPath -Raw
$swContent = $swContent -replace 'const CACHE_VERSION = "[^"]*"', "const CACHE_VERSION = `"$version`""
Set-Content -Path $swPath -Value $swContent -NoNewline
Write-Host "[bump] sw.js            -> $version"

# 2. Update staticLoader.js — CACHE_VERSION
$staticLoaderPath = Join-Path $publicDir "i18n\staticLoader.js"
$staticLoaderContent = Get-Content $staticLoaderPath -Raw
$staticLoaderContent = $staticLoaderContent -replace 'const CACHE_VERSION = "[^"]*"', "const CACHE_VERSION = `"$version`""
Set-Content -Path $staticLoaderPath -Value $staticLoaderContent -NoNewline
Write-Host "[bump] staticLoader.js  -> $version"

# 3. Update login.html — version label inside #appVersion
$loginPath = Join-Path $publicDir "login.html"
$loginContent = Get-Content $loginPath -Raw
$loginContent = $loginContent -replace '(id="appVersion"[^>]*>)v[^<]*<', "`$1v$version<"
Set-Content -Path $loginPath -Value $loginContent -NoNewline
Write-Host "[bump] login.html       -> v$version"

# 4. Update version-check.js — JS_VERSION constant
$versionCheckPath = Join-Path $publicDir "js\version-check.js"
$versionCheckContent = Get-Content $versionCheckPath -Raw
$versionCheckContent = $versionCheckContent -replace 'const JS_VERSION = "[^"]*"', "const JS_VERSION = `"$version`""
Set-Content -Path $versionCheckPath -Value $versionCheckContent -NoNewline
Write-Host "[bump] version-check.js -> $version"

# 5. Update profile.js — version label inside #appVersion
$profilePath = Join-Path $publicDir "pages\profile.js"
$profileContent = Get-Content $profilePath -Raw
$profileContent = $profileContent -replace '(id="appVersion"[^>]*>)v[^<]*<', "`$1v$version<"
Set-Content -Path $profilePath -Value $profileContent -NoNewline
Write-Host "[bump] profile.js       -> v$version"

# 5. Update <meta name="app-version"> in ALL HTML files
$htmlFiles = Get-ChildItem -Path $publicDir -Filter "*.html" -Recurse
foreach ($file in $htmlFiles) {
  $content = Get-Content $file.FullName -Raw
  if ($content -match 'name="app-version"') {
    $content = $content -replace '(name="app-version"\s+content=")[^"]*"', "`$1v$version`""
    Set-Content -Path $file.FullName -Value $content -NoNewline
    Write-Host "[bump] $($file.Name)    -> v$version"
  }
}

Write-Host ""
Write-Host "[done] All local files updated to v$version"
Write-Host "[todo] Push version to Firebase: firebase database:set /appMeta/volunteerLatestVersion '\"v$version\"' --project admin-smf-volunteers"
