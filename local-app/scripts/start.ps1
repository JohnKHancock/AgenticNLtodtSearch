$ErrorActionPreference = "Stop"

$appRoot = Split-Path -Parent $PSScriptRoot
$localEnv = Join-Path $appRoot ".env.local"

if (-not (Test-Path -LiteralPath $localEnv)) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    $token = [Convert]::ToHexString($bytes).ToLowerInvariant()
    @(
        "MODEL_MODE=deterministic"
        "INTERNAL_SERVICE_TOKEN=$token"
    ) | Set-Content -LiteralPath $localEnv -Encoding utf8
    Write-Host "Created local-app/.env.local with a random internal service credential."
}

Push-Location $appRoot
try {
    docker compose --env-file .env.local up --build -d
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose build/start failed with exit code $LASTEXITCODE." }
    docker compose --env-file .env.local ps
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose status failed with exit code $LASTEXITCODE." }
    Write-Host "Application: http://localhost:3000"
} finally {
    Pop-Location
}
