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
  const context = element('p', 'wfai-context');
  heading.append(element('h2', 'wfai-title', 'WF AI 助手'), context);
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
  messages.tabIndex = 0;
  messages.setAttribute('role', 'log');
  messages.setAttribute('aria-label', '助手对话');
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

  // 只记住本页面板的阅读位置。用可见消息定位，避免裁掉旧问答时带动正在看的内容。
  let closedView = null;
  function readingView() {
    if (!panel.open) return closedView;
    const top = messages.getBoundingClientRect().top;
    const row = [...messages.children].find(node => node.getBoundingClientRect().bottom > top);
    if (!row) return null;
    return {
      row,
      inset: row.getBoundingClientRect().top - top,
      atEnd: messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 16,
    };
  }

  function positionConversation(view, animate = false) {
    if (!panel.open) {
      closedView = view;
      return;
    }
    const last = messages.lastElementChild;
    if (!last) return;
    // 跨标签同步可能替换节点。仅当原消息仍在时保留该位置。
    const saved = view && (messages.contains(view.row) ? view.row : [...messages.children].find(
      row => row.className === view.row.className && row.textContent === view.row.textContent
    ));
    const row = saved || last;
    const offset = row.getBoundingClientRect().top - messages.getBoundingClientRect().top;
    // 短回答完整露出，超出一屏的回答从第一行开始。
    const top = messages.scrollTop + offset - (saved ? view.inset : 10);
    messages.scrollTo({ top, behavior: !saved && animate ? 'auto' : 'instant' });
  }

  function renderMessage(role, content, options = {}) {
    const row = element('div', `wfai-message wfai-message-${role}${options.error ? ' wfai-message-error' : ''}`);
    const bubble = element('div', 'wfai-bubble', content);
    row.append(bubble);
    messages.append(row);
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
    positionConversation(null);
    return row;
  }

  function renderConversation(view = null) {
    refreshConversation();
    messages.replaceChildren();
    if (!conversation.length) {
      renderMessage('assistant', '你好，我可以解答 WF 各项功能和操作问题。');
    } else {
      for (const message of conversation) renderMessage(message.role, message.content);
    }
    conversationRendered = true;
    positionConversation(view);
  }

  function ensureConversationRendered() {
    if (!conversationRendered) {
      const view = readingView();
      renderConversation(view?.atEnd ? null : view);
    }
  }

  // 软键盘可能只缩小 visualViewport，固定定位仍以布局视口为准。
  function fitPanel() {
    const viewport = window.visualViewport;
    if (!panel.open || !viewport) return;
    const adjust = Math.abs(viewport.scale - 1) < .01 && viewport.height < window.innerHeight - 1;
    const height = adjust ? Math.floor(viewport.height) + 'px' : '';
    const lift = adjust ? Math.max(0, Math.ceil(window.innerHeight - viewport.height - viewport.offsetTop)) + 'px' : '';
    if (panel.style.getPropertyValue('--wfai-visible') === height &&
        panel.style.getPropertyValue('--wfai-lift') === lift) return;
    const follow = readingView()?.atEnd;
    const followInput = input.scrollHeight - input.clientHeight - input.scrollTop <= 2;
    panel.style.setProperty('--wfai-visible', height);
    panel.style.setProperty('--wfai-lift', lift);
    if (followInput && input.value && input.selectionStart === input.value.length) input.scrollTop = input.scrollHeight;
    if (follow) positionConversation(null);
  }

  function setOpen(open) {
    if (!open && panel.open) {
      closedView = readingView();
      panel.close();
      window.visualViewport?.removeEventListener('resize', fitPanel);
      window.visualViewport?.removeEventListener('scroll', fitPanel);
      window.removeEventListener('resize', resizeInput);
    }
    root.classList.toggle('wfai-open', open);
    if (open && !panel.open) {
      context.textContent = document.title || '网站使用指导';
      panel.showModal();
    }
    if (!open) launcher.focus({ preventScroll: true });
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? '关闭 WF AI 助手' : '打开 WF AI 助手');
    launcher.title = open ? '关闭 WF AI 助手' : '打开 WF AI 助手';
    if (open) {
      fitPanel();
      window.visualViewport?.addEventListener('resize', fitPanel);
      window.visualViewport?.addEventListener('scroll', fitPanel);
      window.addEventListener('resize', resizeInput);
      refreshConversation();
      if (input.value) resizeInput();
      if (!pending && !conversationRendered) renderConversation(closedView?.atEnd ? null : closedView);
      else positionConversation(closedView);
      closedView = null;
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
    if (!panel.open) return;
    const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight <= 2;
    input.style.height = 'auto';
    if (input.value) input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
    // WebKit 在多行粘贴后可能仍停在首行。仅光标位于末尾时跟随输入。
    if (input.value && input.selectionStart === input.value.length) input.scrollTop = input.scrollHeight;
    if (follow) messages.scrollTo({ top: messages.scrollHeight, behavior: 'instant' });
  }

  function restoreQuestion(text, error) {
    input.value = text;
    resizeInput();
    renderConversation();
    if (error) {
      renderMessage('assistant', error, { error: true });
      positionConversation(null);
    }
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
    closedView = null;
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
      const view = readingView();
      const anchor = view?.atEnd ? null : view;
      if (conversationRendered) {
        // Append just the new reply so screen readers don't repeat the entire chat.
        typing.remove();
        renderMessage('assistant', answer);
        while (messages.childElementCount > MAX_STORED_MESSAGES) messages.firstElementChild.remove();
        positionConversation(anchor, true);
      } else renderConversation(anchor);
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
