# Sobe Docker (backend/UI/DB) + watchdog do companion LinkedIn (porta 3009)
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"

Write-Host ""
Write-Host "[1/3] Docker compose (neural stack)..." -ForegroundColor Cyan
Set-Location $Root
docker compose up -d postgres redis neural-backend neural-ui 2>&1 | Out-Host

Write-Host ""
Write-Host "[2/3] Companion watchdog (Chrome 1-clique)..." -ForegroundColor Cyan
$watchdogRunning = $false
try {
    $r = Invoke-RestMethod "http://127.0.0.1:3009/health" -TimeoutSec 2
    if ($r.status -eq "ok") { $watchdogRunning = $true }
} catch { }

if (-not $watchdogRunning) {
    $wd = Join-Path $Backend "scripts\companion_watchdog.js"
    Start-Process -FilePath "node" -ArgumentList $wd -WorkingDirectory $Backend -WindowStyle Minimized
    Start-Sleep -Seconds 3
} else {
    Write-Host "   Companion ja ativo na porta 3009." -ForegroundColor Green
}

Write-Host ""
Write-Host "[3/3] Verificacao rapida..." -ForegroundColor Cyan
try {
    $h = Invoke-RestMethod "http://localhost:5173/api/health" -TimeoutSec 15
    Write-Host "   API: $($h.status) | MCP: $($h.mcpReady)" -ForegroundColor Green
} catch {
    Write-Host "   API ainda a arrancar - espera 30s e abre localhost:5173" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Pronto: http://localhost:5173" -ForegroundColor Green
Write-Host ""
