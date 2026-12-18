<#
.SYNOPSIS
Permanently destroys the complete NLtodtSearch AWS environment and state bucket.

.EXAMPLE
.\Instructions\AWS-Teardown-Application.ps1 `
  -AccountId "886436938790" `
  -StateBucket "20261215-agenticnltodtsearch-886436938790"

This is irreversible. It deletes application infrastructure, Cognito users,
PostgreSQL data, uploads, images, secrets, monitoring resources, and every
version and delete marker in the Terraform state bucket. The existing Route 53
hosted zone is intentionally retained because the application did not create it.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$')][string]$StateBucket,
    [Parameter(Mandatory)][ValidatePattern('^\d{12}$')][string]$AccountId
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repoRoot = (Resolve-Path "$PSScriptRoot\..").Path
$destroy = Join-Path $repoRoot 'infrastructure\scripts\aws-down.ps1'

Write-Host 'NLtodtSearch permanent AWS teardown' -ForegroundColor Yellow
Write-Host "Account:      $AccountId"
Write-Host 'Region:       us-east-1'
Write-Host "State bucket: $StateBucket"
Write-Host ''
Write-Host 'This permanently deletes all application users and data.' -ForegroundColor Yellow
$confirmation = Read-Host "Type DELETE $StateBucket to continue"
if ($confirmation -cne "DELETE $StateBucket") { throw 'Teardown cancelled.' }

# aws-down performs its own independent `pilot` confirmation, destroys runtime
# first, and then destroys the foundation. Never pass -KeepFoundation here.
& $destroy -AccountId $AccountId -StateBucket $StateBucket
if (-not $?) { throw 'Terraform teardown failed. The state bucket was preserved for recovery.' }

# The state bucket is versioned, so current objects, older versions, and delete
# markers must all be removed before AWS will allow deletion of the bucket.
$deleteFile = Join-Path ([IO.Path]::GetTempPath()) "nltodtsearch-state-delete-$([guid]::NewGuid().ToString('N')).json"
try {
    while ($true) {
        $page = aws s3api list-object-versions --region us-east-1 --bucket $StateBucket --max-items 1000 --output json | ConvertFrom-Json
        $objects = [Collections.Generic.List[object]]::new()
        $versions = if ($page.PSObject.Properties.Name -contains 'Versions') { @($page.Versions) } else { @() }
        $markers = if ($page.PSObject.Properties.Name -contains 'DeleteMarkers') { @($page.DeleteMarkers) } else { @() }
        foreach ($version in $versions) {
            if ($null -ne $version) { [void]$objects.Add([ordered]@{ Key = $version.Key; VersionId = $version.VersionId }) }
        }
        foreach ($marker in $markers) {
            if ($null -ne $marker) { [void]$objects.Add([ordered]@{ Key = $marker.Key; VersionId = $marker.VersionId }) }
        }
        if ($objects.Count -eq 0) { break }

        @{ Objects = @($objects); Quiet = $true } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $deleteFile -Encoding utf8NoBOM
        $deleteUri = "file:///$($deleteFile.Replace('\', '/'))"
        aws s3api delete-objects --region us-east-1 --bucket $StateBucket --delete $deleteUri | Out-Null
    }

    $uploads = aws s3api list-multipart-uploads --region us-east-1 --bucket $StateBucket --output json | ConvertFrom-Json
    $multipartUploads = if ($uploads.PSObject.Properties.Name -contains 'Uploads') { @($uploads.Uploads) } else { @() }
    foreach ($upload in $multipartUploads) {
        if ($null -ne $upload) {
            aws s3api abort-multipart-upload --region us-east-1 --bucket $StateBucket --key $upload.Key --upload-id $upload.UploadId
        }
    }

    aws s3api delete-bucket --region us-east-1 --bucket $StateBucket
} finally {
    Remove-Item -LiteralPath $deleteFile -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'Permanent teardown completed. All AWS resources created for NLtodtSearch were removed.'
Write-Host 'The pre-existing Route 53 hosted zone was retained.'
