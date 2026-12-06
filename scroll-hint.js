// Only real vertical scrollports get a hint; the page itself and editable textareas are never masked.
(() => {
  const selector = '.project-brief-list,.modal,.collaboration-body,.continuation-comments-modal,.revision-modal,.revision-body,.community-body,.relay-reference-text,.reader-shell,.public-reader-body,.worldbook-list,.entry-list,.wfai-messages,.entry-notices-list,.stocks,#journal-days,.archive-list,.task-list,dialog:not(.continuation-dialog),select[size],select[multiple],[data-scroll-box]';
  const boxes = new Set();
  const pending = new Set();
  let frame = 0;
  function update() {
    frame = 0;
    const changes = [];
    for (const box of pending) {
      if (!box.isConnected) { resize.unobserve(box); boxes.delete(box); continue; }
      const canScroll = box.clientHeight > 0 && box.scrollHeight - box.clientHeight - box.scrollTop > 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(box).overflowY);
      changes.push([box, canScroll]);
    }
    pending.clear();
    for (const [box, on] of changes) box.toggleAttribute('data-scroll-more', on);
  }
  function schedule(box) {
    pending.add(box);
    if (!frame) frame = requestAnimationFrame(update);
  }
  const resize = new ResizeObserver(entries => entries.forEach(entry => schedule(entry.target)));
  function register(box) {
    if (!boxes.has(box)) { boxes.add(box); resize.observe(box); }
    schedule(box);
  }
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(selector)) register(node);
    node.querySelectorAll(selector).forEach(register);
  }
  scan(document.documentElement);
  new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'childList') for (const node of r.addedNodes) scan(node);
      if (r.type === 'attributes' && r.target.matches(selector)) register(r.target);
    }
    boxes.forEach(schedule);
  }).observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class','style','hidden','open','size','multiple']});
  document.addEventListener('scroll', e => { if (boxes.has(e.target)) schedule(e.target); }, {capture:true, passive:true});
  document.addEventListener('input', e => { if (boxes.has(e.target)) schedule(e.target); });
  const refresh = () => boxes.forEach(schedule);
  document.addEventListener('load', refresh, true);
  window.addEventListener('resize', refresh);
  window.addEventListener('pageshow', refresh);
  document.fonts?.ready.then(refresh);
})();
