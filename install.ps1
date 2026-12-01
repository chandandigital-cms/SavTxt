# Installs or updates SavTxt from the latest GitHub release.
#
#   irm https://raw.githubusercontent.com/chandandigital-cms/SavTxt/main/install.ps1 | iex
#
# Downloads the installer over HTTPS, checks its SHA-256 against the checksum
# GitHub publishes for the release, then installs it for the current user.
# Existing notes are never touched.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repo = 'chandandigital-cms/SavTxt'
Write-Host "Looking up the latest SavTxt release..."
$release = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'SavTxt-installer' }
$asset = $release.assets | Where-Object { $_.name -match '^SavTxt[ .]Setup[ .][\d.]+\.exe$' } | Select-Object -First 1
if (-not $asset) { throw "No Windows installer found in release $($release.tag_name)." }

$file = Join-Path $env:TEMP $asset.name
Write-Host "Downloading $($asset.name) ($([math]::Round($asset.size / 1MB)) MB)..."
$ProgressPreference = 'SilentlyContinue'  # the progress bar makes downloads in Windows PowerShell very slow
Invoke-WebRequest $asset.browser_download_url -OutFile $file -UseBasicParsing

# refuse to run anything that does not match GitHub's published checksum
$expected = "$($asset.digest)" -replace '^sha256:', ''
$actual = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
if (-not $expected) { Remove-Item $file; throw "GitHub did not publish a checksum for $($asset.name). Not installing." }
if ($actual -ne $expected) { Remove-Item $file; throw "Checksum mismatch, the download may be damaged. Not installing." }
Write-Host "Checksum verified."

# close a running SavTxt the normal way, so it saves the open note before the files are replaced
$running = Get-Process SavTxt -ErrorAction SilentlyContinue
if ($running) {
  Write-Host "Closing SavTxt so it can be updated..."
  $running | ForEach-Object { [void]$_.CloseMainWindow() }
  $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
  if (Get-Process SavTxt -ErrorAction SilentlyContinue) { Remove-Item $file; throw "Please close SavTxt and run the command again." }
}

Write-Host "Installing SavTxt $($release.tag_name)..."
Start-Process $file -ArgumentList '/S' -Wait
Remove-Item $file

$app = Join-Path $env:LOCALAPPDATA 'Programs\SavTxt\SavTxt.exe'
if (Test-Path $app) {
  Write-Host "SavTxt $($release.tag_name) is installed. Opening it now."
  Start-Process $app
} else {
  Write-Host "Installer finished. Open SavTxt from the Start menu."
}
