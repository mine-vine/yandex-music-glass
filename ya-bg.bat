@echo off
chcp 65001 >nul
rem Запуск Яндекс Музыки с модами. Ярлык вызывает launch.vbs (то же самое, но без окна консоли).
rem 1) Музыка с портом отладки - через него подключаются оформление и виджет.
start "" "%LOCALAPPDATA%\Programs\YandexMusic\Яндекс Музыка.exe" --remote-debugging-port=9222
rem 2) Виджет. Он же запускает оформление ya-bg.js и держит значок в трее.
rem    Виджет ищется в папке widget рядом с этим файлом, иначе на рабочем столе в «widget YM».
rem    Именно electron.exe, а не electron.cmd: .cmd с пробелом в пути через start не запускается.
set "WIDGET=%~dp0widget"
if not exist "%WIDGET%\main.js" set "WIDGET=%USERPROFILE%\Desktop\widget YM"
start "" "%WIDGET%\node_modules\electron\dist\electron.exe" "%WIDGET%"
rem Оформление без виджета, с журналом в консоли: ya-music.bat
