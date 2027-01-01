# Work 47ca2c5d: after.ps1 with a setup that is killed in the middle and opened again.
$env:EASY_INTERRUPT = '1'
& (Join-Path $PSScriptRoot 'after.ps1')
exit $LASTEXITCODE
