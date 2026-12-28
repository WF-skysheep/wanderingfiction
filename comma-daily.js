// The existing apps own the draft, day and tab state. Only follow their rendered views.
(() => {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const mark = () => {
    const node = document.createElement('span');
    node.className = 'cf-comma';
    node.setAttribute('aria-hidden', 'true');
    return node;
  };

  function follow(nodes, refresh, content) {
    const observer = new MutationObserver(refresh);
    for (const node of nodes) {
      observer.observe(node, { attributeFilter: ['hidden', 'class'] });
    }
    if (content) observer.observe(content, { childList: true, subtree: true, attributeFilter: ['stroke-dasharray'] });
    refresh();
  }

  function init() {
    const root = document.documentElement;
    const day = byId('dayProgressLink');
    if (day) {
      const toolbar = day.closest('.day-toolbar');
      if (!toolbar || toolbar.querySelector('.cf-day-line')) return;
      const line = document.createElement('span');
      line.className = 'cf-day-line';
      line.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('span');
      fill.append(mark());
      line.append(fill);
      toolbar.append(line);
      // Use the same percentage as the mobile summary, including folded tasks.
      follow([byId('lifeApp'), byId('panel-day'), day], () => {
        const ring = day.querySelector('.ring-value');
        const value = Number.parseFloat(ring?.getAttribute('stroke-dasharray'));
        line.hidden = !!day.closest('.hidden, [hidden]') || !Number.isFinite(value);
        root.toggleAttribute('data-comma-in-page', !line.hidden);
        if (!line.hidden) fill.style.width = Math.max(0, Math.min(100, value)) + '%';
      }, day);
    }

    const editor = byId('draftEditor');
    if (editor) {
      const label = document.querySelector('label[for="draftEditor"]');
      if (!label || label.querySelector('.cf-comma')) return;
      label.append(mark());
      editor.placeholder = '接着写下去……';
      follow([byId('practiceApp'), byId('panel-write'), byId('workbench'), byId('editorBlock')], () => {
        root.toggleAttribute('data-comma-in-page', !editor.closest('.hidden, [hidden]'));
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
