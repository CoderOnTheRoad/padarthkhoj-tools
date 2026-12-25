@echo off
cd /d "%~dp0"
py -3 -c "" >nul 2>nul && (py -3 server.py & goto end)
python -c "" >nul 2>nul && (python server.py & goto end)
node -v >nul 2>nul && (node server.mjs & goto end)
echo Python 3 or Node.js is needed. Install one of them (python.org or nodejs.org) and try again.
:end
pause
