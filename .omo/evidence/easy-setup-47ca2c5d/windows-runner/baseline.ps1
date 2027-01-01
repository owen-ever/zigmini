# Work 47ca2c5d, on a throwaway GitHub Windows runner only: the install of docs/setup-windows.md as it was before this work, on a PC without
# Git and Bun. It times every step, closes the setup window in the middle of the engine download, and then finishes the setup.
# It answers the consent and the license of a machine that is deleted afterwards, as scripts/fresh-install-check.ts does.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $env:RUNNER_TEMP 'easy-setup'
New-Item -ItemType Directory -Force $out | Out-Null
$log = Join-Path $out 'result.txt'
$rows = New-Object System.Collections.ArrayList
$native = Add-Type -PassThru -Name Window -Namespace EasySetup -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
'@
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

function Say([string]$text) {
	$line = ('{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $text).Replace($env:USERPROFILE, '~')
	Write-Host $line
	Add-Content -Path $log -Value $line -Encoding UTF8
}
function Shot([string]$name) {
	try {
		$area = [System.Windows.Forms.SystemInformation]::VirtualScreen
		$image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
		[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
		$image.Save((Join-Path $out "$name.png"))
		Say "screenshot $name.png $($area.Width)x$($area.Height)"
	} catch { Say "screenshot $name failed: $($_.Exception.Message)" }
}
function Wait-Until([string]$what, [scriptblock]$test, [int]$seconds) {
	$watch = [Diagnostics.Stopwatch]::StartNew()
	while ($watch.Elapsed.TotalSeconds -lt $seconds) {
		$value = & $test
		if ($value) { return $value }
		Start-Sleep -Milliseconds 100
	}
	throw "not in $seconds s: $what"
}
function Step([string]$number, [string]$name, [scriptblock]$do) {
	$watch = [Diagnostics.Stopwatch]::StartNew()
	try { $text = (& $do 2>&1 | Out-String).Trim() } catch { $text = "ERROR $($_.Exception.Message)" }
	$seconds = [math]::Round($watch.Elapsed.TotalSeconds, 1)
	$last = ($text -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 2) -join ' | '
	[void]$rows.Add([pscustomobject]@{ step = $number; name = $name; seconds = $seconds })
	Say ("guide step {0} ({1}): {2} s -> {3}" -f $number, $name, $seconds, $last.Substring(0, [math]::Min(300, $last.Length)))
	return $text
}
$bash = { (Test-Path "$env:ProgramFiles\Git\bin\bash.exe") -or (Test-Path "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") }

# The setup command in a console window of its own, as a person types it. The window writes its handle down, because cmd changes its title.
function Open-Setup([string]$name) {
	$file = Join-Path $out "$name.txt"
	Start-Process conhost.exe -ArgumentList 'powershell.exe', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', "`"$here\window.ps1`"", "`"$file`""
	$found = Wait-Until 'the address of the setup page' { if (Test-Path $file) { $m = [regex]::Match([string](Get-Content $file -Raw), 'http://127\.0\.0\.1:(\d+)/start\?token=([0-9a-f]+)'); if ($m.Success) { $m } } } 90
	$script:base = "http://127.0.0.1:$($found.Groups[1].Value)"
	Invoke-WebRequest -UseBasicParsing -Uri $found.Value -Headers @{ 'Sec-Fetch-Site' = 'none' } -SessionVariable session | Out-Null
	$script:session = $session
	$window = [IntPtr][long](Get-Content "$file.window")
	$holder = [int](Get-Content (Get-ChildItem (Join-Path $env:TEMP 'zigmini-setup-*.pid') | Select-Object -First 1).FullName)
	return @{ window = $window; process = $holder }
}
function Api([string]$path, $body, [int]$limit = 30) {
	$request = @{ UseBasicParsing = $true; Uri = "$base/api/setup/$path"; WebSession = $session; TimeoutSec = $limit; Headers = @{ 'Sec-Fetch-Site' = 'same-origin'; 'x-zigmini-setup' = '1' } }
	if ($null -ne $body) {
		$request.Method = 'POST'; $request.ContentType = 'application/json'
		$request.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $body -Compress))
	}
	return (Invoke-WebRequest @request).Content | ConvertFrom-Json
}
$agree = [string][char]0xB3D9 + [char]0xC758

try {
	Say "Windows build $([Environment]::OSVersion.Version.Build), PowerShell $($PSVersionTable.PSVersion), administrator $(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
	$remover = "$env:ProgramFiles\Git\unins000.exe"
	if (Test-Path $remover) { Start-Process $remover -ArgumentList '/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES' -Wait }
	Wait-Until 'Git is gone' { -not (& $bash) } 180 | Out-Null
	Say "clean: git bash $(& $bash), bun $([bool](Get-Command bun -ErrorAction SilentlyContinue)), winget $([bool](Get-Command winget -ErrorAction SilentlyContinue))"

	$all = [Diagnostics.Stopwatch]::StartNew()
	Step '1' 'Windows version' { [Environment]::OSVersion.Version.Build } | Out-Null
	Step '2' 'processor' { $env:PROCESSOR_ARCHITECTURE } | Out-Null
	Step '3' 'free space' { [math]::Floor([IO.DriveInfo]::new('C').AvailableFreeSpace / 1GB) } | Out-Null
	Step '4' 'bun version' { bun --version } | Out-Null
	Step '6' 'install Bun' { powershell -c "irm bun.sh/install.ps1 | iex" } | Out-Null
	Step '7' 'Bun on PATH' { $env:Path = "$env:USERPROFILE\.bun\bin;$env:Path"; bun --version } | Out-Null
	Step '8' 'Git there' $bash | Out-Null
	Step '9' 'winget installs Git' { winget install --id Git.Git -e --source winget --scope user --accept-package-agreements --accept-source-agreements } | Out-Null
	$git = Step '8 again' 'Git there' $bash
	if ($git -ne 'True') {
		Step '10' 'Git by hand, here without its windows' {
			$asset = (Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest').assets | Where-Object { $_.name -match '^Git-[\d.]+-64-bit\.exe$' } | Select-Object -First 1
			$file = Join-Path $env:TEMP $asset.name
			Invoke-WebRequest -UseBasicParsing $asset.browser_download_url -OutFile $file
			Start-Process $file -ArgumentList '/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES' -Wait
			"$($asset.name) $([math]::Round($asset.size / 1MB)) MB"
		} | Out-Null
	}
	Say "Git Bash in Program Files $(Test-Path "$env:ProgramFiles\Git\bin\bash.exe"), for this user $(Test-Path "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe")"
	Step '11' 'bun add -g zigmini' { bun add -g zigmini } | Out-Null
	Step '12' 'zigmini command' { bun "$(Split-Path (bun pm bin -g))\install\global\node_modules\zigmini\src\cli\main.ts" install-command } | Out-Null
	Step '13' 'zigmini version' { & "$env:USERPROFILE\.zigmini\bin\zigmini.cmd" --version } | Out-Null

	# A new window reads PATH again.
	$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
	$first = Open-Setup 'window-1'
	Say "window 1: visible $($native::IsWindowVisible($first.window)), first step $((Api 'state').step)"
	$state = Api 'language' @{ lang = 'en' }
	if ($state.step -eq 'consent') { $state = Api 'consent' @{ answer = $agree } }
	if ($state.step -eq 'license') { $state = Api 'license' @{ accept = $true } }
	Say "window 1: after language, consent and license the step is $($state.step)"
	Api 'install' @{} | Out-Null
	Wait-Until 'the download runs' { $s = Api 'state'; $s.installing -and $s.phase -eq 'download' } 30 | Out-Null
	Shot 'window-1-open'
	$watch = [Diagnostics.Stopwatch]::StartNew()
	[void]$native::PostMessage($first.window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
	$gone = $false
	while (-not $gone -and $watch.Elapsed.TotalSeconds -lt 20) { $gone = -not (Get-Process -Id $first.process -ErrorAction SilentlyContinue); Start-Sleep -Milliseconds 50 }
	Say "window 1 closed during the download: setup still runs $(-not $gone) after $([math]::Round($watch.Elapsed.TotalSeconds, 2)) s"
	try { Api 'state' $null 5 | Out-Null; Say 'page after the close: answers' } catch { Say "page after the close: $($_.Exception.Message)" }
	$engine = Join-Path $env:USERPROFILE '.zigmini\omo'
	Say "left in the engine folder: $((Get-ChildItem $engine -Force -ErrorAction SilentlyContinue | ForEach-Object Name) -join ', ')"

	$second = Open-Setup 'window-2'
	Say "window 2, setup started again: first step $((Api 'state').step)"
	$state = Api 'language' @{ lang = 'en' }
	Say "window 2: after the language the step is $($state.step) (before the close it was install)"
	if ($state.step -eq 'consent') { $state = Api 'consent' @{ answer = $agree } }
	if ($state.step -eq 'license') { $state = Api 'license' @{ accept = $true } }
	$watch = [Diagnostics.Stopwatch]::StartNew()
	Api 'install' @{} | Out-Null
	$phase = ''
	Wait-Until 'the engine is installed' {
		$s = Api 'state'
		if ($s.phase -ne $phase) { $script:phase = $s.phase; Say "engine phase $($s.phase) at $([math]::Round($watch.Elapsed.TotalSeconds, 1)) s" }
		if ($s.error) { throw "engine: $($s.error)" }
		$s.step -eq 'start'
	} 600 | Out-Null
	$answer = Api 'start' @{} 900
	Say "start: ok $($answer.ok), $([math]::Round($watch.Elapsed.TotalSeconds, 1)) s after the install began"
	Say "gateway setup page: HTTP $((Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:8700/setup' -TimeoutSec 20).StatusCode)"
	Shot 'finished'
	Say "from step 1 to the setup page of the gateway: $([math]::Round($all.Elapsed.TotalSeconds)) s, without the time a person needs to read, copy and paste"
	Say "commands typed by a person without an AI that runs them: $($rows.Count + 1)"
} catch {
	Say "STOPPED: $($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)"
	Shot 'stopped'
	exit 1
}
