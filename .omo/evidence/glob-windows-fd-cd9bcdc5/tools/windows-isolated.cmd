@echo off
setlocal
chcp 65001 >nul
for %%p in (ZGW ZIGMINI OMO SENPI PI BUN XDG UV CODEX CLAUDE) do for /f "delims==" %%v in ('set %%p_ 2^>nul') do set "%%v="
set "REAL=%USERPROFILE%"
for %%i in ("%~dp0..") do set "T=%%~fi"
set "HOME=%T%\profile"
set "USERPROFILE=%T%\profile"
set "APPDATA=%T%\profile\AppData\Roaming"
set "LOCALAPPDATA=%T%\profile\AppData\Local"
set "TEMP=%T%\tmp"
set "TMP=%T%\tmp"
set "BUN_INSTALL=%T%\bun"
set "BUN_INSTALL_CACHE_DIR=%T%\bun\cache"
set "OMO_HOME=%T%\profile\.omo"
set "OMO_MEMORY_HOME=%T%\profile\.omo\memory"
set "ZIGMINI_HOME=%T%\zig"
set "ZGW_HOME=%T%\zig"
set "SENPI_CODING_AGENT_DIR=%T%\profile\agent"
set "ZGW_PORT=1"
set "DO_NOT_TRACK=1"
set "OMO_DISABLE_TELEMETRY=1"
set "PATH=%FDPATH%%REAL%\.bun\bin;%SystemRoot%\System32;%SystemRoot%;%SystemRoot%\System32\WindowsPowerShell\v1.0"
cd /d "%T%"
echo isolation profile=%USERPROFILE:~-8% agent=%SENPI_CODING_AGENT_DIR:~-14% port=%ZGW_PORT%
if exist "%SENPI_CODING_AGENT_DIR%\bin\fd.exe" ("%SENPI_CODING_AGENT_DIR%\bin\fd.exe" --version) else (echo no fd in the engine folder)
%*
echo WIN_EXIT %ERRORLEVEL%
