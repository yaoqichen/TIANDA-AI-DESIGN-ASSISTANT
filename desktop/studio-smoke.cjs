// Uses a copy of real integration-test history. Edit POSTs are intercepted, so UI tests incur no API charges.
const fs = require('node:fs');
module.exports = async ({window, origin, token, output}) => {
  const wc = window.webContents;
  const run = code => wc.executeJavaScript(code);
  const tick = () => new Promise(resolve => setTimeout(resolve, 180));
  const assert = (ok, message) => {if (!ok) throw new Error(message);};
  const waitFor = async expression => {
    for (let i=0;i<100;i++) {if (await run(expression)) return; await tick();}
    throw new Error('UI did not reach expected state: '+expression);
  };
  const api = async route => (await fetch(origin+route, {headers:{'X-Tianda-Token':token}})).json();
  const projects = await api('/studio/projects');
  const summary = projects.find(p=>p.title==='V3 真实接口验收');
  assert(summary,'Seeded project missing');
  const project = await api('/studio/projects/'+summary.id);
  assert(project.versions.length>=4,'Seed needs root, local, tone, and room versions');
  const [root, local, tone, room] = project.versions;
  const errors=[];
  wc.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message);});
  await run(`document.querySelector('[data-testid="studio-open"]').click()`);
  await waitFor(`document.querySelector('select[aria-label="已保存的项目"] option[value="${project.id}"]') !== null`);
  await run(`(()=>{const s=document.querySelector('select[aria-label="已保存的项目"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${JSON.stringify(project.id)});s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('[data-testid="version-1"]') && !document.querySelector('[data-testid="version-1"]').disabled`);
  await run(`document.querySelector('[data-testid="version-1"]').click()`);
  await waitFor(`document.querySelector('[data-testid="version-1"]').classList.contains('is-active') && !document.querySelector('[data-testid="version-1"]').disabled`);
  await run(`(()=>{const old=window.fetch;window.__studioCalls=[];window.fetch=async(url,options)=>{if(String(url).endsWith('/edit')){const payload=JSON.parse(options.body);window.__studioCalls.push({url,payload});const ids=${JSON.stringify({local:local.id,tone:tone.id,room:room.id})};return new Response(JSON.stringify({project_id:${JSON.stringify(project.id)},version_id:ids[payload.mode]}),{status:200,headers:{'Content-Type':'application/json'}});}return old(url,options);};})()`);
  async function drag(x0,y0,x1,y1) {
    const rect = await run(`(()=>{const r=document.querySelector('[data-testid="selection-canvas"]').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
    const x=Math.round(rect.x+rect.w*x0),y=Math.round(rect.y+rect.h*y0),endX=Math.round(rect.x+rect.w*x1),endY=Math.round(rect.y+rect.h*y1);
    wc.sendInputEvent({type:'mouseMove',x,y});
    wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});
    wc.sendInputEvent({type:'mouseMove',x:endX,y:endY,button:'left'});
    wc.sendInputEvent({type:'mouseUp',x:endX,y:endY,button:'left',clickCount:1});
    await tick();
  }
  // Real pointer events exercise image-coordinate conversion and multi-selection.
  await run(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='清空选区')?.click()`);
  await tick();
  await drag(.15,.20,.40,.45);await drag(.60,.25,.82,.65);
  await waitFor(`document.querySelectorAll('.studio-region').length===2`);
  await run(`(()=>{const areas=document.querySelectorAll('.studio-region textarea');['修正床的形状','柜子保持贴墙'].forEach((text,i)=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(areas[i],text);areas[i].dispatchEvent(new Event('input',{bubbles:true}));});})()`);
  await tick();
  if(output) fs.writeFileSync(output+'.local.png',(await wc.capturePage()).toPNG());
  await run(`document.querySelector('[data-testid="studio-generate"]').click()`);
  await waitFor(`document.querySelector('[data-testid="version-2"]').classList.contains('is-active') && !document.querySelector('[data-testid="studio-generate"]').disabled`);
  const saved = await api('/studio/versions/'+root.id);
  assert(saved.draft.local_regions.length===2,'Annotations not saved before editing');
  assert(saved.draft.local_regions[1].note==='柜子保持贴墙','Per-region notes not persisted');
  assert(Math.abs(saved.draft.local_regions[0].x-.15)<.01,'Selection x coordinate incorrect');
  await run(`Array.from(document.querySelectorAll('[role="tab"]')).find(b=>b.textContent==='风格色调').click()`);
  await run(`(()=>{const s=document.querySelector('select[aria-label="目标色调"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'cool');s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await tick();if(output)fs.writeFileSync(output+'.tone.png',(await wc.capturePage()).toPNG());
  await run(`document.querySelector('[data-testid="studio-generate"]').click()`);
  await waitFor(`document.querySelector('[data-testid="version-3"]').classList.contains('is-active') && !document.querySelector('[data-testid="studio-generate"]').disabled`);
  await run(`Array.from(document.querySelectorAll('[role="tab"]')).find(b=>b.textContent==='房间 3D').click()`);
  await drag(.12,.08,.85,.85);
  await run(`document.querySelector('[data-testid="studio-generate"]').click()`);
  await waitFor(`document.querySelector('[data-testid="version-4"]').classList.contains('is-active') && !document.querySelector('[data-testid="studio-generate"]').disabled`);
  assert(await run(`Array.from(document.querySelectorAll('[role="tab"]')).find(b=>b.textContent==='房间 3D').disabled`),'Perspective version incorrectly permits another room extraction');
  const calls=await run('window.__studioCalls');
  assert(calls.length===3 && calls[0].payload.regions.length===2 && calls[1].payload.tone==='cool' && calls[2].payload.regions.length===1,'Edit payloads incorrect');
  assert(calls[1].url.includes(local.id) && calls[2].url.includes(tone.id),'Edits are not chained to current version');
  if(output)fs.writeFileSync(output+'.room.png',(await wc.capturePage()).toPNG());
  await run(`document.querySelector('[aria-label="关闭图片工作台"]').click()`);
  await waitFor(`!document.querySelector('.studio-dialog')`);
  await run(`document.querySelector('[data-testid="studio-open"]').click()`);
  await waitFor(`document.querySelector('[data-testid="version-1"]') && !document.querySelector('[data-testid="version-1"]').disabled`);
  await run(`document.querySelector('[data-testid="version-1"]').click()`);
  await waitFor(`document.querySelectorAll('.studio-region').length===2 && !document.querySelector('[data-testid="studio-generate"]').disabled`);
  assert(await run(`document.querySelectorAll('.studio-region textarea')[1].value==='柜子保持贴墙'`),'Saved annotation lost when returning to original');
  // Zoom maintains normalized selections; inspect native rectangle alignment again.
  await run(`document.querySelector('[aria-label="放大图片"]').click()`);
  await tick();
  assert(await run(`document.querySelectorAll('.studio-selection rect').length===2`),'Zoom lost selections');
  const result={ok:true,project:project.id,multipleRegions:true,notesPersisted:true,chain: calls.map(c=>({mode:c.payload.mode,source:c.url,regions:c.payload.regions})),tone:'cool',perspectiveBranch:true,historyRestored:true,consoleErrors:errors};
  assert(errors.length===0,'Renderer errors: '+errors.join(';'));
  if(output)fs.writeFileSync(output,JSON.stringify(result,null,2));
};
