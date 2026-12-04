function safeStorageGet(key) {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function toTradeBase(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  return clean.endsWith('/trade/api') ? clean : `${clean}/trade/api`;
}

export function getTradeApiBases() {
  const configured = [
    window.API_BASE_URL,
    window.WF_API_BASE,
    safeStorageGet('API_BASE_URL'),
    safeStorageGet('WF_API_BASE'),
  ].map(toTradeBase).filter(Boolean);

  if (/(^|\.)wanderingfiction\.xyz$/.test(location.hostname)) {
    configured.push('https://api.wanderingfiction.xyz/trade/api');
  } else if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    configured.push('/trade/api');
    if (location.port !== '8788') {
      configured.push('http://127.0.0.1:8788/trade/api');
    }
  } else {
    configured.push('/trade/api');
  }

  return Array.from(new Set(configured));
}

let preferredBase = '';

export async function requestTradeApi(path, { payload, timeoutMs = 16_000, defaultError = '服务暂不可用，请稍后重试。' } = {}) {
  const candidates = getTradeApiBases();
  const ordered = preferredBase && candidates.includes(preferredBase)
    ? [preferredBase, ...candidates.filter((item) => item !== preferredBase)]
    : candidates;

  let lastNetworkError = null;
  for (const base of ordered) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const options = { signal: controller.signal, cache: 'no-store' };
      if (payload) {
        options.method = 'POST';
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(payload);
      }
      const response = await fetch(base + path, options);
      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      if (!response.ok && !isJson && [404, 405, 501].includes(response.status) && ordered.length > 1) {
        lastNetworkError = new Error(`HTTP ${response.status}`);
        continue;
      }
      const data = isJson ? await response.json().catch(() => ({})) : {};
      if (!response.ok) {
        const error = new Error(data.error || defaultError);
        error.status = response.status;
        throw error;
      }
      preferredBase = base;
      return data;
    } catch (error) {
      if (error.status) throw error;
      lastNetworkError = error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastNetworkError?.status
    ? lastNetworkError
    : new Error('连接未完成，请检查网络后重试。');
}
