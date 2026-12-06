param(
    [switch]$Open,
    [switch]$Stop
)

$ErrorActionPreference = 'Stop'
$RootDir = $PSScriptRoot
$LogDir = Join-Path $RootDir 'logs'
$PidFile = Join-Path $LogDir 'pids.json'

if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir | Out-Null
}

function Stop-ProcessTree {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return }
    try {
        $null = Get-Process -Id $ProcessId -ErrorAction Stop
        & taskkill /PID $ProcessId /T /F 2>$null | Out-Null
    } catch {
        # Already exited
    }
}

function Stop-SavedServices {
    if (-not (Test-Path $PidFile)) {
        Write-Host 'No saved DataLens service PIDs found.' -ForegroundColor Yellow
        return
    }
    try {
        $saved = Get-Content $PidFile -Raw | ConvertFrom-Json
        foreach ($entry in $saved) {
            Write-Host "Stopping $($entry.Name) (PID $($entry.Pid))..." -ForegroundColor Cyan
            Stop-ProcessTree -ProcessId ([int]$entry.Pid)
        }
    } catch {
        Write-Warning "Failed reading PID file: $($_.Exception.Message)"
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host 'All DataLens services stopped.' -ForegroundColor Green
}

if ($Stop) {
    Stop-SavedServices
    exit 0
}

function Test-PortInUse {
    param([int]$Port)
    $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    return ($null -ne $conn)
}

function Test-HttpReady {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
    } catch {
        return $false
    }
}

Write-Host ''
Write-Host '============================================' -ForegroundColor Cyan
Write-Host '  DataLens - Local Stack Launcher' -ForegroundColor Cyan
Write-Host '============================================' -ForegroundColor Cyan
Write-Host ''

# 1. Ensure MongoDB service is running (if installed as a Windows service)
$mongoSvc = Get-Service -Name 'MongoDB' -ErrorAction SilentlyContinue
if ($null -ne $mongoSvc) {
    if ($mongoSvc.Status -ne 'Running') {
        Write-Host '[MongoDB] Service is stopped. Attempting to start...' -ForegroundColor Yellow
        try {
            Start-Service -Name 'MongoDB'
            Write-Host '[MongoDB] Started.' -ForegroundColor Green
        } catch {
            Write-Warning "[MongoDB] Could not start service automatically ($($_.Exception.Message)). Ensure MongoDB is running or Atlas MONGO_URI is set."
        }
    } else {
        Write-Host '[MongoDB] Service is running.' -ForegroundColor Green
    }
} else {
    Write-Host '[MongoDB] Local Windows service not found (assuming external/Atlas MONGO_URI).' -ForegroundColor Yellow
}

# 2. Pre-flight file checks
$BackendDir = Join-Path $RootDir 'data_backend'
$FrontendDir = Join-Path $RootDir 'data_frontend'
$PythonDir = Join-Path $RootDir 'python_service'
$PythonExe = Join-Path $PythonDir 'venv\python.exe'

$RequiredPaths = @(
    @{ Path = (Join-Path $BackendDir 'node_modules'); Hint = 'Run "npm install" in data_backend' },
    @{ Path = (Join-Path $FrontendDir 'node_modules'); Hint = 'Run "npm install" in data_frontend' },
    @{ Path = $PythonExe; Hint = 'Create Python 3.12 venv at python_service\venv and install requirements.txt' },
    @{ Path = (Join-Path $BackendDir '.env'); Hint = 'Create data_backend\.env from data_backend\.env.example' },
    @{ Path = (Join-Path $FrontendDir '.env'); Hint = 'Create data_frontend\.env from data_frontend\.env.example' }
)

foreach ($req in $RequiredPaths) {
    if (-not (Test-Path $req.Path)) {
        Write-Host "ERROR: Missing $($req.Path)" -ForegroundColor Red
        Write-Host "       $($req.Hint)" -ForegroundColor Yellow
        exit 1
    }
}

# 3. Check for port conflicts
$PortsToCheck = @(
    @{ Port = 5000; Service = 'Backend' },
    @{ Port = 5173; Service = 'Frontend' },
    @{ Port = 8000; Service = 'Python Service' }
)
foreach ($p in $PortsToCheck) {
    if (Test-PortInUse -Port $p.Port) {
        Write-Host "ERROR: Port $($p.Port) ($($p.Service)) is already in use." -ForegroundColor Red
        Write-Host '       Run ".\start.ps1 -Stop" or close the process using that port first.' -ForegroundColor Yellow
        exit 1
    }
}

$NpmCmd = (Get-Command 'npm.cmd' -ErrorAction SilentlyContinue).Source
if ([string]::IsNullOrWhiteSpace($NpmCmd)) {
    Write-Host 'ERROR: npm.cmd was not found in PATH. Please install Node.js 18+.' -ForegroundColor Red
    exit 1
}

# 4. Launch services
$Services = @(
    @{
        Name = 'Python Service'
        FilePath = $PythonExe
        Arguments = '-m uvicorn main:app --host 127.0.0.1 --port 8000'
        WorkingDirectory = $PythonDir
        LogFile = (Join-Path $LogDir 'python.log')
        HealthUrl = 'http://127.0.0.1:8000/health'
        DisplayUrl = 'http://127.0.0.1:8000'
    },
    @{
        Name = 'Backend API'
        FilePath = $NpmCmd
        Arguments = 'run dev'
        WorkingDirectory = $BackendDir
        LogFile = (Join-Path $LogDir 'backend.log')
        HealthUrl = 'http://127.0.0.1:5000/api/health'
        DisplayUrl = 'http://127.0.0.1:5000'
    },
    @{
        Name = 'Frontend'
        FilePath = $NpmCmd
        Arguments = 'run dev'
        WorkingDirectory = $FrontendDir
        LogFile = (Join-Path $LogDir 'frontend.log')
        HealthUrl = 'http://localhost:5173/'
        DisplayUrl = 'http://localhost:5173'
    }
)

$Started = @()

try {
    foreach ($svc in $Services) {
        # Clear previous log file
        Set-Content -Path $svc.LogFile -Value "=== Starting $($svc.Name) at $(Get-Date -Format o) ===" -Encoding UTF8

        $cmdLine = "`"$($svc.FilePath)`" $($svc.Arguments) >> `"$($svc.LogFile)`" 2>&1"
        $proc = Start-Process -FilePath 'cmd.exe' `
            -ArgumentList '/s', '/c', "`"$cmdLine`"" `
            -WorkingDirectory $svc.WorkingDirectory `
            -WindowStyle Hidden `
            -PassThru

        $svc.Process = $proc
        $svc.Ready = $false
        $Started += $svc
        Write-Host "[Starting] $($svc.Name) (PID $($proc.Id)) -> $($svc.LogFile)" -ForegroundColor Cyan
    }

    # Save PIDs for -Stop support
    $Started | ForEach-Object { @{ Name = $_.Name; Pid = $_.Process.Id } } |
        ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8

    # 5. Wait for all services to become healthy
    Write-Host ''
    Write-Host 'Waiting for services to pass health checks...' -ForegroundColor Yellow
    $deadline = (Get-Date).AddSeconds(60)

    while ((Get-Date) -lt $deadline) {
        $allReady = $true
        foreach ($svc in $Started) {
            if ($svc.Process.HasExited) {
                Write-Host ''
                Write-Host "ERROR: $($svc.Name) exited unexpectedly (exit code $($svc.Process.ExitCode))." -ForegroundColor Red
                Write-Host "--- Last 25 lines of $($svc.LogFile) ---" -ForegroundColor Yellow
                Get-Content $svc.LogFile -Tail 25 -ErrorAction SilentlyContinue
                throw "$($svc.Name) failed to start."
            }
            if (-not $svc.Ready) {
                if (Test-HttpReady -Url $svc.HealthUrl) {
                    $svc.Ready = $true
                    Write-Host "  [READY] $($svc.Name) -> $($svc.DisplayUrl)" -ForegroundColor Green
                } else {
                    $allReady = $false
                }
            }
        }
        if ($allReady) { break }
        Start-Sleep -Milliseconds 750
    }

    $notReady = $Started | Where-Object { -not $_.Ready }
    if ($notReady.Count -gt 0) {
        Write-Host ''
        Write-Warning 'Timed out waiting for some services to respond:'
        foreach ($svc in $notReady) {
            Write-Host "  - $($svc.Name): check $($svc.LogFile)" -ForegroundColor Yellow
        }
    } else {
        Write-Host ''
        Write-Host 'All DataLens services are up and running!' -ForegroundColor Green
        Write-Host '  App URL:        http://localhost:5173' -ForegroundColor White
        Write-Host '  Backend API:    http://127.0.0.1:5000' -ForegroundColor White
        Write-Host '  Python Service: http://127.0.0.1:8000' -ForegroundColor White
        Write-Host "  Logs folder:    $LogDir" -ForegroundColor DarkGray
        if ($Open) {
            Start-Process 'http://localhost:5173'
        }
    }

    Write-Host ''
    Write-Host 'Press [Q] or [Ctrl+C] to stop all services...' -ForegroundColor Cyan

    # 6. Monitor loop until Q / Ctrl+C or a service crashes
    while ($true) {
        foreach ($svc in $Started) {
            if ($svc.Process.HasExited) {
                if (-not (Test-Path $PidFile)) {
                    Write-Host ''
                    Write-Host 'Stop requested externally.' -ForegroundColor Yellow
                    $externalStop = $true
                    break
                }
                Write-Host ''
                Write-Host "ALERT: $($svc.Name) stopped unexpectedly (exit code $($svc.Process.ExitCode))." -ForegroundColor Red
                Write-Host "--- Last 20 lines of $($svc.LogFile) ---" -ForegroundColor Yellow
                Get-Content $svc.LogFile -Tail 20 -ErrorAction SilentlyContinue
                throw "$($svc.Name) crashed."
            }
        }
        if ($externalStop) { break }

        try {
            if ([Console]::KeyAvailable) {
                $key = [Console]::ReadKey($true)
                if ($key.Key -eq [ConsoleKey]::Q) {
                    break
                }
            }
        } catch {
            # Non-interactive stdin (e.g. redirected input); rely on Ctrl+C / process signals
        }

        Start-Sleep -Milliseconds 500
    }
} finally {
    Write-Host ''
    Write-Host 'Shutting down DataLens services...' -ForegroundColor Yellow
    foreach ($svc in $Started) {
        if ($null -ne $svc.Process) {
            Stop-ProcessTree -ProcessId $svc.Process.Id
        }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host 'All services stopped.' -ForegroundColor Green
}
