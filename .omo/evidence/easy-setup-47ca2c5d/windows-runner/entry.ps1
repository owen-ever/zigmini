# Work 47ca2c5d, on a throwaway GitHub Windows runner only. First: what Windows and Edge show when a file of each kind is downloaded and
# opened with a double click. Then: how Git gets onto a PC for one user, without an administrator, and how its file is checked.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$out = Join-Path $env:RUNNER_TEMP 'easy-setup'
New-Item -ItemType Directory -Force $out | Out-Null
$log = Join-Path $out 'entry.txt'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -Name Desktop -Namespace EasySetup -UsingNamespace System.Text, System.Collections.Generic -MemberDefinition @'
public delegate bool Each(IntPtr window, IntPtr value);
[DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr value);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
public static string[] List() {
	var found = new List<string>();
	EnumWindows((window, value) => {
		if (IsWindowVisible(window)) { var kind = new StringBuilder(300); GetClassName(window, kind, 300); found.Add(window.ToInt64() + "\t" + kind); }
		return true;
	}, IntPtr.Zero);
	return found.ToArray();
}
'@
$shell = New-Object -ComObject Shell.Application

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
	} catch { Say "screenshot $name failed: $($_.Exception.Message)" }
}
# The words in a window, with the buttons in square brackets, as a screen reader gets them.
function Words([string]$window) {
	try {
		$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$window)
		$all = @($root) + @($root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition))
		$seen = foreach ($element in $all) {
			$name = $element.Current.Name
			if ($name) { if ($element.Current.ControlType -eq [Windows.Automation.ControlType]::Button -or $element.Current.ControlType -eq [Windows.Automation.ControlType]::Hyperlink) { "[$name]" } else { $name } }
		}
		return (($seen | Select-Object -Unique) -join ' ')
	} catch { return "unread: $($_.Exception.Message)" }
}
$handles = { @([EasySetup.Desktop]::List() | ForEach-Object { ($_ -split "`t")[0] }) }

$explorer = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer'
# The setting of a home PC. A server has none.
Set-ItemProperty $explorer -Name SmartScreenEnabled -Value 'Warn'
Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System' -Name EnableSmartScreen -ErrorAction SilentlyContinue

$folder = Join-Path $env:USERPROFILE 'Downloads\easy-setup'
New-Item -ItemType Directory -Force $folder | Out-Null
$mark = "[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=https://github.com/`r`n"
Set-Content (Join-Path $folder 'start.cmd') "@echo ran> `"%~f0.ran`"`r`n@ping -n 4 127.0.0.1 >nul" -Encoding Ascii
Set-Content (Join-Path $folder 'start.vbs') 'CreateObject("Scripting.FileSystemObject").CreateTextFile(WScript.ScriptFullName & ".ran").Close' -Encoding Ascii
$source = Join-Path $folder 'start.cs'
Set-Content $source 'class P { static void Main() { System.IO.File.WriteAllText(System.Reflection.Assembly.GetExecutingAssembly().Location + ".ran", "ran"); } }' -Encoding Ascii
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo "/out:$(Join-Path $folder 'start.exe')" $source
Compress-Archive (Join-Path $folder 'start.cmd') (Join-Path $folder 'start.zip')

Say '== a double click on a downloaded file'
foreach ($kind in 'cmd', 'vbs', 'exe') {
	$file = Join-Path $folder "start.$kind"
	Set-Content $file -Stream Zone.Identifier -Value $mark
	$shell.MinimizeAll()
	Start-Sleep -Seconds 2
	$before = & $handles
	$opener = Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-Command', "(New-Object -ComObject Shell.Application).ShellExecute('$file'); Start-Sleep 60"
	$watch = [Diagnostics.Stopwatch]::StartNew()
	while ($watch.Elapsed.TotalSeconds -lt 20 -and -not (Test-Path "$file.ran")) { Start-Sleep -Milliseconds 500 }
	Shot "open-$kind"
	$new = @([EasySetup.Desktop]::List() | Where-Object { $before -notcontains ($_ -split "`t")[0] })
	Say "start.$kind ran without a question: $(Test-Path "$file.ran"); SmartScreen runs: $([bool](Get-Process smartscreen -ErrorAction SilentlyContinue)); windows: $($new.Count)"
	foreach ($window in $new) {
		$handle, $class = $window -split "`t"
		Say "  $class | $(Words $handle)"
		[void][EasySetup.Desktop]::PostMessage([IntPtr][long]$handle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
	}
	Stop-Process -Id $opener.Id -Force -ErrorAction SilentlyContinue
	Get-Process smartscreen -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
	Start-Sleep -Seconds 2
}

Say '== the download in Edge'
$server = Start-Job -ArgumentList $folder -ScriptBlock {
	param($folder)
	$listener = New-Object Net.HttpListener
	$listener.Prefixes.Add('http://127.0.0.1:18999/')
	$listener.Start()
	while ($true) {
		$call = $listener.GetContext()
		$name = $call.Request.Url.Segments[-1]
		$path = Join-Path $folder $name
		if (Test-Path $path -PathType Leaf) {
			$bytes = [IO.File]::ReadAllBytes($path)
			$call.Response.AddHeader('Content-Disposition', "attachment; filename=$name")
			$call.Response.OutputStream.Write($bytes, 0, $bytes.Length)
		} else { $call.Response.StatusCode = 404 }
		$call.Response.Close()
	}
}
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
foreach ($kind in 'cmd', 'exe', 'zip') {
	$shell.MinimizeAll()
	$before = & $handles
	Start-Process $edge -ArgumentList '--no-first-run', '--no-default-browser-check', '--lang=en-US', "--user-data-dir=C:\easy-setup-edge-$kind", "http://127.0.0.1:18999/start.$kind"
	Start-Sleep -Seconds 14
	Shot "edge-$kind"
	$words = foreach ($window in [EasySetup.Desktop]::List()) { $handle = ($window -split "`t")[0]; if ($before -notcontains $handle) { Words $handle } }
	$about = [regex]::Matches(($words -join ' '), "(?i)[^\[\]]{0,80}start\.$kind[^\[\]]{0,160}(\[[^\]]+\]\s*){0,6}") | ForEach-Object Value | Select-Object -First 4
	Say "Edge, start.$($kind): $($about -join ' ## ')"
	Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
	Start-Sleep -Seconds 2
}
Remove-Job $server -Force

Say '== Git for one user'
$work = 'C:\easy-setup-git'
New-Item -ItemType Directory -Force $work | Out-Null
$asset = (Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest').assets | Where-Object { $_.name -match '^PortableGit-[\d.]+-64-bit\.7z\.exe$' } | Select-Object -First 1
$file = Join-Path $work $asset.name
& curl.exe --fail --location --silent --show-error --output $file $asset.browser_download_url
$expected = $asset.digest -replace '^sha256:', ''
$certutil = (& certutil.exe -hashfile $file SHA256 | Select-Object -Index 1) -replace '\s', ''
Say "$($asset.name) $([math]::Round($asset.size / 1MB, 1)) MB, hash as published by certutil: $($certutil -eq $expected)"

# The account of a person without administrator rights lives as long as this machine.
$secret = ConvertTo-SecureString "Aa1!$([guid]::NewGuid())" -AsPlainText -Force
New-LocalUser plain -Password $secret | Out-Null
Add-LocalGroupMember -Group Users -Member plain -ErrorAction SilentlyContinue
& icacls.exe $work /grant 'plain:(OI)(CI)M' | Out-Null
$script = Join-Path $work 'plain.ps1'
Set-Content $script -Encoding UTF8 -Value @"
`$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"user `$env:USERNAME, administrator `$admin"
`$target = Join-Path `$env:LOCALAPPDATA 'easy setup\git'
`$watch = [Diagnostics.Stopwatch]::StartNew()
`$run = Start-Process '$file' -ArgumentList '-y', "-o```"`$target```"" -PassThru -Wait
"unpacked in `$([math]::Round(`$watch.Elapsed.TotalSeconds, 1)) s, exit `$(`$run.ExitCode), bash `$(Test-Path "`$target\bin\bash.exe"), `$([math]::Round((Get-ChildItem `$target -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum / 1MB)) MB"
& "`$target\bin\bash.exe" -lc 'git --version && cd "`$(mktemp -d)" && git init -q . && echo one > note && git add note && git -c user.name=check -c user.email=check@example.com commit -qm first && git log --oneline | wc -l'
"cmd\git.exe: `$(& "`$target\cmd\git.exe" --version)"
"@
$person = New-Object Management.Automation.PSCredential 'plain', $secret
$run = Start-Process powershell.exe -Credential $person -LoadUserProfile -WorkingDirectory $work -PassThru -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $script -RedirectStandardOutput "$work\plain.txt" -RedirectStandardError "$work\plain-errors.txt"
$null = $run.Handle
if (-not $run.WaitForExit(240000)) { Say 'the user without administrator rights did not finish in 240 s'; Shot 'git-plain-user'; $run.Kill() }
Get-Content "$work\plain.txt", "$work\plain-errors.txt" -ErrorAction SilentlyContinue | Where-Object { $_.Trim() } | ForEach-Object { Say "  $_" }
