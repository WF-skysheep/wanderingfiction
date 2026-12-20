(() => {
  'use strict';

  // 站内信列表与跨页提醒共用相同的目标判断。只允许站内已知动作。
  function targetFor(message) {
    if (!message) return null;
    const { action, projectId, targetId, kind } = message;
    if (action === 'community') return kind === 'collaboration' && projectId ? 'collaboration' : 'activity';
    if (action === 'awards') return 'awards';
    if (action === 'worldbook') return projectId ? 'project' : targetId ? 'worldbook' : null;
    if (!projectId) return null;
    if (action === 'project') return kind === 'continuation' || kind === 'gift' ? 'line' : 'project';
    if (action === 'revisions') return targetId ? 'revisions' : 'project';
    return action === 'comments' || action === 'reviews' ? action : null;
  }

  function projectLink(message) {
    if (message?.action !== 'project' || !message.projectId) return '';
    const line = targetFor(message) === 'line' ? '&line=' + encodeURIComponent(message.targetId || 'latest') : '';
    return 'wf.html?project=' + encodeURIComponent(message.projectId) + '&from=notice' + line;
  }

  // 等待项目切换时用户可能已经打开另一部作品。旧请求不能抢回焦点。
  function lineDestination(detail, projectId, targetId) {
    if (!detail || detail.id !== projectId) return null;
    const lines = detail.continuations || [];
    const line = targetId ? lines.find(item => item.id === targetId) : lines[lines.length - 1];
    return line ? { id: line.id } : { missing: true };
  }

  const features = Object.freeze({ targetFor, projectLink, lineDestination });
  if (typeof module === 'object' && module.exports) module.exports = features;
  else window.WF_NOTICE_TARGETS = features;
})();
