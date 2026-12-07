@echo off
chcp 65001 >nul
rem Музыка и оформление без виджета, журнал прямо в этом окне
start "" "%LOCALAPPDATA%\Programs\YandexMusic\Яндекс Музыка.exe" --remote-debugging-port=9222
cd /d "%~dp0"
node ya-bg.js
