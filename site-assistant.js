(() => {
  'use strict';

  if (window.__WF_SITE_ASSISTANT__) return;
  window.__WF_SITE_ASSISTANT__ = true;

  // Do not attribute unscoped v1 conversations to the next signed-in person.
  let account = window.WF_SITE_CONFIG?.currentAccount?.() || null;
  const storageKey = () => account && account !== 'guest' ? 'wf_site_assistant_history_v2:' + account : null;
  let chatVersion = 0;
  const MAX_STORED_MESSAGES = 24;
  const MAX_HISTORY_MESSAGES = 8;
  const MAX_MESSAGE_LENGTH = 1200;
  const apiBases = window.WF_SITE_CONFIG?.getApiBases
    ? window.WF_SITE_CONFIG.getApiBases()
    : (() => {
        const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        return Array.from(new Set([
          window.API_BASE_URL,
          window.WF_API_BASE,
          safeStorageGet('API_BASE_URL'),
          safeStorageGet('WF_API_BASE'),
          isLocal ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
        ].map((value) => String(value || '').trim().replace(/\/+$/, '')).filter(Boolean)));
      })();

  let conversation = null;
  let pending = false;
  let conversationRendered = false;

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function saveConversation() {
    if (!storageKey()) return;
    try {
      window.localStorage.setItem(
        storageKey(),
        JSON.stringify((conversation || []).slice(-MAX_STORED_MESSAGES))
      );
    } catch {
      // The assistant remains usable when storage is unavailable.
    }
  }

  function loadConversation() {
    if (!storageKey()) return [];
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey()) || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((message) => message && ['user', 'assistant'].includes(message.role))
        .map((message) => ({
          role: message.role,
          content: String(message.content || '').slice(0, MAX_MESSAGE_LENGTH),
        }))
        .filter((message) => message.content)
        .slice(-MAX_STORED_MESSAGES);
    } catch {
      return [];
    }
  }

  function ensureConversationLoaded() {
    if (conversation === null) conversation = loadConversation();
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const root = element('div', 'wfai-root');
  const panel = element('dialog', 'wfai-panel');
  panel.id = 'wfai-panel';
  panel.setAttribute('aria-label', 'WF AI 助手');

  const header = element('header', 'wfai-header');
  const heading = element('div', 'wfai-heading');
  heading.append(
    element('h2', 'wfai-title', 'WF AI 助手'),
    element('p', 'wfai-context', document.title || '网站使用指导')
  );
  const headerActions = element('div', 'wfai-header-actions');
  const clearButton = element('button', 'wfai-icon-button', '↺');
  clearButton.type = 'button';
  clearButton.title = '清空对话';
  clearButton.setAttribute('aria-label', '清空对话');
  const closeButton = element('button', 'wfai-icon-button', '×');
  closeButton.type = 'button';
  closeButton.title = '关闭助手';
  closeButton.setAttribute('aria-label', '关闭助手');
  headerActions.append(clearButton, closeButton);
  header.append(heading, headerActions);

  const messages = element('div', 'wfai-messages');
  messages.setAttribute('role', 'log');
  messages.setAttribute('aria-live', 'polite');
  messages.setAttribute('aria-relevant', 'additions');

  const composer = element('form', 'wfai-composer');
  const input = element('textarea', 'wfai-input');
  input.rows = 1;
  input.maxLength = MAX_MESSAGE_LENGTH;
  input.placeholder = '询问网站功能或操作方法';
  input.setAttribute('aria-label', '输入网站使用问题');
  const sendButton = element('button', 'wfai-send', '↑');
  sendButton.type = 'submit';
  sendButton.title = '发送';
  sendButton.setAttribute('aria-label', '发送问题');
  composer.append(input, sendButton);

  const launcher = document.getElementById('assistantToggle') || element('button', 'wfai-launcher', 'AI 助手');
  launcher.hidden = false;
  launcher.type = 'button';
  launcher.title = '打开 WF AI 助手';
  launcher.setAttribute('aria-label', '打开 WF AI 助手');
  launcher.setAttribute('aria-controls', panel.id);
  launcher.setAttribute('aria-expanded', 'false');

  panel.append(header, messages, composer);
  root.append(panel);
  if (!launcher.isConnected) root.append(launcher);
  document.body.append(root);

  function scrollToLatest() {
    window.requestAnimationFrame(() => {
      messages.scrollTop = messages.scrollHeight;
    });
  }

  function renderMessage(role, content, options = {}) {
    const row = element('div', `wfai-message wfai-message-${role}${options.error ? ' wfai-message-error' : ''}`);
    const bubble = element('div', 'wfai-bubble', content);
    row.append(bubble);
    messages.append(row);
    scrollToLatest();
    return row;
  }

  function renderTyping() {
    const row = element('div', 'wfai-message wfai-message-assistant');
    row.setAttribute('aria-label', '助手正在回复');
    const bubble = element('div', 'wfai-bubble wfai-typing');
    bubble.append(element('span'), element('span'), element('span'));
    row.append(bubble);
    messages.append(row);
    scrollToLatest();
    return row;
  }

  function renderConversation() {
    ensureConversationLoaded();
    messages.replaceChildren();
    if (!conversation.length) {
      renderMessage('assistant', '你好，我可以解答 WF 各项功能和操作问题。');
      conversationRendered = true;
      return;
    }
    for (const message of conversation) {
      renderMessage(message.role, message.content);
    }
    conversationRendered = true;
  }

  function ensureConversationRendered() {
    if (!conversationRendered) renderConversation();
  }

  function addMessage(role, content) {
    ensureConversationLoaded();
    const safeContent = String(content || '').trim().slice(0, MAX_MESSAGE_LENGTH * 5);
    if (!safeContent) return;
    conversation.push({ role, content: safeContent });
    conversation = conversation.slice(-MAX_STORED_MESSAGES);
    saveConversation();
    renderMessage(role, safeContent);
  }

  function setOpen(open) {
    if (!open && panel.open) panel.close();
    root.classList.toggle('wfai-open', open);
    if (open && !panel.open) panel.showModal();
    if (!open) launcher.focus({ preventScroll: true });
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? '关闭 WF AI 助手' : '打开 WF AI 助手');
    launcher.title = open ? '关闭 WF AI 助手' : '打开 WF AI 助手';
    if (open) {
      ensureConversationLoaded();
      ensureConversationRendered();
      scrollToLatest();
      if (input.disabled) closeButton.focus();
      else input.focus();
    }
  }

  function setPending(value) {
    pending = value;
    input.disabled = value;
    sendButton.disabled = value;
  }

  async function requestAnswer(question, history) {
    let lastNetworkError = null;
    for (const base of apiBases) {
      try {
        const response = await (window.WF_SITE_CONFIG?.accountFetch || fetch)(`${base}/wf/api/assistant/chat`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            history,
            page: {
              path: window.location.pathname,
              title: document.title || '',
            },
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(data.error || 'AI 助手暂时不可用');
          error.isResponseError = true;
          throw error;
        }
        if (!data.answer) {
          const error = new Error('AI 助手暂时没有返回内容');
          error.isResponseError = true;
          throw error;
        }
        return String(data.answer);
      } catch (error) {
        if (error.accountMismatch) throw error;
        if (error.isResponseError) throw error;
        lastNetworkError = error;
      }
    }
    throw lastNetworkError || new Error('暂时无法连接助手');
  }

  window.addEventListener('wf-account', event => {
    if (event.detail === account) return;
    const switching = account !== null;
    account = event.detail;
    ++chatVersion;
    setPending(false);
    conversation = null;
    conversationRendered = false;
    messages.replaceChildren();
    if (switching) {
      input.value = '';
      input.style.height = '';
      if (root.classList.contains('wfai-open')) setOpen(false);
    } else if (root.classList.contains('wfai-open')) renderConversation();
  });

  async function submitQuestion() {
    if (pending) return;
    const version = chatVersion;
    const question = input.value.trim();
    if (!question) return;
    ensureConversationLoaded();
    const history = conversation.slice(-MAX_HISTORY_MESSAGES);
    input.value = '';
    input.style.height = '';
    addMessage('user', question);
    setPending(true);
    const typing = renderTyping();
    try {
      const answer = await requestAnswer(question, history);
      if (version !== chatVersion) return;
      typing.remove();
      addMessage('assistant', answer);
    } catch (error) {
      if (version !== chatVersion) return;
      typing.remove();
      renderMessage(
        'assistant',
        error?.message || '暂时无法连接助手，请稍后再试。',
        { error: true }
      );
    } finally {
      if (version !== chatVersion) return;
      setPending(false);
      if (root.classList.contains('wfai-open') && document.activeElement === document.body) input.focus();
    }
  }

  launcher.addEventListener('click', () => {
    setOpen(!root.classList.contains('wfai-open'));
  });
  closeButton.addEventListener('click', () => setOpen(false));
  panel.addEventListener('cancel', (event) => {
    event.preventDefault();
    setOpen(false);
  });
  panel.addEventListener('click', (event) => {
    if (event.target !== panel) return;
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) setOpen(false);
  });
  clearButton.addEventListener('click', () => {
    if (conversation.length && !confirm('清空当前助手对话？清空后无法恢复。')) return;
    ++chatVersion;
    setPending(false);
    conversation = [];
    saveConversation();
    renderConversation();
    input.focus();
  });
  composer.addEventListener('submit', (event) => {
    event.preventDefault();
    submitQuestion();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submitQuestion();
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 116)}px`;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing && panel.open &&
        (event.target === document || panel.contains(event.target))) {
      event.preventDefault();
      setOpen(false);
    }
  });
})();
