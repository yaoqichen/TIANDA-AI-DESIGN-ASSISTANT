@echo off
rem First-time setup helper for Windows

cd /d "%~dp0"

echo 创建并激活后端虚拟环境（如果不存在）...
if not exist "backend\.venv" (
  py -3 -m venv backend\.venv
  echo 已创建虚拟环境 backend\.venv
) else (
  echo 虚拟环境 backend\.venv 已存在，跳过创建。
)

echo 安装后端依赖...
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

echo 安装前端依赖（可能需要一些时间）...
npm.cmd install

echo 安装完成。您现在可以双击 启动天达AI设计助手.bat 启动应用。
pause
