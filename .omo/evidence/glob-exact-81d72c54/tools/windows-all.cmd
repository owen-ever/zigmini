@echo off
rem run.cmd is windows-isolated.cmd of work cd9bcdc5: its own profile, temp folder, engine folder and port for everything below.
setlocal
set "R=%~dp0"
for %%i in ("%R%..") do set "B=%%~fi"
set "BIN=%B%\profile\agent\bin"
set "W=%B%\tmp\work"
set "X=%R%expected.json"
call "%R%run.cmd" bun build --compile "%R%write-args.ts" --outfile "%R%write-args.exe"
for %%v in (10.5.2 10.5.0) do (
  rmdir /s /q "%BIN%" 2>nul
  mkdir "%BIN%"
  copy /y "%B%\fd\%%v\fd.exe" "%BIN%\fd.exe" >nul
  for %%n in (before after) do for %%p in (table exact kept) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" %%p "%W%" "%X%" %%n
)
for %%n in (before after) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" walk "%W%" "%X%" %%n
set "ARGS_PROGRAM=%R%write-args.exe"
set "ARGS_FILE=%B%\tmp\args.json"
for %%n in (before after) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" args "%W%" "%X%" %%n
rmdir /s /q "%BIN%" 2>nul
mkdir "%BIN%"
copy /y "%B%\fd\10.5.2\fd.exe" "%BIN%\fd.exe" >nul
for %%n in (before after before after) do call "%R%run.cmd" bun "%R%tool-%%n\entry-%%n.js" speed "%SystemRoot%" "%X%" %%n
echo ALL_DONE
