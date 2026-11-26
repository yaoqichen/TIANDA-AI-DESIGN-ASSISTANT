const fs = require('node:fs');
module.exports = async function smokeTest({window, origin, token, settingsPath, output}) {
  const errors = [];
  window.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
  const result = {};
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  result.unauthorized = (await fetch(`${origin}/health`)).status;
  assert(result.unauthorized === 403, 'Local API must reject requests without the token');
  result.health = await (await fetch(`${origin}/health`, {headers: {'X-Tianda-Token': token}})).json();
  assert(result.health.status === 'ok', 'Backend health check failed');
  result.initial = await window.webContents.executeJavaScript(`({title: document.title, text: document.body.innerText, bridge: Boolean(window.tianda)})`);
  assert(result.initial.bridge, 'Preload bridge missing');
  assert(result.initial.text.includes('天达 AI 设计前置助手'), 'Main UI missing');
  assert(result.initial.text.includes('软件设置'), 'Desktop settings missing');
  result.settings = await window.webContents.executeJavaScript(`window.tianda.saveSettings({apiKey:'test-smoke-key-not-real',quality:'medium'})`);
  assert(result.settings.configured && result.settings.quality === 'medium', 'Settings IPC failed');
  assert(!fs.readFileSync(settingsPath, 'utf8').includes('test-smoke-key-not-real'), 'Settings must not store the API key in plaintext');
  const changed = await (await fetch(`${origin}/health`, {headers: {'X-Tianda-Token': token}})).json();
  assert(changed.quality === 'medium' && changed.configured, 'Settings not applied to backend');
  await fetch(`${origin}/desktop-config`, {method: 'POST', headers: {'X-Tianda-Token': token,'Content-Type':'application/json'}, body: JSON.stringify({api_key:'',quality:'high'})});
  const missing = await fetch(`${origin}/full-generate`, {method:'POST',headers:{'X-Tianda-Token':token,'Content-Type':'application/json'},body:JSON.stringify({customerName:'',phoneNumber:'',communityName:'',roomType:'Bedroom',roomSize:'4m × 3m',roomShape:'Rectangle',doorPosition:'Bottom right',windowPosition:'Top wall',customerDescription:'一张床',floorplan_style:'high_end_3d'})});
  assert(missing.status >= 400, 'Missing key must fail instead of returning a mock');
  result.missingKey = await missing.json();
  result.form = await window.webContents.executeJavaScript(`(async () => {
    const tick = () => new Promise(resolve => setTimeout(resolve, 100));
    const set = (element, value) => {
      const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', {bubbles:true}));
    };
    const size = Array.from(document.querySelectorAll('select')).find(el => Array.from(el.options).some(option => option.value === 'Custom size'));
    set(size, 'Custom size'); await tick();
    set(document.querySelector('input[placeholder="宽度"]'), '4.2');
    set(document.querySelector('input[placeholder="长度"]'), '3.8');
    set(document.querySelector('textarea'), '卧室需要书桌和衣柜'); await tick();
    const original = window.fetch;
    let payload;
    window.fetch = async (url, options) => {
      if (String(url).endsWith('/full-generate')) { payload = JSON.parse(options.body); return new Response(JSON.stringify({detail:'部署测试：缺少密钥'}), {status:502,headers:{'Content-Type':'application/json'}}); }
      return original(url,options);
    };
    try {
      document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      await tick(); await tick();
      return {size:payload?.roomSize,errorVisible:document.body.innerText.includes('部署测试：缺少密钥'),mockVisible:document.body.innerText.includes('当前展示后端模拟结果')};
    } finally { window.fetch=original; }
  })()`);
  assert(result.form.size === '4.2m × 3.8m', 'Custom dimensions were not sent by the UI');
  assert(result.form.errorVisible && !result.form.mockVisible, 'UI must show failure instead of a simulated result');
  if (output) {
    const downloadPath = output + '.download.png';
    const downloaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Download did not finish')), 10_000);
      window.webContents.session.once('will-download', (_event, item) => {
        item.setSavePath(downloadPath);
        item.once('done', (_event, state) => {clearTimeout(timer); state === 'completed' ? resolve() : reject(new Error('Download failed'));});
      });
    });
    await window.webContents.executeJavaScript(`(() => { const a=document.createElement('a');a.href='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=';a.download='tianda-test.png';a.click(); })()`);
    await downloaded;
    result.download = fs.statSync(downloadPath).size > 0;
  }
  result.consoleErrors = errors;
  if (output) {
    fs.writeFileSync(output, JSON.stringify(result, null, 2));
    fs.writeFileSync(output + '.png', (await window.webContents.capturePage()).toPNG());
  }
};
