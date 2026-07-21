$root = "c:\Users\acer\OneDrive - Thammasat University\Desktop\smf\SMFVolunteers\public"

$replacements = @(
  @{ From = '"index.html"';            To = '"/"' },
  @{ From = "'index.html'";            To = "'/'"},
  @{ From = '"login.html"';            To = '"/login"' },
  @{ From = "'login.html'";            To = "'/login'" },
  @{ From = '"complete-profile.html"'; To = '"/complete-profile"' },
  @{ From = '"reset-password.html"';   To = '"/reset-password"' },
  @{ From = '"verify-email.html"';     To = '"/verify-email"' },
  @{ From = '"not-phone.html"';        To = '"/not-phone"' },
  @{ From = 'base + "not-phone.html"'; To = '"/not-phone"' },
  @{ From = 'base+"not-phone.html"';   To = '"/not-phone"' }
)

Get-ChildItem -Path $root -Recurse -Include "*.js","*.html" | ForEach-Object {
  $file = $_.FullName
  $content = Get-Content $file -Raw -Encoding UTF8
  $changed = $false

  foreach ($r in $replacements) {
    if ($content.Contains($r.From)) {
      $content = $content.Replace($r.From, $r.To)
      $changed = $true
    }
  }

  if ($changed) {
    [System.IO.File]::WriteAllText($file, $content, [System.Text.Encoding]::UTF8)
    Write-Host "Updated: $($_.Name)"
  }
}

Write-Host "Done."
