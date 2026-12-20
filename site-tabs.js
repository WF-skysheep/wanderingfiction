// 转屏或窗口高度变化可能让页头换行。只跟随刚好停在分区起点的视图。
(() => {
  'use strict';

  const app = document.querySelector('.module-nav[role=tablist]')?.parentElement;
  if (!app || typeof ResizeObserver !== 'function') return;

  const anchor = app.querySelector('[data-tab-anchor]');
  let previous;
  let approaching = false;

  function anchorOffset() {
    if (!anchor?.getClientRects().length) return null;
    const margin = parseFloat(getComputedStyle(anchor).scrollMarginTop) || 0;
    return window.scrollY + anchor.getBoundingClientRect().top - margin;
  }

  // 点击题目时先聚焦题首，再由浏览器平滑滚动。转屏可能直接中断这段滚动。
  if (anchor) {
    const stop = () => { approaching = false; };
    anchor.addEventListener('focus', () => { approaching = true; });
    anchor.addEventListener('blur', stop);
    for (const type of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
      document.addEventListener(type, stop, { capture: true, passive: true });
    }
    document.addEventListener('scrollend', () => {
      if (approaching && Math.abs(window.scrollY - anchorOffset()) <= 10) stop();
    });
  }

  const observer = new ResizeObserver(() => {
    const { width, top } = app.getBoundingClientRect();
    if (!width) {
      previous = null;
      return;
    }

    // 吸顶后的标签始终靠近 0，需用外层容器区分分区起点和已向下阅读的位置。
    const offset = window.scrollY + top;
    const reading = anchorOffset();
    const changed = previous && (width !== previous.width || Math.abs(offset - previous.offset) > 1);
    const focused = document.activeElement;
    if (changed && !focused?.matches('input, textarea, select, [contenteditable]') &&
        !document.querySelector('dialog[open], .modal-mask:not(dialog):not(.hidden)')) {
      const opening = approaching && focused === anchor;
      const atTitle = previous.reading !== null && Math.abs(window.scrollY - previous.reading) <= 10;
      if (reading !== null && (opening || atTitle) && (focused === anchor || !anchor.contains(focused))) {
        // 练笔题面另有 scroll-margin 和入场位移，题首与分区起点只跟随其一。
        anchor.scrollIntoView({ block: 'start', behavior: 'instant' });
      } else if (Math.abs(window.scrollY - previous.offset) <= 1 && Math.abs(top) > 1) {
        window.scrollTo({ top: offset, behavior: 'instant' });
      }
    }
    previous = { width, offset, reading };
  });
  observer.observe(app);
  // 题库增减会改变题首坐标，页头换行则可能不改变下方容器的尺寸。
  if (anchor) observer.observe(anchor.parentElement);
  for (const header of document.querySelectorAll('.home-header, .writing-page-banner')) {
    observer.observe(header, { box: 'border-box' });
  }
})();
