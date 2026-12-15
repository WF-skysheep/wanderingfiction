(() => {
  'use strict';

  function safeStorageGet(key) {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
  }

  const bases = window.WF_SITE_CONFIG?.getApiBases
    ? window.WF_SITE_CONFIG.getApiBases()
    : (() => {
        const local = ['localhost', '127.0.0.1'].includes(location.hostname);
        return Array.from(new Set([
          window.API_BASE_URL,
          window.WF_API_BASE,
          safeStorageGet('API_BASE_URL'),
          safeStorageGet('WF_API_BASE'),
          local ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
        ].map((v) => String(v || '').trim().replace(/\/+$/, '')).filter(Boolean)));
      })();

  const dialog = document.createElement('dialog');
  dialog.className = 'entry-notices';
  dialog.setAttribute('aria-labelledby', 'entry-notices-title');
  dialog.innerHTML = '<h2 id="entry-notices-title">新消息</h2><div class="entry-notices-list"></div><p role="status"></p><div class="entry-notices-actions"><button type="button" data-later>稍后再看</button><button type="button" data-read>全部标为已读</button></div>';
  document.body.append(dialog);
  const list = dialog.querySelector('.entry-notices-list');
  const read = dialog.querySelector('[data-read]');
  const status = dialog.querySelector('[role=status]');
  let generation = 0;

  async function api(path, method = 'GET') {
    let lastError = null;
    for (const base of bases) {
      try {
        const response = await fetch(`${base}/wf/api/${path}`, {
          method,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) {
          const error = new Error('请求失败');
          error.isHttpError = true;
          throw error;
        }
        return await response.json();
      } catch (error) {
        if (error.isHttpError) throw error;
        lastError = error;
      }
    }
    throw lastError || new Error('请求失败');
  }

  async function check() {
    const id = ++generation;
    try {
      const me = await api('auth/me');
      if (id !== generation) return;
      // 未绑定邮箱的用户会被业务门禁 403 拦下，这里直接静默，避免触发 /wf/api/messages
      if (!me.loggedIn || me.emailBindRequired || !me.unreadCount) { dialog.close(); return; }
      dialog.querySelector('h2').textContent = `你有 ${me.unreadCount} 条未读消息`;
      list.replaceChildren();
      status.textContent = '正在读取消息…';
      if (!dialog.open) dialog.showModal();
      const { messages } = await api('messages');
      if (id !== generation) return;
      for (const message of messages.filter(item => !item.isRead)) {
        const title = document.createElement('strong');
        title.textContent = message.title || '站内消息';
        const body = document.createElement('p');
        body.textContent = message.content;
        list.append(title, body);
      }
      status.textContent = '';
    } catch { if (id === generation && dialog.open) status.textContent = '消息暂时无法加载，请稍后再看。'; }
  }

  dialog.querySelector('[data-later]').onclick = () => dialog.close();
  read.onclick = async () => {
    read.disabled = true;
    try {
      await api('messages/mark-all-read', 'POST');
      dialog.close();
      window.dispatchEvent(new Event('wf-notices-read'));
    } catch { status.textContent = '未能标记为已读，请重试。'; }
    finally { read.disabled = false; }
  };
  window.addEventListener('pageshow', check);
  window.addEventListener('pagehide', () => { generation++; dialog.close(); list.replaceChildren(); });
  window.addEventListener('wf-signed-in', check);
})();
