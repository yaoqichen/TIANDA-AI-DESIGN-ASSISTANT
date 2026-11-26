'use client';
import { useEffect, useState } from 'react';
import { apiFetch, DesktopConfig } from './api';

export function DesktopSettings({disabled}: {disabled: boolean}) {
  const [config, setConfig] = useState<DesktopConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [apiKey, setKey] = useState('');
  const [quality, setQuality] = useState('high');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    window.tianda?.getSettings().then(value => {
      setConfig(value); setQuality(value.quality); setOpen(!value.configured);
    }).catch(() => setMessage('设置读取失败，请重启软件。'));
  }, []);
  if (!config) return null;
  async function save() {
    setBusy(true); setMessage('');
    try {
      const value = await window.tianda!.saveSettings({apiKey, quality});
      setConfig(value); setKey(''); setMessage('设置已保存，下次生成时生效。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '保存失败'); }
    finally { setBusy(false); }
  }
  async function check() {
    setBusy(true); setMessage('正在检查连接…');
    try { setMessage((await (await apiFetch('/check-connection', {method: 'POST'})).json()).message); }
    catch (error) { setMessage(error instanceof Error ? error.message : '连接失败'); }
    finally { setBusy(false); }
  }
  return <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-700">天达 V3 · Image 2.5 · {config.configured ? '已配置密钥' : '首次使用请配置 API 密钥'}</p>
      <button type="button" className="font-semibold text-blue-700" onClick={() => setOpen(!open)}>软件设置{open ? ' −' : ' +'}</button>
    </div>
    {open && <div className="mt-4 grid gap-4">
      <label className="text-sm">OpenAI API 密钥
        <input aria-label="OpenAI API 密钥" type="password" autoComplete="off" className="input mt-2" value={apiKey} onChange={e => setKey(e.target.value)} placeholder={config.configured ? '留空保留现有密钥' : '输入 API 密钥'} disabled={busy || disabled}/>
      </label>
      <label className="text-sm">出图质量
        <select aria-label="出图质量" className="input mt-2" value={quality} onChange={e => setQuality(e.target.value)} disabled={busy || disabled}>
          <option value="low">快速草稿（low）</option><option value="medium">均衡（medium）</option><option value="high">精细（high，默认）</option>
        </select>
      </label>
      <p className="text-xs leading-6 text-slate-500">密钥使用 Windows 加密保存在本机当前账户下。生成需要联网，API 按使用量计费；更高质量通常需要更多时间和费用。修改设置前请等待当前生成完成。</p>
      <div className="flex gap-4">
        <button type="button" className="rounded-xl bg-blue-700 px-4 py-2 text-white disabled:opacity-40" disabled={busy || disabled || (!config.configured && !apiKey.trim())} onClick={save}>保存设置</button>
        <button type="button" className="rounded-xl border px-4 py-2 disabled:opacity-40" disabled={busy || disabled || !config.configured} onClick={check}>检查已保存的连接</button>
      </div>
      <p role="status" className="text-sm text-slate-700">{message}</p>
    </div>}
  </section>;
}
