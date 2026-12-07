@echo off
rem Установка: ставит зависимости и создаёт ярлык на рабочем столе
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
