@echo off
cd /d "%~dp0"
git add -A -- . ":(exclude)check.bat" ":(exclude)check_tests.js" ":(exclude)check.log" ":(exclude)push.bat"
git status --short
echo.
echo Check the list above. Close this window to cancel, or
pause
git commit -m "fix: validation, locking, tests, docs, repository cleanup" && git push origin main
pause
