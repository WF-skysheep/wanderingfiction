(() => {
  'use strict';
  const root = document.documentElement;
  const q = selector => document.querySelector(selector);
  let active;
  const state = new MutationObserver(() => {
    if (active && (!active.isConnected || active.closest('[hidden], .hidden, dialog:not([open])'))) reset();
  });

  function mark(area, enabled) {
    area.classList.toggle('wf-focused', enabled);
    for (const button of area.querySelectorAll('[data-focus]')) {
      button.textContent = enabled ? '退出专注' : '专注';
      button.setAttribute('aria-pressed', String(enabled));
      button.title = enabled ? '退出专注（Esc）' : '进入专注模式';
      if (button.dataset.focus === 'exit') button.hidden = !enabled;
      if (button.dataset.focus === 'enter') button.hidden = enabled;
    }
  }
  function reset() {
    if (!active) return;
    state.disconnect();
    mark(active, false);
    delete root.dataset.wfFocus;
    active = null;
  }
  function toggle(area) {
    const enter = area !== active;
    reset();
    if (enter) {
      active = area;
      root.dataset.wfFocus = 'true';
      mark(area, true);
      for (let node = area; node && node !== document.body; node = node.parentElement) {
        state.observe(node, { attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
      }
    }
    if (area.id === 'editorBlock') area.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  function button(kind = '') {
    const control = document.createElement('button');
    control.dataset.focus = kind;
    control.type = 'button';
    control.className = 'ghost';
    return control;
  }
  function attach(area) {
    if (!area) return;
    mark(area, false);
    for (const control of area.querySelectorAll('[data-focus]')) {
      // Keep the editor node, current selection and software keyboard intact.
      control.addEventListener('mousedown', event => event.preventDefault());
      control.addEventListener('click', () => {
        const keyboard = document.activeElement === control;
        toggle(area);
        if (keyboard && control.hidden) area.querySelector('[data-focus]:not([hidden])')?.focus({ preventScroll: true });
      });
    }
  }
  attach(q('#openBook'));
  attach(q('#thingEditor'));
  attach(q('#thingDetail'));
  if (q('#readerMask')) {
    q('#readerMeta').before(button('enter'));
    q('#readerClose').before(button('exit'));
    attach(q('#readerMask'));
  }
  if (q('#composerMask')) {
    q('#openingOptions').append(button('enter'));
    q('#composerClose').before(button('exit'));
    attach(q('#composerMask'));
  }
  if (q('#editorBlock')) {
    q('#reviewPrompt').before(button());
    attach(q('#editorBlock'));
  }

  // Each replacement of a project creates a new continuation dialog.
  function relay() {
    if (active && !active.isConnected) reset();
    const dialog = q('.continuation-dialog');
    if (!dialog || dialog.querySelector('[data-focus]')) return;
    dialog.querySelector('.focus-editor-head .mode-control').before(button());
    attach(dialog);
  }
  if (q('#projectDetail')) {
    relay();
    new MutationObserver(relay).observe(q('#projectDetail'), { childList: true });
  }
  addEventListener('keydown', event => {
    if (!active || event.key !== 'Escape' || event.isComposing) return;
    if ([...document.querySelectorAll('dialog[open]')].some(dialog => dialog !== active)) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(active);
  }, true);
  addEventListener('wf-account', reset);
  addEventListener('pagehide', reset);
})();
