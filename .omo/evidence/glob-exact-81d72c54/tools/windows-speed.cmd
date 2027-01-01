@echo off
rem The two engines in turn, one search for each pattern each time, so that other work on the computer weighs on both.
setlocal
set "R=%~dp0"
for %%i in ("%R%..") do set "B=%%~fi"
set "SPEED_RUNS=1"
for %%n in (before after) do call "%R%run.cmd" bun build --target=bun --external web-tree-sitter --outdir "%R%speed-%%n" "%B%\src\%%n\entry-%%n.ts"
for /l %%t in (1,1,7) do for %%n in (before after) do call "%R%run.cmd" bun "%R%speed-%%n\entry-%%n.js" speed "%SystemRoot%" "%R%expected.json" %%n
echo SPEED_DONE
