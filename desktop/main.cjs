const { app, BrowserWindow, ipcMain, safeStorage, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const readline = require('node:readline');

const model = 'gpt-image-2.5-sunburst';
const token = crypto.randomBytes(32).toString('hex');
let child, window, origin, quitting = false;
let settings = {apiKey: '', quality: 'high'};
const studioSmoke = process.argv.includes('--studio-smoke-test');
const smoke = process.argv.includes('--smoke-test') || studioSmoke;
if (smoke) app.setPath('userData', path.join(app.getPath('temp'), 'tianda-smoke-profile'));

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function publicSettings() { return {configured: Boolean(settings.apiKey), quality: settings.quality, model}; }
function readSettings() {
  if (!fs.existsSync(settingsPath())) return;
  const saved = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  settings = {apiKey: safeStorage.decryptString(Buffer.from(saved.encryptedKey, 'base64')), quality: ['low','medium','high'].includes(saved.quality) ? saved.quality : 'high'};
}
function trusted(event) {
  if (!window || event.sender !== window.webContents || new URL(event.senderFrame.url).origin !== origin) throw new Error('不允许此来源访问设置。');
}
async function backendConfig(value) {
  const response = await fetch(`${origin}/desktop-config`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Tianda-Token': token}, body: JSON.stringify({api_key: value.apiKey, quality: value.quality}), signal: AbortSignal.timeout(10_000)});
  if (!response.ok) throw new Error('本地服务未能应用设置，请重新启动软件。');
}
async function startBackend() {
  const project = path.join(__dirname, '..');
  const buildPython = path.join(project, '.build-venv', 'Scripts', 'python.exe');
  const exe = app.isPackaged ? path.join(process.resourcesPath, 'backend', 'tianda-backend.exe') : fs.existsSync(buildPython) ? buildPython : path.join(project, 'backend', '.venv', 'Scripts', 'python.exe');
  const args = app.isPackaged ? [] : [path.join(project, 'backend', 'desktop_server.py')];
  const env = {...process.env, OPENAI_API_KEY: settings.apiKey, TIANDA_DESKTOP_TOKEN: token, TIANDA_IMAGE_QUALITY: settings.quality, TIANDA_DATA_DIR: path.join(app.getPath('userData'), 'studio'), PYTHONIOENCODING: 'utf-8'};
  if (studioSmoke && process.env.TIANDA_STUDIO_DATA) env.TIANDA_DATA_DIR = process.env.TIANDA_STUDIO_DATA;
  // A desktop package always talks to the official service, not an inherited proxy endpoint.
  delete env.OPENAI_BASE_URL;
  delete env.OPENAI_ORG_ID;
  delete env.OPENAI_PROJECT_ID;
  if (!app.isPackaged) env.TIANDA_STATIC_DIR = path.join(project, 'out');
  child = spawn(exe, args, {env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
  const logPath = path.join(app.getPath('userData'), 'backend.log');
  fs.mkdirSync(app.getPath('userData'), {recursive: true});
  const log = fs.createWriteStream(logPath, {flags: 'w'});
  child.stderr.pipe(log);
  child.on('exit', () => {
    log.end();
    if (!quitting) { dialog.showErrorBox('天达服务已停止', '请重新启动软件。诊断日志位于：\n' + logPath); app.quit(); }
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('本地服务启动超时。')), 45_000);
    const lines = readline.createInterface({input: child.stdout});
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('本地服务启动失败。')); });
    lines.on('line', line => {
      if (line.startsWith('TIANDA_PORT=')) { clearTimeout(timer); resolve(Number(line.slice(12))); }
    });
  });
  origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { const res = await fetch(`${origin}/health`, {headers: {'X-Tianda-Token': token}, signal: AbortSignal.timeout(1000)}); if (res.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('本地服务未能就绪。');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(async () => {
    try {
      try { readSettings(); } catch { dialog.showErrorBox('无法读取保存的密钥', '请在软件设置中重新输入。原设置文件不会随安装包分发。'); }
      await startBackend();
      window = new BrowserWindow({width: 1440, height: 960, minWidth: 900, minHeight: 650, show: !smoke, title: '天达 AI 设计助手', autoHideMenuBar: true, webPreferences: {preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !smoke, offscreen: smoke, additionalArguments: [`--tianda-token=${token}`]}});
      window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
      window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== origin) event.preventDefault(); });
      window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
      ipcMain.handle('settings:get', event => { trusted(event); return publicSettings(); });
      ipcMain.handle('settings:save', async (event, value) => {
        trusted(event);
        if (!value || typeof value.apiKey !== 'string' || value.apiKey.length > 512 || !['low','medium','high'].includes(value.quality)) throw new Error('设置格式不正确。');
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 密钥加密不可用，无法保存。');
        const next = {apiKey: value.apiKey.trim() || settings.apiKey, quality: value.quality};
        if (!next.apiKey) throw new Error('请输入 API 密钥。');
        const target = settingsPath();
        const temporary = target + '.tmp';
        fs.writeFileSync(temporary, JSON.stringify({encryptedKey: safeStorage.encryptString(next.apiKey).toString('base64'), quality: next.quality}), {mode: 0o600});
        await backendConfig(next);
        try { fs.renameSync(temporary, target); } catch (error) { await backendConfig(settings); throw error; }
        settings = next;
        return publicSettings();
      });
      await window.loadURL(origin);
      if (smoke) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        const output = process.env.TIANDA_SMOKE_OUTPUT;
        await require(studioSmoke ? './studio-smoke.cjs' : './smoke.cjs')({window, origin, token, settingsPath: settingsPath(), output});
        app.quit();
      }
    } catch (error) {
      quitting = true;
      if (smoke && process.env.TIANDA_SMOKE_OUTPUT) fs.writeFileSync(process.env.TIANDA_SMOKE_OUTPUT, JSON.stringify({error: error.message}));
      else dialog.showErrorBox('天达启动失败', error.message);
      app.exit(1);
    }
  });
}
app.on('before-quit', () => { quitting = true; if (child) { child.stdin.end(); child.kill(); } });
app.on('window-all-closed', () => app.quit());
