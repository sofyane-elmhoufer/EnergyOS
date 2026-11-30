# Démarre EnergyOS en un clic : backend (FastAPI, port 8000) + frontend (Vite, port 5173), puis ouvre le navigateur.
# Les serveurs tournent en arrière-plan : la fenêtre peut être fermée. Pour les arrêter : Arreter_EnergyOS.bat.
# Si le site tourne déjà, le script ouvre simplement le navigateur.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$url = 'http://localhost:5173/'
$logs = Join-Path $root 'logs'

function Test-Port([int]$Port) {
    return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Url([string]$Url, [int]$Seconds) {
    for ($i = 0; $i -lt ($Seconds * 2); $i++) {
        try {
            if ((Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3).StatusCode -eq 200) { return $true }
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

try {
    Write-Host ''
    Write-Host '  EnergyOS - démarrage' -ForegroundColor Cyan
    Write-Host '  ---------------------'

    $python = Join-Path $root 'backend\.venv\Scripts\python.exe'
    $vite = Join-Path $root 'frontend\node_modules\vite\bin\vite.js'
    if (-not (Test-Path -LiteralPath $python)) { throw "Python du projet introuvable ($python). Installez le backend selon le README." }
    if (-not (Test-Path -LiteralPath $vite)) { throw 'Dépendances du frontend absentes : lancez « npm.cmd ci » dans le dossier frontend.' }
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    New-Item -ItemType Directory -Path $logs -Force | Out-Null

    if (Test-Port 8000) {
        Write-Host '  Backend  : déjà démarré (port 8000)' -ForegroundColor Green
    } else {
        Write-Host '  Backend  : démarrage...'
        Start-Process -FilePath $python -ArgumentList '-m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000' `
            -WorkingDirectory $root -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $logs 'backend.out.log') -RedirectStandardError (Join-Path $logs 'backend.err.log')
    }

    if (Test-Port 5173) {
        Write-Host '  Frontend : déjà démarré (port 5173)' -ForegroundColor Green
    } else {
        Write-Host '  Frontend : démarrage...'
        Start-Process -FilePath $node -ArgumentList "`"$vite`" --host 127.0.0.1 --port 5173 --strictPort" `
            -WorkingDirectory (Join-Path $root 'frontend') -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $logs 'frontend.out.log') -RedirectStandardError (Join-Path $logs 'frontend.err.log')
    }

    if (-not (Wait-Url 'http://127.0.0.1:8000/' 60)) { throw "Le backend ne répond pas. Consultez $logs\backend.err.log" }
    Write-Host '  Backend  : prêt' -ForegroundColor Green
    if (-not (Wait-Url $url 60)) { throw "Le frontend ne répond pas. Consultez $logs\frontend.err.log" }
    Write-Host '  Frontend : prêt' -ForegroundColor Green

    Start-Process $url
    Write-Host ''
    Write-Host "  Site ouvert : $url" -ForegroundColor Cyan
    Write-Host '  Les serveurs restent actifs en arrière-plan. Pour les arrêter : Arreter_EnergyOS.bat'
    Start-Sleep -Seconds 4
} catch {
    Write-Host ''
    Write-Host "  ERREUR : $($_.Exception.Message)" -ForegroundColor Red
    Write-Host ''
    Read-Host '  Appuyez sur Entrée pour fermer'
    exit 1
}
