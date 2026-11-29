@echo off
chcp 65001 >nul
title Sovereign — локальный сервер

:: Проверяем наличие Python
python --version >nul 2>&1
if errorlevel 1 (
    echo [ОШИБКА] Python не найден. Установите Python с python.org
    pause
    exit /b 1
)

:: Переходим в папку проекта
cd /d "%~dp0"

echo.
echo  ╔══════════════════════════════════════╗
echo  ║   Sovereign запускается...           ║
echo  ║   http://localhost:8080              ║
echo  ╚══════════════════════════════════════╝
echo.
echo  Закройте это окно, чтобы остановить сервер.
echo.

:: Открываем браузер через 1 секунду
start "" cmd /c "timeout /t 1 >nul && start http://localhost:8080"

:: Запускаем сервер
python -m http.server 8080
