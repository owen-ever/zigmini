@echo off
rem zigmini: the start of the installation on Windows 10 (22H2) and Windows 11. A person downloads this file and opens it with a double click,
rem or an AI runs it. It brings Bun and zigmini for this account alone, without an administrator and without PowerShell, and opens the setup
rem page. Everything else (the consent, Git, the engine, the sign-in) happens on that page. Opened again, it goes on where it stopped.
rem The texts stand at the end of the file and are read from there, so that cmd never has to parse a Korean line.
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title zigmini
set "SYS=%SystemRoot%\System32"
set "SELF=%~f0"
set "TEXT=en"
set "LOCALE=en"
for /f "tokens=3" %%v in ('%SYS%\reg.exe query "HKCU\Control Panel\International" /v LocaleName 2^>nul ^| %SYS%\find.exe "LocaleName"') do set "LOCALE=%%v"
if /i "%LOCALE:~0,2%"=="ko" set "TEXT=ko"

rem The Bun that is brought when there is none or an old one. The baseline build runs on every x64 processor.
set "BUN_VERSION=1.5.0"
set "BUN_SHA256=b6f2774ac46a886adfc51882b1246fb2bc7ea54eda23de045877c09c65990238"
set "BUN_URL=https://github.com/oven-sh/bun/releases/download/bun-v%BUN_VERSION%/bun-windows-x64-baseline.zip"
if not defined ZIGMINI_PACKAGE set "ZIGMINI_PACKAGE=zigmini"
if defined BUN_INSTALL (set "ROOT=%BUN_INSTALL%") else set "ROOT=%USERPROFILE%\.bun"
set "PACKAGE=%ROOT%\install\global\node_modules\zigmini"
set "WORK=%TEMP%\zigmini-start"
rem The language of this Windows is only for the first time. What the person has chosen on the page since then stays.
set "LANGUAGE=--lang %TEXT%"
if not defined ZIGMINI_HOME if exist "%USERPROFILE%\.zigmini\language" set "LANGUAGE="
if defined ZIGMINI_HOME if exist "%ZIGMINI_HOME%\language" set "LANGUAGE="

call :say hello
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
if /i not "%ARCH%"=="AMD64" goto :unsupported
set "BUILD=0"
for /f "tokens=3" %%v in ('%SYS%\reg.exe query "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion" /v CurrentBuildNumber 2^>nul ^| %SYS%\find.exe "CurrentBuildNumber"') do set "BUILD=%%v"
if %BUILD% LSS 19045 goto :oldwindows

set "BUN="
call :try "%ROOT%\bin\bun.exe"
if not defined BUN for /f "delims=" %%p in ('%SYS%\where.exe bun.exe 2^>nul') do call :try "%%p"
if defined BUN goto :package

call :say bun
if not exist "%WORK%" mkdir "%WORK%"
set "ZIP=%WORK%\bun-%BUN_VERSION%.zip"
call :checked && goto :unpack
rem -C - goes on with the part that an earlier start has left.
%SYS%\curl.exe --fail --location --progress-bar --connect-timeout 20 --retry 3 --speed-limit 1 --speed-time 60 -C - --output "%ZIP%" "%BUN_URL%"
set "CODE=%ERRORLEVEL%"
if "%CODE%"=="23" goto :full
call :checked && goto :unpack
rem 22 and 33: the server has nothing to add to the part that is here. With 0 the whole file is here. Either way it is not the right one,
rem and the next start has to begin anew. Anything else is the connection, and the part stays.
if not "%CODE%"=="0" if not "%CODE%"=="22" if not "%CODE%"=="33" goto :offline
del /q "%ZIP%" 2>nul
goto :damaged
:unpack
%SYS%\tar.exe -xf "%ZIP%" -C "%WORK%"
if errorlevel 1 goto :full
if not exist "%ROOT%\bin" mkdir "%ROOT%\bin"
rem A program that runs can be renamed, not overwritten.
if exist "%ROOT%\bin\bun.exe" move /y "%ROOT%\bin\bun.exe" "%ROOT%\bin\bun.old.exe" >nul
move /y "%WORK%\bun-windows-x64-baseline\bun.exe" "%ROOT%\bin\bun.exe" >nul
if errorlevel 1 goto :full
del /q "%ROOT%\bin\bun.old.exe" 2>nul
call :try "%ROOT%\bin\bun.exe"
if not defined BUN goto :blocked

:package
rem A zigmini that is there stays as it is: it may be running, and it updates itself from its own page.
if exist "%PACKAGE%\src\cli\main.ts" goto :setup
call :say zigmini
rem Without this Bun waits for many minutes on a line that is there and brings nothing.
set "BUN_CONFIG_HTTP_IDLE_TIMEOUT=30"
"%BUN%" add -g "%ZIGMINI_PACKAGE%"
if errorlevel 1 goto :offline
if not exist "%PACKAGE%\src\cli\main.ts" goto :blocked

:setup
call :say open
"%BUN%" "%PACKAGE%\src\cli\main.ts" install-command >nul
"%BUN%" "%PACKAGE%\src\cli\main.ts" setup --detach %LANGUAGE%
if errorlevel 1 goto :failed
rmdir /s /q "%WORK%" 2>nul
call :say done
if not defined ZIGMINI_NO_PAUSE %SYS%\timeout.exe /t 15 >nul 2>nul
exit /b 0

rem Keeps %1 as BUN when it is version 1.4 or newer.
:try
if defined BUN exit /b 0
if not exist %1 exit /b 0
for /f "tokens=1,2 delims=." %%a in ('"%~1" --version 2^>nul') do (
	if %%a GTR 1 set "BUN=%~1"
	if %%a EQU 1 if %%b GEQ 4 set "BUN=%~1"
)
exit /b 0

rem Success when the downloaded file is exactly the published one.
:checked
if not exist "%ZIP%" exit /b 1
%SYS%\certutil.exe -hashfile "%ZIP%" SHA256 2>nul | %SYS%\findstr.exe /i /x "%BUN_SHA256%" >nul
exit /b %ERRORLEVEL%

:say
for /f "tokens=1* delims=|" %%a in ('%SYS%\findstr.exe /b /c:"#%TEXT%.%~1|" "%SELF%"') do echo(%%b
echo(
exit /b 0

:unsupported
call :stop unsupported
exit /b 2
:oldwindows
call :stop oldwindows
exit /b 2
:offline
call :stop offline
exit /b 1
:damaged
call :stop damaged
exit /b 1
:full
call :stop full
exit /b 1
:blocked
call :stop blocked
exit /b 1
:failed
call :stop failed
exit /b 1
:stop
echo(
call :say %1
if defined ZIGMINI_NO_PAUSE exit /b 0
call :say press
pause >nul
exit /b 0

#en.press|Press any key to close this window.
#en.hello|zigmini is getting ready. This takes a minute or two.
#en.hello|Then your browser opens, and everything else happens there.
#en.hello|You don't have to press anything here.
#en.bun|Step 1 of 2: downloading a helper program (about 80 MB).
#en.zigmini|Step 2 of 2: downloading zigmini.
#en.open|Opening the setup page in your browser.
#en.done|Go on in your browser. You can close this window.
#en.unsupported|zigmini can't run on this computer.
#en.unsupported|It needs a PC with an Intel or AMD processor (x64). Nothing was installed.
#en.oldwindows|This Windows is too old for zigmini.
#en.oldwindows|Open Settings, then Windows Update, and install all updates.
#en.oldwindows|Then open this file again. Nothing was installed.
#en.offline|The download didn't work.
#en.offline|Check that this computer is connected to the internet.
#en.offline|Then open this file again. It goes on where it stopped.
#en.damaged|The downloaded file wasn't complete, so it was deleted.
#en.damaged|Open this file again to download it once more.
#en.full|A file couldn't be written. The disk may be full.
#en.full|Free at least 3 GB, for example by emptying the Recycle Bin.
#en.full|Then open this file again. It goes on where it stopped.
#en.blocked|A program that zigmini needs doesn't start.
#en.blocked|An antivirus program may have stopped it.
#en.blocked|If its message is about zigmini or bun.exe, allow that file.
#en.blocked|Then open this file again.
#en.failed|The setup page didn't open. Open this file again.
#en.failed|If that doesn't help, show the text above to the AI that helps you.
#ko.press|아무 키나 누르면 이 창이 닫힙니다.
#ko.hello|지그미니를 준비하고 있습니다. 1~2분 걸립니다.
#ko.hello|그다음 브라우저가 열리고, 나머지는 모두 거기서 합니다.
#ko.hello|여기서는 아무것도 누르지 않아도 됩니다.
#ko.bun|2단계 중 1단계: 도우미 프로그램을 내려받고 있습니다(약 80MB).
#ko.zigmini|2단계 중 2단계: 지그미니를 내려받고 있습니다.
#ko.open|브라우저에서 설치 화면을 엽니다.
#ko.done|브라우저에서 이어 가세요. 이 창은 닫아도 됩니다.
#ko.unsupported|이 컴퓨터에서는 지그미니를 쓸 수 없습니다.
#ko.unsupported|인텔이나 AMD 프로세서(x64)가 있는 PC가 필요합니다.
#ko.unsupported|아무것도 설치하지 않았습니다.
#ko.oldwindows|윈도우가 오래되어 지그미니를 설치할 수 없습니다.
#ko.oldwindows|설정에서 Windows 업데이트를 열고 업데이트를 모두 설치하세요.
#ko.oldwindows|그다음 이 파일을 다시 여세요. 아무것도 설치하지 않았습니다.
#ko.offline|내려받지 못했습니다. 컴퓨터가 인터넷에 연결되어 있는지 확인하세요.
#ko.offline|그다음 이 파일을 다시 여세요. 멈춘 곳부터 이어집니다.
#ko.damaged|내려받은 파일이 온전하지 않아 지웠습니다.
#ko.damaged|이 파일을 다시 열면 새로 내려받습니다.
#ko.full|파일을 저장하지 못했습니다. 디스크가 가득 찼을 수 있습니다.
#ko.full|휴지통을 비우는 등 3GB 이상 비워 주세요.
#ko.full|그다음 이 파일을 다시 여세요. 멈춘 곳부터 이어집니다.
#ko.blocked|지그미니에 필요한 프로그램이 켜지지 않습니다.
#ko.blocked|백신 프로그램이 막았을 수 있습니다.
#ko.blocked|알림이 지그미니나 bun.exe에 대한 것이면 그 파일을 허용하세요.
#ko.blocked|그다음 이 파일을 다시 여세요.
#ko.failed|설치 화면을 열지 못했습니다. 이 파일을 다시 여세요.
#ko.failed|그래도 안 되면 위에 나온 글을 도와주는 AI에게 보여 주세요.
