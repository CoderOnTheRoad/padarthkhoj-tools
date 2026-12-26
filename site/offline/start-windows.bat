@echo off
cd /d "%~dp0"
if not exist "app\index.html" goto unzip
if exist "node\node.exe" ("node\node.exe" server.mjs %* & goto end)
node -v >nul 2>nul && (node server.mjs %* & goto end)
py -3 -c "" >nul 2>nul && (py -3 server.py %* & goto end)
python -c "" >nul 2>nul && (python server.py %* & goto end)
echo Node.js is needed. Install it from https://nodejs.org/en/download and open this file again,
echo or download the Windows zip, which has Node.js inside.
echo Help: https://coderontheroad.github.io/padarthkhoj-tools/install/#windows
goto end
:unzip
echo The app folder is missing. Right-click the zip file, choose "Extract All",
echo and open start-windows.bat in the new folder.
:end
pause
