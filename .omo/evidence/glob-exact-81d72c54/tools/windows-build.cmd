@echo off
rem winsrc.tgz holds the folders before and after: the files of source-files.ts, the package.json of each package, the tsconfig files, and find-exact-check.ts as entry-before.ts and entry-after.ts with "." for @TREE@.
setlocal
for %%i in ("%~dp0..") do set "B=%%~fi"
rmdir /s /q "%B%\src" 2>nul
mkdir "%B%\src"
"%SystemRoot%\System32\tar.exe" -xzf "%B%\winsrc.tgz" -C "%B%\src"
for %%n in (before after) do call "%~dp0run.cmd" bun build --target=bun --external web-tree-sitter --outdir "%~dp0tool-%%n" "%B%\src\%%n\entry-%%n.ts"
dir /b "%~dp0tool-before" "%~dp0tool-after"
