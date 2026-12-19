# Build the web app against a deployed Pasli stack and publish it to Amplify Hosting.
# Usage:  ./scripts/deploy.ps1 -Profile <aws profile> [-Region ap-south-1] [-Stack pasli] [-AppId <amplify app id>]
param(
  [Parameter(Mandatory = $true)][string]$Profile,
  [string]$Region = "ap-south-1",
  [string]$Stack = "pasli",
  [string]$AppId = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

sam deploy -t "$root/backend/template.yaml" --stack-name $Stack --region $Region --profile $Profile `
  --resolve-s3 --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM --no-confirm-changeset --no-fail-on-empty-changeset

$out = aws cloudformation describe-stacks --stack-name $Stack --region $Region --profile $Profile `
  --query "Stacks[0].Outputs" --output json | ConvertFrom-Json
$api = ($out | Where-Object OutputKey -eq "ApiUrl").OutputValue
$client = ($out | Where-Object OutputKey -eq "CognitoClientId").OutputValue
"VITE_API_URL=$api`nVITE_COGNITO_CLIENT_ID=$client`nVITE_COGNITO_REGION=$Region" | Set-Content -Encoding ascii "$root/web/.env"

Push-Location "$root/web"
npm install
npm run build
if (Test-Path dist.zip) { Remove-Item dist.zip }
Compress-Archive -Path dist/* -DestinationPath dist.zip
Pop-Location

if (-not $AppId) {
  $AppId = aws amplify create-app --name pasli --region $Region --profile $Profile --query app.appId --output text
  aws amplify create-branch --app-id $AppId --branch-name main --region $Region --profile $Profile | Out-Null
}
$dep = aws amplify create-deployment --app-id $AppId --branch-name main --region $Region --profile $Profile --output json | ConvertFrom-Json
Invoke-WebRequest -Uri $dep.zipUploadUrl -Method Put -InFile "$root/web/dist.zip" -ContentType "application/zip" | Out-Null
aws amplify start-deployment --app-id $AppId --branch-name main --job-id $dep.jobId --region $Region --profile $Profile | Out-Null
Write-Host "Published: https://main.$AppId.amplifyapp.com  (app id $AppId)"
