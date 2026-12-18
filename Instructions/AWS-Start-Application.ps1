<#
.SYNOPSIS
Creates the complete disposable NLtodtSearch AWS environment.

.EXAMPLE
.\Instructions\AWS-Start-Application.ps1 `
  -AccountId "886436938790" `
  -StateBucket "20261215-agenticnltodtsearch-886436938790" `
  -BudgetEmail "hancockjohnk@johnkhancockai.net"

Prerequisites: AWS CLI authentication, Terraform, Docker Desktop, Node.js/npm,
and PowerShell 7. The script creates the state bucket first and then deploys
the foundation, containers, database, frontend, and initial administrator.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$')][string]$StateBucket,
    [Parameter(Mandatory)][ValidatePattern('^\d{12}$')][string]$AccountId,
    [Parameter(Mandatory)][ValidatePattern('^[^\s@]+@[^\s@]+\.[^\s@]+$')][string]$BudgetEmail,
    [string]$BedrockPrimaryModel = 'us.anthropic.claude-opus-5-5',
    [string]$BedrockReviewModel = 'us.openai.gpt-6-luna'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path "$PSScriptRoot\..").Path
$bootstrap = Join-Path $repoRoot 'infrastructure\scripts\aws-bootstrap.ps1'
$deploy = Join-Path $repoRoot 'infrastructure\scripts\aws-up.ps1'

Write-Host 'NLtodtSearch full AWS startup'
Write-Host "Account:      $AccountId"
Write-Host 'Region:       us-east-1'
Write-Host "State bucket: $StateBucket"
Write-Host "Budget email: $BudgetEmail"
Write-Host ''
Write-Host 'Docker Desktop must be running. You will be prompted securely for the initial appadmin temporary password.'

& $bootstrap -AccountId $AccountId -StateBucket $StateBucket -Region 'us-east-1'
if (-not $?) { throw 'State-bucket bootstrap failed.' }

& $deploy `
    -AccountId $AccountId `
    -StateBucket $StateBucket `
    -BudgetEmail $BudgetEmail `
    -BedrockPrimaryModel $BedrockPrimaryModel `
    -BedrockReviewModel $BedrockReviewModel
if (-not $?) { throw 'Application deployment failed. Preserve the state bucket and resolve the reported error before retrying.' }

Write-Host ''
Write-Host 'Startup completed. Open https://hancock-ai-engineering.com and sign in as appadmin.'

