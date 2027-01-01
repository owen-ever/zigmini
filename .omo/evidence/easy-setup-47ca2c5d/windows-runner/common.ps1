# Work 47ca2c5d: what after.ps1 needs to see and press windows on a throwaway GitHub Windows runner.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$out = Join-Path $env:RUNNER_TEMP 'easy-setup'
New-Item -ItemType Directory -Force $out | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -Name Desktop -Namespace EasySetup -UsingNamespace System.Text, System.Collections.Generic -MemberDefinition @'
public delegate bool Each(IntPtr window, IntPtr value);
public struct Box { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr value);
[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
[DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr window);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
public static string[] List() {
	var found = new List<string>();
	EnumWindows((window, value) => {
		Box box;
		if (IsWindowVisible(window) && GetWindowRect(window, out box) && box.Right - box.Left > 60 && box.Bottom - box.Top > 40) {
			var kind = new StringBuilder(300); var text = new StringBuilder(300);
			GetClassName(window, kind, 300); GetWindowText(window, text, 300);
			found.Add(window.ToInt64() + "|" + kind + "|" + text);
		}
		return true;
	}, IntPtr.Zero);
	return found.ToArray();
}
'@
$failed = 0
function Say([string]$text) {
	Write-Host ('{0} {1}' -f (Get-Date -Format 'HH:mm:ss'), $text).Replace($env:USERPROFILE, '~')
}
function Check([string]$what, [bool]$good) {
	if (-not $good) { $script:failed++ }
	Say "$(if ($good) { 'PASS' } else { 'FAIL' }) $what"
}
function Shot([string]$name) {
	try {
		$area = [System.Windows.Forms.SystemInformation]::VirtualScreen
		$image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
		[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
		$image.Save((Join-Path $out "$name.png"))
	} catch { Say "screenshot $name failed: $($_.Exception.Message)" }
}
function Wait-Until([string]$what, [scriptblock]$test, [int]$seconds) {
	$watch = [Diagnostics.Stopwatch]::StartNew()
	while ($watch.Elapsed.TotalSeconds -lt $seconds) {
		See-Windows
		$value = & $test
		if ($value) { return $value }
		Start-Sleep -Milliseconds 200
	}
	throw "not in $seconds s: $what"
}
function Windows-Now { @([EasySetup.Desktop]::List()) }
# Every window that came since the last look, by kind and title, in the order of their coming.
$known = @{}
$came = New-Object System.Collections.Generic.List[string]
function See-Windows {
	foreach ($window in Windows-Now) {
		$id, $text = $window -split '\|', 2
		if ($known.ContainsKey($id)) { continue }
		$known[$id] = $true
		$came.Add($text)
		Say "window: $text"
	}
}
# Presses the button with exactly this name in a window; false when there is none, or when the window does not go away.
function Press([string]$window, [string]$name) {
	$root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$window)
	$named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $name
	$button = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $named)
	if ($null -eq $button -or $button.Current.NativeWindowHandle -eq 0) { return $false }
	# BM_CLICK: the buttons of this old kind of window know no automation pattern.
	# It can fail in a window that is not in front, so the window itself gets the press when it is still there.
	$dialog = [IntPtr][long]$window
	$handle = [IntPtr]$button.Current.NativeWindowHandle
	[void][EasySetup.Desktop]::PostMessage($handle, 0xF5, [IntPtr]::Zero, [IntPtr]::Zero)
	foreach ($try in 1..100) {
		if (-not [EasySetup.Desktop]::IsWindow($dialog)) { return $true }
		if ($try % 20 -eq 0) { [void][EasySetup.Desktop]::PostMessage($dialog, 0x111, [IntPtr][EasySetup.Desktop]::GetDlgCtrlID($handle), $handle) }
		Start-Sleep -Milliseconds 100
	}
	return $false
}
