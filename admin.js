(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const el = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
  })[c]);
  const url = encodeURIComponent;
  const beijingTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'short'});
  const date=value=>!value?'—':typeof value==='number'?beijingTime.format(value):value.replace('T',' ').slice(0,16);
  const num = n => n == null ? '—' : n.toLocaleString('zh-CN');
  const badge = title => `<span class="badge">${esc(title)}</span>`;
  const views = {
    overview:['运营概览','M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z'],
    users:['账号管理','M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 3a4 4 0 0 1 0 8 M22 21v-2a5 5 0 0 0-4-5'],
    support:['反馈与申诉','M3 4h18v13H9l-6 4z M7 9h10 M7 13h5'],
    projects:['作品与团队','M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15'],
    comments:['评论审核','M21 11a9 9 0 0 1-13 8l-6 2 2-6a9 9 0 1 1 17-4 M8 11l3 3 5-6'],
    featured:['编辑精选','M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'],
    notices:['公告与群发','M4 9h5l11-5v16L9 15H4z M9 9v6 M5 15l2 6h3l-2-6'],
    audit:['操作记录','M3 12a9 9 0 1 0 2-6L3 9 M3 4v5h5 M12 7v5l4 2'],
  };
  const icon=path=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  const arrow=icon('M5 12h14m-6-6 6 6-6 6');
  const nav = el('nav');
  nav.innerHTML = Object.entries(views).map(([key,[title,path]]) => `<a href="#${key}">${icon(path)}${title}</a>`).join('');
  let session, generation=0, verifyTicket=0, timeout, activeView, params;
  const desk=el('desk'), gate=el('gate'), dialog=el('ask');
  function toast(text) {
    const box=el('toast');
    box.textContent=text;
    box.hidden=false;
    clearTimeout(timeout);
    timeout=setTimeout(()=>{ box.hidden=true; },4500);
  }
  function confirm(title,description,button='确认') {
    if (dialog.open || !session) return Promise.resolve(false);
    dialog.returnValue='';
    el('askTitle').textContent=title;
    el('description').textContent=description;
    el('agree').textContent=button;
    el('agree').classList.toggle('irreversible',/^(删除|移除|撤销|封禁|强制完结|撤下)/.test(button));
    return new Promise(resolve=>{
      dialog.addEventListener('close',()=>resolve(dialog.returnValue==='yes'),{once:true});
      dialog.showModal();
      el('description').scrollTop=0;
    });
  }
  function lock(message,login=false) {
    session=null;
    params=null;
    generation++;
    if (dialog.open) dialog.close('cancel');
    showMenu(false);
    desk.hidden=true;
    el('operator').textContent=el('description').textContent=el('askTitle').textContent='';
    el('stage').replaceChildren();
    el('toast').hidden=true;
    el('toast').textContent=el('permission').textContent='';
    el('reload').removeAttribute('aria-busy');
    gate.hidden=false;
    gate.innerHTML=`<h1>管理中心</h1><p>${esc(message)}</p><div class="row">${login?'<a href="./wf.html?next=admin.html">登录管理账号</a>':'<button type="button">重新检查</button>'}<a href="./home.html">返回主页</a></div>`;
    if (!login) gate.querySelector('button').onclick=verify;
  }
  // Only send a role confirmation password to the site's own API.
  const local=['127.0.0.1','localhost'].includes(location.hostname);
  const base=local ? (document.documentElement.dataset.commaPreview ? location.origin : 'http://127.0.0.1:8788')
    : 'https://api.wanderingfiction.xyz';
  async function api(path,{method='GET',body,text=false}={}) {
    const owner=session;
    if (!owner) throw Error('请先登录管理账号');
    const response=await site.accountFetch(base+'/wf/api'+path,{
      credentials:'include',method,cache:'no-store',redirect:'error',
      ...(body===undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),
    });
    const result=text && response.ok ? await response.text() : await response.json().catch(()=>null);
    if (owner!==session) throw Error('登录状态已改变，请重新核对');
    if (response.status===401 || result?.error==='仅管理员可操作') {
      lock('登录已失效或没有管理权限。',response.status===401);
    }
    if (!response.ok || result===null) throw Error(result?.error || '暂时无法读取数据，请稍后重试');
    return result;
  }
  async function run(button,task) {
    if (button.disabled || !button.isConnected || !session) return;
    const owner=session;
    button.disabled=true;
    try { await task(); }
    catch(error) { if (session===owner) toast(error.message || '操作未完成'); }
    finally { button.disabled=false; }
  }
  async function verify() {
    const ticket=++verifyTicket;
    try {
      const response=await fetch(base+'/wf/api/auth/me',{credentials:'include',cache:'no-store',redirect:'error'});
      if (!response.ok) throw Error();
      const me=await response.json();
      if (ticket!==verifyTicket) return;
      if (!me.loggedIn) return lock('请登录管理员账号后继续。',true);
      if (me.user?.role!=='admin' || me.ban) return lock('当前账号没有管理权限。');
      if (session && me.user.id===session.user.id && me.canManageRoles===session.canManageRoles) {
        desk.hidden=false;
        gate.hidden=true;
        return;
      }
      if (session) lock('正在核对管理权限…');
      session=me;
      site.announceSession(me);
      el('operator').textContent=me.user.username;
      el('permission').textContent=me.canManageRoles?'站点授权 · 可任免':'站内任命';
      gate.hidden=true;
      desk.hidden=false;
      go(location.hash.slice(1));
    } catch { if (ticket===verifyTicket) lock('暂时无法核对登录状态，请重新检查。'); }
  }
  const menu=el('menu'), narrow=matchMedia('(max-width:760px)');
  function showMenu(open) {
    el('shade').hidden=!open;
    menu.setAttribute('aria-expanded',String(open));
    menu.querySelector('span').textContent=open?'收起栏目':'切换栏目';
  }
  const menuOpen=()=>menu.getAttribute('aria-expanded')==='true';
  menu.onclick=()=>showMenu(!menuOpen());
  el('shade').onclick=()=>showMenu(false);
  narrow.addEventListener('change',()=>showMenu(false));
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && menuOpen()) {
      showMenu(false);
      menu.focus();
    }
  });
  for (const type of ['click','focusin']) document.addEventListener(type,e=>{
    if (menuOpen() && !e.target.closest('aside')) showMenu(false);
  });
  nav.onclick=event=>{
    const link=event.target.closest('a');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(link.hash.slice(1));
  };
  desk.querySelector('.jump-main').onclick=e=>{
    e.preventDefault();
    showMenu(false);
    el('title').focus();
  };
  el('reload').onclick=()=>go(activeView,params);
  window.addEventListener('hashchange',()=>go(location.hash.slice(1)));
  window.addEventListener('wf-account-check',()=>{ lock('正在核对管理权限…');verify(); });
  window.addEventListener('pagehide',()=>{verifyTicket++;lock('正在核对管理权限…');});
  window.addEventListener('pageshow',event=>{if(event.persisted)verify();});
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) verify();
    else if (session) { desk.hidden=true; if (dialog.open) dialog.close('cancel'); }
  });

  async function go(view,options={}) {
    if (!session) return;
    if (!Object.hasOwn(views,view) && !(view==='content' && options.id)) view='overview';
    activeView=view; params=options;
    const section=view==='content'?'projects':view;
    if (location.hash!=='#'+section) history.pushState(null,'','#'+section);
    for (const link of nav.children) {
      if(link.hash==='#'+section) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    const fromMenu=menuOpen() || nav.contains(document.activeElement);
    showMenu(false);
    el('title').textContent=view==='content'?'正文管理':views[section][0];
    el('today').textContent=new Date().toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'});
    document.title=el('title').textContent+' · 流浪小说管理中心';
    const ticket=++generation;
    const current=()=>generation===ticket && !!session;
    const root=document.createElement('section');
    root.className='stack';
    root.setAttribute('aria-labelledby','title');
    el('reload').setAttribute('aria-busy','true');
    root.innerHTML='<p class="empty loading" role="status">正在读取…</p>';
    el('stage').replaceChildren(root);
    window.scrollTo(0,0);
    if (fromMenu) el('title').focus({preventScroll:true});
    try {
      if (view==='overview') await overview(root);
      else if (['users','comments','content'].includes(view)) await records(root,view,options,current);
      else if (view==='notices') await notices(root);
      else if (view==='audit') await audit(root);
      else await window.adminLibrary(view,{root,api,esc,date,toast,confirm,run,go,user:session.user,current,options,icon});
    } catch(error) {
      if (current()) {
        root.innerHTML=`<div class="panel empty"><p role="alert">${esc(error.message || '暂时无法读取数据')}</p>
          <div><button type="button">重新加载</button></div></div>`;
        root.querySelector('button').onclick=()=>go(view,options);
      }
    } finally {
      if (current()) el('reload').removeAttribute('aria-busy');
    }
  }

  async function overview(root) {
    const data=await api('/admin/dashboard');
    const today=data.days.at(-1), previous=data.days.at(-2);
    const metrics=[['累计账号','users'],['今日新增','joined'],['今日活跃','active'],['今日浏览','views']];
    const shortcuts=[
      ['projects','接力作品',`${num(data.projects)} 部 · ${num(data.lines)} 段`],
      ['comments','评论审核',''],
      ['featured','编辑精选',''],
      ['notices','全站公告',data.banner?'展示中':'未发布'],
      ['users','管理员',num(data.admins)+' 人'],
    ];
    root.classList.add('dashboard');
    root.innerHTML=`<button class="triage ${data.pending?'pending':''}" data-jump="support">
        ${icon(data.pending?views.support[1]:'M4 12l5 5L20 6')}
        <span>反馈与申诉</span><strong>${data.pending?num(data.pending)+' 项待处理':'暂无待处理'}</strong>${arrow}
      </button>
      <div class="metrics" aria-label="账号与访问统计">
        ${metrics.map(([title,key])=>`<button data-metric="${key}"${key==='users'?'':' aria-controls="trend"'}>
          <span>${title}${key==='users'?arrow:''}</span>
          <strong style="--digits:${num(key==='users'?data.users:today[key]).length}">${num(key==='users'?data.users:today[key])}</strong>
          <small>${key==='users'?'查看账号':previous?.[key]==null?'暂无昨日数据':'昨日 '+num(previous[key])}</small>
        </button>`).join('')}
      </div>
      <section id="trend" class="panel analytics">
        <div class="between"><h2>访问与增长</h2>
          <div class="row split-choices" role="group" aria-label="统计区间">
            <button data-days="7">近 7 天</button><button data-days="30">近 30 天</button>
          </div>
        </div>
        <div class="row series" role="group" aria-label="统计指标">
          <button data-series="joined">新增账号</button><button data-series="active">活跃账号</button><button data-series="views">浏览量</button>
        </div>
        <div class="chart" role="group" aria-label="每日数据，用左右方向键选择日期"></div>
        <div class="point-controls">
          <button aria-label="前一天" data-step="-1">${icon('M15 5l-7 7 7 7')}</button>
          <p id="point" aria-live="polite" aria-atomic="true"></p>
          <button aria-label="后一天" data-step="1">${icon('M9 5l7 7-7 7')}</button>
        </div>
        <div class="chart-notes">
          <details><summary>每日明细</summary>
            <div class="table-scroll" tabindex="0" role="region" aria-label="每日统计明细"><table>
              <thead><tr><th>日期</th><th>新增</th><th>活跃</th><th>浏览</th></tr></thead><tbody></tbody>
            </table></div>
          </details>
          <details><summary>统计口径</summary>
            <p class="muted">按北京时间统计。新增按现存账号注册日计算。活跃为当天载入网页的已登录账号数，浏览量含访客。自 ${esc(data.start)} 起记录，首日仅含上线后数据。“—”表示当日尚未开始统计。</p>
          </details>
        </div>
      </section>
      <section class="panel shortcuts">
        <h2>常用入口</h2>
        <div>${shortcuts.map(([key,title,info])=>
          `<button class="jump" data-jump="${key}">${icon(views[key][1])}${title}<small>${info}</small>${arrow}</button>`).join('')}
        </div>
      </section>`;
    const chart=root.querySelector('.chart'), point=root.querySelector('#point');
    const prev=root.querySelector('[data-step="-1"]'), next=root.querySelector('[data-step="1"]');
    let days=7, series='joined', selected=0;
    function inspect(index,focus=false) {
      const button=chart.children[index];
      if (!button) return;
      selected=index;
      for (const day of chart.children) {
        day.tabIndex=day===button?0:-1;
        day.setAttribute('aria-pressed',String(day===button));
      }
      prev.disabled=index===0;
      next.disabled=index===chart.children.length-1;
      point.innerHTML=`<span>${esc(button.dataset.day)}</span> ${esc(button.dataset.label)} <strong>${esc(button.dataset.value)}</strong>`;
      if (focus) button.focus({preventScroll:true});
    }
    prev.onclick=()=>inspect(selected-1);
    next.onclick=()=>inspect(selected+1);
    chart.onkeydown=e=>{
      const positions={ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:chart.children.length-1};
      if (!Object.hasOwn(positions,e.key)) return;
      e.preventDefault();
      inspect(positions[e.key],true);
    };
    function draw() {
      const range=data.days.slice(-days);
      const peak=Math.max(1,...range.map(d=>d[series]||0));
      for(const b of root.querySelectorAll('[data-days],[data-series],[data-metric]:not([data-metric=users])'))
        b.setAttribute('aria-pressed',String(b.dataset.days===String(days) || (b.dataset.series || b.dataset.metric)===series));
      const title=root.querySelector('[data-series="'+series+'"]').textContent;
      chart.classList.toggle('long',days===30);
      chart.classList.toggle('large-values',peak>=1000);
      chart.replaceChildren();
      range.forEach((d,index)=>{
        const b=document.createElement('button');
        const value=d[series];
        b.dataset.day=d.day;
        b.dataset.label=title;
        b.dataset.value=value==null?'未统计':num(value);
        b.setAttribute('aria-label',d.day+' '+title+' '+b.dataset.value);
        b.className=value==null?'missing':value===0?'zero':'';
        b.innerHTML=`<i data-value="${num(value)}" style="--bar:${value?value/peak*100:0}%"></i><span>${esc(d.day.slice(5).replace('-','/'))}</span>`;
        b.onclick=b.onfocus=()=>inspect(index);
        b.onpointerenter=e=>{if (e.pointerType==='mouse' && !chart.contains(document.activeElement)) inspect(index);};
        chart.append(b);
      });
      inspect(range.length-1);
      root.querySelector('tbody').innerHTML=range.reverse().map(d=>`<tr><th scope="row">${esc(d.day)}</th><td>${num(d.joined)}</td><td>${num(d.active)}</td><td>${num(d.views)}</td></tr>`).join('');
    }
    root.onclick=e=>{
      const b=e.target.closest('button');
      if (!b) return;
      if (b.dataset.jump || b.dataset.metric==='users') return go(b.dataset.jump || 'users', b.dataset.jump==='users'?{scope:'admin'}:{});
      if (b.dataset.days) days=Number(b.dataset.days);
      else if (b.dataset.series || b.dataset.metric) series=b.dataset.series || b.dataset.metric;
      else return;
      draw();
    };
    draw();
  }

  const labels={
    ban:'封禁',mute:'禁言',unban:'解除封禁',unmute:'解除禁言',ink:'调整墨滴',message:'发消息',
    promote:'任命管理员',demote:'撤销管理员',delete:'删除账号',remove:'移除评论',revise:'修订正文',drop:'删除段落',
  };
  function accountCard(u,index) {
    const admin=u.role==='admin', self=u.id===session.user.id;
    const actions=self ? [] : admin ? ['message'] :
      ['message','ink',u.mute?'unmute':'mute',u.ban?'unban':'ban'];
    if (session.canManageRoles && (!admin || u.delegated) && !self) actions.push(admin?'demote':'promote');
    if (!admin && !self) actions.push('delete');
    const limits=['ban','mute'].filter(k=>u[k]).map(k=>
      `<p class="restriction"><strong>${labels[k]}中</strong> ${u[k].until?'至 '+date(u[k].until):'永久'} · ${esc(u[k].reason)}</p>`).join('');
    const identity=admin?badge(u.delegated?'管理员 · 站内任命':'管理员 · 站点授权'):'<span class="muted">普通账号</span>';
    return `<div class="account-row">
        <span class="initial ${admin?'staff':''}" aria-hidden="true">${esc(Array.from(u.username)[0])}</span>
        <div class="account-name"><h3>${esc(u.username)}</h3>${identity}</div>
        <div class="account-facts muted"><span>${esc(date(u.created_at).slice(0,10))} 注册</span>
          <span>${num(u.project_count)} 部作品</span><span>${num(u.inkBalance)} 墨滴</span>
        </div>
        ${self?badge('本人'):`<button class="small manage" aria-expanded="false" aria-controls="account-${index}">管理账号</button>`}
      </div>
      ${limits}
      <div id="account-${index}" class="account-tools stack" hidden>
        <div class="row admin-actions">${actions.map(k=>`<button class="small ${['delete','demote','ban'].includes(k)?'danger':''}" data-action="${k}">${labels[k]}</button>`).join('')}</div>
        <div class="tools" hidden></div>
      </div>`;
  }
  function textCard(r,comment,last,filtered) {
    const kind=r.source==='review'?'段评':r.parentId?'回复':'评论';
    const long=r.content.length>180 || r.content.split('\n').length>4;
    return `<div class="between passage-meta">
        <div class="row">${comment?badge(kind):badge('第 '+r.seq+' 段')}<strong>${esc(r.authorName)}</strong>
          <span class="muted">${esc(date(r.createdAt))}</span></div>
        <span class="muted">${comment?'《'+esc(r.projectName)+'》第 '+r.seq+' 段':r.revisionCount?'已修订 '+num(r.revisionCount)+' 次':'原始版本'}</span>
      </div>
      <pre class="excerpt ${long?'short':''}">${esc(r.content)}</pre>
      <div class="row passage-actions">
        ${long?'<button class="small expand-text" aria-expanded="false">展开全文</button>':''}
        ${comment?
          `<button class="small" data-action="open">查看作品正文</button><button class="danger small" data-action="remove">移除评论</button>`:
          `${filtered?'<button class="small" data-action="context">查看上下文</button>':''}<button class="small" data-action="revise">修订正文</button>
           ${last && r.seq>1?'<button class="danger small" data-action="drop">删除段落</button>':''}`}
      </div>`;
  }

  function revisionPreview(original,content) {
    const before=Array.from(original), after=Array.from(content.trim());
    let start=0;
    while (start<before.length && before[start]===after[start]) start++;
    const excerpt=chars=>(start>24?'…':'')+chars.slice(Math.max(0,start-24),start+90).join('')+(chars.length>start+90?'…':'');
    return `首处修改对照\n原文　${excerpt(before)}\n修订　${excerpt(after)}`;
  }

  async function records(root,view,options,current) {
    const users=view==='users',lines=view==='content';
    const hint=users?'搜索用户名':lines?'搜索段号、作者或正文':'搜索评论、用户名或书名';
    const path=users?'/admin/users':lines?'/admin/projects/'+url(options.id)+'/lines':'/admin/comments';
    let page=0, query=options.query || '', ticket=0;
    root.innerHTML=`<div class="panel">
      ${lines?`<div class="between"><h2>《${esc(options.title)}》</h2><div class="row">${options.origin?'<button id="returnComments">返回评论列表</button>':''}<button id="projectList">返回作品</button><button id="filterComments">本书评论</button></div></div>
        <p class="muted">修订保留署名和历史记录。仅可删除未被续写的末段，开篇不可单独删除。</p>`:''}
      ${view==='comments' && options.id?`<div class="between">《${esc(options.title)}》<div class="row">${options.projectList?'<button id="fromBook">返回作品</button>':''}<button id="allComments">全部评论</button></div></div>`:''}
      <form role="search" class="row record-search"><input type="search" aria-label="${hint}" placeholder="${users?hint:lines?'段号、作者或正文':'评论、用户名或书名'}" maxlength="80">${users?'<select aria-label="账号范围"><option value="all">全部账号</option><option value="admin">管理员</option><option value="ban">封禁中</option><option value="mute">禁言中</option></select>':''}<button class="primary">搜索</button></form>
      <div class="list"></div><div class="row pages"></div>
    </div>`;
    const list=root.querySelector('.list'), pages=root.querySelector('.pages');
    if (lines) {
      root.querySelector('#projectList').onclick=()=>go('projects',options.projectList);
      root.querySelector('#filterComments').onclick=()=>go('comments',{id:options.id,title:options.title,projectList:options.projectList});
      if (options.origin) root.querySelector('#returnComments').onclick=()=>go('comments',options.origin);
    }
    if (root.querySelector('#fromBook')) root.querySelector('#fromBook').onclick=()=>go('projects',options.projectList);
    if (root.querySelector('#allComments')) root.querySelector('#allComments').onclick=()=>go('comments');
    const search=root.querySelector('form');
    const scope=search.querySelector('select');
    const input=search.querySelector('input');
    input.value=query;
    if (scope) {
      scope.value=options.scope || 'all';
      scope.onchange=()=>search.requestSubmit();
    }
    search.onsubmit=e=>{
      e.preventDefault();
      query=input.value.trim();
      load(0);
    };
    input.oninput=()=>{if (!input.value && query) search.requestSubmit();};
    async function load(next,target) {
      const check=++ticket;
      const args=new URLSearchParams({limit:users?13:12,offset:next*12,q:query});
      if (scope) args.set('scope',scope.value);
      if (view==='comments' && options.id) args.set('projectId',options.id);
      list.setAttribute('aria-busy','true');
      list.innerHTML='<p class="empty loading" role="status">正在读取…</p>';
      pages.replaceChildren();
      let result;
      try {
        result=await api(path+'?'+args);
      } catch(error) {
        if (!current() || check!==ticket) return;
        list.innerHTML=`<div class="empty"><p role="alert">${esc(error.message)}</p><button class="small">重试</button></div>`;
        list.querySelector('button').onclick=()=>load(next,target);
        return;
      } finally {
        if (check===ticket) list.removeAttribute('aria-busy');
      }
      if (!current() || check!==ticket) return;
      const rows=users?result.users:lines?result.lines:result.comments;
      // Published sequences start at 1. Check the immutable ID in case a tail was replaced.
      const hit=target?rows.findIndex(row=>row.id===target.id && row.source===target.source):-1;
      if (lines && target && hit<0) {
        list.innerHTML='<div class="empty"><p role="alert">对应的段落已变动，请重新核对。</p><button class="small">查看当前正文</button></div>';
        list.querySelector('button').onclick=()=>load(0);
        return;
      }
      if (!rows.length && next>0) return load(next-1);
      page=next;
      options.page=page;
      options.query=query;
      options.target=target;
      if (scope) options.scope=scope.value;
      const more=users ? rows.length>12 : result.hasMore;
      list.innerHTML=rows.slice(0,12).map((row,i)=>`<article class="record ${i===hit?'located':''}" data-i="${i}">
        ${users?accountCard(row,i):textCard(row,!lines,!more && !query && i===rows.length-1,!!query)+'<div class="tools" hidden></div>'}</article>`).join('') ||
        `<div class="empty"><p role="status">${query?'没有与“'+esc(query)+'”匹配的记录':users?'该范围内暂无账号':lines?'这部作品暂无已发布段落':'暂无评论'}</p>
         ${query || (scope && scope.value!=='all')?'<button type="button" class="reset-list">清除筛选</button>':''}</div>`;
      if (hit>=0) {
        const record=list.querySelector('.located');
        record.tabIndex=-1;
        const marker=lines ? (target.context?'定位段落':'评论所在段落') : '原评论';
        record.querySelector('.passage-meta .row').insertAdjacentHTML('afterbegin',badge(marker));
        if (lines && options.origin) {
          const back=document.createElement('button');
          back.className='small';
          back.textContent='返回原评论';
          back.onclick=()=>go('comments',options.origin);
          record.querySelector('.passage-actions').append(back);
        }
        record.focus({preventScroll:true});
        record.scrollIntoView({block:'center'});
      }
      const reset=list.querySelector('.reset-list');
      if (reset) reset.onclick=()=>{
        input.value='';
        if (scope) scope.value='all';
        search.requestSubmit();
        input.focus();
      };
      if (page || more) pages.innerHTML=`<button ${!page?'disabled':''}>上一页</button><span class="muted">第 ${page+1} 页</span><button ${!more?'disabled':''}>下一页</button>`;
      pages.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>run(b,async()=>{
        await load(page+(i?1:-1));
        if (current()) search.scrollIntoView({block:'center'});
      }));
      list.onclick=e=>{
        const expand=e.target.closest('.expand-text');
        if (expand) {
          const excerpt=expand.closest('article').querySelector('.excerpt');
          const collapsed=excerpt.classList.toggle('short');
          expand.setAttribute('aria-expanded',String(!collapsed));
          expand.textContent=collapsed?'展开全文':'收起全文';
          if (collapsed) excerpt.scrollIntoView({block:'nearest'});
          return;
        }
        const manage=e.target.closest('.manage');
        if (manage) {
          const panel=manage.closest('article').querySelector('.account-tools');
          if (panel.querySelector('button:disabled')) return;
          panel.hidden=!panel.hidden;
          manage.setAttribute('aria-expanded',String(!panel.hidden));
          manage.textContent=panel.hidden?'管理账号':'收起';
          const password=panel.querySelector('[type=password]');
          if (password) password.value='';
          return;
        }
        const action=e.target.closest('[data-action]');
        if (!action) return;
        const article=action.closest('article'), row=rows[Number(article.dataset.i)];
        const key=action.dataset.action;
        if (key==='context') {
          input.value=query='';
          return load(Math.floor((row.seq-1)/12),{id:row.id,context:true});
        }
        if (key==='open') return go('content',{
          id:row.projectId,title:row.projectName,page:Math.floor((row.seq-1)/12),projectList:options.projectList,
          target:{id:row.continuationId},origin:{...options,target:{id:row.id,source:row.source}},
        });
        const tools=article.querySelector('.tools');
        if (tools.querySelector(':disabled')) return;
        tools.hidden=false;
        const target=users?row.username:'《'+(row.projectName||options.title)+'》第 '+row.seq+' 段';
        const role=key==='promote'||key==='demote';
        const reason=key!=='message' && key!=='delete' && key!=='drop';
        const fields={
          message:'<label>站内消息<textarea name="content" maxlength="1200" required></textarea></label>',
          ink:`<label>调整数量（增加填正数，扣除填负数）<input name="delta" type="number" min="-100000" max="100000" required></label>
            <p class="muted">当前余额 ${num(row.inkBalance)} 墨滴<span class="balance" aria-live="polite"></span></p>`,
          delete:`<label>永久删除该账号及关联的私人数据，输入用户名「${esc(row.username)}」确认<input name="check" autocomplete="off" required></label>`,
          drop:'<p class="danger">将同时永久删除本段的评论和修订历史。</p>',
          revise:`<label>正文<textarea name="content" rows="10" maxlength="24000" required>${esc(row.content)}</textarea></label>
            <p class="muted">保留原署名和版本历史。修改会使原公开授权失效。</p>`,
        };
        const settings=role ? '<label>验证你的管理员密码<input type="password" name="password" autocomplete="current-password" required></label><p class="muted">对方需要重新登录。站内任命的管理员不能任免其他账号。</p>'
          :['ban','mute'].includes(key)?`<label>生效时长<select name="hours"><option value="1">1 小时</option><option value="24" selected>24 小时</option><option value="72">3 天</option><option value="168">7 天</option><option value="720">30 天</option><option value="">永久</option></select></label>
            <p class="muted">释放正在占用的续写权，保留草稿和申诉渠道。${key==='mute'?'仍可阅读和私人写作。':'暂停账号的站内业务。'}</p>`:fields[key]||'';
        tools.innerHTML=`<form class="action-form stack"><h3>${labels[key]} · ${esc(target)}</h3>${settings}
          ${reason?`<label>处理理由（${key==='revise'?'站内读者可见':'对方可见'}）<textarea name="reason" maxlength="${users?300:500}" required></textarea></label>`:''}
          <div class="row"><button type="submit" class="primary">继续</button><button type="button">取消</button></div></form>`;
        const form=tools.querySelector('form');
        if (key==='ink') form.elements.delta.oninput=()=>{
          const field=form.elements.delta, amount=field.valueAsNumber, result=row.inkBalance+amount;
          const invalid=!amount || result<0 || !Number.isInteger(amount) || Math.abs(amount)>100000;
          const output=form.querySelector('.balance');
          output.classList.toggle('danger',invalid);
          output.textContent=!field.value?'':invalid?' · 请核对调整数量':' → 调整后 '+num(result)+' 墨滴';
        };
        form.querySelector('input,textarea,select,button').focus();
        form.querySelector('[type=button]').onclick=()=>{tools.replaceChildren();tools.hidden=true;action.focus();};
        form.onsubmit=event=>{
          event.preventDefault();
          const submit=form.querySelector('[type=submit]');
          run(submit,async()=>{
            const data=Object.fromEntries(new FormData(form));
            const userPath='/admin/users/'+url(row.id);
            let endpoint=userPath, body, detail=target, method='POST';
            if (key==='message') {
              endpoint='/admin/messages';body={toUserId:row.id,content:data.content};
              detail+='将收到这条站内消息。\n'+data.content;
            } else if (key==='delete') {
              if (data.check!==row.username) throw Error('用户名不匹配');
              method='DELETE';detail+=' 的账号及关联的私人数据将被永久删除，无法恢复。';
            } else if (role) {
              endpoint+='/role';
              body={role:key==='promote'?'admin':'user',password:data.password,reason:data.reason};
              detail+=' 将被退出所有已登录设备。';
              if (key==='promote') detail+='重新登录后可管理作品、用户、全站公告和墨滴。';
            } else if (key==='ink') {
              const delta=Number(data.delta);
              if (!delta || row.inkBalance+delta<0) throw Error('请填写非零数量，调整后余额不能为负');
              endpoint+='/ink';body={delta,expectedBalance:row.inkBalance,reason:data.reason};
              detail+=' 的墨滴余额将从 '+row.inkBalance+' 变为 '+(row.inkBalance+delta)+'。';
            } else if (users) {
              const hours=key.startsWith('un')?0:data.hours?Number(data.hours):null;
              endpoint+='/restriction';body={kind:key.replace(/^un/,''),hours,reason:data.reason};
              detail+=hours===0?' 将解除该项限制。':' 将被'+labels[key]+(hours===null?'（永久）':hours+' 小时')+'。';
            } else if (key==='remove') {
              endpoint='/admin/comments/'+url(row.id)+'/remove';
              body={projectId:row.projectId,continuationId:row.continuationId,source:row.source,reason:data.reason};
              detail+=' · '+row.authorName+'\n'+row.content;
            } else if (key==='revise') {
              endpoint=path+'/'+url(row.id)+'/revise';
              body={content:data.content,reason:data.reason,baseRevisionCount:row.revisionCount};
              if (data.content.trim()===row.content) throw Error('正文尚未修改');
              detail+=' 将产生新版本，原公开授权失效。\n\n'+revisionPreview(row.content,data.content);
            } else {
              endpoint='/continuations/'+url(row.id);method='DELETE';
              detail+=' 的正文、评论及修订历史都会删除，无法撤销。\n'+row.content;
            }
            if (reason) detail+='\n处理理由　'+data.reason;
            if (!await confirm(labels[key]+'？',detail,labels[key]) || !current() || !form.isConnected) return;
            if (role) form.elements.password.value='';
            await api(endpoint,{method,body});
            if (!current()) return;
            tools.replaceChildren();
            toast('已完成 · '+labels[key]);
            await load(page);
          });
        };
      };
    }
    await load(options.page || 0,options.target);
  }

  async function notices(root) {
    const data=await api('/admin/broadcasts');
    const banner=data.banner;
    const sent=b=>b.sent?'已送达 '+num(b.sent)+' 个账号':'';
    root.innerHTML=`<form class="stack notice-form">
        <section class="panel">
          <h2>发布通知</h2>
          <label><span class="between">标题<small class="muted" data-count="title"></small></span>
            <input name="title" maxlength="60" required></label>
          <label><span class="between">正文<small class="muted" data-count="body"></small></span>
            <textarea name="body" rows="6" maxlength="1200" required></textarea></label>
          <fieldset class="channels"><legend>发布范围 <small class="muted">可多选</small></legend>
            <label><input type="checkbox" name="banner" checked>
              <span>全站公告<small>访客也能看到${banner?'，将替换当前公告':'，可随时撤下'}</small></span></label>
            <label><input type="checkbox" name="inbox">
              <span>站内群发<small>全部 ${num(data.users)} 个账号，送达后无法撤回</small></span></label>
          </fieldset>
        </section>
        <section class="panel preview">
          <div class="between"><h2>内容预览</h2><span class="badge">未发布</span></div>
          <div class="notice-copy"><h3></h3><pre></pre></div>
          <p class="delivery" role="status"></p>
          <button class="primary">预览并确认</button>
        </section>
      </form>
      ${banner?`<section class="panel"><div class="between"><div class="row"><h2>当前公告</h2>${badge('展示中')}</div><button class="danger small" id="removeBanner">撤下公告</button></div>
        <div class="notice-copy"><h3>${esc(banner.title)}</h3><pre>${esc(banner.body)}</pre></div></section>`:''}
      <section class="panel notice-history"><h2>最近发布</h2>
        <div>${data.items.map(b=>`<details><summary><strong>${esc(b.title)}</strong>
          <span class="muted">${[b.banner?(b.removed_at?'已撤下':'展示中'):'',sent(b)].filter(Boolean).join(' · ')}</span></summary>
          <p class="muted">${esc(date(b.created_at))} · ${esc(b.username||'已删除账号')}</p>
          <pre>${esc(b.body)}</pre></details>`).join('')||'<p class="muted">还没有发布记录</p>'}</div></section>`;
    const form=root.querySelector('form');
    const fields=form.elements;
    let id=crypto.randomUUID();
    function preview() {
      for (const [name,tag,hint] of [['title','h3','通知标题'],['body','pre','在正文框输入内容即可预览。']]) {
        const field=fields[name], copy=form.querySelector('.notice-copy '+tag);
        copy.textContent=field.value.trim() || hint;
        copy.classList.toggle('placeholder',!field.value.trim());
        form.querySelector('[data-count="'+name+'"]').textContent=field.value.length+' / '+field.maxLength;
      }
      const announce=fields.banner.checked, inbox=fields.inbox.checked;
      const delivery=form.querySelector('.delivery');
      const messages=[];
      if (announce) messages.push(banner?'将替换全站公告「'+banner.title+'」。':'将在全站展示，访客可见。');
      if (inbox) messages.push('将发给 '+num(data.users)+' 个账号，无法撤回。');
      const instruction=messages.join('\n') || '请至少选择一种发布范围。';
      if (delivery.textContent!==instruction) delivery.textContent=instruction;
      delivery.classList.toggle('danger',inbox || !announce);
      form.querySelector('button').disabled=!announce && !inbox;
    }
    preview();
    form.oninput=()=>{
      id=crypto.randomUUID();
      preview();
    };
    form.onsubmit=e=>{
      e.preventDefault();
      run(form.querySelector('button'),async()=>{
        const body={id,title:fields.title.value.trim(),body:fields.body.value.trim(),banner:fields.banner.checked,
          inbox:fields.inbox.checked,expectedUsers:data.users,expectedBanner:banner?.id || null};
        if (!body.banner && !body.inbox) throw Error('请选择公告或站内消息');
        if (!body.title || !body.body) throw Error('请填写标题和正文');
        const target=[body.banner?(banner?'替换全站公告':'发布全站公告'):'',body.inbox?'群发给 '+num(data.users)+' 个账号，无法撤回':''].filter(Boolean).join('，');
        if (!await confirm(target+'？',body.title+'\n\n'+body.body,'确认发布') || !root.isConnected) return;
        form.inert=true;
        let result;
        try { result=await api('/admin/broadcasts',{method:'POST',body}); }
        finally { form.inert=false; }
        if (!root.isConnected) return;
        toast(result.sent?'已发送给 '+num(result.sent)+' 个账号':'公告已发布');
        await go('notices');
      });
    };
    const close=root.querySelector('#removeBanner');
    if (close) close.onclick=()=>run(close,async()=>{
      if (!await confirm('撤下「'+banner.title+'」？','新打开的页面将不再显示。已送达的站内消息会保留。','撤下') || !root.isConnected) return;
      await api('/admin/broadcasts/'+url(banner.id),{method:'DELETE'});
      if (root.isConnected) {toast('已撤下公告');await go('notices');}
    });
  }

  const actionNames={
    ban_user:'封禁账号',unban_user:'解除封禁',mute_user:'禁言',unmute_user:'解除禁言',grant_admin:'任命管理员',
    revoke_admin:'撤销管理员',adjust_ink:'调整墨滴',send_message:'发送站内消息',delete_user:'删除账号',
    remove_comment:'移除评论',revise_continuation:'修订正文',delete_any_continuation:'删除正文段落',
    publish_broadcast:'发布通知',unpublish_banner:'撤下全站公告',force_complete_project:'强制完结',
    reopen_project:'重新开放作品',force_delete_project:'删除作品',force_release_writer:'释放续写权',
    pin_project:'置顶作品',unpin_project:'取消置顶',revoke_project_boost:'撤回限时置顶',writer_lock_auto_released:'续写权到期',
    release_first_issue:'发布首期接力',retain_first_opening:'保留首期开篇',
    set_editorial_pick:'本周选稿',clear_editorial_pick:'撤下本周选稿',select_retained_opening:'调整开篇精选',
    unfeature_story:'撤下精选',feature_story:'选入精选',feature_story_photo:'更换精选配图',feature_story_issue:'调整期号',
    update_project_recruitment:'调整招募',remove_project_team_member:'移除团队成员',
  };
  const auditFields={
    username:'用户名',title:'标题',role:'账号身份',hours:'生效时长',until:'截止时间',released:'释放续写权数',
    before:'原余额',delta:'调整数量',balance:'新余额',content:'消息内容',reason:'处理理由',
    projectId:'作品编号',continuationId:'段落编号',authorId:'作者编号',revisionId:'修订编号',userId:'用户编号',
    releasedUserId:'执笔人编号',releasedUsername:'执笔人',lastActiveAt:'最近活跃',timeoutHours:'超时小时数',
    banner:'全站公告',sent:'送达账号数',replaced:'替换公告编号',slot:'栏目',seq:'段号',week:'当周起始日',
    via:'操作来源',pinned:'置顶',featured:'入选精选',photo:'配图',from:'原期号',issue:'新期号',isOpen:'开放招募',boostIds:'助力编号',revokedAt:'撤回时间',
  };
  function auditGroup(log) {
    if (log.target_type==='broadcast' || log.action==='send_message') return '通知';
    if (log.target_type==='user') return '账号';
    if (['continuation','comment','review'].includes(log.target_type)) return '正文与评论';
    if (/feature|editorial|retained_opening|first_issue|first_opening/.test(log.action)) return '精选';
    if (log.target_type==='project') return '作品与团队';
    return '其他';
  }
  function auditValue(key,value) {
    if (key==='hours') return value==null?'永久':value===0?'已解除':value+' 小时';
    if (value==null) return '—';
    if (typeof value==='boolean') return value?'是':'否';
    if (key==='until' || key==='revokedAt') return date(value);
    if (key==='role') return value==='admin'?'管理员':'普通账号';
    if (key==='via') return value==='operator-cli'?'站点维护':value==='preview'?'本地预览':value;
    if (key==='photo') return window.WF_PHOTOS.get(value)?.title || value;
    if (key==='slot') return value==='opening'?'每周一个开头':value==='turn'?'本周最意外的一笔':value;
    if (key==='delta') return (value>0?'+':'')+num(value);
    return Array.isArray(value)?value.join('、'):typeof value==='number'?num(value):String(value);
  }
  function auditEntry(log) {
    const group=auditGroup(log);
    const action=actionNames[log.action] || log.action;
    const by=log.operator || (log.action==='writer_lock_auto_released'?'系统':'已删除账号');
    let details={};
    try { details=JSON.parse(log.details || '{}') || {}; }
    catch { details={note:'该条历史记录的详情无法解析'}; }
    const subject=details.username || details.title || log.subject || '';
    const fields=[['对象编号',log.target_id || '—'],...Object.entries(details).map(([k,v])=>
      [k==='note'?'说明':auditFields[k] || k,auditValue(k,v)])];
    const balance=log.action==='adjust_ink'?num(details.before)+' → '+num(details.balance)+' 墨滴':'';
    const hint=[balance,details.reason].filter(Boolean).join(' · ');
    const terms=[group,action,log.action,by,subject,date(log.created_at),log.details,...fields.flat()].join(' ').toLowerCase();
    return {group,terms,day:date(log.created_at).slice(0,10),clock:date(log.created_at).slice(11,16),action,by,subject,hint,fields};
  }
  async function audit(root) {
    const {logs}=await api('/admin/audit-logs');
    const entries=logs.map(auditEntry);
    const groups=[...new Set(entries.map(entry=>entry.group))];
    root.innerHTML=`<section class="panel">
      <div class="row record-search audit-filter">
        <input type="search" aria-label="筛选操作记录" placeholder="操作、管理员、对象或理由">
        <select aria-label="操作类别"><option value="">全部类别</option>
          ${groups.map(group=>`<option>${group}</option>`).join('')}</select>
      </div>
      <div class="between"><p class="muted" role="status"></p><button class="small clear-audit" hidden>清除筛选</button></div>
      <div class="list timeline"></div><div class="row pages"></div></section>`;
    const input=root.querySelector('input'), scope=root.querySelector('select'), reset=root.querySelector('.clear-audit');
    const list=root.querySelector('.list'), pages=root.querySelector('.pages'), limit=15;
    function draw(page=0) {
      const q=input.value.trim().toLowerCase();
      const matches=entries.filter(entry=>(!scope.value || scope.value===entry.group) && entry.terms.includes(q));
      reset.hidden=!q && !scope.value;
      root.querySelector('[role=status]').textContent=`最近 ${entries.length} 条操作记录${reset.hidden?'':' · 匹配 '+matches.length+' 条'}`;
      const rows=matches.slice(page*limit,(page+1)*limit);
      list.innerHTML=rows.map(({day,clock,group,action,by,subject,hint,fields},i)=>
        `${rows[i-1]?.day===day?'':`<h3 class="audit-day">${esc(day)}</h3>`}
        <article class="audit-record">
          <time datetime="${esc(day+'T'+clock)}">${esc(clock)}</time>
          <div>
            <div class="between">
              <div class="row">${badge(group)}<strong>${esc(action)}</strong>${subject?`<span>${esc(subject)}</span>`:''}</div>
              <span class="muted">操作人 · ${esc(by)}</span>
            </div>
            ${hint?`<p class="audit-hint">${esc(hint)}</p>`:''}
            <details><summary class="muted">操作详情</summary><dl>
              ${fields.map(([name,value])=>`<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`).join('')}
            </dl></details>
          </div>
        </article>`).join('') || `<p class="empty">${entries.length?'没有匹配的操作记录':'暂无操作记录'}</p>`;
      const total=Math.ceil(matches.length/limit);
      pages.innerHTML=total<=1?'':`<button ${page?'':'disabled'}>上一页</button>
        <span class="muted">第 ${page+1} / ${total} 页</span><button ${page+1===total?'disabled':''}>下一页</button>`;
      pages.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{
        draw(page+(i?1:-1));
        root.scrollIntoView({block:'start'});
        const heading=list.querySelector('h3');
        heading.tabIndex=-1;
        heading.focus({preventScroll:true});
      });
    }
    input.oninput=scope.onchange=()=>draw();
    reset.onclick=()=>{input.value=scope.value='';draw();input.focus();};
    draw();
  }
  verify();
})();
