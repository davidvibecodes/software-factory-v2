<#
.SYNOPSIS
Sets up ways to start the software factory monitor from Windows.

.DESCRIPTION
Copies factory-monitor.ps1 to %LOCALAPPDATA%\software-factory and adds two Start menu shortcuts under
"Software factory": one opens the monitor in a window, the other starts it in the background. Pin either one to
the taskbar. The mode decides how the monitor starts on its own:

  SignIn    starts the monitor in the background when you sign in to Windows (Task Scheduler).
  Shortcut  starts it only when you use a shortcut.
  Manual    starts it only when you run the script by hand. The shortcuts are still added.

.PARAMETER Mode
SignIn, Shortcut or Manual.

.PARAMETER Target
The target's clone inside WSL, for example ~/targets/my-project.

.PARAMETER Distro
The WSL distribution to use. Leave empty for the default distribution.
#>
param(
  [Parameter(Mandatory = $true)] [ValidateSet("SignIn", "Shortcut", "Manual")] [string] $Mode,
  [Parameter(Mandatory = $true)] [string] $Target,
  [string] $Distro = ""
)

$ErrorActionPreference = "Stop"

if ($Target -notmatch '^[~/A-Za-z0-9._-]+$') {
  throw "Target must be a WSL path with plain characters only, for example ~/targets/my-project"
}

$launcherDir = Join-Path $env:LOCALAPPDATA "software-factory"
New-Item -ItemType Directory -Force -Path $launcherDir | Out-Null
$script = Join-Path $launcherDir "factory-monitor.ps1"
Copy-Item -Force -Path (Join-Path $PSScriptRoot "factory-monitor.ps1") -Destination $script

$distroArg = if ($Distro) { "-Distro $Distro" } else { "" }
$windowArgs = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -Target $Target $distroArg"
$backgroundArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -Target $Target -Background $distroArg"

$startMenu = Join-Path ([Environment]::GetFolderPath("Programs")) "Software factory"
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
$shell = New-Object -ComObject WScript.Shell
function New-Shortcut([string] $Name, [string] $Arguments) {
  $link = $shell.CreateShortcut((Join-Path $startMenu "$Name.lnk"))
  $link.TargetPath = "powershell.exe"
  $link.Arguments = $Arguments
  $link.WorkingDirectory = $launcherDir
  $link.Save()
}
New-Shortcut "Software factory monitor" $windowArgs
New-Shortcut "Software factory monitor (background)" $backgroundArgs

if ($Mode -eq "SignIn") {
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $backgroundArgs
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName "Software factory monitor" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Host "The monitor will start in the background at each sign-in."
}

Write-Host ""
Write-Host "Shortcuts are in: $startMenu"
Write-Host "Pin one to the taskbar: right-click it and choose 'Pin to taskbar'."
if ($Mode -eq "Manual") {
  Write-Host ""
  Write-Host "Start it by hand, in a window:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File `"$script`" -Target $Target $distroArg"
  Write-Host "Or in the background:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File `"$script`" -Target $Target -Background $distroArg"
}
Write-Host ""
Write-Host "Stop the monitor from WSL with: factory stop $Target"
