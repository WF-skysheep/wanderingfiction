(() => {
  'use strict';

  if (window.WF_SITE_CONFIG) return;

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function normalizeBase(value) {
    return String(value || '').trim().replace(/\/+$/, '');
  }

  function getApiBases() {
    const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    const candidates = [
      window.API_BASE_URL,
      window.WF_API_BASE,
      safeStorageGet('API_BASE_URL'),
      safeStorageGet('WF_API_BASE'),
      isLocal ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
    ];
    return Array.from(new Set(candidates.map(normalizeBase).filter(Boolean)));
  }

  window.WF_SITE_CONFIG = Object.freeze({
    safeStorageGet,
    getApiBases,
  });
})();
