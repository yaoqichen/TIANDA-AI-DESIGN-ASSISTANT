@echo off
rem Launcher for Tianda AI Design Assistant (Windows)
rem Ensure this script is run from the project root by double-clicking the file.

:: Change to script directory (project root)
cd /d "%~dp0"

:: Ensure backend/.env exists
if not exist "backend\.env" (
  if exist "backend\.env.example" (
    copy "backend\.env.example" "backend\.env" >nul
    echo 已从 backend\.env.example 创建 backend\.env。请用文本编辑器打开 backend\.env 并填写您的 OPENAI_API_KEY，然后重新运行本脚本。
  ) else (
    echo 未找到 backend\.env.example，请将您的 OpenAI API Key 写入 backend\.env 后再运行。
  )
  pause
)

echo 启动后端（在新窗口）...
start "Tianda Backend" cmd /k "cd /d "%~dp0backend" && .\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000"

echo 启动前端（在新窗口）...
start "Tianda Frontend" cmd /k "cd /d "%~dp0" && npm.cmd run dev"

echo 等待服务启动...
timeout /t 4 /nobreak >nul

echo 打开浏览器 http://localhost:3000
start "" "http://localhost:3000"

echo 如果前端未在 3000 端口启动，请查看“Tianda Frontend”窗口中的输出以获取实际端口号。
exit /b 0
