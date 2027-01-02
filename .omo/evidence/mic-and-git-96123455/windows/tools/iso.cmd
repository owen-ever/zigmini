@echo off
rem iso.cmd <command...> : runs it with the home, profile, temp folder, port, login name and Bun folder of this test, on a PATH without Git. WITHGIT=1 adds the PC's own Git.
setlocal
chcp 65001 >nul
set "KEEP_WITHGIT=%WITHGIT%"
for %%p in (ZGW ZIGMINI OMO SENPI PI BUN XDG UV CODEX CLAUDE) do for /f "delims==" %%v in ('set %%p_ 2^>nul') do set "%%v="
for %%i in ("%~dp0.") do set "T=%%~fi"
set "REAL=%USERPROFILE%"
if /i "%T%"=="%REAL%" exit /b 9
set "HOME=%T%\profile"
set "USERPROFILE=%T%\profile"
set "APPDATA=%T%\profile\AppData\Roaming"
set "LOCALAPPDATA=%T%\profile\AppData\Local"
set "TEMP=%T%\tmp"
set "TMP=%T%\tmp"
set "ZIGMINI_HOME=%T%\home"
set "ZGW_HOME=%T%\home"
set "ZGW_PORT=30961"
set "ZIGMINI_LAUNCHD_PREFIX=com.zigmini-test-96123455"
set "BUN_INSTALL=%T%\bun"
set "BUN_INSTALL_CACHE_DIR=%T%\bun\cache"
set "ZIGMINI_PRIVATE_STRINGS=%T%\list.txt"
set "PATH=%T%\home\bin;%T%\bun\bin;%SystemRoot%\System32;%SystemRoot%;%SystemRoot%\System32\WindowsPowerShell\v1.0"
if "%KEEP_WITHGIT%"=="1" set "PATH=%PATH%;%ProgramFiles%\Git\cmd"
for %%d in (profile\AppData\Roaming profile\AppData\Local tmp home) do if not exist "%T%\%%d" mkdir "%T%\%%d"
cd /d "%T%"
echo isolation home=%ZIGMINI_HOME:~-22% port=%ZGW_PORT% prefix=%ZIGMINI_LAUNCHD_PREFIX% bun=%BUN_INSTALL:~-20% withgit=%KEEP_WITHGIT%
%*
echo WIN_EXIT %ERRORLEVEL%
