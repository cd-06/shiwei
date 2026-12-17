@echo off
chcp 936 >nul
cd /d "%~dp0"
title 拾味山河 · 中国旅行必体验地图

rem 端口已被占用时，说明服务已经在运行，直接打开页面即可。
netstat -ano | findstr /R /C:"LISTENING" | findstr /C:":4173" >nul 2>nul
if not errorlevel 1 (
  echo.
  echo 服务已在运行，正在打开页面 http://localhost:4173
  start "" "http://localhost:4173"
  ping -n 2 127.0.0.1 >nul
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo 未检测到 Node.js，请先安装 Node.js 24 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

node -e "if (Number(process.versions.node.split('.')[0]) < 24) { console.error('当前 Node.js 版本过低，需要 24 或更高版本。'); process.exit(1); }"
if errorlevel 1 (
  pause
  exit /b 1
)

echo.
chcp 65001 >nul
echo 正在启动拾味山河 ...
echo 浏览器会自动打开 http://localhost:4173
echo 局域网内其他设备可通过启动日志中的地址访问。
echo 关闭这个窗口或按 Ctrl+C 都会停止服务。
echo.

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:4173'"
node server.mjs

echo.
echo 服务已停止。下次使用请重新双击 start.bat。
pause
