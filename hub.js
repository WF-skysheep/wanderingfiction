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
  window.addEventListener('wf-session', ({ detail }) => {
    const member = detail.loggedIn && !detail.emailBindRequired;
    for (const action of document.querySelectorAll('[data-sign-in]')) action.hidden = member;
    for (const action of document.querySelectorAll('[data-signed-in]')) action.hidden = !member;
  });

  // An optional passage should never block navigation or stay on a restored page.
  const fragment = byId('fragment');
  const link = byId('fragmentLink');
  const shuffle = byId('shuffle');
  let generation = 0;
  function clearPassage() {
    generation++;
    fragment.hidden = true;
    shuffle.onclick = null;
    link.removeAttribute('href');
    byId('sentence').textContent = '';
    byId('source').textContent = '';
  }

  async function readPassage() {
    const request = ++generation;
    try {
      const response = await fetch(site.getApiBases()[0] + '/wf/api/public/stories?page=1', {
        cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return;
      const { stories } = await response.json();
      if (request !== generation) return;
      const pages = stories.filter(item => item.id && item.title && item.excerpt);
      if (!pages.length) return;
      let current = Math.floor(Math.random() * pages.length);
      function next() {
        const item = pages[current];
        byId('sentence').textContent = item.excerpt;
        byId('source').textContent = '《' + item.title + '》';
        link.href = './shelf.html?story=' + encodeURIComponent(item.id);
        current = (current + 1) % pages.length;
      }
      next();
      shuffle.hidden = pages.length < 2;
      shuffle.onclick = next;
      fragment.hidden = false;
    } catch {
      // All sections and direct links remain usable when reading is unavailable.
    }
  }
  window.addEventListener('pagehide', clearPassage);
  window.addEventListener('pageshow', event => { if (event.persisted) readPassage(); });
  readPassage();
})();
