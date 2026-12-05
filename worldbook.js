const API_CANDIDATES = window.WF_SITE_CONFIG.getApiBases();

const CATEGORY_LABELS = {
  character: "人物",
  location: "地点",
  faction: "阵营",
  timeline: "时间线",
  rule: "规则",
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

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function setBusy(button, busy, busyText = "处理中...") {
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
        credentials: options.credentials || "include",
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
  const publicView = new URLSearchParams(location.search).has("book")
    || location.hash === "#publicLibrary"
    || (location.hash !== "#myWorldbooks" && !state.user);
  el("publicLibrary").classList.toggle("hidden", !publicView);
  el("myWorldbooks").classList.toggle("hidden", publicView);
  for (const [id, active] of [["publicShelfLink", publicView], ["myShelfLink", !publicView]]) {
    if (active) el(id).setAttribute("aria-current", "page");
    else el(id).removeAttribute("aria-current");
  }
  if (publicView && !state.publicListRequest) loadPublicWorldbooks();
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
document.addEventListener("click", event => {
  if (!event.target.closest(".book-tools")) setBookToolsOpen(false);
});
document.querySelector(".book-tools").addEventListener("keydown", event => {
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

async function loadPublicWorldbooks(page = state.publicPage) {
  const request = ++state.publicListRequest;
  const query = state.publicQuery;
  const status = el("publicStatus");
  const books = el("publicBooks");
  const pages = el("publicPages");
  status.textContent = "正在加载公开世界书…";
  books.replaceChildren();
  pages.classList.add("hidden");
  try {
    const params = new URLSearchParams({ q: query, page });
    const data = await api(`/public/worldbooks?${params}`, { credentials: "omit" });
    if (request !== state.publicListRequest) return;
    state.publicPage = page;
    status.textContent = data.worldbooks.length
      ? (page > 1 || data.hasMore ? `第 ${page} 页` : "")
      : (query ? "没有找到匹配的公开世界书。" : "暂时还没有作者公开世界书。");
    books.innerHTML = data.worldbooks.map((book) => `
      <a class="book-row" href="${escapeHtml(publicBookUrl(book.id).href)}" data-public-book="${escapeHtml(book.id)}">
        <strong>${escapeHtml(book.title)}</strong>
        <span class="book-author">${escapeHtml(book.authorName)}</span>
        ${book.genre || book.tone ? `<span class="book-subject">${[book.genre, book.tone].filter(Boolean).map(escapeHtml).join(" · ")}</span>` : ""}
      </a>
    `).join("");
    pages.classList.toggle("hidden", page === 1 && !data.hasMore);
    el("publicPrevious").disabled = page === 1;
    el("publicNext").disabled = !data.hasMore;
  } catch (error) {
    if (request === state.publicListRequest) status.textContent = `加载失败，点击搜索可重试。${error.message}`;
  }
}

async function syncPublicReader() {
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
  dialog.dataset.book = id;
  const content = el("publicReaderContent");
  el("publicReaderTitle").textContent = "公开世界书";
  el("publicReaderMeta").textContent = "";
  content.textContent = "正在加载世界书…";
  if (!dialog.open) dialog.showModal();
  dialog.querySelector(".public-reader-body").scrollTop = 0;
  try {
    const { worldbook, entries, relations } = await api(`/public/worldbooks/${encodeURIComponent(id)}`, { credentials: "omit" });
    if (!dialog.open || request !== state.publicReaderRequest) return;
    el("publicReaderTitle").textContent = worldbook.title;
    el("publicReaderMeta").textContent = [worldbook.authorName, worldbook.genre, worldbook.tone].filter(Boolean).join(" · ");
    const overview = [["世界前提", worldbook.premise], ["核心冲突", worldbook.coreConflict], ["世界规则", worldbook.worldRules]];
    content.innerHTML = `
      ${overview.filter(([, text]) => text).map(([title, text]) => `
        <section><h3>${title}</h3><p class="read-text">${escapeHtml(text)}</p></section>
      `).join("")}
      <section><h3>设定条目</h3>
        ${Object.entries(CATEGORY_LABELS).map(([category, label]) => {
          const group = entries.filter(entry => entry.category === category);
          if (!group.length) return "";
          return `<details class="reader-group"><summary>${label}<span>${group.length} 条</span></summary>
            ${group.map(entry => `<article><h4>${escapeHtml(entry.title)}</h4>
              <p class="read-text">${escapeHtml(entry.content)}</p>
              ${entry.keywords.length ? `<p class="muted">${entry.keywords.map(escapeHtml).join(" · ")}</p>` : ""}
            </article>`).join("")}</details>`;
        }).join("") || '<p class="muted">暂无设定条目。</p>'}
      </section>
      <section><h3>关系</h3>
        ${relations.map((relation) => `
          <section><strong class="action-heading">${escapeHtml(relation.sourceTitle)} → ${escapeHtml(relation.targetTitle)} · ${escapeHtml(relation.label)}</strong>
            <p class="read-text">${escapeHtml(relation.description || "暂无补充说明。")} </p>
          </section>
        `).join("") || '<p class="muted">暂无关系。</p>'}
      </section>`;
  } catch (error) {
    if (dialog.open && request === state.publicReaderRequest) content.textContent = error.message;
  }
}

function projectOptions(selectedId = "") {
  const options = ['<option value="">不关联小说</option>'];
  for (const project of state.projects) {
    options.push(
      `<option value="${escapeHtml(project.id)}" ${project.id === selectedId ? "selected" : ""}>${escapeHtml(project.name)}</option>`
    );
  }
  return options.join("");
}

function refreshProjectSelects() {
  el("createProject").innerHTML = projectOptions("");
  el("linkedProject").innerHTML = projectOptions(state.detail?.worldbook?.linkedProjectId || "");
}

function updateCount(inputId, countId, max) {
  el(countId).textContent = `${el(inputId).value.length} / ${max}`;
}

function bindCount(inputId, countId, max) {
  el(inputId).addEventListener("input", () => updateCount(inputId, countId, max));
}

function renderWorldbookList() {
  el("shelfToggle").textContent = state.worldbooks.find(book => book.id === state.selectedId)?.title || "选择世界书";
  const query = el("worldbookSearch").value.trim().toLowerCase();
  const items = state.worldbooks.filter((item) =>
    !query || item.title.toLowerCase().includes(query) || item.genre.toLowerCase().includes(query)
  );
  const list = el("worldbookList");
  if (!items.length) {
    list.innerHTML = `<p class="muted">${query ? "没有匹配的世界书。" : "暂无世界书。"}</p>`;
    return;
  }
  list.innerHTML = items.map((item) => `
    <button class="book-row ${item.id === state.selectedId ? "active" : ""}" type="button" aria-pressed="${item.id === state.selectedId}" data-book-id="${item.id}">
      <strong>${escapeHtml(item.title)}</strong>
      <span>${item.entryCount} 条设定 · ${item.relationCount} 条关系${item.linkedProjectName ? ` · ${escapeHtml(item.linkedProjectName)}` : ""}</span>
    </button>
  `).join("");
  list.querySelectorAll("[data-book-id]").forEach((button) => {
    button.addEventListener("click", () => selectWorldbook(button.dataset.bookId));
  });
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
    toast(error.message, true);
  }
}

function fillOverview() {
  const book = state.detail.worldbook;
  el("detailTitle").textContent = book.title;
  el("bookTitle").value = book.title || "";
  el("bookGenre").value = book.genre || "";
  el("bookTone").value = book.tone || "";
  el("bookPremise").value = book.premise || "";
  el("bookConflict").value = book.coreConflict || "";
  el("bookRules").value = book.worldRules || "";
  refreshProjectSelects();
  updateCount("bookPremise", "premiseCount", 8000);
  updateCount("bookConflict", "conflictCount", 8000);
  updateCount("bookRules", "rulesCount", 8000);
  el("entryStat").textContent = `${state.detail.entries.length} 条设定`;
  el("relationStat").textContent = `${state.detail.relations.length} 条关系`;
  el("projectStat").textContent = book.linkedProjectName || "未关联小说";
  el("saveStatus").textContent = "";
  renderPublication(book);
  state.overviewDirty = false;
}

function renderPublication(book) {
  el("publicationStatus").textContent = book.isPublic ? "已公开" : "未公开";
  el("publicationBtn").textContent = book.isPublic ? "撤回公开" : "公开世界书";
}

async function togglePublication() {
  const book = state.detail?.worldbook;
  if (!book || book.id !== state.selectedId) return;
  const isPublic = !book.isPublic;
  if (isPublic) {
    if (state.overviewDirty) return toast("请先保存总览，再公开世界书。", true);
    if (!window.confirm(`公开《${book.title}》？任何访客都可以查看作者账号名、总览、设定条目和关系。之后保存的修改也会对访客可见。`)) return;
  }

  const button = el("publicationBtn");
  button.disabled = true;
  try {
    const result = await api(`/worldbooks/${encodeURIComponent(book.id)}/publication`, { method: "POST", body: { isPublic } });
    if (state.detail?.worldbook.id === book.id) {
      state.detail.worldbook.isPublic = result.isPublic;
      renderPublication(state.detail.worldbook);
    }
    loadPublicWorldbooks(1);
    toast(result.isPublic ? "世界书已公开" : "已撤回公开");
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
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
      linkedProjectName: data.worldbook.linkedProjectName || "",
    };
  }
  el("emptyState").classList.add("hidden");
  el("detailView").classList.remove("hidden");
  fillOverview();
  renderEntries();
  renderRelations();
  renderWorldbookList();
}

async function saveOverview() {
  if (!state.detail) return;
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
        linkedProjectId: el("linkedProject").value,
      },
    });
    state.overviewDirty = false;
    await loadWorldbooks(state.selectedId);
    loadPublicWorldbooks(1);
    toast("世界书总览已保存");
  } catch (error) {
    toast(error.message, true);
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
  ["overview", "entries", "relations", "ai"].forEach((name) => {
    el(`tab-${name}`).classList.toggle("hidden", name !== tabName);
  });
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
  el("deleteEntryBtn").classList.add("hidden");
  updateCount("entryContent", "entryCount", 8000);
  renderEntries();
}

function editEntry(id) {
  const entry = state.detail?.entries.find((item) => item.id === id);
  if (!entry) return;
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
  el("deleteEntryBtn").classList.remove("hidden");
  updateCount("entryContent", "entryCount", 8000);
  renderEntries();
}

async function saveEntry(event) {
  event.preventDefault();
  if (!state.detail) return;
  const body = {
    category: el("entryCategory").value,
    title: el("entryTitle").value.trim(),
    keywords: el("entryKeywords").value,
    content: el("entryContent").value.trim(),
    sortOrder: Number(el("entryOrder").value || 0),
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
    toast("设定条目已保存");
  } catch (error) {
    toast(error.message, true);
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
    toast(error.message, true);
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
  el("cancelRelationBtn").classList.add("hidden");
}

function editRelation(id) {
  const relation = state.detail?.relations.find((item) => item.id === id);
  if (!relation) return;
  state.selectedRelationId = relation.id;
  el("relationFormTitle").textContent = "编辑关系";
  el("relationSource").innerHTML = relationOptions(relation.sourceEntryId);
  el("relationTarget").innerHTML = relationOptions(relation.targetEntryId);
  el("relationLabel").value = relation.label;
  el("relationDescription").value = relation.description;
  el("cancelRelationBtn").classList.remove("hidden");
}

function renderRelations() {
  if (!state.detail) return;
  clearRelationForm();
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
        <button class="danger" type="button" data-delete-relation="${relation.id}">删除</button>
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
  const body = {
    sourceEntryId: el("relationSource").value,
    targetEntryId: el("relationTarget").value,
    label: el("relationLabel").value.trim(),
    description: el("relationDescription").value.trim(),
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
    toast(error.message, true);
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
    toast(error.message, true);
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
    el("aiOutput").textContent = error.message;
    toast(error.message, true);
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
    toast(error.message, true);
  } finally {
    setBusy(button, false);
  }
}

let lastCreateTrigger = null;

function openCreateModal(event) {
  lastCreateTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement;
  el("createProject").innerHTML = projectOptions("");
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
    await loadWorldbooks(result.id);
    toast("世界书已创建");
  } catch (error) {
    toast(error.message, true);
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
    await loadWorldbooks();
    loadPublicWorldbooks(1);
    toast("世界书已删除");
  } catch (error) {
    toast(error.message, true);
  } finally {
    setBusy(button, false);
  }
}

async function bootstrap() {
  try {
    const me = await api("/auth/me");
    if (!me.loggedIn) {
      syncShelfView();
      el("whoami").textContent = "访客浏览";
      el("authGate").classList.remove("hidden");
      el("appShell").classList.add("hidden");
      return;
    }
    state.user = me.user;
    syncShelfView();
    el("whoami").textContent = me.user.username;
    el("authGate").classList.add("hidden");
    el("appShell").classList.remove("hidden");
    const projectsData = await api("/worldbooks/projects");
    state.projects = Array.isArray(projectsData.projects) ? projectsData.projects : [];
    refreshProjectSelects();
    await loadWorldbooks();
  } catch (error) {
    syncShelfView();
    el("whoami").textContent = "连接失败，请刷新重试";
    el("authGate").classList.remove("hidden");
    toast(error.message, true);
  }
}

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => setTab(button.dataset.tab));
});
document.querySelectorAll("[data-category]").forEach((button) => {
  button.addEventListener("click", () => setCategory(button.dataset.category));
});

["bookTitle", "bookGenre", "bookTone", "bookPremise", "bookConflict", "bookRules", "linkedProject"].forEach((id) => {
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
el("publicationBtn").addEventListener("click", togglePublication);
el("newEntryBtn").addEventListener("click", clearEntryForm);
el("entryForm").addEventListener("submit", saveEntry);
el("deleteEntryBtn").addEventListener("click", deleteEntry);
el("entryCategory").addEventListener("change", () => {
  // Changing a draft's destination category must preserve its typed fields.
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
  const target = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
    Home: 0, End: tabs.length - 1 }[event.key];
  if (target === undefined || index < 0) return;
  event.preventDefault();
  setTab(tabs[target].dataset.tab);
  tabs[target].focus();
});
setTab("overview");
syncShelfView();
syncPublicReader();
bootstrap();
updateAiMode();
