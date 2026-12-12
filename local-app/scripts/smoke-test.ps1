$ErrorActionPreference = "Stop"

$base = "http://localhost:3000/api"
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$ownerName = "owner$stamp"
$viewerName = "viewer$stamp"
$password = "Local-Test-$stamp!"

function Invoke-Json {
    param(
        [Parameter(Mandatory)] [string] $Method,
        [Parameter(Mandatory)] [string] $Uri,
        [object] $Body,
        [string] $Token
    )
    $headers = @{}
    if ($Token) { $headers.Authorization = "Bearer $Token" }
    $parameters = @{ Method = $Method; Uri = $Uri; Headers = $headers }
    if ($null -ne $Body) {
        $parameters.ContentType = "application/json"
        $parameters.Body = $Body | ConvertTo-Json -Depth 12
    }
    Invoke-RestMethod @parameters
}

$owner = Invoke-Json POST "$base/auth/register" @{ email = "$ownerName@example.test"; username = $ownerName; password = $password; confirmPassword = $password }
$viewer = Invoke-Json POST "$base/auth/register" @{ email = "$viewerName@example.test"; username = $viewerName; password = $password; confirmPassword = $password }
$session = Invoke-Json POST "$base/sessions" @{ clientNo = "SMOKE"; matterNo = "$stamp"; title = "Local smoke test" } $owner.token
$sessionId = $session.session.id

$run = Invoke-Json POST "$base/sessions/$sessionId/run" @{
    objective = "Find invoices and wire payments involving Acme"
    strategy = "balanced"
} $owner.token
if (-not $run.result.query) { throw "Agent response did not contain a dtSearch query." }

Invoke-Json POST "$base/sessions/$sessionId/shares" @{ username = $viewerName; permission = "viewer" } $owner.token | Out-Null
$shared = Invoke-Json GET "$base/sessions/$sessionId" $null $viewer.token
if ($shared.session.permission -ne "viewer") { throw "Viewer permission was not enforced." }

$publicName = "public$stamp"
Invoke-Json PUT "$base/me/public-username" @{ publicUsername = $publicName } $owner.token | Out-Null
$published = Invoke-Json POST "$base/sessions/$sessionId/publish" @{} $owner.token
$public = Invoke-Json GET "$base/public/sessions/$($published.publicId)" $null
if ($public.publication.snapshot.title -ne "Local smoke test") { throw "Published snapshot was not readable." }

Invoke-Json DELETE "$base/sessions/$sessionId/publish" $null $owner.token | Out-Null
$removed = $false
try {
    Invoke-Json GET "$base/public/sessions/$($published.publicId)" $null | Out-Null
} catch {
    $removed = $_.Exception.Response.StatusCode.value__ -eq 404
}
if (-not $removed) { throw "Unpublishing did not revoke the public link." }

Write-Host "Smoke test passed: auth, sessions, agent, sharing, publication, and revocation."
