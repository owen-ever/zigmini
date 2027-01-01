# Work 47ca2c5d, on a throwaway GitHub Windows runner only: the window that Windows shows when a downloaded .cmd is opened from the Explorer.
# entry.ps1 opened it from a hidden program, and a window of a hidden program can stay hidden, so its pictures show none.
$ErrorActionPreference = 'Continue'
$out = Join-Path $env:RUNNER_TEMP 'easy-setup'
New-Item -ItemType Directory -Force $out | Out-Null
$log = Join-Path $out 'open.txt'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -Name Desktop -Namespace EasySetup -UsingNamespace System.Text, System.Collections.Generic -MemberDefinition @'
public delegate bool Each(IntPtr window, IntPtr value);
public struct Box { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr value);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
public static string[] List() {
	var found = new List<string>();
	EnumWindows((window, value) => {
		Box box; uint process;
		if (IsWindowVisible(window) && GetWindowRect(window, out box) && box.Right - box.Left > 60 && box.Bottom - box.Top > 40) {
			var kind = new StringBuilder(300);
			GetClassName(window, kind, 300);
			GetWindowThreadProcessId(window, out process);
			found.Add(window.ToInt64() + "|" + process + "|" + kind + "|" + (box.Right - box.Left) + "x" + (box.Bottom - box.Top));
		}
		return true;
	}, IntPtr.Zero);
	return found.ToArray();
}
'@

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
			if ($name) { if ($element.Current.ControlType -eq [Windows.Automation.ControlType]::Button) { "[$name]" } else { $name } }
		}
		return (($seen | Select-Object -Unique) -join ' ')
	} catch { return "unread: $($_.Exception.Message)" }
}

$explorer = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer'
$folder = Join-Path $env:USERPROFILE 'Downloads\easy-setup-open'
New-Item -ItemType Directory -Force $folder | Out-Null
$shell = New-Object -ComObject Shell.Application
Remove-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System' -Name EnableSmartScreen -ErrorAction SilentlyContinue

foreach ($setting in 'Warn', 'Off') {
	# Warn is the setting of a home PC.
	Set-ItemProperty $explorer -Name SmartScreenEnabled -Value $setting
	$file = Join-Path $folder "zigmini-setup-$setting.cmd"
	Set-Content $file '@echo ran> "%~f0.ran"' -Encoding Ascii
	Set-Content $file -Stream Zone.Identifier -Value @('[ZoneTransfer]', 'ZoneId=3', 'HostUrl=https://github.com/')
	$shell.MinimizeAll()
	Start-Sleep -Seconds 2
	$before = @([EasySetup.Desktop]::List() | ForEach-Object { ($_ -split '\|')[0] })
	# As a double click does it: the Explorer that runs already opens the file.
	& "$env:SystemRoot\explorer.exe" $file
	$watch = [Diagnostics.Stopwatch]::StartNew()
	foreach ($second in 4, 12, 30) {
		while ($watch.Elapsed.TotalSeconds -lt $second) { Start-Sleep -Milliseconds 200 }
		Shot "cmd-$setting-$second"
		$new = @([EasySetup.Desktop]::List() | Where-Object { $before -notcontains ($_ -split '\|')[0] })
		Say "SmartScreen ${setting}, $second s: ran $(Test-Path "$file.ran"), smartscreen.exe runs $([bool](Get-Process smartscreen -ErrorAction SilentlyContinue)), new windows $($new.Count)"
		foreach ($window in $new) {
			$handle, $process, $class, $size = $window -split '\|'
			Say "  $class $size of $((Get-Process -Id $process -ErrorAction SilentlyContinue).ProcessName): $(Words $handle)"
		}
	}
	foreach ($window in $new) { [void][EasySetup.Desktop]::PostMessage([IntPtr][long]($window -split '\|')[0], 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
	Get-Process smartscreen -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
	Start-Sleep -Seconds 2
}
