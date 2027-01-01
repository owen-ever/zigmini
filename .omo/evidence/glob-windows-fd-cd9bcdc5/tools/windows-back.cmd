@echo off
setlocal
set "R=%~dp0"
for %%i in ("%R%..") do set "B=%%~fi"
set "BIN=%B%\profile\agent\bin"
set "W=%B%\tmp\work"
set "X=%R%expected.json"
echo ===== fd 10.5.2, downloaded by the engine
rmdir /s /q "%BIN%" 2>nul
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" fresh "%W%" "%X%" "%B%\tmp\none.json" after
call "%R%run.cmd" bun "%R%tool-stock\entry-stock.js" back "%W%" "%X%" "%B%\tmp\none.json" stock
call "%R%run.cmd" bun "%R%tool-v1\entry-v1.js" back "%W%" "%X%" "%B%\tmp\none.json" v1
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" back "%W%" "%X%" "%B%\tmp\none.json" after
echo ===== fd 10.5.0, there before
rmdir /s /q "%BIN%" 2>nul
mkdir "%BIN%"
copy /y "%B%\fd\10.5.0\fd.exe" "%BIN%\fd.exe" >nul
call "%R%run.cmd" bun "%R%tool-stock\entry-stock.js" back "%W%" "%X%" "%B%\tmp\none.json" stock
call "%R%run.cmd" bun "%R%tool-v1\entry-v1.js" back "%W%" "%X%" "%B%\tmp\none.json" v1
call "%R%run.cmd" bun "%R%tool-after\entry-after.js" back "%W%" "%X%" "%B%\tmp\none.json" after
echo ALL_DONE
