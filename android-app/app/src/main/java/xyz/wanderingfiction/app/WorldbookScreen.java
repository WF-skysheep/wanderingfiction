package xyz.wanderingfiction.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 历史世界书本人只读归档（与网站 worldbook.html 下线后的归档页一致）：
 * 仅原创建者本人可见，支持浏览、书内检索/分类筛选、复制全文、导出 TXT/JSON 与跳转历史关联作品。
 * 所有写入、挂载、正典修订与词条建议入口已随世界书下线退役。
 */
public final class WorldbookScreen implements AppScreen {
    private static final String[] CATEGORY_VALUES = {"all", "character", "location", "faction", "timeline", "rule"};
    private static final String[] CATEGORY_LABELS = {"全部", "人物", "地点", "阵营", "时间线", "规则"};

    private final MainActivity activity;
    private FrameLayout host;
    private JSONArray worldbooks = new JSONArray();
    private String selectedId = "";
    private String listQuery = "";
    private String entryQuery = "";
    private String entryCategory = "all";
    private JSONObject currentDetail;
    private String detailError = "";
    private String detailLoadingId = "";
    private int detailRequestId;

    public WorldbookScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "历史世界书归档";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/worldbook.html";
    }

    static EditText addInput(LinearLayout form, String label, String hint, boolean multiline) {
        MainActivity activity = (MainActivity) form.getContext();
        form.addView(Ui.label(activity, label));
        EditText input = Ui.input(activity, hint, multiline);
        form.addView(input);
        return input;
    }

    static Spinner spinner(MainActivity activity, List<String> values) {
        return Ui.darkSpinner(activity, values);
    }

    static String join(String separator, String... values) {
        StringBuilder result = new StringBuilder();
        for (String value : values) {
            if (value == null || value.isBlank()) continue;
            if (result.length() > 0) result.append(separator);
            result.append(value.trim());
        }
        return result.toString();
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.setBackgroundColor(Ui.BG);
        host.addView(Ui.loading(activity));
        loadBooks();
        return host;
    }

    private void loadBooks() {
        activity.api().get("/worldbooks", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                worldbooks = ScreenTools.array(data, "worldbooks");
                if (worldbooks.length() == 0) {
                    renderEmpty();
                    return;
                }
                if (selectedId.isEmpty()) {
                    JSONObject first = worldbooks.optJSONObject(0);
                    if (first != null) selectedId = first.optString("id");
                }
                selectBook(selectedId, true);
            }

            @Override
            public void onError(String message, int status) {
                host.removeAllViews();
                LinearLayout page = Ui.page(activity, 18, 28);
                page.addView(Ui.empty(activity, "历史归档读取失败", message));
                Button retry = Ui.button(activity, "重试", true);
                retry.setOnClickListener(view -> {
                    host.removeAllViews();
                    host.addView(Ui.loading(activity));
                    loadBooks();
                });
                page.addView(retry, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                ));
                host.addView(Ui.scroll(activity, page));
            }
        });
    }

    private void renderEmpty() {
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 18, 28);
        page.addView(Ui.heading(activity, "历史世界书归档", 22));
        TextView desc = Ui.text(
            activity,
            "流浪世界书已下线，这里仅保留你本人名下历史世界书的只读归档；历史关联小说会在作品详情顶部保留原世界书只读备注。",
            13,
            Ui.MUTED
        );
        desc.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 18));
        page.addView(desc);
        page.addView(Ui.empty(activity, "暂无历史世界书", "新建小说不再挂载或创建世界书"));
        host.addView(Ui.scroll(activity, page));
    }

    private void selectBook(String bookId, boolean force) {
        if (bookId == null || bookId.isEmpty()) return;
        if (!force && bookId.equals(selectedId) && currentDetail != null) {
            render();
            return;
        }
        selectedId = bookId;
        detailError = "";
        detailLoadingId = bookId;
        entryQuery = "";
        entryCategory = "all";
        currentDetail = null;
        render();
        final int requestId = ++detailRequestId;
        activity.api().get("/worldbooks/" + ScreenTools.encode(bookId), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (requestId != detailRequestId) return;
                detailLoadingId = "";
                currentDetail = data;
                detailError = "";
                render();
            }

            @Override
            public void onError(String message, int status) {
                if (requestId != detailRequestId) return;
                detailLoadingId = "";
                currentDetail = null;
                detailError = message;
                render();
            }
        });
    }

    private void render() {
        if (host == null) return;
        ScrollView previous = host.getChildCount() > 0 && host.getChildAt(0) instanceof ScrollView
            ? (ScrollView) host.getChildAt(0)
            : null;
        int scrollY = previous == null ? 0 : previous.getScrollY();
        host.removeAllViews();

        LinearLayout page = Ui.page(activity, 14, 30);
        page.setBackgroundColor(Ui.BG);

        LinearLayout head = Ui.panel(activity);
        head.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER, Ui.GOLD, activity));
        head.addView(Ui.eyebrow(activity, "ARCHIVED WORLDBOOKS"));
        head.addView(Ui.heading(activity, "历史世界书 · 本人只读归档", 20));
        TextView desc = Ui.text(
            activity,
            "仅你本人可查看，仅供回看历史设定。世界书已下线，不再支持编辑、挂载或公开书架。",
            12,
            Ui.MUTED
        );
        desc.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 10));
        head.addView(desc);
        head.addView(Ui.text(activity, "共 " + worldbooks.length() + " 本历史世界书", 12, Ui.GOLD));
        page.addView(head);

        page.addView(Ui.sectionTitle(activity, "我的历史世界书"));
        EditText search = Ui.input(activity, "搜索书名或题材", false);
        search.setText(listQuery);
        page.addView(search);
        page.addView(Ui.space(activity, 8));
        LinearLayout listHost = Ui.column(activity);
        renderShelfList(listHost, listQuery);
        page.addView(listHost);
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                listQuery = s.toString().trim();
                renderShelfList(listHost, listQuery);
            }
        });

        if (!detailLoadingId.isEmpty()) {
            page.addView(Ui.sectionTitle(activity, "归档详情"));
            LinearLayout loadingPanel = Ui.panel(activity);
            loadingPanel.addView(Ui.text(activity, "正在读取历史归档...", 13, Ui.MUTED));
            page.addView(loadingPanel);
        } else if (!detailError.isEmpty()) {
            page.addView(Ui.sectionTitle(activity, "归档详情"));
            LinearLayout errorPanel = Ui.panel(activity);
            errorPanel.addView(Ui.text(activity, "归档读取失败：" + detailError, 13, Ui.MUTED));
            Button retry = Ui.smallSoftButton(activity, "重试");
            retry.setOnClickListener(view -> selectBook(selectedId, true));
            errorPanel.addView(retry);
            page.addView(errorPanel);
        } else if (currentDetail != null) {
            renderDetail(page, currentDetail);
        }

        ScrollView scroll = new ScrollView(activity);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.setBackgroundColor(Ui.BG);
        scroll.addView(page);
        host.addView(scroll);
        final int restoreY = Math.max(0, scrollY);
        scroll.post(() -> scroll.scrollTo(0, restoreY));
    }

    private void renderShelfList(LinearLayout listHost, String query) {
        listHost.removeAllViews();
        String q = query == null ? "" : query.toLowerCase(Locale.ROOT);
        int shown = 0;
        for (int i = 0; i < worldbooks.length(); i++) {
            JSONObject book = worldbooks.optJSONObject(i);
            if (book == null) continue;
            if (!q.isEmpty()) {
                String hay = (book.optString("title") + " " + book.optString("genre")).toLowerCase(Locale.ROOT);
                if (!hay.contains(q)) continue;
            }
            shown++;
            boolean active = book.optString("id").equals(selectedId);
            LinearLayout card = Ui.column(activity);
            card.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10));
            card.setBackground(Ui.leftAccentCard(
                active ? Ui.SURFACE_2 : Ui.SURFACE,
                active ? Ui.GOLD_LINE : Ui.BORDER,
                active ? Ui.GOLD : Ui.BORDER_STRONG,
                activity
            ));
            LinearLayout top = Ui.row(activity);
            TextView title = Ui.heading(activity, book.optString("title", "未命名世界书"), 15);
            top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            if (active) top.addView(Ui.badge(activity, "当前查看", Ui.GOLD, Ui.SOFT_GOLD));
            card.addView(top);
            String meta = join(
                " · ",
                book.optString("genre"),
                book.optInt("entryCount") + " 条设定",
                book.optInt("relationCount") + " 条关系"
            );
            if (meta.isEmpty()) meta = "历史归档";
            TextView metaView = Ui.text(activity, meta, 12, Ui.MUTED);
            metaView.setPadding(0, Ui.dp(activity, 5), 0, 0);
            card.addView(metaView);
            JSONArray linked = ScreenTools.array(book, "linkedProjects");
            if (linked.length() > 0) {
                TextView linkedText = Ui.text(activity, "历史关联作品 " + linked.length() + " 部", 11, Ui.GOLD);
                linkedText.setPadding(0, Ui.dp(activity, 5), 0, 0);
                card.addView(linkedText);
            }
            String id = book.optString("id");
            card.setOnClickListener(view -> selectBook(id, true));
            card.setClickable(true);
            card.setFocusable(true);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            params.bottomMargin = Ui.dp(activity, 8);
            listHost.addView(card, params);
        }
        if (shown == 0) {
            listHost.addView(Ui.text(activity, "没有匹配的历史世界书。", 12, Ui.MUTED));
        }
    }

    private void renderDetail(LinearLayout page, JSONObject data) {
        JSONObject book = data.optJSONObject("worldbook");
        JSONArray entries = ScreenTools.array(data, "entries");
        JSONArray relations = ScreenTools.array(data, "relations");
        String plainText = data.optString("plainText");
        if (book == null) return;

        page.addView(Ui.sectionTitle(activity, "归档详情"));
        LinearLayout card = Ui.panel(activity);
        card.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, Ui.GOLD, activity));

        LinearLayout titleRow = Ui.row(activity);
        TextView title = Ui.heading(activity, book.optString("title", "未命名世界书"), 19);
        titleRow.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        titleRow.addView(Ui.badge(activity, "只读归档", Ui.GOLD, Ui.SOFT_GOLD));
        card.addView(titleRow);

        String meta = entries.length() + " 条设定 · " + relations.length() + " 条关系";
        String updated = ScreenTools.shortDate(book.optString("updatedAt"));
        if (!updated.isEmpty()) meta += " · 最后保存 " + updated;
        TextView metaView = Ui.text(activity, meta, 12, Ui.MUTED);
        metaView.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 10));
        card.addView(metaView);

        JSONArray linked = ScreenTools.array(book, "linkedProjects");
        if (linked.length() > 0) {
            TextView linkedLabel = Ui.text(activity, "历史关联作品（作品页顶部保留原世界书只读备注）", 12, Ui.GOLD);
            card.addView(linkedLabel);
            for (int i = 0; i < linked.length(); i++) {
                JSONObject p = linked.optJSONObject(i);
                if (p == null) continue;
                Button open = Ui.smallSoftButton(activity, "打开《" + p.optString("name", "流浪小说") + "》");
                LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
                );
                bp.topMargin = Ui.dp(activity, 6);
                String pid = p.optString("id");
                open.setOnClickListener(view -> {
                    if (!pid.isEmpty()) activity.navigate(new NovelScreen.NovelDetailScreen(activity, pid));
                });
                card.addView(open, bp);
            }
            card.addView(Ui.space(activity, 8));
        }

        LinearLayout actions = Ui.row(activity);
        Button copy = Ui.smallSoftButton(activity, "复制全文");
        copy.setOnClickListener(view -> copyPlainText(plainText));
        actions.addView(copy);
        addGap(actions, 6);
        Button exportTxt = Ui.smallSoftButton(activity, "导出 TXT");
        exportTxt.setOnClickListener(view -> exportWorldbook(book, "txt", exportTxt));
        actions.addView(exportTxt);
        addGap(actions, 6);
        Button exportJson = Ui.smallSoftButton(activity, "导出 JSON");
        exportJson.setOnClickListener(view -> exportWorldbook(book, "json", exportJson));
        actions.addView(exportJson);
        card.addView(actions);
        page.addView(card);

        List<String[]> fields = new ArrayList<>();
        addField(fields, "题材", book.optString("genre"));
        addField(fields, "故事气质", book.optString("tone"));
        addField(fields, "世界前提", book.optString("premise"));
        addField(fields, "核心冲突", book.optString("coreConflict"));
        addField(fields, "世界规则", book.optString("worldRules"));
        if (!fields.isEmpty()) {
            page.addView(Ui.sectionTitle(activity, "世界总览"));
            LinearLayout overview = Ui.panel(activity);
            for (int i = 0; i < fields.size(); i++) {
                String[] field = fields.get(i);
                if (i > 0) overview.addView(Ui.divider(activity));
                TextView label = Ui.text(activity, field[0], 12, Ui.GOLD);
                label.setPadding(0, Ui.dp(activity, i == 0 ? 0 : 10), 0, Ui.dp(activity, 4));
                overview.addView(label);
                TextView value = Ui.text(activity, field[1], 14, Ui.TEXT);
                value.setLineSpacing(Ui.dp(activity, 4), 1f);
                overview.addView(value);
            }
            page.addView(overview);
        }

        if (entries.length() > 0) {
            page.addView(Ui.sectionTitle(activity, "设定条目（" + entries.length() + "）"));
            LinearLayout tools = Ui.panel(activity);
            EditText search = Ui.input(activity, "书内搜索词条、关键词或正文", false);
            search.setText(entryQuery);
            tools.addView(search);

            HorizontalScrollView hsv = new HorizontalScrollView(activity);
            hsv.setHorizontalScrollBarEnabled(false);
            LinearLayout pills = Ui.row(activity);
            pills.setPadding(0, Ui.dp(activity, 10), 0, 0);
            LinearLayout entryHost = Ui.column(activity);
            final List<Button> pillButtons = new ArrayList<>();
            for (int i = 0; i < CATEGORY_VALUES.length; i++) {
                String cat = CATEGORY_VALUES[i];
                int count = 0;
                for (int j = 0; j < entries.length(); j++) {
                    JSONObject e = entries.optJSONObject(j);
                    if (e != null && ("all".equals(cat) || cat.equals(e.optString("category")))) count++;
                }
                if (!"all".equals(cat) && count == 0) continue;
                Button pill = Ui.smallButton(activity, CATEGORY_LABELS[i] + " (" + count + ")", cat.equals(entryCategory));
                if (!cat.equals(entryCategory)) {
                    pill.setTextColor(Ui.MUTED);
                    pill.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
                }
                pill.setOnClickListener(view -> {
                    entryCategory = cat;
                    for (Button b : pillButtons) {
                        boolean active = b == pill;
                        b.setTextColor(active ? Ui.ON_PRIMARY : Ui.MUTED);
                        b.setBackground(active
                            ? Ui.background(Ui.PRIMARY, Ui.PRIMARY, 3, activity)
                            : Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
                    }
                    renderEntries(entryHost, entries);
                });
                pillButtons.add(pill);
                LinearLayout.LayoutParams pp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 34)
                );
                if (pills.getChildCount() > 0) pp.leftMargin = Ui.dp(activity, 6);
                pills.addView(pill, pp);
            }
            hsv.addView(pills);
            tools.addView(hsv);
            search.addTextChangedListener(new TextWatcher() {
                @Override
                public void beforeTextChanged(CharSequence s, int start, int count, int after) {
                }

                @Override
                public void onTextChanged(CharSequence s, int start, int before, int count) {
                }

                @Override
                public void afterTextChanged(Editable s) {
                    entryQuery = s.toString();
                    renderEntries(entryHost, entries);
                }
            });
            page.addView(tools);
            page.addView(entryHost);
        }

        if (relations.length() > 0) {
            page.addView(Ui.sectionTitle(activity, "条目关系（" + relations.length() + "）"));
            LinearLayout relPanel = Ui.panel(activity);
            for (int i = 0; i < relations.length(); i++) {
                JSONObject rel = relations.optJSONObject(i);
                if (rel == null) continue;
                if (i > 0) relPanel.addView(Ui.divider(activity));
                TextView line = Ui.heading(
                    activity,
                    rel.optString("sourceTitle") + " → " + rel.optString("targetTitle") + " · " + rel.optString("label"),
                    14
                );
                line.setPadding(0, Ui.dp(activity, i == 0 ? 0 : 10), 0, Ui.dp(activity, 4));
                relPanel.addView(line);
                String relDesc = rel.optString("description");
                if (!relDesc.isEmpty()) {
                    TextView detail = Ui.text(activity, relDesc, 13, Ui.MUTED);
                    detail.setLineSpacing(Ui.dp(activity, 3), 1f);
                    relPanel.addView(detail);
                }
            }
            page.addView(relPanel);
        }

        if (fields.isEmpty() && entries.length() == 0 && relations.length() == 0) {
            page.addView(Ui.empty(activity, "这本历史世界书没有填写具体设定内容", "仍可复制说明或导出归档"));
        }
    }

    private void renderEntries(LinearLayout host, JSONArray entries) {
        host.removeAllViews();
        String q = entryQuery.trim().toLowerCase(Locale.ROOT);
        int shown = 0;
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            if (!"all".equals(entryCategory) && !entryCategory.equals(entry.optString("category"))) continue;
            if (!q.isEmpty()) {
                String hay = (entry.optString("title") + " " + entry.optString("content") + " " + entry.optString("keywords"))
                    .toLowerCase(Locale.ROOT);
                if (!hay.contains(q)) continue;
            }
            shown++;
            LinearLayout card = Ui.column(activity);
            card.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10));
            card.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 4, activity));
            TextView heading = Ui.heading(
                activity,
                categoryLabel(entry.optString("category")) + " · " + entry.optString("title"),
                15
            );
            card.addView(heading);
            JSONArray keywords = ScreenTools.array(entry, "keywords");
            if (keywords.length() > 0) {
                List<String> kw = new ArrayList<>();
                for (int k = 0; k < keywords.length(); k++) kw.add(keywords.optString(k));
                TextView kwView = Ui.text(activity, "关键词：" + String.join("、", kw), 11, Ui.MUTED);
                kwView.setPadding(0, Ui.dp(activity, 4), 0, 0);
                card.addView(kwView);
            }
            String content = entry.optString("content", "").trim();
            TextView body = Ui.text(activity, content.isEmpty() ? "（未填写正文）" : content, 14, Ui.TEXT);
            body.setLineSpacing(Ui.dp(activity, 5), 1f);
            body.setPadding(0, Ui.dp(activity, 7), 0, 0);
            card.addView(body);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            params.topMargin = Ui.dp(activity, 8);
            host.addView(card, params);
        }
        if (shown == 0) {
            host.addView(Ui.text(activity, "没有符合筛选条件的设定条目。", 13, Ui.MUTED));
        }
    }

    private void addField(List<String[]> fields, String label, String value) {
        if (value == null || value.trim().isEmpty()) return;
        fields.add(new String[]{label, value.trim()});
    }

    private String categoryLabel(String value) {
        for (int i = 0; i < CATEGORY_VALUES.length; i++) {
            if (CATEGORY_VALUES[i].equals(value)) return CATEGORY_LABELS[i];
        }
        return "设定";
    }

    private void copyPlainText(String plainText) {
        String text = plainText == null ? "" : plainText.trim();
        if (text.isEmpty()) {
            Ui.toast(activity, "当前没有可复制的内容");
            return;
        }
        try {
            ClipboardManager manager = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
            if (manager != null) {
                manager.setPrimaryClip(ClipData.newPlainText("历史世界书归档", text));
                Ui.toast(activity, "已复制纯文本到剪贴板");
                return;
            }
        } catch (Exception ignored) {
        }
        Ui.toast(activity, "复制失败，请改为导出 TXT");
    }

    private void exportWorldbook(JSONObject book, String format, Button button) {
        String id = book.optString("id");
        if (id.isEmpty()) return;
        String label = "txt".equals(format) ? "导出 TXT" : "导出 JSON";
        Ui.setBusy(button, true, label);
        String path = "/worldbooks/" + ScreenTools.encode(id) + "/export" + ("txt".equals(format) ? "?format=txt" : "");
        activity.api().download(path, new ApiClient.BinaryCallback() {
            @Override
            public void onSuccess(byte[] data, String contentType, String fileName) {
                Ui.setBusy(button, false, label);
                String fallback = ScreenTools.safeFileName(book.optString("title"), "世界书") +
                    ("txt".equals(format) ? "-历史世界书.txt" : "-历史世界书.json");
                activity.saveDownload(fileName == null || fileName.isEmpty() ? fallback : fileName, contentType, data);
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(button, false, label);
                Ui.toast(activity, message);
            }
        });
    }

    private void addGap(LinearLayout row, int widthDp) {
        View gap = new View(activity);
        row.addView(gap, new LinearLayout.LayoutParams(Ui.dp(activity, widthDp), 1));
    }
}
