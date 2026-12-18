// 横竖屏切换会改变导航上方横幅的高度。只跟随刚好停在分区起点的视图。
(() => {
  'use strict';

  const app = document.getElementById('tabBar')?.parentElement;
  if (!app || typeof ResizeObserver !== 'function') return;

  let previous;
  new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (!width) {
      previous = null;
      return;
    }

    // 吸顶后的导航坐标始终接近 0，用外层容器区分分区起点和已向下阅读的位置。
    const top = app.getBoundingClientRect().top;
    const offset = window.scrollY + top;
    if (previous && width !== previous.width && Math.abs(window.scrollY - previous.offset) <= 1 &&
        Math.abs(top) > 1 && !document.activeElement?.matches('input, textarea, select, [contenteditable]') &&
        !document.querySelector('dialog[open], .modal-mask:not(.hidden)')) {
      window.scrollTo({ top: offset, behavior: 'instant' });
    }
    previous = { width, offset };
  }).observe(app);
})();
