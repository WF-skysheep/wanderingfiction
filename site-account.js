// 三个工作区共用同一组账号操作，订阅页面已确认的会话，不额外读取账号。
(() => {
  'use strict';
  const tools = document.querySelector('.home-tools');
  if (!tools) return;
  const novel = document.body.dataset.wfPage === 'novel';
  const controls = document.createElement('div');
  controls.id = 'accountTools';
  controls.hidden = true;
  const message = `<svg width="19" height="19" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11.8c1.3-1.5 1.7-2.3 1.7-5a4.3 4.3 0 0 1 8.6 0c0 2.7.4 3.5 1.7 5ZM6.6 14a2 2 0 0 0 2.8 0M8 1v1.5"/></svg>
    <span class="tool-label">消息中心</span><span id="msgDot"><span class="visually-hidden">有未读消息</span></span>`;
  controls.innerHTML = `
    ${novel ? `<button type="button" id="btnMessages" aria-haspopup="dialog" aria-controls="msgModal" title="消息中心">${message}</button>`
      : `<a id="btnMessages" href="./wf.html?panel=messages" title="消息中心">${message}</a>`}
    <button type="button" id="btnAccount" aria-expanded="false" aria-controls="accountMenu" title="账号">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="9" r="3.25"/><path d="M5.5 19.5C6.7 13 17.3 13 18.5 19.5"/></svg>
      <span class="tool-label">账号</span>
    </button>
    <div id="accountMenu" role="group" aria-label="账号操作" hidden>
      ${novel ? '<button id="btnProfile" type="button" aria-haspopup="dialog" aria-controls="communityModal">个人资料</button>'
        : '<a id="btnProfile" href="./wf.html?panel=profile">个人资料</a>'}
    </div>`;
  tools.append(controls);
  const menu = controls.querySelector('#accountMenu');
  const button = controls.querySelector('#btnAccount');
  const logout = document.getElementById('btnLogout') || document.createElement('button');
  const bindSlot = logout.parentNode;
  logout.type = 'button';
  logout.id = 'btnLogout';
  logout.textContent = '退出登录';
  if (!bindSlot) menu.append(logout);
  function toggle(open, focus = false) {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (focus) (open ? menu.firstElementChild : button).focus({ preventScroll: true });
  }
  button.onclick = () => toggle(menu.hidden, true);
  controls.addEventListener('keydown', event => {
    if (!menu.hidden && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      toggle(false, true);
    } else if (event.target === button && event.key === 'ArrowDown') {
      event.preventDefault();
      toggle(true, true);
    }
  });
  menu.addEventListener('click', event => {
    if (event.target.closest('button, a') && !event.target.closest('#noticePreference')) toggle(false, true);
  }, true);
  for (const type of ['pointerdown', 'focusin']) {
    document.addEventListener(type, event => {
      if (!menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) toggle(false);
    }, true);
  }
  window.addEventListener('wf-session', ({ detail }) => {
    const active = detail.loggedIn && !detail.emailBindRequired;
    const staff = Boolean(active && detail.isAdmin);
    button.toggleAttribute('data-staff', staff);
    button.title = staff ? '管理员账号' : '账号';
    button.querySelector('.tool-label').textContent = button.title;
    menu.querySelector('.staff-link')?.remove();
    if (staff) {
      const admin = document.createElement('a');
      admin.className = 'staff-link';
      admin.href = './admin.html';
      admin.innerHTML = '管理中心 <small>管理员</small>';
      menu.prepend(admin);
    }
    controls.hidden = !active;
    if (!active) toggle(false);
    const holder = active || !bindSlot ? menu : bindSlot;
    if (logout.parentNode !== holder) holder.append(logout);
    controls.querySelector('#msgDot').classList.toggle('show', active && detail.unreadCount > 0);
  });
  window.addEventListener('wf-notices-read', () => controls.querySelector('#msgDot').classList.remove('show'));
  window.addEventListener('pagehide', () => toggle(false));
  window.WF_ACCOUNT = Object.freeze({
    bindLogout(request, showError, canLeave = () => true) {
      logout.onclick = async () => {
        if (logout.disabled || !canLeave()) return;
        logout.disabled = true;
        try {
          await request();
          window.WF_SITE_CONFIG?.notifyAccountChange?.();
          location.reload();
        } catch (error) {
          logout.disabled = false;
          showError(error);
        }
      };
    },
  });
})();
