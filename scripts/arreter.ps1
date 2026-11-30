# Arrête les serveurs EnergyOS (ports 8000 et 5173), uniquement s'il s'agit bien de Python ou de Node.

$stopped = 0
foreach ($port in 8000, 5173) {
    $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($id in ($connections.OwningProcess | Select-Object -Unique)) {
        $process = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($process -and $process.ProcessName -in @('python', 'pythonw', 'node')) {
            taskkill.exe /PID $id /T /F | Out-Null
            Write-Host "  Port $port : arrêté ($($process.ProcessName))" -ForegroundColor Green
            $stopped++
        } elseif ($process) {
            Write-Host "  Port $port : utilisé par $($process.ProcessName), non arrêté (pas un serveur EnergyOS)." -ForegroundColor Yellow
        }
    }
}
if ($stopped -eq 0) { Write-Host '  Aucun serveur EnergyOS en cours.' }
Start-Sleep -Seconds 3
