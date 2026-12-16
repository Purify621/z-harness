# Local desktop launcher. Version numbering stays in scripts/zharness-desktop.mjs.
#   .\zharness.ps1 dev
#   .\zharness.ps1 pack
#   .\zharness.ps1 pack --print
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$nodeArgs = @((Join-Path $PSScriptRoot 'scripts\zharness-desktop.mjs')) + $args
& node @nodeArgs
exit $LASTEXITCODE
