@echo off
setlocal
set "R=%~dp0"
set "OUT=%R%out"
mkdir "%OUT%" 2>nul
for %%i in ("%R%..") do set "B=%%~fi"
set "BIN=%B%\profile\agent\bin"
set "W=%B%\tmp\work"
set "X=%R%expected.json"
echo ===== before fresh
rmdir /s /q "%BIN%" 2>nul
call "%R%run.cmd" bun "%R%tool-before\entry-before.js" fresh "%W%" "%X%" "%OUT%\none.json" before
call "%R%run.cmd" bun "%R%tool-before\entry-before.js" table "%W%" "%X%" "%OUT%\before-new-fd.json" before
echo ===== after fresh
rmdir /s /q "%BIN%" 2>nul
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" fresh "%W%" "%X%" "%OUT%\none.json" after
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" table "%W%" "%X%" "%OUT%\after-new-fd.json" after
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" more "%W%" "%X%" "%OUT%\none.json" after
echo ===== before old fd 10.5.0 in the bin folder
rmdir /s /q "%BIN%" 2>nul
mkdir "%BIN%"
copy /y "%B%\fd\10.5.0\fd.exe" "%BIN%\fd.exe" >nul
call "%R%run.cmd" bun "%R%tool-before\entry-before.js" table "%W%" "%X%" "%OUT%\before-10.5.0.json" before
echo ===== after old fd 10.5.0 in the bin folder
rmdir /s /q "%BIN%" 2>nul
mkdir "%BIN%"
copy /y "%B%\fd\10.5.0\fd.exe" "%BIN%\fd.exe" >nul
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" table "%W%" "%X%" "%OUT%\after-10.5.0.json" after
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" more "%W%" "%X%" "%OUT%\none.json" after
echo ===== after old fd 8.7.1 on PATH
rmdir /s /q "%BIN%" 2>nul
set "FDPATH=%B%\fd\8.7.1;"
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" table "%W%" "%X%" "%OUT%\after-path-8.7.1.json" after
set "FDPATH="
dir /b "%BIN%" 2>nul
echo ===== after another file
rmdir /s /q "%BIN%" 2>nul
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" wrong "%W%" "%X%" "%OUT%\none.json" after
echo ===== before another fd runs while the download is on its way
rmdir /s /q "%BIN%" 2>nul
set "BUSY_FD=%B%\fd\10.5.0\fd.exe"
call "%R%run.cmd" bun "%R%tool-before\entry-before.js" busy "%W%" "%X%" "%OUT%\none.json" before
echo ===== after another fd runs while the download is on its way
rmdir /s /q "%BIN%" 2>nul
set "BUSY_FD=%B%\fd\10.5.0\fd.exe"
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" busy "%W%" "%X%" "%OUT%\none.json" after
echo ALL_DONE
