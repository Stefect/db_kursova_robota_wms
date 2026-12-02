@echo off
cd /d "%~dp0"
findstr /c:"postgres://postgres:" .env >nul 2>&1 || copy /y .env.example .env >nul
echo Working, please wait...
call node check_tests.js > check.log 2>&1
type check.log
echo.
echo Done. The full output is saved to check.log
pause
