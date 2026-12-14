<#
.SYNOPSIS
Starts the software factory monitor for one target, inside WSL.

.DESCRIPTION
Runs `factory monitor <target>` in WSL. With -Background it runs hidden, and its output goes to
~/.software-factory/monitor.log inside WSL. Without it, the monitor runs in a visible window.
Stop it with `factory stop <target>` in WSL.

.PARAMETER Target
The target's clone inside WSL, for example ~/targets/my-project. Plain characters only.

.PARAMETER Background
Run hidden, with the output in the log file.

.PARAMETER Distro
The WSL distribution to use. Leave empty for the default distribution.
#>
param(
  [Parameter(Mandatory = $true)] [string] $Target,
  [switch] $Background,
  [string] $Distro = ""
)

$ErrorActionPreference = "Stop"

# The path goes into a bash command unquoted, so only plain path characters are allowed.
if ($Target -notmatch '^[~/A-Za-z0-9._-]+$') {
  throw "Target must be a WSL path with plain characters only, for example ~/targets/my-project"
}

$command = "factory monitor $Target"
if ($Background) {
  $command = "mkdir -p ~/.software-factory && $command >> ~/.software-factory/monitor.log 2>&1"
}

# -i loads ~/.bashrc, which puts nvm's Node and ~/.local/bin on PATH.
$wslArgs = @()
if ($Distro) { $wslArgs += @("-d", $Distro) }
$wslArgs += @("--", "bash", "-ic", $command)

if ($Background) {
  Start-Process -FilePath "wsl.exe" -ArgumentList $wslArgs -WindowStyle Hidden
  Write-Host "The monitor is running in the background. Its log is ~/.software-factory/monitor.log in WSL."
  Write-Host "Stop it with: factory stop $Target (in WSL)"
} else {
  & wsl.exe @wslArgs
}
