# person.ps1 : what a person types into PowerShell. Each command is run as typed.
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$repo = Join-Path $PSScriptRoot 'repo'
Set-Location $repo
$found = Get-Command git -ErrorAction SilentlyContinue
Write-Output ("git in this terminal: " + $(if ($found) { $found.Source } else { 'none' }))
function Typed([string]$line) { Write-Output "PS> $line"; $global:LASTEXITCODE = $null; Invoke-Expression "$line 2>&1" | ForEach-Object { "$_".Replace($PSScriptRoot, '<T>') }; Write-Output "EXIT $LASTEXITCODE"; Write-Output '' }
Typed 'zigmini --version'
Typed 'zigmini scan . --scope tracked'
Typed 'zigmini scan . --scope git'
Typed 'zigmini merge-check --tested HEAD --target dev'
Typed 'zigmini heavy check -- cmd /c echo hi'
Typed 'zigmini heavy test -- where.exe git'
Typed 'zigmini heavy mutation -- cmd /c echo hi'
Typed 'zigmini status'
