$ErrorActionPreference = 'Stop'

$projectDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$env:BACKUP_DIR = 'E:\BurgerBackups'
$env:PG_BIN_DIR = 'C:\Program Files\PostgreSQL\18\bin'
$logPath = Join-Path $env:BACKUP_DIR 'backup-task.log'

Start-Transcript -Path $logPath -Append | Out-Null
try {
    Set-Location -LiteralPath $projectDirectory
    & 'C:\Program Files\nodejs\node.exe' (Join-Path $projectDirectory 'backup-postgres.cjs')
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
} finally {
    Stop-Transcript | Out-Null
}
