$ErrorActionPreference = "Stop"
$appRoot = Split-Path -Parent $PSScriptRoot

Push-Location $appRoot
try {
    docker compose --env-file .env.local down
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose shutdown failed with exit code $LASTEXITCODE." }
} finally {
    Pop-Location
}
