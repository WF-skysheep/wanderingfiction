(() => {
  'use strict';

  if (window.__WF_SITE_ASSISTANT__) return;
  window.__WF_SITE_ASSISTANT__ = true;

  // Do not attribute unscoped v1 conversations to the next signed-in person.
  let account = window.WF_SITE_CONFIG?.currentAccount?.() || null;
  const storageKey = () => account && account !== 'guest' ? 'wf_site_assistant_history_v2:' + account : null;
  const REQUEST_TIMEOUT_MS = 40000; // Allow the server's 30s provider timeout and local fallback.
  const MAX_ANSWER_LENGTH = 6000;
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
  let savedHistory;
  let pending = null;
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
      const raw = JSON.stringify(conversation);
      window.localStorage.setItem(storageKey(), raw);
      savedHistory = raw;
    } catch {
      // The assistant remains usable when storage is unavailable.
    }
  }

  function parseConversation(raw) {
    try {
      const parsed = JSON.parse(raw || '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((message) => message && ['user', 'assistant'].includes(message.role))
        .map((message) => ({
          role: message.role,
          content: String(message.content || '').slice(0, message.role === 'assistant' ? MAX_ANSWER_LENGTH : MAX_MESSAGE_LENGTH),
        }))
        .filter((message) => message.content)
        .slice(-MAX_STORED_MESSAGES);
    } catch {
      return [];
    }
  }

  // Storage events can arrive after a send or after a page has been frozen.
  // Compare the current value before both sending and committing a reply.
  function refreshConversation() {
    if (conversation === null) conversation = [];
    const key = storageKey();
    if (!key) return;
    let raw;
    try { raw = window.localStorage.getItem(key); } catch { return; }
    if (raw === savedHistory) return;
    savedHistory = raw;
    conversation = parseConversation(raw);
    if (!conversation.length) discardRequest();
    conversationRendered = false;
  }

  function requestHistory() {
    // Old clients persisted questions before delivery. Only send complete turns.
    return conversation.filter((message, i, list) => message.role === 'user'
      ? list[i + 1]?.role === 'assistant' : list[i - 1]?.role === 'user')
      .slice(-MAX_HISTORY_MESSAGES)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE_LENGTH) }));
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

  let scrollFrame;
  function scrollToLatest() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null;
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
    row.setAttribute('role', 'status');
    row.setAttribute('aria-label', '助手正在回复');
    const bubble = element('div', 'wfai-bubble wfai-typing');
    bubble.append(element('span'), element('span'), element('span'));
    row.append(bubble);
    messages.append(row);
    scrollToLatest();
    return row;
  }

  function renderConversation() {
    refreshConversation();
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

  function setOpen(open) {
    if (!open && panel.open) panel.close();
    root.classList.toggle('wfai-open', open);
    if (open && !panel.open) panel.showModal();
    if (!open) launcher.focus({ preventScroll: true });
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? '关闭 WF AI 助手' : '打开 WF AI 助手');
    launcher.title = open ? '关闭 WF AI 助手' : '打开 WF AI 助手';
    if (open) {
      refreshConversation();
      if (!pending) ensureConversationRendered();
      if (input.value) resizeInput();
      scrollToLatest();
      if (input.disabled) sendButton.focus();
      else input.focus();
    }
  }

  function setPending(request) {
    pending = request;
    input.disabled = Boolean(request);
    sendButton.type = request ? 'button' : 'submit';
    sendButton.textContent = request ? '■' : '↑';
    sendButton.title = request ? '停止等待' : '发送';
    sendButton.setAttribute('aria-label', request ? '停止等待' : '发送问题');
  }

  function discardRequest() {
    if (!pending) return;
    const { timer, controller } = pending;
    clearTimeout(timer);
    setPending(null);
    controller.abort();
  }

  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 116)}px`;
  }

  function restoreQuestion(text, error) {
    renderConversation();
    if (error) renderMessage('assistant', error, { error: true });
    input.value = text;
    resizeInput();
    if (panel.open) input.focus();
  }

  async function requestAnswer(question, history, signal) {
    let lastNetworkError = null;
    for (const base of apiBases) {
      try {
        const response = await (window.WF_SITE_CONFIG?.accountFetch || fetch)(`${base}/wf/api/assistant/chat`, {
          method: 'POST',
          signal,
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
        if (typeof data.answer !== 'string' || !data.answer.trim()) {
          const error = new Error('AI 助手暂时没有返回内容');
          error.isResponseError = true;
          throw error;
        }
        return data.answer.trim().slice(0, MAX_ANSWER_LENGTH);
      } catch (error) {
        if (signal.aborted || error.accountMismatch) throw error;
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
    const interrupted = pending?.text;
    discardRequest();
    savedHistory = undefined;
    conversation = null;
    conversationRendered = false;
    messages.replaceChildren();
    if (switching) {
      input.value = '';
      input.style.height = '';
      if (root.classList.contains('wfai-open')) setOpen(false);
    } else if (interrupted) {
      restoreQuestion(interrupted, '登录状态已确认，请重新发送。');
    } else if (panel.open) renderConversation();
  });

  function syncHistory() {
    if (conversation === null || !storageKey()) return;
    refreshConversation();
    if (panel.open && !pending) ensureConversationRendered();
  }

  window.addEventListener('storage', event => {
    if (!storageKey() || (event.key !== null && event.key !== storageKey())) return;
    if (!event.newValue || event.newValue === '[]') {
      discardRequest();
      conversationRendered = false;
    }
    syncHistory();
  });
  window.addEventListener('pageshow', syncHistory);

  async function submitQuestion() {
    if (pending) return;
    const text = input.value;
    const question = text.trim();
    if (!question) return;
    refreshConversation();
    ensureConversationRendered();
    if (conversation.length) messages.querySelector('.wfai-message-error')?.remove();
    else messages.replaceChildren();
    input.value = '';
    input.style.height = '';
    renderMessage('user', question);
    const typing = renderTyping();
    const controller = new AbortController();
    const request = { controller, text, timer: setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) };
    setPending(request);
    try {
      const answer = await requestAnswer(question, requestHistory(), controller.signal);
      if (pending !== request) return;
      refreshConversation();
      if (pending !== request) {
        ensureConversationRendered();
        return;
      }
      conversation.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
      conversation = conversation.slice(-MAX_STORED_MESSAGES);
      saveConversation();
      if (conversationRendered) {
        // Append just the new reply so screen readers don't repeat the entire chat.
        typing.remove();
        renderMessage('assistant', answer);
        while (messages.childElementCount > MAX_STORED_MESSAGES) messages.firstElementChild.remove();
      } else renderConversation();
    } catch (error) {
      if (pending !== request) return;
      const message = controller.signal.aborted ? '等待回复超时，请重试。'
        : error.isResponseError || error.accountMismatch ? error.message : '暂时无法连接助手，请检查网络后重试。';
      restoreQuestion(text, message);
    } finally {
      clearTimeout(request.timer);
      if (pending === request) {
        setPending(null);
        if (panel.open && [document.body, panel, sendButton].includes(document.activeElement)) input.focus();
      }
    }
  }

  sendButton.addEventListener('click', event => {
    if (!pending) return;
    event.preventDefault();
    const { text } = pending;
    discardRequest();
    restoreQuestion(text);
  });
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
    refreshConversation();
    if ((conversation.length || pending) && !confirm('清空当前助手对话？清空后无法恢复。')) return;
    discardRequest();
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
  input.addEventListener('input', resizeInput);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing && panel.open &&
        (event.target === document || panel.contains(event.target))) {
      event.preventDefault();
      setOpen(false);
    }
  });
})();
