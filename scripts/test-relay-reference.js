// Run with node scripts/test-relay-reference.js (CHROME_BIN overrides Chromium).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runNovelUi = require('./run-novel-ui');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

async function exercise() {
  const check = (value, label) => { if (!value) throw Error(label); };
  const tick = () => new Promise(r => setTimeout(r, 0));
  const user = {id:'writer',role:'user'};
  const lines = ['开篇 <b>文字</b>\n下一行', '第二段', '最后一段'].map((content, i) => ({id:`s${i}`, authorName:`作者${i}`, authorId:user.id, content, handoff:{progress:'旧交接'}, outlineNode:{title:'旧大纲'}}));
  lines[2].relayNote = '谁在敲门？<b>留个悬念</b>';
  const p = {id:'relay',name:'测试作品',currentWriterId:user.id,creatorId:user.id,status:'in_progress',continuations:lines};
  const requests = []; let restored;
  api = async (url, opts = {}) => {
    requests.push([url, opts.body]);
    if (url.endsWith('/continue') && opts.body.content) throw Error('模拟网络中断');
    if (url.includes('/draft?requestId=')) return {draft:null, publishedContinuationId:'s4'};
    if (url.endsWith('/draft') && !opts.method) return new Promise(resolve => {restored = resolve;});
    if (url.endsWith('/draft')) return {draft:opts.body};
    return {};
  };
  refreshProjectsAndWorkspace = async () => {};
  state.user = user; authVisible(true); state.projects = [p]; state.selectedProjectId = p.id;
  const show = () => {renderSelectedProjectDetail(); document.querySelector('.js-focus-write').click();};
  window.scrollTo(0, 180);
  const storyTop = window.scrollY;
  show();
  const q = selector => document.querySelector('#projectDetail '+selector);
  const editor = q('.js-content'), select = q('.relay-reference select'), toggle = q('.relay-reference-toggle');
  check(select && toggle, 'paragraph reference controls are present');
  check(!q('.line-outline,.handoff-note,.handoff-editor,.writing-outline-link,.writing-context'), 'no retired surfaces');
  check(editor.readOnly && q('.js-release-write').disabled,'await account before editing or releasing');
  restored({draft:{content:'旧草稿正文',handoff:{progress:'旧交接'},outlineNodeId:'old'}}); await tick();
  check(!editor.readOnly && editor.value === '旧草稿正文','restore body of legacy draft');
  check(q('.js-allow-public').checked && q('.js-relay-byline').value === '', 'default allows anonymous public reading');
  const visible = node => node.getBoundingClientRect().width > 0;
  const mobile = innerWidth < 720;
  check(mobile ? (visible(toggle) && !visible(select)) : (!visible(toggle) && visible(select)), 'responsive default disclosure');
  if (mobile) { toggle.focus(); check(document.activeElement === toggle && toggle.textContent.includes('查看上文'),'focusable disclosure'); toggle.click(); }
  else check(select.getBoundingClientRect().right <= editor.getBoundingClientRect().left,'reference left, editor right');
  const preview = q('.relay-reference-text');
  const incoming = q('.relay-reference .relay-incoming');
  check(visible(incoming) && incoming.querySelector('p').textContent === lines[2].relayNote && !incoming.querySelector('b'),
    'the latest author note is visible as plain text, outside the manuscript');
  check(visible(select) && select.options.length === 3 && preview.textContent === lines[2].content,'latest previous paragraph by default');
  editor.value = '新稿未发布'; editor.dispatchEvent(new Event('input')); editor.setSelectionRange(1,3);
  select.focus(); select.selectedIndex = 0; select.dispatchEvent(new Event('change'));
  check(incoming.hidden, 'a different paragraph never inherits the latest note');
  check(preview.textContent === lines[0].content && !preview.children.length, 'full selected text without HTML interpretation');
  if (mobile) {toggle.click(); check(!visible(select) && toggle.getAttribute('aria-expanded') === 'false','collapse');}
  check(q('.js-content') === editor && editor.value === '新稿未发布' && editor.selectionStart === 1 && editor.selectionEnd === 3,'preserve editor node, input and selection');
  check(JSON.parse(localStorage.getItem('wf_draft_writer_relay')).content === editor.value, 'local copy survives reference changes');
  // Overflow the continuation textarea and verify neither the textarea nor dialog gets masked/faded.
  const dialog = q('.continuation-dialog');
  const savedValue = editor.value;
  const longText = Array.from({length: 50}, (_, i) => `第${i + 1}行续写正文测试`).join(String.fromCharCode(10));
  editor.value = longText;
  editor.dispatchEvent(new Event('input', {bubbles: true}));
  editor.scrollTop = Math.max(0, editor.scrollHeight - editor.clientHeight - 24);
  editor.dispatchEvent(new Event('scroll'));
  if (!mobile) {
    preview.textContent = longText;
    preview.scrollTop = 0;
  }
  await new Promise(r => setTimeout(r, 80));
  check(editor.scrollHeight > editor.clientHeight, 'editor actually overflows for scroll-hint test');
  check(!editor.hasAttribute('data-scroll-more'), 'overflowing relay textarea must not receive data-scroll-more');
  check(getComputedStyle(editor).maskImage === 'none' && (getComputedStyle(editor).webkitMaskImage || 'none') === 'none', 'overflowing relay textarea must not fade bottom line');
  editor.setAttribute('data-scroll-more', '');
  check(getComputedStyle(editor).maskImage === 'none' && (getComputedStyle(editor).webkitMaskImage || 'none') === 'none', 'CSS defense-in-depth prevents textarea fade even with attribute');
  editor.removeAttribute('data-scroll-more');
  check(!dialog.hasAttribute('data-scroll-more') && getComputedStyle(dialog).maskImage === 'none', 'continuation dialog must not fade viewport bottom');
  if (mobile) {
    // A phone keyboard can shrink and then pan the visual viewport without a window resize.
    const viewport = window.visualViewport;
    const fit = async (height, offsetTop, event) => {
      Object.defineProperties(viewport, {
        height: {configurable: true, value: height},
        offsetTop: {configurable: true, value: offsetTop},
      });
      viewport.dispatchEvent(new Event(event));
      await new Promise(r => setTimeout(r, 50));
      const head = q('.focus-editor-head').getBoundingClientRect();
      const field = editor.getBoundingClientRect();
      const submit = q('.js-submit').getBoundingClientRect();
      check(head.top >= offsetTop - 1 && submit.bottom <= offsetTop + height + 1, 'keep return and submit above keyboard');
      if (height < 180) {
        const back = q('.js-close-write').getBoundingClientRect();
        check(submit.left > back.right && submit.bottom < field.top && field.height >= 45, 'one unobstructed line on a landscape phone ' + [submit.left,back.right,submit.bottom,field.top,field.height]);
      } else check(field.top >= head.bottom && field.height >= 90 && field.bottom <= submit.top, 'reserve writing space without overlap');
      check(q('.js-writing-toast').getBoundingClientRect().bottom <= offsetTop + height, 'the message follows the keyboard without sliding under it');
      dialog.scrollTop = 1000;
      check(!dialog.scrollTop && dialog.scrollHeight <= dialog.clientHeight + 1, 'no second scroll under the text');
      check(getComputedStyle(document.body).position === 'fixed', 'lock the story while writing');
      check(document.activeElement === editor && editor.value === longText, 'keep input and focus during viewport changes');
    };
    editor.focus();
    editor.setSelectionRange(longText.length, longText.length);
    editor.scrollTop = editor.scrollHeight;
    await fit(370, 0, 'resize');
    check(editor.scrollTop + editor.clientHeight >= editor.scrollHeight - 2, 'last line stays visible when the keyboard opens');
    editor.setSelectionRange(12, 17);
    editor.scrollTop = 40;
    await fit(370, 127, 'scroll');
    check(editor.selectionStart === 12 && editor.selectionEnd === 17 && editor.scrollTop === 40, 'panning preserves selection and reading position');
    await fit(286, 185, 'resize');
    if (innerWidth === 568) await fit(131, 65, 'resize');
    delete viewport.height;
    delete viewport.offsetTop;
    viewport.dispatchEvent(new Event('resize'));
    await new Promise(r => setTimeout(r, 50));
    check(q('.js-submit').getBoundingClientRect().bottom > innerHeight - 90, 'reclaim height on keyboard dismissal');
    // Tap a line that the keyboard would cover in the middle of a long draft.
    const row = 16;
    const pos = longText.split('\n').slice(0, row - 1).join('\n').length + 3;
    editor.setSelectionRange(pos, pos);
    editor.scrollTop = 0;
    await fit(360, 118, 'resize');
    const line = parseFloat(getComputedStyle(editor).lineHeight);
    const y = row * line + parseFloat(getComputedStyle(editor).paddingTop) - editor.scrollTop;
    check(y >= line && y < editor.clientHeight && editor.selectionStart === pos, 'visible caret in middle of draft before typing');
    toggle.click();
    check(visible(select) && !visible(editor), 'compact reference uses the available space');
    delete viewport.height;
    delete viewport.offsetTop;
    viewport.dispatchEvent(new Event('resize'));
    editor.focus();
    await fit(350, 80, 'resize');
    check(!visible(select) && toggle.getAttribute('aria-expanded') === 'false', 'typing below a reference cannot hide the editor');
    delete viewport.height;
    delete viewport.offsetTop;
    viewport.dispatchEvent(new Event('resize'));
  }
  if (!mobile) {
    check(preview.scrollHeight > preview.clientHeight && preview.hasAttribute('data-scroll-more') && getComputedStyle(preview).maskImage.includes('linear-gradient'), 'read-only reference pane keeps scroll hint');
    preview.textContent = lines[0].content;
  }
  const note = q('#relayNote');
  note.closest('details').open = true;
  note.value = '开门的是谁？';
  note.dispatchEvent(new Event('input'));
  check(JSON.parse(localStorage.getItem('wf_draft_writer_relay')).relayNote === note.value, 'save the note locally');
  check(visible(note) && note.maxLength === 160 && note.getBoundingClientRect().bottom < q('.js-submit').getBoundingClientRect().top,
    'note field fits above the actions');
  editor.value = '　第一行 \n 第二行';
  editor.dispatchEvent(new Event('input', {bubbles: true}));
  check(q('.js-word-count').firstChild.textContent === '6 / 12000 字', 'relay word count excludes whitespace and newlines');
  editor.value = savedValue;
  editor.dispatchEvent(new Event('input', {bubbles: true}));
  await tick(); await q('.js-release-write').onclick();
  check(!requests.some(([u])=>u.endsWith('/continue')), 'nonempty draft blocks release');
  await q('.js-submit').onclick();
  const submissions = requests.filter(([u]) => u.endsWith('/continue'));
  const submitted = submissions[0]?.[1];
  check(submissions.length === 1 && submitted.content === '新稿未发布' && /^[a-f0-9]{32}$/.test(submitted.requestId), 'submit content once with receipt');
  check(submitted.relayNote === note.value, 'submit the note separately from the text');
  check(submitted.publicReading?.approve === true && !submitted.publicReading.byline,'publication includes the choice, never the login name');
  check(requests.some(([u])=>u.endsWith('/draft?requestId=' + submitted.requestId)), 'verify missing response by receipt');
  check(!dialog.open && !localStorage.getItem('wf_draft_writer_relay'), 'confirmed submission clears matching draft');
  await tick();
  if (mobile) check(storyTop > 0 && window.scrollY === storyTop && getComputedStyle(document.body).position !== 'fixed', 'restore story position after submit');
  show(); restored({draft:null}); await tick(); await q('.js-release-write').onclick();
  check(requests.some(([u,b])=>u.endsWith('/continue') && JSON.stringify(b) === '{"content":""}'),'release empty lock');
  const longBody = '窗外的雨停了。'.repeat(450);
  const cursor = { start: 777, end: 780, top: 360, width: editor.clientWidth };
  localStorage.setItem('wf_draft_writer_relay', JSON.stringify({content:longBody, baseVersion:'A', cursor}));
  show(); restored({draft:{content:longBody}, version:'A'}); await tick();
  const resumed = q('.js-content');
  check(resumed.selectionStart === 777 && resumed.selectionEnd === 780, 'preserve selection for matching content');
  q('.js-close-write').click(); await tick();
  localStorage.setItem('wf_draft_writer_relay', JSON.stringify({content:'本机的字', pendingSync:true, baseVersion:'A', cursor}));
  show(); restored({draft:{content:'<b>另一版本</b>'}, version:'B'}); await tick();
  check(q('.relay-conflict').getClientRects().length && !q('.js-cloud-sample b'), 'compare plain text without markup');
  check(q('.js-submit').disabled && q('.js-release-write').disabled, 'resolve before submission or release');
  q('.js-relay-cloud').click();
  check(q('.js-content').value === '<b>另一版本</b>' && !q('.js-content').readOnly, 'reopen selected text');
  q('.js-close-write').click(); await tick();
  // Identical text is not enough to resolve a changed decision on another device.
  localStorage.setItem('wf_draft_writer_relay', JSON.stringify({
    content:'同样的文字', pendingSync:true, baseVersion:'A', readingChoice:{approve:false}
  }));
  show(); restored({draft:{content:'同样的文字', readingChoice:{approve:true,byline:'南风'}}, version:'B'}); await tick();
  check(q('.relay-conflict').getClientRects().length && q('.js-submit').disabled &&
    q('.relay-conflict').textContent.includes('仅站内') && q('.relay-conflict').textContent.includes('南风'),
    'conflicting public reading choices require an explicit choice, even for identical text');
  q('.js-relay-cloud').click();
  check(q('.js-allow-public').checked && q('.js-relay-byline').value === '南风', 'keep chosen signature');
  q('.js-close-write').click(); await tick();
  localStorage.setItem('wf_draft_writer_relay', JSON.stringify({
    content:'正文', relayNote:'本机留言', pendingSync:true, baseVersion:'A'
  }));
  show(); restored({draft:{content:'正文', relayNote:'账号留言'}, version:'B'}); await tick();
  check(q('.js-local-sample').textContent.includes('本机留言') && q('.js-cloud-sample').textContent.includes('账号留言'),
    'different notes on identical manuscripts require an explicit choice');
  q('.js-relay-cloud').click();
  check(q('#relayNote').value === '账号留言' && q('.js-content').value === '正文', 'restore selected note independently');
  check(!requests.some(([u]) => /writing-context|handoff|outline/.test(u)), 'no retired requests');
  check(requests.filter(([u,b])=>b && u.endsWith('/draft')).every(([,b])=>Object.keys(b).join() === 'content,relayNote,readingChoice'),'draft saves a preference but never authorizes public reading');
  if (mobile) {
    el('projectDetail').replaceChildren();
    await tick();
    check(getComputedStyle(document.body).position !== 'fixed' && window.scrollY === storyTop, 'release page when the open card is removed');
  }
}

const html = read('wf.html');
for (const asset of ['scroll-hint.css?v=2','scroll-hint.js?v=2','site-writing.css?v=20261220-light1']) {
  assert.ok(html.includes(`./${asset}"`), asset + ' cache version');
}
const styles = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g)].map(m => read(m[1])).join('\n');
const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link\b[^>]*>/g,'')
  .replace('</head>', () => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${styles}</style><script>window.requestAnimationFrame=fn=>setTimeout(fn,16);window.WF_SITE_CONFIG={getApiBases:()=>['']};window.fetch=async()=>({ok:true,headers:new Headers({'Content-Type':'application/json'}),json:async()=>({loggedIn:false})});</script></head>`)
  .replace('</body>', () => `<script>${read('scroll-hint.js')}</script><script>${require('./novel-fixture')(read)}</script><script>window.onload=async()=>{try{await (${exercise})();parent.postMessage('WF_UI_PASS','*')}catch(e){parent.postMessage(e.stack,'*')}}</script></body>`);
runNovelUi(fixture, [360, 568, 1280], 'relay reference').catch(error => {
  console.error(error);
  process.exitCode = 1;
});
