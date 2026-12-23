@echo off
setlocal
cd /d "%~dp0"
set HF_HUB_DISABLE_XET=1
set HF_HUB_DOWNLOAD_TIMEOUT=180
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv || py -3.11 -m venv .venv || goto failure
)
if not exist ".venv\run6.ready" (
  .venv\Scripts\python.exe -m pip install torch==2.7.1 --index-url https://download.pytorch.org/whl/cu126 || goto failure
  .venv\Scripts\python.exe -m pip install transformers==4.53.3 || goto failure
  echo installed>.venv\run6.ready
)
.venv\Scripts\python.exe -u server.py
if errorlevel 1 goto failure
exit /b 0
:failure
echo Install 64-bit Python 3.12 or 3.11 with the Python launcher. Check network and NVIDIA driver.
pause
exit /b 1
