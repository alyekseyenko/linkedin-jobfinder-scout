# Regista tarefa no Windows: companion watchdog ao iniciar sessão
# Executar uma vez: PowerShell -ExecutionPolicy Bypass -File scripts\install-companion-task.ps1

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Watchdog = Join-Path $Backend "scripts\companion_watchdog.js"
$Node = (Get-Command node).Source
$TaskName = "NeuralLinkedInCompanion"

$Action = New-ScheduledTaskAction -Execute $Node -Argument "`"$Watchdog`"" -WorkingDirectory $Backend
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force `
    -Description "Mantém o agente LinkedIn (porta 3009) para login 1-clique na Neural App"

Write-Host "Tarefa '$TaskName' instalada. Ao iniciar o Windows, o companion fica sempre disponível." -ForegroundColor Green
