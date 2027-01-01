@echo off
rem run.cmd is windows-isolated.cmd of work cd9bcdc5 (its own profile, temp folder, engine folder and port) with two lines that set the grep engine after it has cleared the SENPI_ variables.
rem tool-before and tool-after: search-check.ts bundled on a Mac (bun build --target=bun --external web-tree-sitter) from the engine before and after the four patches. usage: windows-all.cmd <checks|speed>
setlocal
set "R=%~dp0"
for %%i in ("%R%..") do set "B=%%~fi"
set "BIN=%B%\profile\agent\bin"
set "W=%B%\tmp\work"
set "X=%R%expected.json"
set "GREP_NATIVE=%B%\native\senpi_grep.win32-x64.node"
if "%1"=="speed" goto speed
for %%v in (10.5.2 10.5.0) do (
  if not exist "%BIN%" mkdir "%BIN%"
  copy /y "%B%\fd\%%v\fd.exe" "%BIN%\fd.exe" >nul
  for %%n in (before after) do for %%p in (table exact forms kept) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" %%p "%W%" "%X%" %%n
)
for %%n in (before after) do for %%p in (walk grep) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" %%p "%W%" "%X%" %%n
set "GREP_ENGINE=rg"
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" grep "%W%" "%X%" after-rg
goto end
:speed
copy /y "%B%\fd\10.5.2\fd.exe" "%BIN%\fd.exe" >nul
set "SPEED_RUNS=1"
for /l %%t in (1,1,5) do for %%n in (before after) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" speed "%SystemRoot%" "%X%" %%n
:end
echo ALL_DONE
