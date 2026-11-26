export interface DesktopConfig {
  configured: boolean;
  quality: string;
  model: string;
}

declare global {
  interface Window {
    tianda?: {
      token: string;
      getSettings: () => Promise<DesktopConfig>;
      saveSettings: (settings: {apiKey: string; quality: string}) => Promise<DesktopConfig>;
    };
  }
}

export async function apiFetch(path: string, init: RequestInit = {}) {
  const desktop = window.tianda;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 550_000);
  try {
    const response = await fetch(`${desktop ? '' : 'http://localhost:8000'}${path}`, {
      ...init,
      headers: {...init.headers, ...(desktop ? {'X-Tianda-Token': desktop.token} : {})},
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(typeof body?.detail === 'string' ? body.detail : `请求失败（${response.status}），请检查输入和设置。`);
    }
    return response;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('等待超时，服务端可能仍在生成。请先检查用量，再决定是否重试。');
    }
    if (error instanceof TypeError) throw new Error('无法连接服务，请检查网络或重新启动软件。');
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
