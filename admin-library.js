// Existing editorial and collaboration tools share the authenticated admin shell.
// The shell replaces root on navigation. Never render delayed responses in a new view.
window.adminLibrary = async function adminLibrary(view, helpers) {
  'use strict';

  const { root, api, esc, date, toast, confirm, run, go, user, current, options, icon } = helpers;
  const url = encodeURIComponent;
  const post = (path, body = {}) => api(path, { method: 'POST', body });
  const live = node => current() && root.contains(node);
  const tag = text => `<span class="badge">${esc(text)}</span>`;
  const time = value => esc(date(value));
  const types = { feedback: '使用反馈', report: '举报', appeal: '申诉' };
  const support = view === 'support';
  const editorial = view === 'featured';
  const filters = support ? [['pending', '待处理'], ['answered', '已回复']]
    : editorial ? [['0', '全部公开'], ['1', '已入选']] : [];
  const placeholder = editorial ? '搜索书名或公开署名' : '搜索书名、创建者或执笔人';
  let selected = options.selected ?? filters[0]?.[0];
  let page = 1;
  let query = options.query || '';
  let ticket = 0;

  function click(node, selector, fn) {
    const button = node.querySelector(selector);
    if (button) button.onclick = () => run(button, () => fn(button));
  }

  function submit(form, fn) {
    form.onsubmit = e => {
      e.preventDefault();
      const button = form.querySelector('[type="submit"]');
      if (!button.disabled) run(button, () => fn(form.elements));
    };
  }

  root.innerHTML = `<div class="panel stack lib lib-${view}">
    <div class="between">
      ${filters.length ? `<div class="row lib-filters" role="group" aria-label="筛选范围">${filters.map(([key, label]) =>
        `<button data-filter="${key}">${label}</button>`).join('')}</div>` : ''}
      ${support ? '<p class="muted"><span class="queue-order"></span> · 仅提交人和管理员可见</p>'
        : `<form class="row lib-search record-search" role="search">
          <input type="search" aria-label="${placeholder}" placeholder="${editorial ? '书名或公开署名' : '书名、创建者或执笔人'}" maxlength="80">
          <button class="primary" type="submit">搜索</button></form>`}
    </div>
    ${editorial ? '<p class="muted">这里只列出作者已授权公开的版本。授权撤回后，未获授权的段落不能入选。</p>' : ''}
    <div class="lib-list"></div>
  </div>`;
  const list = root.querySelector('.lib-list');
  root.querySelectorAll('[data-filter]').forEach(button => {
    button.onclick = () => run(button, () => { selected = button.dataset.filter; return load(1); });
  });
  const search = root.querySelector('form.lib-search');
  if (search) {
    search.elements[0].value = query;
    search.onsubmit = event => {
      event.preventDefault();
      query = search.elements[0].value.trim();
      load(1);
    };
    search.querySelector('input').oninput = event => {
      if (!event.target.value && query) search.requestSubmit();
    };
  }

  function summary(row) {
    if (support) return `<div class="row">${tag(types[row.kind])}
      ${row.version > 2 ? tag('复核') : ''}<span class="muted">${time(row.updatedAt)}</span></div>
      <p class="lib-subject">${esc(row.summary)}${Array.from(row.summary).length === 48 ? '…' : ''}</p>`;
    if (editorial) {
      const print = window.WF_PHOTOS.get(row.photo);
      return `<div class="lib-cover">${print ?
        `<img loading="lazy" src="${esc(print.src)}" alt="${esc(print.title)}" style="object-position:${esc(print.position)}">` :
        icon('M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15')}</div>
        <div class="story-intro"><div class="row book-title"><h3>${esc(row.title)}</h3>
        ${row.featured ? tag('已入选') : ''}${row.openingOnly ? tag('仅开篇') : ''}
        ${row.issue ? tag('第 ' + row.issue + ' 期') : ''}${row.spotlight ? tag('活动置顶') : ''}</div>
        <p class="muted">${esc(row.bylines.join('、'))} · ${row.lineCount} 笔</p>
        <p class="lib-excerpt">${esc(row.excerpt)}</p></div>`;
    }
    const complete = row.status === 'completed';
    return `<div class="row book-title"><h3>${esc(row.name)}</h3>
        <span class="book-state ${complete ? 'finished' : ''}">${complete ? '已完结' : '连载中'}</span>
        ${row.is_pinned ? tag('已置顶') : ''}${row.activeBoost ? tag('限时置顶') : ''}
      </div>
      <p class="muted book-author">${esc(row.creator_name || '已删除用户')} · <time>创建于 ${time(row.created_at).slice(0,10)}</time>
        ${row.writer_name ? ' · <strong>' + esc(row.writer_name) + ' 正在执笔</strong>' : ''}</p>`;
  }

  async function load(nextPage, reopenId) {
    const request = ++ticket;
    if (support) root.querySelector('.queue-order').textContent = selected === 'pending' ? '最早提交的排在前面' : '最近回复的排在前面';
    root.querySelectorAll('[data-filter]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.filter === selected)));
    list.innerHTML = '<p class="empty loading" role="status">正在读取…</p>';
    const path = support ? `/admin/support?status=${selected}&page=${nextPage}` :
      editorial ? `/public/stories?featured=${selected}&columns=1&page=${nextPage}&q=${url(query)}`
        : `/admin/projects?limit=13&offset=${(nextPage - 1) * 12}&q=${url(query)}`;
    let data;
    try {
      data = await api(path);
    } catch (error) {
      if (!current() || ticket !== request) return;
      list.innerHTML = `<div class="empty"><p role="alert">${esc(error.message)}</p><button>重新加载</button></div>`;
      click(list, 'button', () => load(nextPage));
      return;
    }
    if (!current() || ticket !== request) return;
    const rows = data.items || data.stories || data.projects.slice(0, 12);
    if (nextPage > 1 && !rows.length) return load(nextPage - 1);
    page = nextPage;
    Object.assign(options, {page,query,selected,reopenId});
    const more = data.hasMore ?? data.projects.length > rows.length;
    const empty = query ? '未找到匹配结果' : support ? (selected === 'pending' ? '暂无待处理记录' : '暂无回复记录')
      : editorial && selected === '1' ? '尚未选稿，可从「全部公开」中选择' : '暂无作品';
    list.innerHTML = (data.columns ? columnSummary(data.columns) : '') +
      rows.map((row, index) => `<article class="record lib-record">
        <div class="lib-summary">
          <div class="lib-heading">${summary(row)}</div>
          <button class="small lib-toggle" aria-expanded="false" aria-controls="lib-body-${index}">
            ${support ? '查看记录' : editorial ? (row.featured ? '管理精选' : '查看并选入') : '管理作品'}
          </button>
        </div>
        <div class="lib-body stack" id="lib-body-${index}" hidden></div>
      </article>`).join('') +
      (rows.length ? '' : `<div class="empty"><p role="status">${empty}</p>${query ? '<button class="lib-reset">清除搜索</button>' : ''}</div>`) +
      (more || page > 1 ? `<div class="row lib-pages"><button class="small lib-prev" ${page === 1 ? 'disabled' : ''}>上一页</button>
        <span>第 ${page} 页</span><button class="small lib-next" ${more ? '' : 'disabled'}>下一页</button></div>` : '');
    click(list, '.lib-reset', () => {
      search.elements[0].value = '';
      search.requestSubmit();
      search.elements[0].focus();
    });
    list.querySelectorAll('.lib-cover img').forEach(img => {
      img.onerror = () => { img.hidden = true; };
    });
    const turn = async delta => {
      await load(page + delta);
      if (current()) root.scrollIntoView({block:'start'});
    };
    click(list, '.lib-prev', () => turn(-1));
    click(list, '.lib-next', () => turn(1));
    list.querySelectorAll('.lib-record').forEach((record, index) => {
      const row = rows[index];
      const body = record.querySelector('.lib-body');
      const toggle = record.querySelector('.lib-toggle');
      const label = toggle.textContent.trim();
      const setOpen = value => {
        toggle.textContent = value ? '收起' : label;
        toggle.setAttribute('aria-expanded', String(value));
        body.hidden = !value;
      };
      click(record, '.lib-toggle', async () => {
        setOpen(body.hidden);
        if (body.hidden || body.childElementCount) return;
        body.innerHTML = '<p class="muted loading" role="status">正在读取…</p>';
        try {
          if (support) await review(body, row);
          else if (editorial) await editFeature(body, row);
          else project(body, row);
        } catch (error) {
          body.replaceChildren();
          setOpen(false);
          throw error;
        }
      });
      if (row.id === reopenId) {
        toggle.click();
        record.scrollIntoView({block:'nearest'});
        toggle.focus({ preventScroll: true });
      }
    });
  }

  function project(body, row) {
    const id = url(row.id);
    const base = '/admin/projects/' + id;
    const writer = row.writer_name ? row.writer_name + ' 正在执笔。' : '';
    const completed = row.status === 'completed';
    const actions = [
      row.is_pinned ? ['unpin', '取消置顶'] : ['pin', '置顶'],
      completed ? ['reopen', '重新开放', '作者可以继续接笔，参与者和追更者将收到通知。']
        : ['complete', '强制完结', writer + '本次接力将结束，未提交的草稿仍可由本人取回。'],
      ...(row.current_writer_id ? [['release-writer', '释放续写权', writer + '将通知当前执笔人并允许其他作者接笔。']] : []),
      ...(row.activeBoost ? [['boost/revoke', '撤回限时置顶', '本次墨滴助力将立即结束。']] : []),
      ['delete', '删除作品', writer + '整部作品、所有段落、评论及相关草稿都会永久删除，无法撤销。'],
    ];
    body.innerHTML = `<div class="between work-tools">
        <div class="row">
          <button class="primary lib-content">管理正文</button>
          <button class="lib-team" aria-controls="team-${body.id}" aria-expanded="false">创作团队</button>
          <button class="lib-comments">本书评论</button>
        </div>
        <div class="row exports">
          <button class="lib-copy">${icon('M15 7V3H3v13h4 M8 8h13v13H8z')}复制全文</button>
          <button class="lib-save">${icon('M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5')}导出 TXT</button>
        </div>
      </div>
      <div id="team-${body.id}" class="lib-team-box stack" hidden></div>
      <div class="row work-controls"><span class="muted">作品设置</span>
        ${actions.map(([key, label]) => `<button class="small ${key === 'delete' ? 'danger' : ''}" data-action="${key}">${label}</button>`).join('')}
      </div>`;
    const target = () => ({ id: row.id, title: row.name, projectList: { page, query, reopenId: row.id } });
    click(body, '.lib-content', () => go('content', target()));
    click(body, '.lib-comments', () => go('comments', target()));
    click(body, '.lib-team', async button => {
      const area = body.querySelector('.lib-team-box');
      if (!area.hidden) {
        area.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        return;
      }
      if (!area.childElementCount) await team(area, row);
      area.hidden = false;
      button.setAttribute('aria-expanded', 'true');
    });
    for (const [key, label, message] of actions) {
      click(body, `[data-action="${key}"]`, async () => {
        if (message && !await confirm(label + '《' + row.name + '》？', message, label)) return;
        if (!live(body)) return;
        const version = { ifLockVersion: row.lock_version };
        if (key === 'delete') await api(base, { method: 'DELETE', body: version });
        else await post(base + '/' + key, version);
        if (!live(body)) return;
        toast('已' + label);
        await load(page, key === 'delete' ? null : row.id);
      });
    }
    async function exportStory(copy) {
      const text = await api('/projects/' + id + '/export.txt', { text: true });
      if (!live(body)) return;
      if (copy) {
        try {
          await navigator.clipboard.writeText(text);
          toast('已复制全文');
        } catch {
          const field = body.querySelector('textarea.lib-manual') || document.createElement('textarea');
          field.className = 'lib-manual';
          field.readOnly = true;
          field.setAttribute('aria-label', '作品全文，请手动复制');
          field.value = text;
          body.append(field);
          field.select();
          toast('浏览器未允许复制，已选中全文，请手动复制');
        }
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      link.download = row.name + '.txt';
      body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      toast('已导出 TXT');
    }
    click(body, '.lib-copy', () => exportStory(true));
    click(body, '.lib-save', () => exportStory(false));
  }

  async function team(area, row) {
    const path = '/projects/' + url(row.id) + '/collaboration';
    const { collaboration: data } = await api(path);
    if (!live(area)) return;
    if (!data.canManageTeam) throw Error('当前账号已无法管理该团队。');
    const { recruitment, team: members, requests } = data;
    const closed = row.status === 'completed';
    area.innerHTML = `<section>
      <h3>团队成员 · ${members.length} / 20</h3>
      ${members.map((member, i) => `<div class="between lib-item">
        <div class="row"><strong>${esc(member.displayName)}</strong>
          ${member.username && member.username !== member.displayName ? '<span class="muted">@' + esc(member.username) + '</span>' : ''}
          ${tag(member.role)}</div>
        ${member.isOwner ? '' : `<button class="small danger" data-remove="${i}">移除</button>`}</div>`).join('')}
    </section>
    <details><summary>团队招募 · ${recruitment.isOpen && !closed ? '开放中' : '未开放'}</summary>
      <form class="stack lib-recruit">
        <label class="row"><input type="checkbox" name="open" ${recruitment.isOpen && !closed ? 'checked' : ''} ${closed ? 'disabled' : ''}>开放团队招募</label>
        <label>招募角色（最多 8 项，用逗号分隔）<input name="roles" value="${esc(recruitment.roles.join('、'))}"></label>
        <label>招募说明<textarea name="pitch" maxlength="1200">${esc(recruitment.pitch)}</textarea></label>
        <div><button class="primary" type="submit">保存招募设置</button></div>
      </form>
    </details>
    ${closed ? '' : '<details><summary>邀请作者</summary><div class="stack lib-invite"></div></details>'}
    <section class="team-requests"><h3>合作请求 · ${requests.length}</h3>
      ${requests.map((req, i) => `<div class="lib-item">
        <p>${esc(req.requesterName)} → ${esc(req.recipientName)} · ${esc(req.requestTypeLabel)} · ${esc(req.role)}</p>
        <p class="muted">${time(req.createdAt)} · ${esc(req.statusLabel)}</p>
        <p class="lib-text">${esc(req.message)}</p>
        <div class="row" data-request="${i}">
          ${req.canRespond ? '<button class="small lib-accept" ' + (closed ? 'disabled' : '') + '>接受</button><button class="small lib-decline">拒绝</button>' : ''}
          ${req.canWithdraw ? '<button class="small lib-withdraw">撤回</button>' : ''}
        </div></div>`).join('') || '<p class="muted">暂无申请或邀请。</p>'}
    </section>`;
    async function change(label, endpoint, body) {
      if (!live(area)) return;
      if (body) await post(path + endpoint, body);
      else await api(path + endpoint, { method: 'DELETE' });
      if (live(area)) {
        toast(label);
        await team(area, row);
      }
    }
    submit(area.querySelector('.lib-recruit'), fields => change('招募设置已保存', '/recruitment', {
      isOpen: fields.open.checked, roles: fields.roles.value.trim(), pitch: fields.pitch.value.trim(),
    }));
    members.forEach((member, i) => click(area, `[data-remove="${i}"]`, async () => {
      if (await confirm('移除 ' + member.displayName + '？', '移出《' + row.name + '》团队，已有署名和公开接力不受影响。', '移除'))
        await change('已移出团队', '/team/' + url(member.userId));
    }));
    requests.forEach((req, i) => {
      const container = area.querySelector(`[data-request="${i}"]`);
      const endpoint = '/requests/' + url(req.id);
      for (const [action, label] of [['accept', '接受'], ['decline', '拒绝'], ['withdraw', '撤回']]) {
        click(container, '.lib-' + action, async () => {
          if (!await confirm(label + req.requestTypeLabel + '？', req.requesterName + ' → ' + req.recipientName + ' · ' + req.role, label)) return;
          if (action === 'withdraw') await change('请求已撤回', endpoint);
          else await change('已' + label, endpoint + '/respond', { decision: action });
        });
      }
    });
    if (!closed) invitation(area.querySelector('.lib-invite'), members, row, change);
  }

  function invitation(box, members, row, change) {
    box.innerHTML = `<form class="row lib-search"><input type="search" required maxlength="80" placeholder="搜索用户名" aria-label="搜索受邀作者">
      <button type="submit">查找</button></form>
      <form class="stack" hidden>
        <label>收件人<select name="recipient" required></select></label>
        <div class="row"><button type="button" class="small lib-prev">上一页</button><button type="button" class="small lib-next">下一页</button></div>
        <label>邀请角色<input name="role" value="协作者" maxlength="30" required></label>
        <label>邀请说明<textarea name="message" maxlength="800"></textarea></label>
        <div><button class="primary" type="submit">发送邀请</button></div>
      </form>`;
    let offset = 0;
    let token = 0;
    const searchForm = box.querySelector('form');
    const sendForm = box.querySelector('form.stack');
    const input = searchForm.querySelector('input');
    const recipient = sendForm.elements.recipient;
    async function find(start) {
      const request = ++token;
      const term = input.value.trim();
      if (!term) throw Error('请填写用户名。');
      sendForm.hidden = true;
      const { users } = await api('/admin/users?limit=11&offset=' + start + '&q=' + url(term));
      if (!live(box) || request !== token) return;
      const eligible = users.slice(0, 10).filter(u => u.id !== user.id && !members.some(m => m.userId === u.id));
      offset = start;
      recipient.innerHTML = `<option value="">${eligible.length ? '请选择账号' : '本页没有可邀请的账号'}</option>` +
        eligible.map(u => `<option value="${esc(u.id)}">${esc(u.username)}</option>`).join('');
      sendForm.querySelector('.lib-prev').hidden = !start;
      sendForm.querySelector('.lib-next').hidden = users.length <= 10;
      sendForm.hidden = false;
    }
    input.oninput = () => { token++; sendForm.hidden = true; };
    submit(searchForm, () => find(0));
    click(sendForm, '.lib-prev', () => find(offset - 10));
    click(sendForm, '.lib-next', () => find(offset + 10));
    submit(sendForm, async fields => {
      const invite = { targetUserId: recipient.value, role: fields.role.value.trim(), message: fields.message.value.trim() };
      const name = recipient.selectedOptions[0].textContent;
      if (await confirm('邀请 ' + name + '？', '以「' + invite.role + '」身份加入《' + row.name + '》创作团队。', '发送邀请'))
        await change('邀请已发送', '/invitations', invite);
    });
  }

  function columnSummary(columns) {
    return `<div class="lib-columns">${[['opening', '每周一个开头'], ['turn', '本周最意外的一笔'], ['waiting', '等待很久的故事']].map(([key, title]) => {
      const item = columns[key];
      return `<div><p class="muted">${title}</p><strong>${item ? '《' + esc(item.title) + '》第 ' + item.seq + ' 笔'
        : key === 'turn' ? '待选稿' : '暂无符合条件的作品'}</strong></div>`;
    }).join('')}</div>`;
  }

  async function editFeature(body, row) {
    const path = '/admin/featured/' + url(row.id);
    const story = await api('/public/stories/' + url(row.id));
    if (!live(body)) return;
    const photos = [...window.WF_PHOTOS];
    const selectedPhoto = photos.find(([key]) => key === story.photo)?.[0];
    body.innerHTML = `<details><summary>公开原文 · ${story.lines.length} 笔</summary>
      <div class="lib-reading" role="region" aria-label="公开原文" tabindex="0">${story.lines.map(line => `<p class="muted">第 ${line.seq} 笔 · ${esc(line.byline)}${line.ai ? ' · AI 辅助' : ''}</p>
        <p class="lib-text">${esc(line.content)}</p>`).join('')}</div></details>
      <section>
        <div class="between"><h3>首页配图</h3>
          <p class="muted selected-print" aria-live="polite">${selectedPhoto ? '当前配图 · ' + esc(window.WF_PHOTOS.get(selectedPhoto).title) : '尚未指定配图'}</p>
        </div>
        <div class="lib-prints">${photos.map(([key, photo]) =>
          `<button data-photo="${esc(key)}" aria-pressed="${key === selectedPhoto}">
            <img src="${esc(photo.src)}" alt="" title="${esc(photo.alt)}" style="object-position:${esc(photo.position)}" loading="lazy"><span>${esc(photo.title)}</span></button>`).join('')}</div>
      </section>
      <div class="row">
        <button class="primary lib-feature">${story.featured ? '保存配图' : '选入首页精选'}</button>
        ${story.featured ? '<button class="danger lib-unfeature">撤下精选</button>' : ''}
      </div>
      ${story.featured ? `<form class="row lib-issue">
        <label>小红书期号<input type="number" min="1" max="9999" placeholder="留空移除" value="${story.issue || ''}" name="issue"></label>
        <button type="submit">保存期号</button>
      </form>
      <p class="muted">每期只选一部作品。请在作品管理中同时置顶，才能参加首页置顶活动。</p>
      <button class="lib-pick" aria-expanded="false">本周栏目选稿</button><div class="stack lib-picks" hidden></div>` :
      '<p class="muted">入选后可设置期号及每周栏目。</p>'}`;
    body.querySelectorAll('[data-photo]').forEach(button => {
      button.onclick = () => {
        body.querySelectorAll('[data-photo]').forEach(other =>
          other.setAttribute('aria-pressed', String(button === other)));
        const key = button.dataset.photo;
        body.querySelector('.selected-print').textContent =
          (key === selectedPhoto ? '当前配图 · ' : '待保存 · ') + window.WF_PHOTOS.get(key).title;
      };
      button.querySelector('img').onerror = event => { event.target.hidden = true; };
    });
    async function save(endpoint, payload, message) {
      if (!live(body)) return;
      await post(path + endpoint, payload);
      if (!live(body)) return;
      toast(message);
      await load(page, payload.featured === false ? null : row.id);
    }
    click(body, '.lib-feature', async () => {
      const photo = body.querySelector('[data-photo][aria-pressed="true"]')?.dataset.photo;
      if (story.featured && !photo) throw Error('请先选择一张配图。');
      if (!story.featured && !await confirm('选入《' + story.title + '》？',
        story.openingOnly ? '只有已获授权的开篇会出现在精选中。' : '这部作品将出现在首页精选中。', '选入首页')) return;
      await save('', { featured: true, photo }, story.featured ? '首页配图已保存' : '已选入首页');
    });
    if (!story.featured) return;
    click(body, '.lib-unfeature', async () => {
      if (await confirm('撤下《' + story.title + '》？', '同时移出每周选稿和首页置顶活动，公开阅读不受影响。', '撤下精选'))
        await save('', { featured: false }, '已撤下精选');
    });
    submit(body.querySelector('.lib-issue'), fields => {
      const issue = fields.issue.value ? fields.issue.valueAsNumber : null;
      return save('/issue', { issue }, issue ? '已保存第 ' + issue + ' 期' : '已移除期号');
    });
    click(body, '.lib-pick', async button => {
      const box = body.querySelector('.lib-picks');
      if (box.hidden) await picks(box, path + '/columns');
      box.hidden = !box.hidden;
      button.setAttribute('aria-expanded', String(!box.hidden));
    });
  }

  async function picks(box, path) {
    const { week, current: chosen, options } = await api(path);
    if (!live(box)) return;
    box.innerHTML = `<p class="muted">本周从 ${esc(week)} 开始，周一北京时间零点换期。</p>`;
    for (const [slot, title] of [['opening', '每周一个开头'], ['turn', '本周最意外的一笔']]) {
      const opening = slot === 'opening';
      const picked = chosen[slot];
      const choices = options.filter(item => (item.seq === 1) === opening);
      const existing = picked?.here && choices.find(item => item.seq === picked.seq);
      const group = document.createElement('section');
      group.innerHTML = `<h3>${title}</h3>
        <p class="muted">${picked ? '已选《' + esc(picked.title) + '》第 ' + picked.seq + ' 笔'
          : opening ? '默认从精选连载中轮换。' : '选入续写后会同时展示上一笔的结尾。'}</p>
        ${choices.length ? `<select aria-label="${title}">${choices.map(item =>
          `<option ${existing === item ? 'selected' : ''}>第 ${item.seq} 笔　${esc(item.excerpt)}</option>`).join('')}</select>
          <div class="row"><button class="lib-add">${picked ? '替换选稿' : '选入本周'}</button>
            ${existing ? `<button class="lib-clear">${opening ? '恢复轮换' : '撤下这一笔'}</button>` : ''}</div>`
          : `<p>${opening ? '仅连载中的开篇可选。' : '这部作品暂时没有可选的续写。'}</p>`}`;
      box.append(group);
      async function change({ seq, version }, remove) {
        if (picked && !remove && !await confirm('更换「' + title + '」选稿？', '当前为《' + picked.title + '》第 ' + picked.seq + ' 笔。', '更换')) return;
        if (!live(group)) return;
        await post(path, { week, slot, seq, version, remove });
        if (!live(group)) return;
        toast('本周选稿已更新');
        await picks(box, path);
        if (selected === '1' && live(box)) {
          const { columns } = await api('/public/stories?featured=1&columns=1');
          const prior = list.querySelector('.lib-columns');
          if (live(box) && prior) prior.outerHTML = columnSummary(columns);
        }
      }
      click(group, '.lib-add', () => change(choices[group.querySelector('select').selectedIndex], false));
      click(group, '.lib-clear', () => change(existing, true));
    }
    box.insertAdjacentHTML('beforeend', '<p class="muted">「等待很久的故事」自动推荐至少七天无人接笔、全文公开且可续写的精选作品。</p>');
  }

  async function review(body, row) {
    const path = '/admin/support/' + url(row.id);
    const data = await api(path);
    if (!live(body)) return;
    body.innerHTML = `<div class="between"><h3>${esc(data.from)} · ${types[data.kind]}</h3>
        ${tag(data.status === 'pending' ? '待处理' : '已回复')}</div>
      <button class="lib-earlier small" ${data.hasEarlier ? '' : 'hidden'}>更早记录</button>
      <div class="lib-history" role="list" aria-label="处理经过"></div>
      ${data.status !== 'pending' ? '' : data.own ? '<p>自己的记录需要其他管理员回复。</p>' :
        `<form class="stack lib-response">
          <label>处理意见<textarea name="content" required maxlength="2000" rows="4"></textarea></label>
          <label>处理依据<textarea name="basis" required maxlength="600" rows="3"></textarea></label>
          <div class="row"><button class="primary" type="submit">提交回复</button><span class="muted">意见和依据均对提交人可见。</span></div>
        </form>`}`;
    const history = body.querySelector('.lib-history');
    function prepend(entries) {
      history.insertAdjacentHTML('afterbegin', entries.map(entry => `<div role="listitem" class="lib-item ${entry.basis ? 'answer' : 'request'}">
        <div class="row">${tag(entry.basis ? '管理员回复' : entry.seq === 1 ? '提交记录' : '申请复核')}
          <span class="muted">${time(entry.createdAt)}</span></div>
        <p class="lib-text">${esc(entry.content)}</p>
        ${entry.basis ? `<p class="lib-text muted"><strong>处理依据</strong>　${esc(entry.basis)}</p>` : ''}</div>`).join(''));
    }
    prepend(data.entries);
    let before = data.entries[0].seq;
    click(body, '.lib-earlier', async button => {
      const earlier = await api(path + '?before=' + before);
      if (!live(body)) return;
      if (earlier.version !== data.version) throw Error('记录已更新，请重新加载。');
      prepend(earlier.entries);
      before = earlier.entries[0].seq;
      button.hidden = !earlier.hasEarlier;
    });
    const form = body.querySelector('form');
    if (form) submit(form, async fields => {
      const payload = { version: data.version, content: fields.content.value.trim(), basis: fields.basis.value.trim() };
      if (!payload.content || !payload.basis) throw Error('请填写处理意见和依据。');
      const preview = `处理意见和依据会一并送达，提交后无法修改。\n\n处理意见\n${payload.content}\n\n处理依据\n${payload.basis}`;
      if (!await confirm('回复 ' + data.from + '？', preview, '提交回复')) return;
      if (!live(body)) return;
      await post(path + '/reply', payload);
      if (!live(body)) return;
      toast('已回复，可在「已回复」中查看');
      await load(page);
    });
  }

  await load(options.page || 1, options.reopenId);
};
