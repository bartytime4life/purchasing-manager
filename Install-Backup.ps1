# Shared Windows setup. Generated from Business-Central-storage-Backup/companion.
param([switch]$StartBackup)
$ErrorActionPreference = 'Stop'
if ($env:CENTRAL_BACKUP_ON_START -eq '0' -or $env:CI -eq 'true') { return }
$app = 'Purchasing Manager'
$hash = '5c61291169055ca2c446c3f8d380cbb9d01998840d64a17279ce9839bf4ffdbe'
$taskName = 'Central Storage Backup'
$parent = Split-Path -Parent $PSScriptRoot
$account = [Security.Principal.WindowsIdentity]::GetCurrent()
$mutex = [Threading.Mutex]::new($false, 'Local\BusinessCentralStorageSetup-' + $account.User.Value)
$held = $false
try {
    try { $held = $mutex.WaitOne(660000) } catch [Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { throw 'Another backup setup is still busy. Retry Install.cmd.' }

    $task = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
    if ($task) {
        $action = $task.Actions[0]
        $target = $action.WorkingDirectory
        $owner = $task.Principal.UserId
        if ($owner -ne $account.User.Value) {
            $owner = ([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value
        }
        if ($owner -ne $account.User.Value -or $task.Actions.Count -ne 1 -or -not $target -or
            [IO.Path]::GetFileName($action.Execute) -ne 'python.exe' -or
            $action.Arguments -ne ('"' + [IO.Path]::Combine($target,'live.py') + '" run')) {
            throw 'Another Windows task has the backup task name. It was left unchanged.'
        }
        if (-not $task.Settings.Enabled) { throw 'Central Storage Backup is disabled. Its settings were left unchanged.' }
    } else {
        $found = @('Central-storage-backup','Business-Central-storage-Backup','Business-Central-storage-Backup-main') |
            ForEach-Object { Join-Path $parent $_ } | Where-Object { Test-Path -LiteralPath $_ }
        if (@($found).Count -gt 1) { throw 'Multiple backup folders found. Run Install.cmd in the preferred backup folder.' }
        $target = if ($found) { $found } else { Join-Path $parent 'Business-Central-storage-Backup' }
    }

    if (-not (Test-Path -LiteralPath $target)) {
        if ((Split-Path -Parent $target) -ne $parent) { throw 'The registered backup folder is unavailable. Restore it or run Central Storage Backup setup.' }
        $bundle = Join-Path $PSScriptRoot 'CentralStorage.zip'
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $actual = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($bundle))).Replace('-','') }
        finally { $sha.Dispose() }
        if ($actual -ne $hash) {
            throw 'The bundled backup app did not pass its checksum. Reinstall from the repository.'
        }
        $stage = Join-Path $parent ('CentralSetup-' + [guid]::NewGuid())
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($bundle, $stage)
        [IO.Directory]::Move($stage, $target)
        Write-Host "Installed Central Storage Backup in $target"
    }
    foreach ($file in 'Schedule.ps1','live.py','Central.pyw','backup.py','Launch.cmd') {
        if (-not (Test-Path -LiteralPath (Join-Path $target $file) -PathType Leaf)) {
            throw "Incomplete backup app at $target. No files were overwritten."
        }
    }
    . (Join-Path $PSScriptRoot 'Ensure-Node.ps1')
    $node = Resolve-CentralNode
    $env:Path = (Split-Path -Parent $node) + ';' + $env:Path
    . (Join-Path $PSScriptRoot 'Ensure-Python.ps1')
    $preferred = if ($task) { $action.Execute } else { '' }
    $python = Resolve-CentralPython -Preferred $preferred
    # Older Central Storage checkouts resolve python.exe from the process PATH.
    $env:Path = (Split-Path -Parent $python) + ';' + $env:Path
    $live = Join-Path $target 'live.py'
    if ($app -eq 'Continuing Education & Training' -and !(Select-String -LiteralPath $live -SimpleMatch 'import TRAINING_DB' -Quiet)) {
        throw "Update Central Storage Backup at $target for Training support, then rerun Install.cmd."
    }
    # Older copies back up only the older Sales folder, whose name ends in -sales.
    if ($app -eq 'Sales' -and !(Select-String -LiteralPath $live -SimpleMatch 'sales_home(' -Quiet) -and
        !(Test-Path -Path (Join-Path $HOME '.*-sales\sales.sqlite'))) {
        throw "Update Central Storage Backup at $target for the current Sales folder, then rerun Install.cmd."
    }
    if ($app -eq 'Maintenance' -and !(Select-String -LiteralPath $live -SimpleMatch 'maintenance_source(' -Quiet)) {
        throw "Update Central Storage Backup at $target for Maintenance support, then rerun Install.cmd."
    }
    if ($app -eq 'Compliance & Safety' -and !(Select-String -LiteralPath $live -SimpleMatch 'import SAFETY, safety_source' -Quiet)) {
        throw "Update Central Storage Backup at $target for Compliance & Safety support, then rerun Install.cmd."
    }
    if (Select-String -LiteralPath $live -SimpleMatch 'def register_project(' -Quiet) {
        & $python $live register $app $PSScriptRoot
        if ($LASTEXITCODE) { throw 'Could not register this project with Central Storage Backup.' }
    } elseif ((Split-Path -Parent $target) -ne $parent) {
        throw 'Update Central Storage Backup to support apps in other folders.'
    }
    if (-not $task -or $action.Execute -ne $python) {
        & "$PSHOME\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File (Join-Path $target 'Schedule.ps1')
        if ($LASTEXITCODE) { throw 'Central Storage setup needs attention. Review the error above and run Install.cmd again.' }
    }
    if ($StartBackup) { Start-ScheduledTask -TaskName $taskName -TaskPath '\' }
    Write-Host "Central Storage Backup ready at $target"
} finally {
    if ($held) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
