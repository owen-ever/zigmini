# Runs inside the console window that baseline.ps1 opens: writes the window's handle down, then starts the setup the way a person does.
# Tee-Object keeps its lines back until the command ends, so each line is written by itself.
param([string]$file)
$console = Add-Type -PassThru -Name Console -Namespace EasySetup -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();'
Set-Content -Path "$file.window" -Value ([string]$console::GetConsoleWindow())
zigmini setup --no-open | ForEach-Object { $_; [IO.File]::AppendAllText($file, "$_`n") }
