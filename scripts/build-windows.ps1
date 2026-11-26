$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
function Run-Checked([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Build step failed: $Exe" }
}
$buildPython = Join-Path $projectRoot '.build-venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $buildPython)) { Run-Checked 'py' @('-3.13', '-m', 'venv', '.build-venv') }
Run-Checked $buildPython @('-m', 'pip', 'install', '-r', 'backend/requirements.txt', '-c', 'backend/build-constraints.txt', 'pyinstaller==6.19.0')
Run-Checked 'npm.cmd' @('ci')
if (!(Test-Path -LiteralPath 'node_modules/electron/dist/electron.exe')) {
    try { Run-Checked 'node' @('node_modules/electron/install.js') }
    catch { Run-Checked $buildPython @('scripts/download-electron.py') }
}
Run-Checked 'npm.cmd' @('run', 'build')
Run-Checked $buildPython @('-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--name', 'tianda-backend', '--distpath', 'build/backend', '--workpath', 'build/pyinstaller', '--specpath', 'build', '--paths', (Join-Path $projectRoot 'backend'), '--add-data', ((Join-Path $projectRoot 'out') + ';web'), '--collect-all', 'uvicorn', 'backend/desktop_server.py')
Run-Checked 'npx.cmd' @('electron-builder', '--win', '--x64')
$releaseVersion = (Get-Content -Raw package.json | ConvertFrom-Json).version
Get-FileHash -Algorithm SHA256 -LiteralPath "release/Tianda-Setup-$releaseVersion.exe" | Format-List
