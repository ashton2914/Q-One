param(
  [string]$HostAddr = "0.0.0.0",
  [int]$Port = 8742,
  [string]$DataDir = (Join-Path $env:LOCALAPPDATA "Q-One-Server\data"),
  [string]$Version = "latest",
  [switch]$FromSource,
  [switch]$NoTask
)

$ErrorActionPreference = "Stop"
$Repo = "ashton2914/Q-One"
$BinDir = Join-Path $env:LOCALAPPDATA "Q-One-Server\bin"
$BinPath = Join-Path $BinDir "q-one-server.exe"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$Arch = if ([Environment]::Is64BitOperatingSystem) { "x86_64-pc-windows-msvc" } else { throw "64-bit Windows is required." }
$Asset = "q-one-server-$Arch.zip"

function Install-FromSource {
  foreach ($cmd in @("git", "cargo", "npm")) {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
      throw "Missing required tool for source build: $cmd"
    }
  }
  $TmpSrc = Join-Path $env:TEMP ("qone-server-src-" + [guid]::NewGuid().ToString("N"))
  try {
    git clone --depth 1 "https://github.com/$Repo.git" $TmpSrc
    Push-Location $TmpSrc
    try {
      npm --prefix webui ci
      npm --prefix webui run build
      cargo build --release --bin q-one-server
      Copy-Item (Join-Path $TmpSrc "target\release\q-one-server.exe") $BinPath -Force
    } finally {
      Pop-Location
    }
  } finally {
    Remove-Item -Recurse -Force $TmpSrc -ErrorAction SilentlyContinue
  }
}

if ($FromSource) {
  Install-FromSource
} else {
  $Url = if ($Version -eq "latest") {
    "https://github.com/$Repo/releases/latest/download/$Asset"
  } else {
    "https://github.com/$Repo/releases/download/$Version/$Asset"
  }
  $TmpZip = Join-Path $env:TEMP ("qone-server-" + [guid]::NewGuid().ToString("N") + ".zip")
  $TmpExt = Join-Path $env:TEMP ("qone-server-ext-" + [guid]::NewGuid().ToString("N"))
  try {
    Write-Host "Downloading $Url..."
    Invoke-WebRequest -Uri $Url -OutFile $TmpZip -UseBasicParsing
    Expand-Archive -Path $TmpZip -DestinationPath $TmpExt -Force
    Copy-Item (Join-Path $TmpExt "q-one-server.exe") $BinPath -Force
  } catch {
    Write-Warning "Prebuilt release asset not found; falling back to source build..."
    Install-FromSource
  } finally {
    Remove-Item -Force $TmpZip -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $TmpExt -ErrorAction SilentlyContinue
  }
}

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not ($UserPath -split ";" | Where-Object { $_ -eq $BinDir })) {
  [Environment]::SetEnvironmentVariable("Path", ($UserPath.TrimEnd(";") + ";" + $BinDir), "User")
}

& $BinPath init --data-dir $DataDir --host $HostAddr --port $Port | Out-Null

if (-not $NoTask) {
  $TaskName = "Q-One-Server"
  $Action = New-ScheduledTaskAction -Execute $BinPath -Argument "serve --data-dir `"$DataDir`" --host $HostAddr --port $Port"
  $Trigger = New-ScheduledTaskTrigger -AtLogOn
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Description "Q-One Quality Management Server" -Force | Out-Null
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Scheduled task '$TaskName' registered and started."
}

$DisplayHost = if ($HostAddr -eq "0.0.0.0") { "127.0.0.1" } else { $HostAddr }
Write-Host ""
Write-Host "Q-One Server installed: $BinPath"
Write-Host "Data directory:         $DataDir"
Write-Host "Web UI:                 http://${DisplayHost}:${Port}/web/"
