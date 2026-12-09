# Windows Installer registration calls this synchronous entry point. Stock NSIS
# self-relocation returns before the worker and loses the worker's exit code.
$ErrorActionPreference = 'Stop'
if (@($args | Where-Object { $_ -cnotin @('/S', '--keep-recovery') }).Count) { exit 2 }
$workerPath = Join-Path ([IO.Path]::GetTempPath()) ('dsh-uninstall-' + [Guid]::NewGuid().ToString('N') + '.exe')
try {
    [IO.File]::Copy((Join-Path $PSScriptRoot 'resources\uninstall.nsis'), $workerPath)
    $workerArgs = @($args) + @('_?=' + $PSScriptRoot)
    $worker = Start-Process -FilePath $workerPath -ArgumentList ($workerArgs -join ' ') -WorkingDirectory ([IO.Path]::GetTempPath()) -PassThru
    $worker.WaitForExit()
    $exitCode = $worker.ExitCode
} finally {
    if ($worker) { try { $worker.Dispose() } catch {} }
    for ($attempt = 0; $attempt -lt 5; $attempt++) {
        try { [IO.File]::Delete($workerPath); break } catch {
            if ($attempt -lt 4) { Start-Sleep -Milliseconds 100 }
        }
    }
}
exit $exitCode
