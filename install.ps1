# NitroSniper installer (Windows PowerShell 5.1+)
#
#   .\install.ps1                        clone Equicord next to this folder, build, inject
#   .\install.ps1 -ClientPath C:\Equicord    use an existing Vencord/Equicord checkout
#   .\install.ps1 -SkipInject            build only, do not patch Discord
#
# If PowerShell refuses to run this file, start it like so:
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1

[CmdletBinding()]
param(
    [string] $ClientPath,
    [ValidateSet("Equicord", "Vencord")]
    [string] $Client = "Equicord",
    [switch] $SkipBuild,
    [switch] $SkipInject
)

$ErrorActionPreference = "Stop"

$PluginName = "NitroSniper"
$PluginFiles = @(
    "index.tsx",
    "settings.tsx",
    "giftActions.ts",
    "giftCode.ts",
    "diagnostics.ts",
    "webhook.ts",
    "native.ts",
    "types.ts",
    "LICENSE"
)
$Repos = @{
    Equicord = "https://github.com/Equicord/Equicord.git"
    Vencord  = "https://github.com/Vendicated/Vencord.git"
}

function Write-Step([string] $Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Warn([string] $Message) {
    Write-Host "!!  $Message" -ForegroundColor Yellow
}

function Assert-Command([string] $Name, [string] $Hint) {
    $found = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $found) {
        throw "$Name not found on PATH. $Hint"
    }
    Write-Host "    $Name -> $($found.Source)"
}

function Invoke-Checked([string] $Exe, [string[]] $CommandArgs, [string] $WorkDir) {
    Push-Location $WorkDir
    try {
        & $Exe @CommandArgs
        if ($LASTEXITCODE -ne 0) {
            throw "$Exe $($CommandArgs -join ' ') failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

function Test-ClientRepo([string] $Path) {
    $manifest = Join-Path $Path "package.json"
    if (-not (Test-Path $manifest)) { return $false }

    $name = (Get-Content $manifest -Raw | ConvertFrom-Json).name
    return ($name -eq "vencord") -or ($name -eq "equicord")
}

# ---------------------------------------------------------------- checks

Write-Step "Checking tools"
Assert-Command "git"  "Install it from https://git-scm.com/downloads"
Assert-Command "node" "Install Node.js 22 or newer from https://nodejs.org"
Assert-Command "pnpm" "Install it with: npm i -g pnpm"

$SourceDir = $PSScriptRoot
foreach ($file in $PluginFiles) {
    if (-not (Test-Path (Join-Path $SourceDir $file))) {
        throw "Missing plugin file '$file' in $SourceDir. Run this script from inside the NitroSniper folder."
    }
}

# ---------------------------------------------------------------- client

if ($ClientPath) {
    $ClientPath = (Resolve-Path $ClientPath).Path
    if (-not (Test-ClientRepo $ClientPath)) {
        throw "$ClientPath does not look like a Vencord or Equicord checkout (no matching package.json)."
    }
    Write-Step "Using existing $Client checkout at $ClientPath"
} else {
    $ClientPath = Join-Path (Split-Path $SourceDir -Parent) $Client

    if (Test-ClientRepo $ClientPath) {
        Write-Step "Reusing $Client checkout at $ClientPath"
    } elseif (Test-Path $ClientPath) {
        throw "$ClientPath already exists but is not a $Client checkout. Move it, or pass -ClientPath."
    } else {
        Write-Step "Cloning $Client into $ClientPath"
        Invoke-Checked "git" @("clone", "--depth", "1", $Repos[$Client], $ClientPath) $SourceDir
    }
}

Write-Step "Installing client dependencies (pnpm install)"
Invoke-Checked "pnpm" @("install", "--frozen-lockfile") $ClientPath

# ---------------------------------------------------------------- copy

$Target = Join-Path (Join-Path $ClientPath "src") "userplugins"
$Target = Join-Path $Target $PluginName

Write-Step "Copying plugin to $Target"
if (Test-Path $Target) {
    Remove-Item $Target -Recurse -Force
}
New-Item -ItemType Directory -Path $Target -Force | Out-Null

foreach ($file in $PluginFiles) {
    Copy-Item (Join-Path $SourceDir $file) (Join-Path $Target $file) -Force
    Write-Host "    $file"
}

# ---------------------------------------------------------------- build

if ($SkipBuild) {
    Write-Warn "Skipping build because -SkipBuild was passed."
} else {
    Write-Step "Building (pnpm build)"
    Invoke-Checked "pnpm" @("build") $ClientPath
}

# ---------------------------------------------------------------- inject

if ($SkipInject -or $SkipBuild) {
    Write-Step "Not patching Discord. Finish by running this yourself:"
    if ($SkipBuild) {
        Write-Host "    cd `"$ClientPath`""
        Write-Host "    pnpm build"
    }
    Write-Host "    cd `"$ClientPath`""
    Write-Host "    pnpm inject"
} else {
    Write-Step "Patching Discord (pnpm inject)"
    Write-Warn "This modifies your Discord install and asks you which one to patch. Close Discord first."
    $answer = Read-Host "Run 'pnpm inject' now? [y/N]"
    if ($answer -match "^(y|yes)$") {
        Invoke-Checked "pnpm" @("inject") $ClientPath
    } else {
        Write-Host "    Skipped. Run 'pnpm inject' in $ClientPath when ready."
    }
}

Write-Step "Next steps"
Write-Host "    1. Restart Discord completely (quit from the tray, not just the window)."
Write-Host "    2. Settings -> Plugins -> search '$PluginName' -> enable."
Write-Host "    3. Settings -> Plugins -> $PluginName cog -> set the filters and webhook."
Write-Host ""
Write-Host "    Rebuild after editing the plugin:" -ForegroundColor DarkGray
Write-Host "    .\install.ps1 -ClientPath `"$ClientPath`" -SkipInject" -ForegroundColor DarkGray
Write-Host ""
