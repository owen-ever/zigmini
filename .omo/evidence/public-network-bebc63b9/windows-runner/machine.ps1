# Starts a small Linux in WSL2 on a virtual switch of its own. It has another network address than Windows, so its connections pass the
# Windows firewall; a loopback connection does not. Windows treats the usual WSL network as public whatever one sets, and the rule of
# zigmini counts on private networks only. A switch of its own can be made private.
$ErrorActionPreference = 'Stop'
$env:WSL_UTF8 = '1'
$temp = $env:RUNNER_TEMP
wsl --version | Select-Object -First 2

function Get-Checked($url, $sums, $name, $file) {
	Invoke-WebRequest $url -OutFile $file
	Invoke-WebRequest $sums -OutFile "$file.sums"
	$line = Get-Content "$file.sums" | Where-Object { $_ -match "[ *]$([regex]::Escape($name))$" } | Select-Object -First 1
	if (-not $line -or (Get-FileHash $file -Algorithm SHA256).Hash -ne $line.Split(' ')[0]) { throw "${name}: the file has another hash" }
}
$ubuntu = 'https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release'
$name = ((Invoke-WebRequest "$ubuntu/").Content | Select-String 'ubuntu-base-24\.04(\.\d+)?-base-amd64\.tar\.gz' -AllMatches).Matches.Value | Sort-Object -Unique | Select-Object -Last 1
Get-Checked "$ubuntu/$name" "$ubuntu/SHA256SUMS" $name (Join-Path $temp 'ubuntu.tar.gz')
$alpine = 'https://dl-cdn.alpinelinux.org/alpine/v3.20/releases/x86_64/alpine-minirootfs-3.20.3-x86_64.tar.gz'
Get-Checked $alpine "$alpine.sha256" 'alpine-minirootfs-3.20.3-x86_64.tar.gz' (Join-Path $temp 'alpine.tar.gz')
$bun = 'https://github.com/oven-sh/bun/releases/download/bun-v1.5.0'
Get-Checked "$bun/bun-linux-x64.zip" "$bun/SHASUMS256.txt" 'bun-linux-x64.zip' (Join-Path $temp 'bun-linux.zip')
Expand-Archive (Join-Path $temp 'bun-linux.zip') $temp

New-VMSwitch -Name phones -SwitchType Internal | Out-Null
$nic = Get-NetAdapter -IncludeHidden | Where-Object Name -eq 'vEthernet (phones)'
New-NetIPAddress -InterfaceIndex $nic.ifIndex -IPAddress 192.0.2.1 -PrefixLength 24 | Out-Null
Set-Content (Join-Path $env:USERPROFILE '.wslconfig') "[wsl2]`nnetworkingMode=bridged`nvmSwitch=phones`ndhcp=false`n"
# Two machines on one network: "net" has the tools to set the address, "phone" can run bun.
wsl --import net (Join-Path $temp 'net') (Join-Path $temp 'alpine.tar.gz') --version 2
if ($LASTEXITCODE -ne 0) { throw "wsl --import net failed with $LASTEXITCODE" }
wsl --import phone (Join-Path $temp 'phone') (Join-Path $temp 'ubuntu.tar.gz') --version 2
if ($LASTEXITCODE -ne 0) { throw "wsl --import phone failed with $LASTEXITCODE" }
$mounted = '/mnt/' + $temp.Substring(0, 1).ToLower() + $temp.Substring(2).Replace('\', '/')
wsl -d phone -- "$mounted/bun-linux-x64/bun" --version
if ($LASTEXITCODE -ne 0) { throw 'the bun of the Linux machine did not start' }
