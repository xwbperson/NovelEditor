@echo off
setlocal
chcp 65001 >nul
title 小说工坊 - 调试版
cd /d "%~dp0"
if errorlevel 1 goto directory_error

where.exe node.exe >nul 2>&1
if errorlevel 1 goto node_missing
where.exe npm.cmd >nul 2>&1
if errorlevel 1 goto npm_missing
if not exist "node_modules\.bin\electron-vite.cmd" goto dependencies_missing
if not exist "node_modules\electron\dist\electron.exe" goto dependencies_missing
if not exist "node_modules\better-sqlite3\build\Release\better_sqlite3.node" goto dependencies_missing

echo 正在启动小说工坊调试版，请稍候……
echo 请保持此窗口打开；退出小说工坊后，此窗口会自动关闭。
echo.
call npm.cmd run dev
set "RESULT=%ERRORLEVEL%"
if "%RESULT%"=="0" exit /b 0
echo.
echo 启动失败，退出代码：%RESULT%。请查看上方错误信息。
pause
exit /b %RESULT%

:directory_error
echo 无法进入脚本所在的项目目录。
pause
exit /b 1

:node_missing
echo 未找到 Node.js，请先安装 Node.js 并将其加入 PATH。
pause
exit /b 1

:npm_missing
echo 未找到 npm.cmd，请检查 Node.js 安装和 PATH。
pause
exit /b 1

:dependencies_missing
echo 项目依赖不完整，请在本目录依次运行：
echo   npm.cmd ci --no-audit --no-fund
echo   npm.cmd run rebuild:native
pause
exit /b 1
