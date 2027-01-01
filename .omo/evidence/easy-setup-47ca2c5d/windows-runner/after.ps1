# Work 47ca2c5d, on a throwaway GitHub Windows runner only: the new installation on a PC without Git and Bun, from the double click on the
# downloaded file to the gateway's page, and back with the uninstall. With EASY_INTERRUPT=1 the setup is killed in the middle of the
# installation, as by a power cut, and the file is opened once more. It answers the consent and the license of a machine that is deleted
# afterwards. Everything that no person has to do is left to the product: the browser page starts the installation and the gateway itself.
. (Join-Path $PSScriptRoot 'common.ps1')
$interrupt = $env:EASY_INTERRUPT -eq '1'
$agree = [string][char]0xB3D9 + [char]0xC758
$homeFolder = Join-Path $env:USERPROFILE '.zigmini'
$shortcut = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Zigmini.url'
$lock = Join-Path $env:TEMP 'zigmini-setup-*.pid'

function Running-Page {
	$file = Get-ChildItem $lock -ErrorAction SilentlyContinue | Select-Object -First 1
	if ($null -eq $file) { return $null }
	$parts = ([string](Get-Content $file.FullName -Raw)).Trim() -split ' '
	if ($parts.Count -lt 3 -or -not (Get-Process -Id ([int]$parts[0]) -ErrorAction SilentlyContinue)) { return $null }
	return @{ process = [int]$parts[0]; port = $parts[1]; key = $parts[2] }
}
# A second look at the page that runs, as `zigmini setup` gets it. The tab in the browser keeps its session.
function Join-Page($page) {
	$script:base = "http://127.0.0.1:$($page.port)"
	$url = (Invoke-RestMethod -UseBasicParsing -Method Post -Uri "$base/reopen" -Headers @{ 'x-zigmini-setup-key' = $page.key } -TimeoutSec 20).url
	Invoke-WebRequest -UseBasicParsing -Uri $url -Headers @{ 'Sec-Fetch-Site' = 'none' } -SessionVariable session | Out-Null
	$script:session = $session
}
function Api([string]$path, $body) {
	$request = @{ UseBasicParsing = $true; Uri = "$base/api/setup/$path"; WebSession = $session; TimeoutSec = 30; Headers = @{ 'Sec-Fetch-Site' = 'same-origin'; 'x-zigmini-setup' = '1' } }
	if ($null -ne $body) {
		$request.Method = 'POST'; $request.ContentType = 'application/json'
		$request.Body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $body -Compress))
	}
	return (Invoke-WebRequest @request).Content | ConvertFrom-Json
}
function Status([string]$url) { try { [int](Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 5).StatusCode } catch { 0 } }

# The double click of a person on the downloaded file, and the press on Run.
function Open-Installer([string]$name) {
	$before = Windows-Now | ForEach-Object { ($_ -split '\|')[0] }
	& "$env:SystemRoot\explorer.exe" $installer
	$dialog = Wait-Until 'the question of Windows' { Windows-Now | Where-Object { $before -notcontains ($_ -split '\|')[0] -and $_ -match '\|#32770\|' } | Select-Object -First 1 } 30
	Shot "$name-question"
	Say "question of Windows: $(($dialog -split '\|')[2])"
	Check 'the button Run is there and can be pressed' (Press ($dialog -split '\|')[0] 'Run')
	$script:clock = [Diagnostics.Stopwatch]::StartNew()
	foreach ($second in 2, 6) {
		while ($clock.Elapsed.TotalSeconds -lt $second) { Start-Sleep -Milliseconds 100 }
		Shot "$name-after-run-$second"
		$new = Windows-Now | Where-Object { $before -notcontains ($_ -split '\|')[0] }
		Say "$second s after Run, windows: $(($new | ForEach-Object { ($_ -split '\|', 2)[1] }) -join ' ; ')"
		if ($new -match 'SmartScreen|ApplicationFrameWindow') { Say 'NOTE a second warning came after Run' }
	}
	$page = Wait-Until 'the setup page' { Running-Page } 240
	Say "setup page after $([math]::Round($clock.Elapsed.TotalSeconds)) s, process $($page.process)"
	# The browser needs its one-time address first; a second one would take its place.
	Start-Sleep -Seconds 10
	Shot "$name-page"
	return $page
}

try {
	New-Item -ItemType Directory -Force C:\src | Out-Null
	Invoke-WebRequest -UseBasicParsing "https://github.com/$env:GITHUB_REPOSITORY/archive/$env:GITHUB_SHA.zip" -OutFile C:\src\source.zip
	& "$env:SystemRoot\System32\tar.exe" -xf C:\src\source.zip -C C:\src
	$source = (Get-ChildItem C:\src -Directory | Select-Object -First 1).FullName
	Push-Location $source
	& npm.cmd pack --ignore-scripts --loglevel=error --pack-destination C:\src | Out-Null
	Pop-Location
	$package = (Get-ChildItem C:\src -Filter 'zigmini-*.tgz' | Select-Object -First 1).FullName
	Say "package $(Split-Path -Leaf $package), Windows build $([Environment]::OSVersion.Version.Build)"
	# The Explorer reads the variables of the account again when they change, and the file it opens gets them.
	[Environment]::SetEnvironmentVariable('ZIGMINI_PACKAGE', $package, 'User')

	Start-Process "$env:ProgramFiles\Git\unins000.exe" -ArgumentList '/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES' -Wait
	Wait-Until 'Git is gone' { -not (Test-Path "$env:ProgramFiles\Git\bin\bash.exe") } 180 | Out-Null
	Check 'the PC has no Git Bash and no Bun' (-not (Test-Path "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") -and -not (Test-Path "$env:USERPROFILE\.bun") -and -not (Get-Command bun -ErrorAction SilentlyContinue))

	$installer = Join-Path $env:USERPROFILE 'Downloads\zigmini-setup.cmd'
	New-Item -ItemType Directory -Force (Split-Path $installer) | Out-Null
	Copy-Item (Join-Path $source 'installer\windows\zigmini-setup.cmd') $installer
	Set-Content $installer -Stream Zone.Identifier -Value @('[ZoneTransfer]', 'ZoneId=3', 'HostUrl=https://github.com/')
	# A new account of a PC gets the first questions of Edge over the setup page. Who downloaded the file with a browser has answered them.
	New-Item 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' -Force | Out-Null
	Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' HideFirstRunExperience 1 -Type DWord
	(New-Object -ComObject Shell.Application).MinimizeAll()
	Start-Sleep -Seconds 2
	See-Windows

	$page = Open-Installer 'first'
	$all = $clock
	Join-Page $page
	Check 'nothing is in the install home before the consent, but the command' (@(Get-ChildItem $homeFolder -ErrorAction SilentlyContinue | ForEach-Object Name | Where-Object { $_ -ne 'bin' }).Count -eq 0)
	$state = Api 'state'
	Check "the page begins with the language ($($state.step))" ($state.step -eq 'language')
	$state = Api 'language' @{ lang = 'en' }
	$state = Api 'consent' @{ answer = $agree }
	$state = Api 'license' @{ accept = $true }
	Check "after the consent and the license only the installation is left ($($state.step))" ($state.step -eq 'install')
	$waited = [Diagnostics.Stopwatch]::StartNew()
	Wait-Until 'the page starts the installation itself' { $s = Api 'state'; $s.installing -or $s.step -ne 'install' } 60 | Out-Null
	Say "the page started the installation by itself after $([math]::Round($waited.Elapsed.TotalSeconds)) s (it looks every 30 s for an answer that was given elsewhere)"

	if ($interrupt) {
		Wait-Until 'the engine download' { (Api 'state').phase -eq 'download' } 300 | Out-Null
		Stop-Process -Id $page.process -Force
		Wait-Until 'setup is gone' { $null -eq (Running-Page) } 20 | Out-Null
		Say 'setup was killed in the middle of the engine download'
		Get-Process msedge, chrome, firefox -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
		$page = Open-Installer 'second'
		Join-Page $page
		$state = Api 'state'
		Check "opened again, it goes on behind the answers ($($state.step), language $($state.lang))" ($state.step -in 'install', 'start', 'starting' -and $state.lang -eq 'en' -and $null -eq $state.consent -and $null -eq $state.license)
	}

	# A person who typed `zigmini setup` closes that window in the middle.
	$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
	$shown = Join-Path $out 'typed.txt'
	Start-Process conhost.exe -ArgumentList 'powershell.exe', '-NoProfile', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\window.ps1`"", "`"$shown`""
	Wait-Until 'the typed setup shows the address' { (Test-Path $shown) -and ([string](Get-Content $shown -Raw)) -match '/start\?token=' } 60 | Out-Null
	[void][EasySetup.Desktop]::PostMessage([IntPtr][long](Get-Content "$shown.window"), 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
	Start-Sleep -Seconds 8
	See-Windows
	$came.Clear()
	Check 'setup goes on after its window was closed' ($null -ne (Get-Process -Id $page.process -ErrorAction SilentlyContinue) -or (Status 'http://127.0.0.1:8700/setup') -eq 200)

	$phase = ''
	Wait-Until 'the gateway answers' {
		try {
			$s = Api 'state'
			if ($s.phase -ne $phase) { $script:phase = $s.phase; Say "phase $($s.phase) at $([math]::Round($all.Elapsed.TotalSeconds)) s" }
			if ($s.error) { throw "installation: $($s.error)" }
		} catch { if ($_.Exception.Message -like 'installation:*') { throw } }
		(Status 'http://127.0.0.1:8700/setup') -eq 200
	} 900 | Out-Null
	Say "the gateway's page answers $([math]::Round($all.Elapsed.TotalSeconds)) s after the press on Run"
	Wait-Until 'setup has ended' { $null -eq (Running-Page) } 120 | Out-Null
	Start-Sleep -Seconds 5
	Shot 'gateway-page'
	# The gateway looks around in its first minute, docker included, which this PC has.
	try { Wait-Until 'no further window' { $false } 75 } catch { }
	$black = @($came | Where-Object { $_ -match '^(CASCADIA_HOSTING_WINDOW_CLASS|ConsoleWindowClass|PseudoConsoleWindow)\|' })
	Check "no black window comes while zigmini is installed and starts ($($black -join ' ; '))" ($black.Count -eq 0)
	$health = Invoke-RestMethod 'http://127.0.0.1:8700/api/health' -TimeoutSec 20
	Check "the engine is ready ($($health.omo))" ($health.omo -eq 'ready')
	Check 'Git is in the folder of zigmini and nowhere else' ((Test-Path "$homeFolder\tools\git\bin\bash.exe") -and -not (Test-Path "$env:ProgramFiles\Git\bin\bash.exe"))
	Check 'the shortcut on the desktop opens the web page' ((Test-Path $shortcut) -and ([string](Get-Content $shortcut -Raw)) -match 'URL=http://127\.0\.0\.1:8700/')
	(New-Object -ComObject Shell.Application).MinimizeAll()
	Start-Sleep -Seconds 2
	Shot 'desktop'
	$command = Join-Path $homeFolder 'bin\zigmini.cmd'
	Say "doctor: $((& $command doctor 2>&1 | Out-String).Trim() -replace '\r?\n', ' | ')"

	Remove-Item $shortcut
	& $command setup --non-interactive --engine-only 2>&1 | Out-Null
	& $command start 2>&1 | Out-Null
	Check 'an update step and a start put no shortcut on the desktop again' (-not (Test-Path $shortcut))
	Set-Content $shortcut "[InternetShortcut]`r`nURL=http://127.0.0.1:8700/"
	Say "uninstall: $((& $command stop --uninstall 2>&1 | Out-String).Trim() -replace '\r?\n', ' | ')"
	Check 'the uninstall takes the shortcut away' (-not (Test-Path $shortcut))
	Check 'nothing of zigmini runs any more' (-not (Get-Process bun -ErrorAction SilentlyContinue))
} catch {
	Say "STOPPED: $($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)"
	Shot 'stopped'
	Get-Content (Join-Path $env:TEMP 'zigmini-setup-*.log') -ErrorAction SilentlyContinue | Select-Object -Last 30 | ForEach-Object { Say "  setup: $_" }
	$failed++
}
Say "failed checks: $failed"
if ($failed -gt 0) { exit 1 }
