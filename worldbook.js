const API_CANDIDATES = window.WF_SITE_CONFIG.getApiBases();

const CATEGORY_LABELS = {
  character: "人物",
  location: "地点",
  faction: "阵营",
  timeline: "时间线",
  rule: "规则",
};

const PROPOSAL_STATUS_LABELS = {
  pending: "待审阅",
  accepted: "已采纳",
  rejected: "未采纳",
  withdrawn: "已撤回",
};

const REVISION_ACTION_LABELS = {
  update: "修订正典",
  accept_proposal: "采纳词条建议",
  attach_project: "补挂正典世界书",
};

const state = {
  apiBase: API_CANDIDATES[0] || "",
  user: null,
  worldbooks: [],
  projects: [],
  selectedId: "",
  detail: null,
  category: "character",
  selectedEntryId: "",
  selectedRelationId: "",
  aiDraft: null,
  overviewDirty: false,
  publicPage: 1,
  publicQuery: "",
  publicListRequest: 0,
  publicReaderRequest: 0,
};

const el = (id) => document.getElementById(id);
let toastTimer = null;

function toast(message, isError = false) {
  const node = el("toast");
  node.textContent = message || "";
  node.classList.toggle("err", isError);
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 2600);
}

// 将浏览器/网络原始报错转换为用户可读的中文提示；原始信息仍可在控制台排查
const userErrorMessage = (error) => {
  const raw = String((error && error.message) || error || '').trim();
  if (error && error.name === 'AbortError') return '请求已取消';
  if (/failed to fetch|networkerror|network request failed|load failed|network error|fetch failed/i.test(raw)) return '网络连接失败，请检查网络后重试';
  if (/timed? ?out/i.test(raw)) return '请求超时，请稍后重试';
  if (/unexpected token|invalid json|is not valid json|json parse/i.test(raw)) return '服务器返回数据异常，请稍后重试';
  if (/^HTTP \d{3}$/.test(raw)) return `请求失败（${raw}）`;
  return raw || '操作失败，请稍后重试';
};

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtTime(v) {
  return String(v || "").replace("T", " ").slice(0, 19);
}

function setBusy(button, busy, busyText = "处理中...") {
  if (!button) return;
  if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? busyText : button.dataset.idleText;
}

async function api(path, options = {}) {
  let lastError = null;
  for (const base of API_CANDIDATES) {
    try {
      const response = await fetch(base + "/wf/api" + path, {
        method: options.method || "GET",
        credentials: "include",
        headers: options.body
          ? { "Content-Type": "application/json", ...(options.headers || {}) }
          : options.headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const type = response.headers.get("content-type") || "";
      const data = type.includes("application/json") ? await response.json() : await response.text();
      if (!response.ok) {
        const error = new Error((data && data.error) || `HTTP ${response.status}`);
        error.responseReceived = true;
        throw error;
      }
      state.apiBase = base;
      return data;
    } catch (error) {
      if (error.responseReceived) throw error;
      lastError = error;
    }
  }
  throw lastError || new Error("后端连接失败");
}

const narrowShelf = window.matchMedia("(max-width: 920px)");

function syncShelfView() {
  if (!state.user) {
    el("shelfNav").classList.add("hidden");
    el("publicLibrary").classList.add("hidden");
    el("myWorldbooks").classList.add("hidden");
    return;
  }
  el("shelfNav").classList.remove("hidden");
  const allView = location.hash === "#publicLibrary";
  const enteringLibrary = allView && el("publicLibrary").classList.contains("hidden");
  el("publicLibrary").classList.toggle("hidden", !allView);
  el("myWorldbooks").classList.toggle("hidden", allView);
  for (const [id, active] of [["publicShelfLink", allView], ["myShelfLink", !allView]]) {
    if (active) el(id).setAttribute("aria-current", "page");
    else el(id).removeAttribute("aria-current");
  }
  if (enteringLibrary || (allView && !state.publicListRequest)) loadPublicWorldbooks();
}

function setShelfOpen(open) {
  el("shelfToggle").setAttribute("aria-expanded", String(open));
  el("shelfContents").classList.toggle("collapsed", !open);
}

function setBookToolsOpen(open) {
  el("bookToolsToggle").setAttribute("aria-expanded", String(open));
  el("bookToolsMenu").classList.toggle("hidden", !open);
}
el("bookToolsToggle").addEventListener("click", () => {
  setBookToolsOpen(el("bookToolsToggle").getAttribute("aria-expanded") !== "true");
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".book-tools")) setBookToolsOpen(false);
});
document.querySelector(".book-tools").addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setBookToolsOpen(false);
    el("bookToolsToggle").focus();
  }
});

for (const link of document.querySelectorAll(".shelf-nav a")) {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, "", link.hash);
    syncShelfView();
  });
}
el("shelfToggle").addEventListener("click", () => {
  setShelfOpen(el("shelfToggle").getAttribute("aria-expanded") !== "true");
});
setShelfOpen(false);

function publicBookUrl(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("book", id);
  else url.searchParams.delete("book");
  url.hash = "publicLibrary";
  return url;
}

function formatSnapshot(obj) {
  if (!obj || typeof obj !== "object" || !Object.keys(obj).length) return "（无 / 新建）";
  const labels = {
    title: "名称",
    genre: "题材",
    tone: "气质",
    premise: "世界前提",
    coreConflict: "核心冲突",
    worldRules: "世界规则",
    category: "分类",
    content: "内容",
    keywords: "关键词",
    sourceTitle: "源词条",
    targetTitle: "目标词条",
    label: "关系",
    description: "说明",
    worldbookTitle: "补挂世界书",
  };
  return Object.entries(obj)
    .filter(([k, v]) => labels[k] && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => {
      const val = k === "category"
        ? (CATEGORY_LABELS[v] || v)
        : Array.isArray(v) ? v.join("、") : String(v);
      return `${labels[k]}：${val}`;
    })
    .join("\n") || "（空）";
}

async function loadPublicWorldbooks(page = state.publicPage) {
  if (!state.user) return;
  const request = ++state.publicListRequest;
  const query = state.publicQuery;
  const status = el("publicStatus");
  const books = el("publicBooks");
  const pages = el("publicPages");
  status.textContent = "正在加载全部世界书…";
  books.replaceChildren();
  pages.classList.add("hidden");
  try {
    const params = new URLSearchParams({ q: query, page });
    const data = await api(`/public/worldbooks?${params}`);
    if (request !== state.publicListRequest) return;
    state.publicPage = page;
    status.textContent = data.worldbooks.length
      ? (page > 1 || data.hasMore ? `第 ${page} 页` : "")
      : (query ? "没有找到匹配的世界书。" : "站内暂时还没有世界书。");
    books.innerHTML = data.worldbooks.map((book) => {
      const subParts = [book.genre, book.tone].filter(Boolean);
      const countParts = [
        `${Number(book.entryCount || 0)} 条设定`,
        book.linkedProjectCount ? `关联 ${book.linkedProjectCount} 部小说` : "",
        book.canonLocked ? "正典保护中" : "",
      ].filter(Boolean);
      return `
      <a class="book-row" href="${escapeHtml(publicBookUrl(book.id).href)}" data-public-book="${escapeHtml(book.id)}">
        <strong>${escapeHtml(book.title)}</strong>
        <span class="book-author">${escapeHtml(book.authorName)} · ${escapeHtml(countParts.join(" · "))}</span>
        ${subParts.length ? `<span class="book-subject">${subParts.map(escapeHtml).join(" · ")}</span>` : ""}
      </a>`;
    }).join("");
    pages.classList.toggle("hidden", page === 1 && !data.hasMore);
    el("publicPrevious").disabled = page === 1;
    el("publicNext").disabled = !data.hasMore;
  } catch (error) {
    if (request !== state.publicListRequest) return;
    status.textContent = `第 ${page} 页加载失败。${userErrorMessage(error)} `;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "ghost";
    retry.textContent = "重试本页";
    retry.onclick = () => loadPublicWorldbooks(page);
    status.append(retry);
  }
}

function bindReaderFilters(content) {
  const search = content.querySelector("#readerSearch");
  if (!search) return;
  const category = content.querySelector("#readerCategory");
  const reset = content.querySelector("#readerReset");
  const status = content.querySelector("#readerMatches");
  const context = content.querySelectorAll(":scope > section:not(.reader-entries)");
  const groups = Array.from(content.querySelectorAll(".reader-group"), (group) => {
    const key = group.dataset.group;
    category.add(new Option(CATEGORY_LABELS[key], key));
    const items = Array.from(group.querySelectorAll("article"), (article) => ({
      article, text: article.textContent.toLowerCase(),
    }));
    return { group, key, items };
  });

  function filter() {
    const query = search.value.trim().toLowerCase();
    const active = Boolean(query || category.value);
    context.forEach((section) => section.classList.toggle("hidden", active));
    let total = 0;
    for (const { group, key, items } of groups) {
      let count = 0;
      const inCategory = !category.value || category.value === key;
      for (const { article, text } of items) {
        const match = inCategory && text.includes(query);
        article.classList.toggle("hidden", !match);
        if (match) count++;
      }
      group.classList.toggle("hidden", !count);
      group.querySelector("h4").textContent = `${CATEGORY_LABELS[key]}（${count} 条）`;
      total += count;
    }
    reset.hidden = !active;
    status.textContent = !active ? "" : total ? `找到 ${total} 条设定` : "没有匹配的设定";
    content.querySelector(".reader-entries h3").classList.toggle("hidden", active);
  }

  search.addEventListener("input", filter);
  category.addEventListener("change", filter);
  reset.onclick = () => {
    search.value = category.value = "";
    filter();
    search.focus();
  };
}

async function syncPublicReader() {
  if (!state.user) return;
  const request = ++state.publicReaderRequest;
  const dialog = el("publicReader");
  const id = new URLSearchParams(location.search).get("book");
  if (!id) {
    if (dialog.open) dialog.close();
    const lastBook = dialog.dataset.book;
    if (lastBook) {
      delete dialog.dataset.book;
      requestAnimationFrame(() => {
        if (dialog.open) return;
        const link = el("publicBooks").querySelector(`[data-public-book="${CSS.escape(lastBook)}"]`);
        (link || el("publicLibraryTitle")).focus({ preventScroll: true });
      });
    }
    return;
  }
  // If this book belongs to the current user and we're not explicitly browsing #publicLibrary, open it in the editor!
  if (location.hash !== "#publicLibrary" && state.worldbooks.some((b) => b.id === id)) {
    if (dialog.open) dialog.close();
    await selectWorldbook(id);
    return;
  }

  dialog.dataset.book = id;
  const content = el("publicReaderContent");
  el("publicReaderTitle").textContent = "世界书";
  el("publicReaderMeta").textContent = "";
  content.textContent = "正在加载世界书…";
  if (!dialog.open) dialog.showModal();
  dialog.querySelector(".public-reader-body").scrollTop = 0;
  try {
    const [{ worldbook, entries, relations }, revData] = await Promise.all([
      api(`/public/worldbooks/${encodeURIComponent(id)}`),
      api(`/worldbooks/${encodeURIComponent(id)}/revisions`).catch(() => ({ revisions: [] })),
    ]);
    if (!dialog.open || request !== state.publicReaderRequest) return;
    el("publicReaderTitle").textContent = worldbook.title;
    el("publicReaderMeta").textContent = [
      worldbook.authorName,
      worldbook.genre,
      worldbook.tone,
      worldbook.canonLocked ? "正典保护已生效" : "草稿期",
    ].filter(Boolean).join(" · ");
    const linked = Array.isArray(worldbook.linkedProjects) ? worldbook.linkedProjects : [];
    const overview = [["世界前提", worldbook.premise], ["核心冲突", worldbook.coreConflict], ["世界规则", worldbook.worldRules]];
    const revisions = Array.isArray(revData?.revisions) ? revData.revisions : [];
    content.innerHTML = `
      ${entries.length ? `
      <div class="reader-filters" role="search" aria-label="书内设定">
        <input id="readerSearch" type="search" placeholder="搜索本书设定" aria-label="搜索设定标题、正文或关键词">
        <select id="readerCategory" aria-label="设定分类"><option value="">全部分类</option></select>
        <span id="readerMatches" class="muted" role="status"></span>
        <button id="readerReset" class="ghost" type="button" hidden>重置筛选</button>
      </div>` : ""}
      ${linked.length ? `
      <section><h3>同宇宙关联小说 (${linked.length})</h3>
        <div class="linked-projects-wall">
          ${linked.map((p) => `
            <div class="linked-project-card">
              <div>
                <strong>《${escapeHtml(p.name)}》</strong>
                <p class="meta">${p.status === "completed" ? "已完结" : "连载中"} · ${Number(p.continuationCount || 0)} 段${p.hasOtherAuthors ? " · 已有多人接力" : ""}</p>
              </div>
              <a class="soft menu-link-btn" href="wf.html?project=${encodeURIComponent(p.id)}">前往阅读</a>
            </div>
          `).join("")}
        </div>
      </section>` : ""}
      ${overview.filter(([, text]) => text).map(([title, text]) => `
        <section><h3>${title}</h3><p class="read-text">${escapeHtml(text)}</p></section>
      `).join("")}
      <section class="reader-entries"><h3>设定条目 (${entries.length})</h3>
        ${Object.entries(CATEGORY_LABELS).map(([category, label]) => {
          const group = entries.filter((entry) => entry.category === category);
          if (!group.length) return "";
          return `<div class="reader-group" data-group="${category}"><h4>${label}（${group.length} 条）</h4>
            ${group.map((entry) => `<article><h5>${escapeHtml(entry.title)}</h5>
              <p class="read-text">${escapeHtml(entry.content)}</p>
              ${entry.keywords.length ? `<p class="muted">${entry.keywords.map(escapeHtml).join(" · ")}</p>` : ""}
            </article>`).join("")}</div>`;
        }).join("") || '<p class="muted">暂无设定条目。</p>'}
      </section>
      <section><h3>关系 (${relations.length})</h3>
        ${relations.map((relation) => `
          <section><strong class="action-heading">${escapeHtml(relation.sourceTitle)} → ${escapeHtml(relation.targetTitle)} · ${escapeHtml(relation.label)}</strong>
            <p class="read-text">${escapeHtml(relation.description || "暂无补充说明。")}</p>
          </section>
        `).join("") || '<p class="muted">暂无关系。</p>'}
      </section>
      ${revisions.length ? `
      <section><h3>正典修订历史 (${revisions.length})</h3>
        ${revisions.slice(0, 15).map((rev) => `
          <article class="wb-record-card">
            <div class="wb-record-head">
              <strong>${escapeHtml(REVISION_ACTION_LABELS[rev.action] || "修订")} · ${escapeHtml(rev.targetTitle)}</strong>
              <span class="muted">${escapeHtml(rev.editorName)} · ${fmtTime(rev.createdAt)}</span>
            </div>
            ${rev.note ? `<p style="margin:6px 0 0;color:#ecd099;font-size:13px;">修订说明：${escapeHtml(rev.note)}</p>` : ""}
          </article>
        `).join("")}
      </section>` : ""}`;
    bindReaderFilters(content);
  } catch (error) {
    if (dialog.open && request === state.publicReaderRequest) content.textContent = userErrorMessage(error);
  }
}

function projectOptionsForCreate() {
  const options = ['<option value="">暂不挂载小说</option>'];
  for (const project of state.projects) {
    const locked = project.hasOtherAuthors && project.worldbookId;
    if (locked) continue;
    const tag = project.worldbookId ? "（已有世界书，将替换）" : (project.hasOtherAuthors ? "（已有他人续写，补挂后锁定）" : "");
    options.push(`<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}${tag}</option>`);
  }
  return options.join("");
}

function refreshAttachProjectSelect() {
  const currentBookId = state.detail?.worldbook?.id || "";
  const select = el("attachProjectSelect");
  if (!select) return;
  const available = state.projects.filter(
    (p) => p.worldbookId !== currentBookId && !(p.hasOtherAuthors && p.worldbookId)
  );
  if (!available.length) {
    select.innerHTML = '<option value="">名下暂无可新挂载的小说</option>';
    el("attachProjectBtn").disabled = true;
    return;
  }
  el("attachProjectBtn").disabled = false;
  select.innerHTML = [
    '<option value="">选择名下小说挂载到此世界书...</option>',
    ...available.map((p) => {
      const hint = p.hasOtherAuthors
        ? "（已有他人续写，补挂后立即锁定）"
        : (p.worldbookId ? "（当前挂了其他世界书，将改绑）" : "");
      return `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${hint}</option>`;
    }),
  ].join("");
}

function refreshProjectSelects() {
  el("createProject").innerHTML = projectOptionsForCreate();
  refreshAttachProjectSelect();
}

function updateCount(inputId, countId, max) {
  el(countId).textContent = `${el(inputId).value.length} / ${max}`;
}

function bindCount(inputId, countId, max) {
  el(inputId).addEventListener("input", () => updateCount(inputId, countId, max));
}

function renderWorldbookList() {
  el("shelfToggle").textContent = state.worldbooks.find((book) => book.id === state.selectedId)?.title || "选择世界书";
  const query = el("worldbookSearch").value.trim().toLowerCase();
  const items = state.worldbooks.filter((item) =>
    !query || item.title.toLowerCase().includes(query) || item.genre.toLowerCase().includes(query)
  );
  const list = el("worldbookList");
  if (!items.length) {
    list.innerHTML = `<p class="muted">${query ? "没有匹配的世界书。" : "暂无世界书。"}</p>`;
    return;
  }
  list.innerHTML = items.map((item) => {
    const parts = [
      `${item.entryCount} 条设定`,
      `${item.relationCount} 条关系`,
      item.linkedProjectCount ? `${item.linkedProjectCount} 部小说` : "",
      item.canonLocked ? "正典保护" : "",
      item.pendingProposalCount ? `待审 ${item.pendingProposalCount}` : "",
    ].filter(Boolean);
    return `
    <button class="book-row ${item.id === state.selectedId ? "active" : ""}" type="button" aria-pressed="${item.id === state.selectedId}" data-book-id="${item.id}">
      <strong>${escapeHtml(item.title)}</strong>
      <span>${escapeHtml(parts.join(" · "))}</span>
    </button>`;
  }).join("");
  list.querySelectorAll("[data-book-id]").forEach((button) => {
    button.addEventListener("click", () => selectWorldbook(button.dataset.bookId));
  });
}

async function loadMyProjects() {
  const projectsData = await api("/worldbooks/projects");
  state.projects = Array.isArray(projectsData.projects) ? projectsData.projects : [];
  refreshProjectSelects();
}

async function loadWorldbooks(preferredId = "") {
  const data = await api("/worldbooks");
  state.worldbooks = Array.isArray(data.worldbooks) ? data.worldbooks : [];
  const availableIds = new Set(state.worldbooks.map((item) => item.id));
  if (preferredId && availableIds.has(preferredId)) state.selectedId = preferredId;
  if (state.selectedId && !availableIds.has(state.selectedId)) state.selectedId = "";
  renderWorldbookList();
  if (!state.worldbooks.length) {
    detailRequest++;
    state.detail = null;
    setShelfOpen(false);
    el("emptyState").classList.remove("hidden");
    el("detailView").classList.add("hidden");
    return;
  }
  if (!state.selectedId) state.selectedId = state.worldbooks[0].id;
  await loadWorldbookDetail(state.selectedId);
}

async function selectWorldbook(id) {
  if (!id) return;
  if (id === state.selectedId) {
    setShelfOpen(false);
    if (narrowShelf.matches) el("detailTitle").focus();
    return;
  }
  if (state.overviewDirty && !window.confirm("总览还有未保存的修改，仍要切换吗？")) return;
  try {
    await loadWorldbookDetail(id);
    if (state.selectedId === id && narrowShelf.matches) {
      setShelfOpen(false);
      el("detailTitle").focus();
    }
  } catch (error) {
    toast(userErrorMessage(error), true);
  }
}

function renderLinkedProjectsWall(book) {
  const wall = el("linkedProjectsWall");
  const linked = Array.isArray(book.linkedProjects) ? book.linkedProjects : [];
  const newUrl = `wf.html?newWithWorldbook=${encodeURIComponent(book.id)}`;
  el("newNovelFromBookLink").href = newUrl;
  el("createNovelInUniverseBtn").href = newUrl;
  if (!linked.length) {
    wall.innerHTML = '<p class="muted" style="margin:0;">尚未挂载到任何流浪小说；你可以在下方挂载已有小说，或直接以此世界观开新小说。</p>';
    return;
  }
  wall.innerHTML = linked.map((p) => `
    <div class="linked-project-card">
      <div>
        <strong>《${escapeHtml(p.name)}》</strong>
        <p class="meta">
          ${p.status === "completed" ? "已完结" : "连载中"} · ${Number(p.continuationCount || 0)} 段
          ${p.hasOtherAuthors ? " · 已触发正典锁定（不可解绑）" : " · 尚无他人续写"}
        </p>
      </div>
      <div class="actions">
        <a class="soft menu-link-btn" href="wf.html?project=${encodeURIComponent(p.id)}">打开小说</a>
        ${!p.hasOtherAuthors ? `<button type="button" class="ghost js-detach-project" data-project-id="${escapeHtml(p.id)}">解绑</button>` : ""}
      </div>
    </div>
  `).join("");
  wall.querySelectorAll(".js-detach-project").forEach((btn) => {
    btn.onclick = async () => {
      const pid = btn.dataset.projectId;
      if (!window.confirm("确定解除该小说与当前世界书的挂载吗？")) return;
      setBusy(btn, true, "解绑中...");
      try {
        await api(`/projects/${encodeURIComponent(pid)}/worldbook`, {
          method: "POST",
          body: { worldbookId: "" },
        });
        await loadMyProjects();
        await loadWorldbooks(state.selectedId);
        toast("已解除小说挂载");
      } catch (error) {
        toast(userErrorMessage(error), true);
        setBusy(btn, false);
      }
    };
  });
}

function fillOverview() {
  const book = state.detail.worldbook;
  const locked = Boolean(book.canonLocked);
  el("detailTitle").textContent = book.title;
  el("canonBadge").textContent = locked ? "正典保护已生效" : "草稿期可改";
  el("canonBadge").classList.toggle("draft", !locked);
  const banner = el("canonLockBanner");
  if (locked) {
    const names = (book.lockedProjectNames || []).map((n) => `《${n}》`).join("、");
    banner.textContent = `正典防篡改保护生效中（因 ${names} 已有其他作者接力续写）：不可删除世界书或已有词条/关系；允许随时新增词条或采纳建议，修改已有总览/词条/关系需填写修订说明并自动通知续写作者。`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
  el("deleteWorldbookBtn").disabled = locked;
  el("deleteWorldbookBtn").title = locked ? "正典保护生效中，不可删除" : "";

  el("bookTitle").value = book.title || "";
  el("bookGenre").value = book.genre || "";
  el("bookTone").value = book.tone || "";
  el("bookPremise").value = book.premise || "";
  el("bookConflict").value = book.coreConflict || "";
  el("bookRules").value = book.worldRules || "";
  el("overviewRevisionNote").value = "";
  el("overviewRevisionNoteBox").classList.toggle("hidden", !locked);
  refreshProjectSelects();
  renderLinkedProjectsWall(book);
  updateCount("bookPremise", "premiseCount", 8000);
  updateCount("bookConflict", "conflictCount", 8000);
  updateCount("bookRules", "rulesCount", 8000);
  el("entryStat").textContent = `${state.detail.entries.length} 条设定`;
  el("relationStat").textContent = `${state.detail.relations.length} 条关系`;
  const linkedCount = (book.linkedProjects || []).length;
  el("projectStat").textContent = linkedCount ? `关联 ${linkedCount} 部小说` : "未关联小说";
  const pending = Number(book.pendingProposalCount || 0);
  el("proposalTabBadge").textContent = String(pending);
  el("proposalTabBadge").classList.toggle("hidden", pending <= 0);
  el("saveStatus").textContent = "";
  state.overviewDirty = false;
}

let detailRequest = 0;
async function loadWorldbookDetail(id) {
  const request = ++detailRequest;
  const data = await api(`/worldbooks/${id}`);
  if (request !== detailRequest) return;
  const changed = state.detail?.worldbook.id !== id;
  state.selectedId = id;
  state.detail = data;
  if (changed) {
    setBookToolsOpen(false);
    clearEntryForm();
    el("aiForm").reset();
    updateAiMode();
    state.aiDraft = null;
    el("aiDraftActions").classList.add("hidden");
    el("aiOutput").textContent = "等待生成。";
    setTab("overview");
  }
  const summaryIndex = state.worldbooks.findIndex((item) => item.id === id);
  if (summaryIndex >= 0) {
    state.worldbooks[summaryIndex] = {
      ...state.worldbooks[summaryIndex],
      title: data.worldbook.title,
      genre: data.worldbook.genre,
      entryCount: data.entries.length,
      relationCount: data.relations.length,
      linkedProjectCount: (data.worldbook.linkedProjects || []).length,
      canonLocked: Boolean(data.worldbook.canonLocked),
      pendingProposalCount: Number(data.worldbook.pendingProposalCount || 0),
    };
  }
  el("emptyState").classList.add("hidden");
  el("detailView").classList.remove("hidden");
  fillOverview();
  renderEntries();
  renderRelations();
  renderWorldbookList();
}

async function attachSelectedProject() {
  const pid = el("attachProjectSelect").value;
  if (!pid || !state.selectedId) return toast("请先选择要挂载的小说", true);
  const target = state.projects.find((p) => p.id === pid);
  if (target?.hasOtherAuthors) {
    const ok = window.confirm(`《${target.name}》已有其他作者续写。补挂后当前世界书将立即进入正典防篡改保护（不可再解绑或删除）并通知续写作者，确定挂载吗？`);
    if (!ok) return;
  }
  const button = el("attachProjectBtn");
  setBusy(button, true, "挂载中...");
  try {
    await api(`/projects/${encodeURIComponent(pid)}/worldbook`, {
      method: "POST",
      body: { worldbookId: state.selectedId },
    });
    await loadMyProjects();
    await loadWorldbooks(state.selectedId);
    toast("小说已挂载到当前世界书");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function saveOverview() {
  if (!state.detail) return;
  const locked = Boolean(state.detail.worldbook.canonLocked);
  const revisionNote = el("overviewRevisionNote").value.trim();
  if (locked && state.overviewDirty && !revisionNote) {
    el("overviewRevisionNote").focus();
    return toast("正典保护生效中，修改总览设定必须填写修订说明", true);
  }
  const button = el("saveOverviewBtn");
  setBusy(button, true, "保存中...");
  try {
    await api(`/worldbooks/${state.selectedId}`, {
      method: "POST",
      body: {
        title: el("bookTitle").value.trim(),
        genre: el("bookGenre").value.trim(),
        tone: el("bookTone").value.trim(),
        premise: el("bookPremise").value.trim(),
        coreConflict: el("bookConflict").value.trim(),
        worldRules: el("bookRules").value.trim(),
        revisionNote,
      },
    });
    state.overviewDirty = false;
    await loadWorldbooks(state.selectedId);
    if (state.publicListRequest) loadPublicWorldbooks(1);
    toast(locked ? "正典总览已修订并通知续写作者" : "世界书总览已保存");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

function setTab(tabName) {
  document.querySelectorAll(".tab").forEach((button) => {
    const active = button.dataset.tab === tabName;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  });
  ["overview", "entries", "relations", "proposals", "revisions", "ai"].forEach((name) => {
    el(`tab-${name}`).classList.toggle("hidden", name !== tabName);
  });
  if (tabName === "proposals" && state.selectedId) loadProposalsTab();
  if (tabName === "revisions" && state.selectedId) loadRevisionsTab();
}

async function loadProposalsTab() {
  const list = el("proposalsList");
  list.innerHTML = '<p class="muted">正在读取词条建议...</p>';
  try {
    const data = await api(`/worldbooks/${encodeURIComponent(state.selectedId)}/proposals`);
    const proposals = Array.isArray(data.proposals) ? data.proposals : [];
    const pending = proposals.filter((p) => p.status === "pending").length;
    el("proposalTabBadge").textContent = String(pending);
    el("proposalTabBadge").classList.toggle("hidden", pending <= 0);
    if (!proposals.length) {
      list.innerHTML = '<p class="muted">暂时还没有续写者提交词条补充建议。</p>';
      return;
    }
    list.innerHTML = proposals.map((item) => `
      <article class="wb-record-card" data-proposal-id="${escapeHtml(item.id)}">
        <div class="wb-record-head">
          <strong>${item.proposalType === "append_entry" ? "补充已有词条" : "新增词条"} · ${escapeHtml(CATEGORY_LABELS[item.category] || "设定")} · ${escapeHtml(item.title)}</strong>
          <span class="wb-status-pill ${escapeHtml(item.status)}">${escapeHtml(PROPOSAL_STATUS_LABELS[item.status] || item.status)}</span>
        </div>
        <p class="muted" style="margin:4px 0 6px;font-size:12px;">${escapeHtml(item.proposerName)} 提交自《${escapeHtml(item.projectName)}》 · ${fmtTime(item.createdAt)}</p>
        ${item.keywords?.length ? `<p class="muted" style="margin:0 0 6px;font-size:12px;">关键词：${escapeHtml(item.keywords.join("、"))}</p>` : ""}
        <p style="margin:0;white-space:pre-wrap;line-height:1.7;">${escapeHtml(item.content)}</p>
        ${item.reason ? `<p class="muted" style="margin:6px 0 0;font-size:12px;">建议说明：${escapeHtml(item.reason)}</p>` : ""}
        ${item.reviewNote ? `<p style="margin:6px 0 0;color:#ecd099;font-size:12px;">审阅备注：${escapeHtml(item.reviewNote)}</p>` : ""}
        ${item.canReview ? `
          <div style="margin-top:10px;display:grid;gap:8px;">
            <input class="js-review-note" maxlength="200" placeholder="审阅说明（选填，采纳时写入正典修订记录）">
            <div class="actions">
              <button type="button" class="js-review-accept" data-id="${escapeHtml(item.id)}">一键采纳入库</button>
              <button type="button" class="ghost js-review-reject" data-id="${escapeHtml(item.id)}">暂不采纳</button>
            </div>
          </div>` : ""}
      </article>
    `).join("");
    list.querySelectorAll(".js-review-accept, .js-review-reject").forEach((btn) => {
      btn.onclick = async () => {
        const decision = btn.classList.contains("js-review-accept") ? "accept" : "reject";
        const card = btn.closest(".wb-record-card");
        const reviewNote = card?.querySelector(".js-review-note")?.value?.trim() || "";
        setBusy(btn, true, decision === "accept" ? "采纳中..." : "处理中...");
        try {
          await api(`/worldbooks/${encodeURIComponent(state.selectedId)}/proposals/${encodeURIComponent(btn.dataset.id)}/review`, {
            method: "POST",
            body: { decision, reviewNote },
          });
          toast(decision === "accept" ? "已采纳并写入世界书" : "已标记为未采纳");
          await loadWorldbookDetail(state.selectedId);
          setTab("proposals");
        } catch (error) {
          toast(userErrorMessage(error), true);
          setBusy(btn, false);
        }
      };
    });
  } catch (error) {
    list.innerHTML = `<p class="muted">${escapeHtml(userErrorMessage(error))}</p>`;
  }
}

async function loadRevisionsTab() {
  const list = el("revisionsList");
  list.innerHTML = '<p class="muted">正在读取修订历史...</p>';
  try {
    const data = await api(`/worldbooks/${encodeURIComponent(state.selectedId)}/revisions`);
    const revisions = Array.isArray(data.revisions) ? data.revisions : [];
    if (!revisions.length) {
      list.innerHTML = '<p class="muted">暂无正典修订记录。</p>';
      return;
    }
    list.innerHTML = revisions.map((rev) => `
      <article class="wb-record-card">
        <div class="wb-record-head">
          <strong>${escapeHtml(REVISION_ACTION_LABELS[rev.action] || "修订")} · ${escapeHtml(rev.targetTitle)}</strong>
          <span class="muted" style="font-size:12px;">${escapeHtml(rev.editorName)} · ${fmtTime(rev.createdAt)}</span>
        </div>
        ${rev.note ? `<p style="margin:6px 0 0;color:#ecd099;font-size:13px;">修订说明：${escapeHtml(rev.note)}</p>` : ""}
        <div class="wb-diff-grid">
          <div class="wb-diff-box"><strong>修订前</strong>${escapeHtml(formatSnapshot(rev.before))}</div>
          <div class="wb-diff-box"><strong>修订后</strong>${escapeHtml(formatSnapshot(rev.after))}</div>
        </div>
      </article>
    `).join("");
  } catch (error) {
    list.innerHTML = `<p class="muted">${escapeHtml(userErrorMessage(error))}</p>`;
  }
}

function setCategory(category) {
  state.category = CATEGORY_LABELS[category] ? category : "character";
  document.querySelectorAll("[data-category]").forEach((button) => {
    button.classList.toggle("active", button.dataset.category === state.category);
  });
  el("entryListTitle").textContent = CATEGORY_LABELS[state.category];
  renderEntries();
  clearEntryForm();
}

function renderEntries() {
  if (!state.detail) return;
  const entries = state.detail.entries.filter((entry) => entry.category === state.category);
  const list = el("entryList");
  if (!entries.length) {
    list.innerHTML = '<p class="muted" style="padding:10px;">暂无条目。</p>';
    return;
  }
  list.innerHTML = entries.map((entry) => `
    <button type="button" class="entry-row ${entry.id === state.selectedEntryId ? "active" : ""}" data-entry-id="${entry.id}">
      <strong>${escapeHtml(entry.title)}</strong>
      <span>${escapeHtml(entry.content || "暂无内容")}</span>
    </button>
  `).join("");
  list.querySelectorAll("[data-entry-id]").forEach((node) => {
    node.addEventListener("click", () => editEntry(node.dataset.entryId));
  });
}

function clearEntryForm() {
  state.selectedEntryId = "";
  el("entryFormTitle").textContent = `新建${CATEGORY_LABELS[state.category]}`;
  el("entryCategory").value = state.category;
  el("entryTitle").value = "";
  el("entryKeywords").value = "";
  el("entryContent").value = "";
  el("entryOrder").value = "0";
  el("entryRevisionNote").value = "";
  el("entryRevisionNoteBox").classList.add("hidden");
  el("entryCanonHint").classList.add("hidden");
  el("deleteEntryBtn").classList.add("hidden");
  updateCount("entryContent", "entryCount", 8000);
  renderEntries();
}

function editEntry(id) {
  const entry = state.detail?.entries.find((item) => item.id === id);
  if (!entry) return;
  const locked = Boolean(state.detail?.worldbook?.canonLocked);
  state.selectedEntryId = entry.id;
  state.category = entry.category;
  document.querySelectorAll("[data-category]").forEach((button) => {
    button.classList.toggle("active", button.dataset.category === state.category);
  });
  el("entryListTitle").textContent = CATEGORY_LABELS[state.category];
  el("entryFormTitle").textContent = `编辑${CATEGORY_LABELS[entry.category]}`;
  el("entryCategory").value = entry.category;
  el("entryTitle").value = entry.title;
  el("entryKeywords").value = entry.keywords.join("，");
  el("entryContent").value = entry.content;
  el("entryOrder").value = String(entry.sortOrder || 0);
  el("entryRevisionNote").value = "";
  el("entryRevisionNoteBox").classList.toggle("hidden", !locked);
  el("entryCanonHint").classList.toggle("hidden", !locked);
  el("deleteEntryBtn").classList.toggle("hidden", locked);
  updateCount("entryContent", "entryCount", 8000);
  renderEntries();
}

async function saveEntry(event) {
  event.preventDefault();
  if (!state.detail) return;
  const locked = Boolean(state.detail.worldbook.canonLocked);
  const revisionNote = el("entryRevisionNote").value.trim();
  if (locked && state.selectedEntryId && !revisionNote) {
    el("entryRevisionNote").focus();
    return toast("正典保护生效中，修订已有词条必须填写修订说明", true);
  }
  const body = {
    category: el("entryCategory").value,
    title: el("entryTitle").value.trim(),
    keywords: el("entryKeywords").value,
    content: el("entryContent").value.trim(),
    sortOrder: Number(el("entryOrder").value || 0),
    revisionNote,
  };
  const button = el("saveEntryBtn");
  setBusy(button, true, "保存中...");
  try {
    const path = state.selectedEntryId
      ? `/worldbooks/${state.selectedId}/entries/${state.selectedEntryId}`
      : `/worldbooks/${state.selectedId}/entries`;
    const result = await api(path, { method: "POST", body });
    const entryId = state.selectedEntryId || result.id;
    await loadWorldbookDetail(state.selectedId);
    setTab("entries");
    setCategory(body.category);
    editEntry(entryId);
    toast(locked && state.selectedEntryId ? "正典词条已修订并留痕" : "设定条目已保存");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function deleteEntry() {
  if (!state.selectedEntryId || !window.confirm("删除条目后，相关关系也会一并删除。确定继续吗？")) return;
  const button = el("deleteEntryBtn");
  setBusy(button, true, "删除中...");
  try {
    await api(`/worldbooks/${state.selectedId}/entries/${state.selectedEntryId}`, { method: "DELETE" });
    state.selectedEntryId = "";
    await loadWorldbookDetail(state.selectedId);
    setTab("entries");
    clearEntryForm();
    toast("设定条目已删除");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

function relationOptions(selectedId = "") {
  const entries = state.detail?.entries || [];
  if (!entries.length) return '<option value="">暂无设定条目</option>';
  return [
    '<option value="">请选择</option>',
    ...entries.map((entry) =>
      `<option value="${entry.id}" ${entry.id === selectedId ? "selected" : ""}>${CATEGORY_LABELS[entry.category]} · ${escapeHtml(entry.title)}</option>`
    ),
  ].join("");
}

function clearRelationForm() {
  state.selectedRelationId = "";
  el("relationFormTitle").textContent = "新建关系";
  el("relationSource").innerHTML = relationOptions("");
  el("relationTarget").innerHTML = relationOptions("");
  el("relationLabel").value = "";
  el("relationDescription").value = "";
  el("relationRevisionNote").value = "";
  el("relationRevisionNoteBox").classList.add("hidden");
  el("cancelRelationBtn").classList.add("hidden");
}

function editRelation(id) {
  const relation = state.detail?.relations.find((item) => item.id === id);
  if (!relation) return;
  const locked = Boolean(state.detail?.worldbook?.canonLocked);
  state.selectedRelationId = relation.id;
  el("relationFormTitle").textContent = "编辑关系";
  el("relationSource").innerHTML = relationOptions(relation.sourceEntryId);
  el("relationTarget").innerHTML = relationOptions(relation.targetEntryId);
  el("relationLabel").value = relation.label;
  el("relationDescription").value = relation.description;
  el("relationRevisionNote").value = "";
  el("relationRevisionNoteBox").classList.toggle("hidden", !locked);
  el("cancelRelationBtn").classList.remove("hidden");
}

function renderRelations() {
  if (!state.detail) return;
  clearRelationForm();
  const locked = Boolean(state.detail?.worldbook?.canonLocked);
  const list = el("relationList");
  if (!state.detail.relations.length) {
    list.innerHTML = '<p class="muted" style="padding:10px;">暂无关系。</p>';
    return;
  }
  list.innerHTML = state.detail.relations.map((relation) => `
    <div class="relation-row">
      <strong>${escapeHtml(relation.sourceTitle)} —${escapeHtml(relation.label)}→ ${escapeHtml(relation.targetTitle)}</strong>
      <p>${escapeHtml(relation.description || "暂无说明")}</p>
      <div class="row-actions">
        <button class="soft" type="button" data-edit-relation="${relation.id}">编辑</button>
        ${!locked ? `<button class="danger" type="button" data-delete-relation="${relation.id}">删除</button>` : ""}
      </div>
    </div>
  `).join("");
  list.querySelectorAll("[data-edit-relation]").forEach((button) => {
    button.addEventListener("click", () => editRelation(button.dataset.editRelation));
  });
  list.querySelectorAll("[data-delete-relation]").forEach((button) => {
    button.addEventListener("click", () => deleteRelation(button.dataset.deleteRelation));
  });
}

async function saveRelation(event) {
  event.preventDefault();
  const locked = Boolean(state.detail?.worldbook?.canonLocked);
  const revisionNote = el("relationRevisionNote").value.trim();
  if (locked && state.selectedRelationId && !revisionNote) {
    el("relationRevisionNote").focus();
    return toast("正典保护生效中，修改已有关系必须填写修订说明", true);
  }
  const body = {
    sourceEntryId: el("relationSource").value,
    targetEntryId: el("relationTarget").value,
    label: el("relationLabel").value.trim(),
    description: el("relationDescription").value.trim(),
    revisionNote,
  };
  const button = el("saveRelationBtn");
  setBusy(button, true, "保存中...");
  try {
    const path = state.selectedRelationId
      ? `/worldbooks/${state.selectedId}/relations/${state.selectedRelationId}`
      : `/worldbooks/${state.selectedId}/relations`;
    await api(path, { method: "POST", body });
    await loadWorldbookDetail(state.selectedId);
    setTab("relations");
    toast("关系已保存");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function deleteRelation(id) {
  if (!window.confirm("确定删除这条关系吗？")) return;
  try {
    await api(`/worldbooks/${state.selectedId}/relations/${id}`, { method: "DELETE" });
    await loadWorldbookDetail(state.selectedId);
    setTab("relations");
    toast("关系已删除");
  } catch (error) {
    toast(userErrorMessage(error), true);
  }
}

function updateAiMode() {
  const review = el("aiMode").value === "review";
  el("aiCategoryLabel").classList.toggle("hidden", review);
  el("runAiBtn").textContent = review ? "检查一致性" : "生成设定";
}

async function runAi(event) {
  event.preventDefault();
  const bookId = state.selectedId;
  const mode = el("aiMode").value;
  const button = el("runAiBtn");
  setBusy(button, true, mode === "review" ? "检查中..." : "生成中...");
  state.aiDraft = null;
  el("aiDraftActions").classList.add("hidden");
  el("aiOutput").textContent = mode === "review" ? "正在检查世界书..." : "正在生成设定...";
  try {
    const result = await api(`/worldbooks/${state.selectedId}/ai-assist`, {
      method: "POST",
      body: {
        mode,
        category: el("aiCategory").value,
        requirement: el("aiRequirement").value.trim(),
      },
    });
    if (bookId !== state.selectedId) return;
    if (result.mode === "review") {
      el("aiOutput").textContent = result.review || "未发现需要补充的问题。";
    } else {
      state.aiDraft = result.entry;
      el("aiOutput").innerHTML = `
        <div class="ai-draft">
          <strong>${escapeHtml(CATEGORY_LABELS[result.entry.category])} · ${escapeHtml(result.entry.title)}</strong>
          <span>${escapeHtml((result.entry.keywords || []).join("，"))}</span>
          <div>${escapeHtml(result.entry.content)}</div>
        </div>
      `;
      el("aiDraftActions").classList.remove("hidden");
    }
  } catch (error) {
    if (bookId !== state.selectedId) return;
    el("aiOutput").textContent = userErrorMessage(error);
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
    updateAiMode();
  }
}

function applyAiDraft() {
  if (!state.aiDraft) return;
  setTab("entries");
  setCategory(state.aiDraft.category);
  el("entryCategory").value = state.aiDraft.category;
  el("entryTitle").value = state.aiDraft.title;
  el("entryKeywords").value = (state.aiDraft.keywords || []).join("，");
  el("entryContent").value = state.aiDraft.content;
  updateCount("entryContent", "entryCount", 8000);
  el("entryTitle").focus();
  toast("AI 草稿已带入，确认后保存");
}

async function downloadExport() {
  const button = el("exportBtn");
  setBusy(button, true, "导出中...");
  let lastError = null;
  try {
    for (const base of API_CANDIDATES) {
      try {
        const response = await fetch(`${base}/wf/api/worldbooks/${state.selectedId}/export`, {
          credentials: "include",
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || `HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${state.detail.worldbook.title}-世界书.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        toast("世界书设定已导出");
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("导出失败");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

let lastCreateTrigger = null;

function openCreateModal(event) {
  lastCreateTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement;
  el("createProject").innerHTML = projectOptionsForCreate();
  el("createMask").classList.add("show");
  el("createMask").setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  el("createBookTitle").focus();
}

function closeCreateModal() {
  el("createMask").classList.remove("show");
  el("createMask").setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  if (lastCreateTrigger && typeof lastCreateTrigger.focus === "function") {
    lastCreateTrigger.focus();
  }
}

async function createWorldbook(event) {
  event.preventDefault();
  const button = el("submitCreateBtn");
  setBusy(button, true, "创建中...");
  try {
    const result = await api("/worldbooks", {
      method: "POST",
      body: {
        title: el("createBookTitle").value.trim(),
        genre: el("createGenre").value.trim(),
        tone: el("createTone").value.trim(),
        premise: el("createPremise").value.trim(),
        linkedProjectId: el("createProject").value,
      },
    });
    el("createForm").reset();
    closeCreateModal();
    await loadMyProjects();
    await loadWorldbooks(result.id);
    if (state.publicListRequest) loadPublicWorldbooks(1);
    toast("世界书已创建");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function deleteWorldbook() {
  if (!state.detail || !window.confirm(`确定删除“${state.detail.worldbook.title}”吗？其中的设定和关系会一并删除。`)) return;
  const button = el("deleteWorldbookBtn");
  setBusy(button, true, "删除中...");
  try {
    await api(`/worldbooks/${state.selectedId}`, { method: "DELETE" });
    state.selectedId = "";
    state.detail = null;
    await loadMyProjects();
    await loadWorldbooks();
    if (state.publicListRequest) loadPublicWorldbooks(1);
    toast("世界书已删除");
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setBusy(button, false);
  }
}

async function bootstrap() {
  const bookParam = new URLSearchParams(location.search).get("book") || "";
  const loginNext = bookParam ? `worldbook.html?book=${encodeURIComponent(bookParam)}` : "worldbook.html";
  if (el("authGateLoginLink")) el("authGateLoginLink").href = `wf.html?next=${encodeURIComponent(loginNext)}`;

  try {
    const me = await api("/auth/me");
    if (!me.loggedIn) {
      state.user = null;
      syncShelfView();
      el("whoami").textContent = "未登录";
      el("authGate").classList.remove("hidden");
      el("appShell").classList.add("hidden");
      return;
    }
    state.user = me.user;
    el("whoami").textContent = me.user.username;
    el("authGate").classList.add("hidden");
    el("appShell").classList.remove("hidden");
    await loadMyProjects();
    await loadWorldbooks(bookParam);
    if (bookParam && !state.worldbooks.some((b) => b.id === bookParam)) {
      location.hash = "#publicLibrary";
    }
    syncShelfView();
    await syncPublicReader();
  } catch (error) {
    state.user = null;
    syncShelfView();
    el("whoami").textContent = "连接失败，请刷新重试";
    el("authGate").classList.remove("hidden");
    toast(userErrorMessage(error), true);
  }
}

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => setTab(button.dataset.tab));
});
document.querySelectorAll("[data-category]").forEach((button) => {
  button.addEventListener("click", () => setCategory(button.dataset.category));
});

["bookTitle", "bookGenre", "bookTone", "bookPremise", "bookConflict", "bookRules"].forEach((id) => {
  el(id).addEventListener("input", () => {
    state.overviewDirty = true;
    el("saveStatus").textContent = "有未保存的修改";
  });
});

bindCount("bookPremise", "premiseCount", 8000);
bindCount("bookConflict", "conflictCount", 8000);
bindCount("bookRules", "rulesCount", 8000);
bindCount("entryContent", "entryCount", 8000);
el("worldbookSearch").addEventListener("input", renderWorldbookList);
el("publicSearch").addEventListener("input", (event) => {
  if (!event.target.value && state.publicQuery) {
    state.publicQuery = "";
    loadPublicWorldbooks(1);
  }
});
el("publicSearchForm").addEventListener("submit", (event) => {
  event.preventDefault();
  state.publicQuery = el("publicSearch").value.trim();
  loadPublicWorldbooks(1);
});
el("publicPrevious").addEventListener("click", () => loadPublicWorldbooks(state.publicPage - 1));
el("publicNext").addEventListener("click", () => loadPublicWorldbooks(state.publicPage + 1));
el("publicBooks").addEventListener("click", (event) => {
  const link = event.target.closest("a[data-public-book]");
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  history.pushState({ ...history.state, publicBookFromList: true }, "", link.href);
  syncPublicReader();
});
window.addEventListener("popstate", () => {
  syncShelfView();
  syncPublicReader();
});
window.addEventListener("hashchange", syncShelfView);
function closePublicReader(event) {
  event.preventDefault();
  const dialog = el("publicReader");
  if (!dialog.open) return;
  dialog.close();
  if (history.state?.publicBookFromList) history.back();
  else {
    history.replaceState(history.state, "", publicBookUrl(""));
    syncPublicReader();
  }
}
el("publicReader").addEventListener("cancel", closePublicReader);
el("publicReader").querySelector("form").addEventListener("submit", closePublicReader);
el("newWorldbookBtn").addEventListener("click", openCreateModal);
el("emptyCreateBtn").addEventListener("click", openCreateModal);
el("closeCreateBtn").addEventListener("click", closeCreateModal);
el("cancelCreateBtn").addEventListener("click", closeCreateModal);
el("createMask").addEventListener("click", (event) => {
  if (event.target === el("createMask")) closeCreateModal();
});
el("createForm").addEventListener("submit", createWorldbook);
el("saveOverviewBtn").addEventListener("click", saveOverview);
el("attachProjectBtn").addEventListener("click", attachSelectedProject);
el("newEntryBtn").addEventListener("click", clearEntryForm);
el("entryForm").addEventListener("submit", saveEntry);
el("deleteEntryBtn").addEventListener("click", deleteEntry);
el("entryCategory").addEventListener("change", () => {
  if (!state.selectedEntryId) el("entryFormTitle").textContent = `新建${CATEGORY_LABELS[el("entryCategory").value]}`;
});
el("relationForm").addEventListener("submit", saveRelation);
el("cancelRelationBtn").addEventListener("click", clearRelationForm);
el("aiForm").addEventListener("submit", runAi);
el("aiMode").addEventListener("change", updateAiMode);
el("applyAiDraftBtn").addEventListener("click", applyAiDraft);
el("exportBtn").addEventListener("click", downloadExport);
el("deleteWorldbookBtn").addEventListener("click", deleteWorldbook);

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && el("createMask").classList.contains("show")) closeCreateModal();
});
window.addEventListener("beforeunload", (event) => {
  if (!state.overviewDirty) return;
  event.preventDefault();
  event.returnValue = "";
});
document.querySelector(".tabs").addEventListener("keydown", (event) => {
  const tabs = [...event.currentTarget.querySelectorAll(".tab")];
  const index = tabs.indexOf(event.target);
  const target = {
    ArrowRight: (index + 1) % tabs.length,
    ArrowLeft: (index + tabs.length - 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }[event.key];
  if (target === undefined || index < 0) return;
  event.preventDefault();
  setTab(tabs[target].dataset.tab);
  tabs[target].focus();
});
setTab("overview");
bootstrap();
updateAiMode();
