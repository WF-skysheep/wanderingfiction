(() => {
  'use strict';
  const root = document.documentElement;
  const front = document.querySelector('.front');
  const brand = document.querySelector('.home-brand');
  const articles = [...front.querySelectorAll('[data-part]')];
  const paragraphs = [...front.querySelectorAll('.paragraph')];
  const back = document.getElementById('turnBack');
  const next = document.getElementById('turnForward');
  const credit = document.getElementById('fullStory');
  const meet = document.getElementById('meetStory');
  const size = document.getElementById('fontStep');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let part = 1;
  let moving;
  let paragraph = 0;
  let type = 1;
  const key = 'wf_sample_bowls_v1';
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (paragraphs[saved?.paragraph]) paragraph = saved.paragraph;
    if ([0, 1, 2].includes(saved?.type)) type = saved.type;
  } catch { /* Guest reading works with storage disabled. */ }
  function save() {
    try { localStorage.setItem(key, JSON.stringify({ paragraph, type })); } catch { /* Optional. */ }
  }
  function textSize() {
    size.textContent = '字号 · ' + ['小', '中', '大'][type];
    front.style.setProperty('--cf-size', ['17px', 'clamp(18px,2.18vw,22px)', '25px'][type]);
  }
  textSize();
  size.onclick = () => { type = (type + 1) % 3; textSize(); save(); };
  // Keep the illustrated picks in step with actual claims and completed stories.
  const site = window.WF_SITE_CONFIG;
  const samples = document.querySelector('.samples');
  const plates = [...samples.querySelectorAll('.plates a')];
  let edition = 0;
  function resetPicks() {
    edition++;
    samples.hidden = true;
    meet.href = 'wf.html#plaza';
  }
  async function refreshPicks() {
    const owner = site.currentAccount();
    if (!owner || owner === 'guest' || root.dataset.commaPreview !== 'local') return resetPicks();
    const current = ++edition;
    try {
      const response = await site.accountFetch('/wf/api/community/plaza', {
        credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error('No plaza access');
      const { openRelayProjects: open } = await response.json();
      if (current !== edition || site.currentAccount() !== owner) return;
      const ids = new Set(open.map(story => story.id));
      for (const link of plates) link.hidden = !ids.has(new URL(link.href).searchParams.get('project'));
      samples.hidden = plates.every(link => link.hidden);
      meet.href = open.length ? 'wf.html?project=' + encodeURIComponent(open[0].id) + '&read=1' : 'wf.html#plaza';
    } catch { if (current === edition) resetPicks(); }
  }
  window.addEventListener('wf-account', resetPicks);
  window.addEventListener('pagehide', resetPicks);
  window.addEventListener('wf-session', ({ detail }) => {
    if (detail.loggedIn && !detail.emailBindRequired) refreshPicks();
    else resetPicks();
  });
  if (site.currentAccount?.()) refreshPicks();

  function mark() {
    if (part === 1) return brand.querySelector('.cf-comma');
    if (part === 4) return paragraphs[paragraph].querySelector('.cf-comma');
    return articles[part - 1].querySelector('.cf-comma');
  }
  function relocate(change) {
    const start = mark().getBoundingClientRect();
    moving?.cancel();
    change();
    const dest = mark();
    if (motion.matches || !dest.animate) return;
    const end = dest.getBoundingClientRect();
    if (!start.width || !end.width) return;
    const x = start.left - end.left + (start.width - end.width) / 2;
    const y = start.top - end.top + (start.height - end.height) / 2;
    const from = 'translate(' + x + 'px,' + y + 'px) scale(' + start.width / end.width + ')';
    moving = dest.animate([{ transform: from }, { transform: 'none' }], {
      duration: 395, easing: 'cubic-bezier(.24,.78,.23,1)',
    });
  }
  const select = () => paragraphs.forEach((node, i) => node.setAttribute('aria-pressed', String(i === paragraph)));
  select();
  paragraphs.forEach((node, i) => {
    node.onclick = () => {
      if (getSelection()?.toString() || paragraph === i) return;
      relocate(() => { paragraph = i; select(); });
      save();
    };
  });

  function turn(to) {
    if (to < 1 || to > 4 || part === to) return;
    const old = part;
    const active = document.activeElement;
    const content = articles[to - 1];
    relocate(() => {
      part = to;
      front.dataset.chapter = String(to);
      root.toggleAttribute('data-comma-in-page', to !== 1);
      articles.forEach(item => { item.hidden = item !== content; });
      next.hidden = credit.hidden = to === 4;
      meet.hidden = to !== 4;
      back.hidden = to === 1;
      next.firstElementChild.textContent = to === 3 ? '读全文' : '下一笔';
      document.getElementById('storyLocation').textContent = '两碗饭 · ' +
        ['第一笔','第二笔','第三笔','全文'][to - 1] + '。' + content.innerText;
      if (scrollY > front.offsetTop) window.scrollTo({ top: 0, behavior: 'instant' });
    });
    if (front.contains(active) && !active.offsetHeight) {
      (to === 4 ? paragraphs[paragraph] : next).focus({ preventScroll: true });
    }
    if (!motion.matches) content.animate?.([{ opacity: .4 }, { opacity: 1 }], { duration: 260 });
    if (old === 4) save();
  }
  next.onclick = () => turn(part + 1);
  back.onclick = () => turn(part - 1);
  credit.onclick = () => turn(4);
  brand.addEventListener('click', event => {
    if (part === 1 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    turn(1);
  });
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      document.querySelector('dialog[open]') || (event.target !== document.body && !front.contains(event.target)) ||
      front.getBoundingClientRect().bottom < 80) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      turn(part + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  let start;
  front.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  front.addEventListener('touchend', event => {
    if (!start || event.touches.length || getSelection()?.toString()) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > Math.max(65, 2 * Math.abs(dy))) turn(part + (dx < 0 ? 1 : -1));
  }, { passive: true });
})();
