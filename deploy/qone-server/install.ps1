param(
  [string]$HostAddr = "0.0.0.0",
  [int]$Port = 8742,
  [string]$DataDir = (Join-Path $env:LOCALAPPDATA "Q-One-Server\data"),
  [ValidateSet("stable", "dev")]
  [string]$Channel = $(if ($env:QONE_SERVER_CHANNEL) { $env:QONE_SERVER_CHANNEL } else { "stable" }),
  [string]$Branch = "",
  [switch]$NoTask
)

$ErrorActionPreference = "Stop"
$Repo = "ashton2914/Q-One"
$TargetBranch = if ($Branch) { $Branch } elseif ($Channel -eq "dev") { "dev" } else { "main" }
$BinDir = Join-Path $env:LOCALAPPDATA "Q-One-Server\bin"
$BinPath = Join-Path $BinDir "q-one-server.exe"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

foreach ($cmd in @("git", "cargo", "npm")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "Missing required tool for source build: $cmd"
  }
}

$TmpSrc = Join-Path $env:TEMP ("qone-server-src-" + [guid]::NewGuid().ToString("N"))
try {
  Write-Host "Cloning $Repo (branch: $TargetBranch) and building q-one-server..."
  git clone --depth 1 --branch $TargetBranch "https://github.com/$Repo.git" $TmpSrc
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
Write-Host "Q-One Server installed: $BinPath (branch: $TargetBranch)"
Write-Host "Data directory:         $DataDir"
Write-Host "Web UI:                 http://${DisplayHost}:${Port}/web/"
