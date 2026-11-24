(() => {
  'use strict';

  if (window.__WF_SITE_ART__) return;
  window.__WF_SITE_ART__ = true;

  const steps = [
    { id: 'worldbook', phase: '造世', label: '设定', title: '流浪世界书', glyph: '✳', href: 'worldbook.html', note: '搭一座世界骨架' },
    { id: 'novel', phase: '续写', label: '小说', title: '流浪小说', glyph: '✎', href: 'wf.html', note: '把故事交给下一棒' },
    { id: 'paca', phase: '行动', label: 'PACA', title: 'PACA', glyph: '◇', href: 'paca.html', note: '把灵感变成今天' },
  ];
  const page = document.body?.dataset?.wfPage || '';
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Decorative preferences are optional.
    }
  }

  function escapeAttribute(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  }

  function isCurrent(step) {
    return page === step.id;
  }

  function stepLink(step, className = 'wf-art-node') {
    return `<a class="${className}${isCurrent(step) ? ' is-current' : ''}" href="${escapeAttribute(step.href)}" data-wf-art-step="${escapeAttribute(step.id)}" style="--wf-node-index:${steps.indexOf(step)}">
      <span class="wf-art-node-orbit" aria-hidden="true"></span>
      <span class="wf-art-node-glyph" aria-hidden="true">${step.glyph}</span>
      <span class="wf-art-node-copy"><strong>${step.label}</strong><small>${step.phase} · ${step.note}</small></span>
    </a>`;
  }

  function buildAtlas() {
    const moduleGrid = document.querySelector('[data-wf-page="home"] .module-grid');
    if (!moduleGrid || document.querySelector('.wf-art-atlas')) return;
    const atlas = document.createElement('section');
    atlas.className = 'wf-art-atlas';
    atlas.setAttribute('aria-labelledby', 'wfAtlasTitle');
    atlas.innerHTML = `
      <div class="wf-art-atlas-copy">
        <div class="wf-art-overline"><span class="wf-art-spark">✦</span> WANDERER'S FIELD NOTEBOOK <i>VOL. 03</i></div>
        <h2 id="wfAtlasTitle">三种漫游，<em>同一颗心。</em></h2>
        <p>把造世、续写与行动织成一张可回访的星图。每个入口都通向下一种可能。</p>
        <div class="wf-art-atlas-legend"><span><i></i> TODAY'S ROUTE</span><span>03 THREADS / 01 WORLD</span></div>
      </div>
      <div class="wf-art-atlas-stage" aria-label="WF 创作星图">
        <span class="wf-art-orbit wf-art-orbit-a" aria-hidden="true"></span>
        <span class="wf-art-orbit wf-art-orbit-b" aria-hidden="true"></span>
        <span class="wf-art-orbit wf-art-orbit-c" aria-hidden="true"></span>
        <span class="wf-art-atlas-sun" aria-hidden="true"><b>WF</b><small>WANDER<br>WITHIN</small></span>
        <span class="wf-art-constellation-line line-a" aria-hidden="true"></span>
        <span class="wf-art-constellation-line line-b" aria-hidden="true"></span>
        <span class="wf-art-constellation-line line-c" aria-hidden="true"></span>
        <span class="wf-art-constellation-line line-d" aria-hidden="true"></span>
        <span class="wf-art-constellation-line line-e" aria-hidden="true"></span>
        <div class="wf-art-atlas-nodes">${steps.map((step) => stepLink(step, 'wf-art-node wf-art-atlas-node')).join('')}</div>
        <div class="wf-art-atlas-caption"><span>follow the strange path</span><span>↗</span></div>
      </div>
    `;
    moduleGrid.before(atlas);
  }

  function buildChrome() {
    const root = document.createElement('div');
    root.className = 'wf-art-root';
    root.dataset.wfArtPage = page;
    root.innerHTML = `
      <div class="wf-art-chrome" aria-hidden="true">
        <span class="wf-art-brand"><b>WF</b><i>WANDERER'S FIELD NOTEBOOK / 03</i></span>
        <span class="wf-art-scan"><i></i> SIGNAL STABLE · ${escapeAttribute(page || 'home').toUpperCase()}</span>
      </div>
      <aside class="wf-art-dock" data-open="false">
        <button class="wf-art-dock-toggle" type="button" aria-expanded="false" aria-controls="wfArtDockPanel">
          <span class="wf-art-dock-seal" aria-hidden="true">✦</span>
          <span class="wf-art-dock-label"><b>创作星图</b><small>OPEN THE THREADS</small></span>
          <span class="wf-art-dock-arrow" aria-hidden="true">↗</span>
        </button>
        <section id="wfArtDockPanel" class="wf-art-dock-panel" aria-label="创作漫游入口" aria-hidden="true">
          <header class="wf-art-dock-head">
            <div><span>WF / ATLAS 03</span><strong>选择一条漫游线</strong></div>
            <button class="wf-art-close" type="button" aria-label="关闭创作星图">×</button>
          </header>
          <p class="wf-art-dock-intro">每个模块都是一扇门。你可以从任何地方进入，也可以沿着自己的顺序回来。</p>
          <nav class="wf-art-dock-grid" aria-label="创作导航">${steps.map((step) => stepLink(step)).join('')}</nav>
          <footer class="wf-art-dock-footer">
            <span><i></i> ROUTE MEMORY: LOCAL</span>
            <button class="wf-art-mode" type="button" data-mode="violet" aria-label="切换艺术配色">切换墨彩 · <b>VIOLET</b></button>
          </footer>
        </section>
      </aside>
    `;
    document.body.append(root);
    return root;
  }

  function decorateCards() {
    const selectors = [
      '.tile', '.card', '.panel', '.hero', '.project', '.project-brief', '.book-item',
      '.item-card', '.auth-gate', '.creator-workspace', '.top-strip', '.summary-strip',
    ];
    const seen = new Set();
    const cards = selectors.flatMap((selector) => [...document.querySelectorAll(selector)])
      .filter((card) => {
        if (seen.has(card) || card.closest('.wf-art-root')) return false;
        seen.add(card);
        return true;
      })
      .slice(0, 32);
    cards.forEach((card, index) => {
      card.classList.add('wf-art-card');
      card.dataset.wfArtIndex = String(index + 1).padStart(2, '0');
      card.style.setProperty('--wf-card-index', index);
      card.style.setProperty('--wf-card-tilt', `${index % 2 ? 0.65 : -0.65}deg`);
      if (reducedMotion) return;
      card.addEventListener('pointermove', (event) => {
        const rect = card.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 100;
        const y = ((event.clientY - rect.top) / Math.max(rect.height, 1)) * 100;
        card.style.setProperty('--wf-card-x', `${x}%`);
        card.style.setProperty('--wf-card-y', `${y}%`);
      }, { passive: true });
      card.addEventListener('pointerleave', () => {
        card.style.removeProperty('--wf-card-x');
        card.style.removeProperty('--wf-card-y');
      }, { passive: true });
    });
  }

  function wireMotion(root) {
    const revealables = [
      ...document.querySelectorAll('.wf-art-atlas, .wf-art-card'),
    ];
    revealables.forEach((element, index) => {
      element.classList.add('wf-art-reveal');
      element.style.setProperty('--wf-reveal-delay', `${Math.min(index * 70, 560)}ms`);
      element.style.setProperty('--wf-reveal-rotate', `${index % 2 ? 0.35 : -0.35}deg`);
    });

    if (reducedMotion || !('IntersectionObserver' in window)) {
      revealables.forEach((element) => element.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        currentObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });
    revealables.forEach((element) => observer.observe(element));
    root.__wfMotionObserver = observer;
  }

  function setMode(root, mode) {
    const modes = ['violet', 'ink', 'candy'];
    const next = modes.includes(mode) ? mode : 'violet';
    document.body.classList.remove(...modes.map((item) => `wf-art-mode-${item}`));
    document.body.classList.add(`wf-art-mode-${next}`);
    root.dataset.mode = next;
    const button = root.querySelector('.wf-art-mode');
    if (button) {
      const labels = { violet: 'VIOLET', ink: 'INK BLUE', candy: 'CANDY STATIC' };
      button.dataset.mode = next;
      button.innerHTML = `切换墨彩 · <b>${labels[next]}</b>`;
    }
    safeStorageSet('wf-art-mode', next);
  }

  function wireInteractions(root) {
    const dock = root.querySelector('.wf-art-dock');
    const toggle = root.querySelector('.wf-art-dock-toggle');
    const close = root.querySelector('.wf-art-close');
    const panel = root.querySelector('.wf-art-dock-panel');
    const mode = root.querySelector('.wf-art-mode');

    function setDockOpen(open) {
      dock.dataset.open = String(open);
      toggle.setAttribute('aria-expanded', String(open));
      panel.setAttribute('aria-hidden', String(!open));
      if (open) close.focus({ preventScroll: true });
      else toggle.focus({ preventScroll: true });
    }

    toggle.addEventListener('click', () => setDockOpen(dock.dataset.open !== 'true'));
    close.addEventListener('click', () => setDockOpen(false));
    mode.addEventListener('click', () => {
      const modes = ['violet', 'ink', 'candy'];
      const index = modes.indexOf(root.dataset.mode || 'violet');
      setMode(root, modes[(index + 1) % modes.length]);
    });
    document.addEventListener('click', (event) => {
      if (dock.dataset.open === 'true' && !dock.contains(event.target)) setDockOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dock.dataset.open === 'true') setDockOpen(false);
    });

    document.addEventListener('click', (event) => {
      const target = event.target.closest?.('button, .btn, .wf-art-node');
      if (!target || target.disabled || reducedMotion) return;
      const rect = target.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'wf-art-ripple';
      ripple.style.left = `${event.clientX - rect.left}px`;
      ripple.style.top = `${event.clientY - rect.top}px`;
      target.append(ripple);
      window.setTimeout(() => ripple.remove(), 700);
    });
  }

  function wireParallax(root) {
    if (reducedMotion || !window.matchMedia || window.matchMedia('(pointer: coarse)').matches) return;
    let frame = 0;
    let x = 50;
    let y = 50;
    document.addEventListener('pointermove', (event) => {
      x = (event.clientX / Math.max(window.innerWidth, 1)) * 100;
      y = (event.clientY / Math.max(window.innerHeight, 1)) * 100;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        root.style.setProperty('--wf-pointer-x', `${x}%`);
        root.style.setProperty('--wf-pointer-y', `${y}%`);
        frame = 0;
      });
    }, { passive: true });
  }

  function boot() {
    buildAtlas();
    const root = buildChrome();
    decorateCards();
    wireMotion(root);
    wireInteractions(root);
    wireParallax(root);
    root.dataset.motion = reducedMotion ? 'reduced' : 'full';
    setMode(root, safeStorageGet('wf-art-mode') || 'violet');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
