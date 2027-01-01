# GitHub-hosted Windows only: ACL tests must exercise an ordinary-user token.
# No product/sandbox permission logic is changed. A temporary local account is
# limited to the checkout and one disposable test directory on this ephemeral VM.
param(
  [ValidateSet('coverage', 'acl')]
  [string]$Mode = 'coverage'
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_REPOSITORY -ne 'Purify621/z-harness' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Ordinary-user runner wrapper is restricted to this fork on GitHub-hosted VMs.'
}
$root = (Resolve-Path -LiteralPath $env:GITHUB_WORKSPACE).Path
$runnerTemp = (Resolve-Path -LiteralPath $env:RUNNER_TEMP).Path
$name = "dshacl$([Guid]::NewGuid().ToString('N').Substring(0,10))"
$temp = Join-Path $runnerTemp $name
New-Item -ItemType Directory -Path $temp | Out-Null
$secure = ConvertTo-SecureString ([Guid]::NewGuid().ToString('N') + 'aA!8') -AsPlainText -Force
$account = New-LocalUser -Name $name -Password $secure -Description 'Temporary standard DSH coverage runner'
try {
  $sid = $account.SID.Value
  if (-not (Get-LocalGroupMember -SID 'S-1-5-32-545' | Where-Object SID -eq $account.SID)) {
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $account
  }
  if (Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object SID -eq $account.SID) {
    throw 'Temporary identity unexpectedly belongs to Administrators.'
  }
  foreach ($directory in @($root, $temp)) {
    icacls $directory /grant ('*' + $sid + ':(OI)(CI)(M)')
    if ($LASTEXITCODE -ne 0) { throw "Cannot grant temporary checkout access: $directory" }
  }
  # The workflow installs pnpm in a per-job RUNNER_TEMP path. Do not read the
  # runner administrator's user profile. Only grant execute/read on that
  # disposable installation, not write access or permission on its parent.
  $pnpm = (Get-Command pnpm.cmd).Source
  $pnpmTools = (Resolve-Path -LiteralPath (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $pnpm)))).Path
  if (-not $pnpmTools.StartsWith($runnerTemp + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Expected per-job pnpm install beneath RUNNER_TEMP.'
  }
  icacls $pnpmTools /grant ('*' + $sid + ':(OI)(CI)(RX)')
  if ($LASTEXITCODE -ne 0) { throw 'Cannot grant read-only pnpm runtime access.' }
  # Pass only non-secret runner configuration; do not write any account password
  # or action credentials into the launcher or its diagnostic files.
  $spec = @{
    root = $root
    temp = $temp
    mode = $Mode
    node = (Get-Command node.exe).Source
    pwsh = (Get-Command pwsh.exe).Source
    pnpm = $pnpm
    git = (Get-Command git.exe).Source
    path = $env:PATH
    coverageShard = $env:DSH_COVERAGE_SHARD
    coverageWorkers = $env:DSH_COVERAGE_MAX_WORKERS
    coveragePartitions = $env:DSH_COVERAGE_PARTITIONS
    gateConcurrency = $env:DSH_GATE_CONCURRENCY
    coverageTimeout = $env:DSH_COVERAGE_TEST_TIMEOUT_MS
    gateFailFast = $env:DSH_GATE_FAIL_FAST
    legacyTypeScript = $env:DSH_LEGACY_TYPESCRIPT_COMPILER
  }
  $specPath = Join-Path $temp 'request.json'
  $spec | ConvertTo-Json | Set-Content -LiteralPath $specPath
  $launch = Join-Path $temp 'run.ps1'
  @'
param([string]$SpecPath)
$ErrorActionPreference = 'Stop'
$spec = Get-Content -LiteralPath $SpecPath -Raw | ConvertFrom-Json
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
$p = [Security.Principal.WindowsPrincipal]::new($id)
whoami /user
whoami /groups
if ($p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or [Environment]::IsPrivilegedProcess) {
  throw 'Coverage must use an ordinary-user token.'
}
Set-Location -LiteralPath $spec.root
# Start-Process inherits the parent's environment even with -Credential.
# Resolve the new account's actual loaded profile rather than using any of
# runneradmin's cached paths (Electron and pnpm need writable user caches).
$profileEntry = Get-ItemProperty -LiteralPath ("Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\" + $id.User.Value)
$userRoot = [Environment]::ExpandEnvironmentVariables($profileEntry.ProfileImagePath)
if (-not (Test-Path -LiteralPath $userRoot -PathType Container)) { throw 'Ordinary-user profile was not loaded.' }
$env:USERPROFILE = $userRoot
$env:HOME = $userRoot
$env:APPDATA = Join-Path $userRoot 'AppData\Roaming'
$env:LOCALAPPDATA = Join-Path $userRoot 'AppData\Local'
$env:HOMEDRIVE = Split-Path -Qualifier $userRoot
$env:HOMEPATH = $userRoot.Substring($env:HOMEDRIVE.Length)
$env:USERNAME = ($id.Name -split '\\')[-1]
$env:USERDOMAIN = ($id.Name -split '\\')[0]
$env:PNPM_CONFIG_STORE_DIR = Join-Path $spec.temp 'pnpm-store'
$env:PATH = "$(Split-Path $spec.node);$(Split-Path $spec.pwsh);$(Split-Path $spec.pnpm);$($spec.path)"
$env:TEMP = $spec.temp
$env:TMP = $spec.temp
$env:RUNNER_TEMP = $spec.temp
$env:GITHUB_WORKSPACE = $spec.root
$env:GITHUB_ACTIONS = 'true'
$env:CI = 'true'
$env:DSH_CI_RESULTS_DIR = 'ci-results'
$env:DSH_TELEMETRY_DISABLED = '1'
$env:DSH_COVERAGE_SHARD = $spec.coverageShard
$env:DSH_COVERAGE_MAX_WORKERS = $spec.coverageWorkers
$env:DSH_COVERAGE_PARTITIONS = $spec.coveragePartitions
$env:DSH_GATE_CONCURRENCY = $spec.gateConcurrency
$env:DSH_COVERAGE_TEST_TIMEOUT_MS = $spec.coverageTimeout
$env:DSH_GATE_FAIL_FAST = $spec.gateFailFast
$env:DSH_LEGACY_TYPESCRIPT_COMPILER = $spec.legacyTypeScript
$env:GIT_CONFIG_GLOBAL = Join-Path $spec.temp 'gitconfig'
# Trust only the exact checkout owned by the disposable Actions runner.
& $spec.git config --global --add safe.directory ($spec.root -replace '\\', '/')
if ($LASTEXITCODE -ne 0) { throw 'Cannot configure the isolated checkout.' }
if ($spec.mode -eq 'acl') {
  & $spec.pnpm run build:native-system
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  & $spec.node node_modules/vitest/vitest.mjs run --no-file-parallelism --testTimeout 90000 packages/sandbox/sandbox-windows-acl/tests/diagnose-script.spec.ts packages/sandbox/sandbox-windows-acl/tests/runner.spec.ts packages/subprocess/subprocess-local/tests/native-windows.spec.ts
} else {
  & $spec.pnpm run check:ci:coverage-shard
}
exit $LASTEXITCODE
'@ | Set-Content -LiteralPath $launch

  $credential = [pscredential]::new("$env:COMPUTERNAME\$name", $secure)
  $stdout = Join-Path $temp 'out.log'
  $stderr = Join-Path $temp 'err.log'
  $process = Start-Process -FilePath $spec.pwsh -Credential $credential -LoadUserProfile -WindowStyle Hidden -WorkingDirectory $root -ArgumentList "-NoLogo -NoProfile -NonInteractive -File ""$launch"" -SpecPath ""$specPath""" -RedirectStandardOutput $stdout -RedirectStandardError $stderr -Wait -PassThru
  Get-Content -LiteralPath $stdout
  Get-Content -LiteralPath $stderr
  # The existing CI-results action reads the original runner temp location.
  $results = Join-Path $temp 'ci-results'
  if (Test-Path -LiteralPath $results) {
    Copy-Item -LiteralPath $results -Destination $runnerTemp -Recurse -Force
  }
  if ($process.ExitCode -ne 0) { throw "Ordinary-user $Mode failed with exit $($process.ExitCode)." }
} finally {
  Remove-LocalUser -Name $name
}
