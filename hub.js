(() => {
  'use strict';

  const site = window.WF_SITE_CONFIG;
  const byId = id => document.getElementById(id);
  const assistant = byId('assistantToggle');
  if (assistant && !assistant.hidden) {
    byId('hubAssistant').hidden = false;
    byId('hubAssistant').onclick = () => assistant.click();
  }

  // Use the shared session check. The hub has shortcuts, never a list of private titles.
  const resume = byId('resumeWork');
  function resumeWriting() {
    const owner = site.currentAccount();
    resume.hidden = !owner || owner === 'guest' || !site.safeStorageGet('wf_studio_last_v1:' + owner);
  }
  window.addEventListener('storage', e => {
    if (e.key === 'wf_studio_last_v1:' + site.currentAccount()) resumeWriting();
  });
  window.addEventListener('wf-account-check', () => { resume.hidden = true; });
  window.addEventListener('pagehide', () => { resume.hidden = true; });
  window.addEventListener('wf-session', ({ detail }) => {
    resumeWriting();
    const member = detail.loggedIn && !detail.emailBindRequired;
    for (const action of document.querySelectorAll('[data-sign-in]')) action.hidden = member;
    for (const action of document.querySelectorAll('[data-signed-in]')) action.hidden = !member;
  });

  // An optional passage should never block navigation or stay on a restored page.
  const fragment = byId('fragment');
  const link = byId('fragmentLink');
  const shuffle = byId('shuffle');
  const modes = fragment.querySelectorAll('[data-passage]');
  const status = byId('fragmentStatus');
  let generation = 0, mode = 'all', last = '';
  function clearPassage() {
    generation++;
    link.hidden = true;
    link.removeAttribute('href');
    byId('sentence').textContent = '';
    byId('source').textContent = '';
    status.textContent = '';
  }

  async function readPassage(filter = mode) {
    const initial = fragment.hidden;
    clearPassage();
    const request = generation;
    mode = filter;
    for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.passage === filter));
    const params = new URLSearchParams({ filter, except: last });
    shuffle.disabled = true;
    status.textContent = '正在翻阅…';
    try {
      const response = await fetch(site.getApiBases()[0] + '/wf/api/public/encounter?' + params, {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error();
      const { story, hasMore } = await response.json();
      if (request !== generation) return;
      shuffle.hidden = !hasMore;
      if (!story) {
        status.textContent = mode === 'open' ? '暂时没有空着的下一笔。' : '暂时没有公开的故事。';
        return;
      }
      last = story.id;
      byId('sentence').textContent = story.excerpt;
      byId('source').textContent = ['《' + story.title + '》第 ' + story.seq + ' 笔', story.byline,
        story.ai ? 'AI 辅助开篇' : '', story.sample ? '本机样篇' : ''].filter(Boolean).join('　·　');
      link.href = './shelf.html?story=' + encodeURIComponent(story.id);
      status.textContent = '';
      link.hidden = fragment.hidden = false;
    } catch {
      if (request !== generation || initial) return;
      status.textContent = '暂时无法翻阅，请重试。';
      shuffle.hidden = false;
    } finally {
      if (request === generation) shuffle.disabled = false;
    }
  }
  for (const button of modes) button.onclick = () => readPassage(button.dataset.passage);
  shuffle.onclick = () => readPassage();
  window.addEventListener('pagehide', () => { clearPassage(); fragment.hidden = true; last = ''; });
  window.addEventListener('pageshow', event => { if (event.persisted) readPassage(); });
  readPassage();
})();
