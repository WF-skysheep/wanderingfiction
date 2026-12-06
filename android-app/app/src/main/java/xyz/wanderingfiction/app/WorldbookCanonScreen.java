package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.Color;
import android.text.InputFilter;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class WorldbookCanonScreen implements AppScreen {
    public static final int TAB_ENTRIES = 0;
    public static final int TAB_PROPOSALS = 1;
    public static final int TAB_REVISIONS = 2;
    public static final int TAB_UNIVERSE = 3;

    static final String[] CATEGORY_VALUES = {"character", "location", "faction", "timeline", "rule"};
    static final String[] CATEGORY_LABELS = {"人物", "地点", "阵营", "时间线", "规则"};

    private final MainActivity activity;
    private final String worldbookId;
    private final String projectId;
    private FrameLayout host;
    private JSONObject worldbook;
    private JSONArray entries = new JSONArray();
    private JSONArray relations = new JSONArray();
    private JSONArray proposals = new JSONArray();
    private JSONArray revisions = new JSONArray();
    private int activeTab;
    private int pending;
    private String categoryFilter = "";
    private String loadError = "";

    public WorldbookCanonScreen(MainActivity activity, String worldbookId, String projectId) {
        this(activity, worldbookId, projectId, TAB_ENTRIES);
    }

    public WorldbookCanonScreen(
        MainActivity activity,
        String worldbookId,
        String projectId,
        int initialTab
    ) {
        this.activity = activity;
        this.worldbookId = worldbookId == null ? "" : worldbookId;
        this.projectId = projectId == null ? "" : projectId;
        this.activeTab = Math.max(TAB_ENTRIES, Math.min(TAB_UNIVERSE, initialTab));
    }

    @Override
    public String title() {
        return worldbook == null ? "世界书正典" : worldbook.optString("title", "世界书正典");
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/worldbook.html#book-" + worldbookId;
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        load();
        return host;
    }

    private void load() {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.loading(activity));
        loadError = "";
        pending = 3;
        activity.api().get("/worldbooks/" + worldbookId, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                worldbook = data.optJSONObject("worldbook");
                entries = ScreenTools.array(data, "entries");
                relations = ScreenTools.array(data, "relations");
                done();
            }

            @Override
            public void onError(String message, int status) {
                loadError = message;
                done();
            }
        });
        activity.api().get("/worldbooks/" + worldbookId + "/proposals", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                proposals = ScreenTools.array(data, "proposals");
                done();
            }

            @Override
            public void onError(String message, int status) {
                proposals = new JSONArray();
                done();
            }
        });
        activity.api().get("/worldbooks/" + worldbookId + "/revisions", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                revisions = ScreenTools.array(data, "revisions");
                done();
            }

            @Override
            public void onError(String message, int status) {
                revisions = new JSONArray();
                done();
            }
        });
    }

    private void done() {
        pending--;
        if (pending > 0 || host == null) return;
        if (worldbook == null) {
            host.removeAllViews();
            host.addView(Ui.empty(
                activity,
                "世界书正典读取失败",
                loadError.isEmpty() ? "未找到对应世界书" : loadError
            ));
            return;
        }
        render();
    }

    private JSONObject worldbookWithPayload() {
        JSONObject merged = new JSONObject();
        try {
            if (worldbook != null) {
                JSONArray names = worldbook.names();
                if (names != null) {
                    for (int i = 0; i < names.length(); i++) {
                        String key = names.optString(i);
                        merged.put(key, worldbook.opt(key));
                    }
                }
            }
            merged.put("entries", entries);
            merged.put("relations", relations);
        } catch (Exception ignored) {
        }
        return merged;
    }

    private String effectiveProjectId() {
        if (!projectId.isEmpty()) return projectId;
        JSONArray linked = ScreenTools.array(worldbook, "linkedProjects");
        if (linked.length() > 0) {
            JSONObject first = linked.optJSONObject(0);
            if (first != null) return first.optString("id");
        }
        return "";
    }

    private void render() {
        if (host == null || worldbook == null) return;
        host.removeAllViews();
        LinearLayout root = Ui.column(activity);
        root.addView(tabBar());

        LinearLayout page = Ui.page(activity, 14, 30);
        page.addView(headerCard());
        page.addView(Ui.space(activity, 12));

        if (activeTab == TAB_ENTRIES) renderEntriesAndRelations(page);
        else if (activeTab == TAB_PROPOSALS) renderProposals(page);
        else if (activeTab == TAB_REVISIONS) renderRevisions(page);
        else renderUniverse(page);

        root.addView(Ui.scroll(activity, page), new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        host.addView(root);
    }

    private View tabBar() {
        LinearLayout tabs = Ui.row(activity);
        tabs.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
        tabs.setBackgroundColor(Ui.SURFACE);
        int pendingCount = worldbook.optInt("pendingProposalCount");
        String[] labels = {
            "设定",
            pendingCount > 0 ? "建议 " + pendingCount : "建议",
            revisions.length() > 0 ? "修订 " + revisions.length() : "修订",
            "同宇宙"
        };
        for (int i = 0; i < labels.length; i++) {
            Button tab = Ui.button(activity, labels[i], i == activeTab);
            int target = i;
            tab.setOnClickListener(view -> {
                activeTab = target;
                render();
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 5);
            tabs.addView(tab, params);
        }
        return tabs;
    }

    private View headerCard() {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        TextView name = Ui.heading(activity, worldbook.optString("title", "世界书"), 20);
        name.setMaxLines(2);
        top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (worldbook.optBoolean("canonLocked")) {
            top.addView(Ui.badge(activity, "正典保护", Ui.GOLD, Ui.SOFT_GOLD));
        }
        panel.addView(top);

        JSONArray linked = ScreenTools.array(worldbook, "linkedProjects");
        String ownerName = worldbook.optString("ownerName", "作者");
        String meta = "世界观创建者 " + ownerName + " · " +
            entries.length() + " 条设定 · " +
            relations.length() + " 条关系 · " +
            linked.length() + " 部同宇宙作品";
        TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
        metaText.setPadding(0, Ui.dp(activity, 6), 0, 0);
        panel.addView(metaText);

        if (worldbook.optBoolean("canonLocked")) {
            TextView lockHint = Ui.text(
                activity,
                "已作为多作者接力作品的正典设定锁定：不可删除词条或关系，修改需填写修订说明并通知协作者。",
                12,
                Ui.GOLD
            );
            lockHint.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(lockHint);
        }

        if (worldbook.optBoolean("canEdit")) {
            Button edit = Ui.button(activity, "前往世界书编辑器管理", false);
            LinearLayout.LayoutParams editParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 40)
            );
            editParams.topMargin = Ui.dp(activity, 10);
            edit.setOnClickListener(view -> activity.navigate(
                new WorldbookScreen.WorldbookDetailScreen(activity, worldbookId, new JSONArray())
            ));
            panel.addView(edit, editParams);
        }
        return panel;
    }

    private void renderEntriesAndRelations(LinearLayout page) {
        String overviewMeta = WorldbookScreen.join(
            " · ", worldbook.optString("genre"), worldbook.optString("tone")
        );
        String premise = worldbook.optString("premise").trim();
        String conflict = worldbook.optString("coreConflict").trim();
        String rules = worldbook.optString("worldRules").trim();
        if (!overviewMeta.isEmpty() || !premise.isEmpty() || !conflict.isEmpty() || !rules.isEmpty()) {
            LinearLayout overview = Ui.panel(activity);
            overview.addView(Ui.heading(activity, "世界总览", 16));
            if (!overviewMeta.isEmpty()) {
                TextView genre = Ui.text(activity, overviewMeta, 13, Ui.MUTED);
                genre.setPadding(0, Ui.dp(activity, 6), 0, 0);
                overview.addView(genre);
            }
            addOverviewBlock(overview, "世界前提", premise);
            addOverviewBlock(overview, "核心冲突", conflict);
            addOverviewBlock(overview, "世界规则", rules);
            page.addView(overview);
        }

        page.addView(Ui.sectionTitle(activity, "词条设定（" + entries.length() + "）"));
        List<String> filters = new ArrayList<>();
        filters.add("全部分类");
        for (String label : CATEGORY_LABELS) filters.add(label);
        Spinner filter = WorldbookScreen.spinner(activity, filters);
        int selected = 0;
        for (int i = 0; i < CATEGORY_VALUES.length; i++) {
            if (CATEGORY_VALUES[i].equals(categoryFilter)) selected = i + 1;
        }
        filter.setSelection(selected);
        page.addView(filter, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        ));
        filter.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                String next = position == 0 ? "" : CATEGORY_VALUES[position - 1];
                if (!next.equals(categoryFilter)) {
                    categoryFilter = next;
                    render();
                }
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });

        JSONObject merged = worldbookWithPayload();
        String activeProjectId = effectiveProjectId();
        int visible = 0;
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            if (!categoryFilter.isEmpty() && !categoryFilter.equals(entry.optString("category"))) continue;
            page.addView(Ui.space(activity, 9));
            LinearLayout card = Ui.panel(activity);
            card.setClickable(true);
            card.setFocusable(true);
            card.setOnClickListener(view -> showTermDialog(
                activity, merged, entry, activeProjectId, this::load
            ));
            LinearLayout top = Ui.row(activity);
            top.addView(Ui.badge(
                activity,
                categoryLabel(entry.optString("category")),
                Color.rgb(103, 70, 138),
                Color.rgb(239, 235, 246)
            ));
            TextView title = Ui.heading(activity, entry.optString("title"), 16);
            title.setPadding(Ui.dp(activity, 8), 0, 0, 0);
            top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            card.addView(top);

            String content = entry.optString("content").trim();
            if (!content.isEmpty()) {
                TextView body = Ui.text(activity, content, 14, Ui.TEXT);
                body.setMaxLines(4);
                body.setLineSpacing(Ui.dp(activity, 4), 1f);
                body.setPadding(0, Ui.dp(activity, 8), 0, 0);
                card.addView(body);
            }
            String keywords = keywordText(entry.optJSONArray("keywords"));
            if (!keywords.isEmpty()) {
                TextView kw = Ui.text(activity, "触发词：" + keywords, 12, Ui.MUTED);
                kw.setPadding(0, Ui.dp(activity, 6), 0, 0);
                card.addView(kw);
            }
            page.addView(card);
            visible++;
        }
        if (visible == 0) {
            page.addView(Ui.empty(activity, "暂无设定词条", "当前分类下还没有词条"));
        }

        if (relations.length() > 0) {
            page.addView(Ui.sectionTitle(activity, "设定关系（" + relations.length() + "）"));
            for (int i = 0; i < relations.length(); i++) {
                JSONObject relation = relations.optJSONObject(i);
                if (relation == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.heading(
                    activity,
                    relation.optString("sourceTitle") + " → " + relation.optString("targetTitle"),
                    15
                ));
                TextView label = Ui.text(activity, relation.optString("label"), 13, Ui.PRIMARY_DARK);
                label.setPadding(0, Ui.dp(activity, 5), 0, 0);
                panel.addView(label);
                String desc = relation.optString("description").trim();
                if (!desc.isEmpty()) {
                    TextView detail = Ui.text(activity, desc, 13, Ui.MUTED);
                    detail.setPadding(0, Ui.dp(activity, 4), 0, 0);
                    panel.addView(detail);
                }
                page.addView(panel);
            }
        }
    }

    private void renderProposals(LinearLayout page) {
        boolean canEdit = worldbook.optBoolean("canEdit");
        JSONArray linked = ScreenTools.array(worldbook, "linkedProjects");
        JSONObject merged = worldbookWithPayload();
        String activeProjectId = effectiveProjectId();

        LinearLayout intro = Ui.panel(activity);
        if (canEdit) {
            intro.addView(Ui.text(
                activity,
                "你是本世界书创建者：可审阅续写者提交的词条建议，采纳后将自动写入正典并记入修订史。",
                13,
                Ui.TEXT
            ));
        } else if (!activeProjectId.isEmpty()) {
            intro.addView(Ui.text(
                activity,
                "在接力写作中诞生的新人物、地点或补充细节，可在此提交建议，待世界书创建者审阅后写入正典。",
                13,
                Ui.TEXT
            ));
            LinearLayout row = Ui.row(activity);
            row.setPadding(0, Ui.dp(activity, 10), 0, 0);
            Button addNew = Ui.button(activity, "建议新增词条", true);
            addNew.setOnClickListener(view -> showProposalDialog(
                activity, merged, null, activeProjectId, this::load
            ));
            row.addView(addNew, new LinearLayout.LayoutParams(0, Ui.dp(activity, 42), 1));
            if (entries.length() > 0) {
                Button append = Ui.button(activity, "建议补充已有词条", false);
                LinearLayout.LayoutParams appendParams = new LinearLayout.LayoutParams(
                    0, Ui.dp(activity, 42), 1
                );
                appendParams.leftMargin = Ui.dp(activity, 8);
                append.setOnClickListener(view -> pickEntryToAppend(merged, activeProjectId));
                row.addView(append, appendParams);
            }
            intro.addView(row);
        } else {
            intro.addView(Ui.text(
                activity,
                "该世界书尚未挂载到具体小说，挂载后接力作者可从小说页提交词条补充建议。",
                13,
                Ui.MUTED
            ));
        }
        page.addView(intro);

        page.addView(Ui.sectionTitle(activity, "词条建议记录（" + proposals.length() + "）"));
        if (proposals.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "还没有词条建议",
                canEdit ? "续写者提交词条补充建议后会显示在这里" : "成为第一个为这个世界补充设定的作者"
            ));
            return;
        }
        for (int i = 0; i < proposals.length(); i++) {
            JSONObject proposal = proposals.optJSONObject(i);
            if (proposal == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 10));
            page.addView(proposalCard(proposal));
        }
    }

    private void pickEntryToAppend(JSONObject merged, String activeProjectId) {
        if (entries.length() == 0) return;
        String[] titles = new String[entries.length()];
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            titles[i] = e == null
                ? "未命名词条"
                : categoryLabel(e.optString("category")) + " · " + e.optString("title");
        }
        new AlertDialog.Builder(activity)
            .setTitle("选择要补充的词条")
            .setItems(titles, (dialog, which) -> {
                JSONObject chosen = entries.optJSONObject(which);
                if (chosen != null) {
                    showProposalDialog(activity, merged, chosen, activeProjectId, this::load);
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private View proposalCard(JSONObject proposal) {
        LinearLayout panel = Ui.panel(activity);
        String status = proposal.optString("status", "pending");
        boolean isAppend = "append_entry".equals(proposal.optString("proposalType"));

        LinearLayout top = Ui.row(activity);
        String heading = isAppend
            ? "补充词条 · " + proposal.optString("targetEntryTitle", proposal.optString("title"))
            : "新增" + categoryLabel(proposal.optString("category")) + " · " + proposal.optString("title");
        TextView title = Ui.heading(activity, heading, 15);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(proposalStatusBadge(status));
        panel.addView(top);

        String meta = proposal.optString("proposerName", "作者") +
            " · 出自《" + proposal.optString("projectName", "小说") + "》 · " +
            ScreenTools.shortDate(proposal.optString("createdAt"));
        TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
        metaText.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 8));
        panel.addView(metaText);

        TextView body = Ui.text(activity, proposal.optString("content"), 14, Ui.TEXT);
        body.setLineSpacing(Ui.dp(activity, 4), 1f);
        panel.addView(body);

        String keywords = keywordText(proposal.optJSONArray("keywords"));
        if (!keywords.isEmpty()) {
            TextView kw = Ui.text(activity, "建议触发词：" + keywords, 12, Ui.MUTED);
            kw.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(kw);
        }
        String reason = proposal.optString("reason").trim();
        if (!reason.isEmpty()) {
            TextView reasonText = Ui.text(activity, "建议说明：" + reason, 12, Ui.PRIMARY_DARK);
            reasonText.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(reasonText);
        }
        String reviewNote = proposal.optString("reviewNote").trim();
        String reviewerName = proposal.optString("reviewerName").trim();
        if (!reviewNote.isEmpty() || (!reviewerName.isEmpty() && !"pending".equals(status))) {
            String noteLine = (reviewerName.isEmpty() ? "审阅者" : reviewerName) +
                ("accepted".equals(status) ? " 已采纳" : ("rejected".equals(status) ? " 未采纳" : "")) +
                (reviewNote.isEmpty() ? "" : "：" + reviewNote);
            TextView reviewText = Ui.text(activity, noteLine, 12, Ui.MUTED);
            reviewText.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(reviewText);
        }

        if (proposal.optBoolean("canReview")) {
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 10), 0, 0);
            Button accept = Ui.button(activity, "采纳并写入正典", true);
            accept.setOnClickListener(view -> showReviewDialog(proposal, true));
            actions.addView(accept, new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1));

            Button reject = Ui.dangerButton(activity, "不采纳");
            LinearLayout.LayoutParams rejectParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            rejectParams.leftMargin = Ui.dp(activity, 8);
            reject.setOnClickListener(view -> showReviewDialog(proposal, false));
            actions.addView(reject, rejectParams);
            panel.addView(actions);
        } else if (proposal.optBoolean("canWithdraw")) {
            Button withdraw = Ui.dangerButton(activity, "撤回建议");
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 40)
            );
            params.topMargin = Ui.dp(activity, 10);
            withdraw.setOnClickListener(view -> Ui.confirm(
                activity,
                "撤回词条建议",
                "撤回后创建者将不再审阅该条建议。",
                "撤回",
                () -> withdrawProposal(proposal.optString("id"))
            ));
            panel.addView(withdraw, params);
        }
        return panel;
    }

    private TextView proposalStatusBadge(String status) {
        if ("accepted".equals(status)) return Ui.badge(activity, "已采纳", Ui.PRIMARY_DARK, Ui.SOFT_GREEN);
        if ("rejected".equals(status)) return Ui.badge(activity, "未采纳", Ui.RED, Ui.SOFT_RED);
        if ("withdrawn".equals(status)) {
            return Ui.badge(activity, "已撤回", Ui.MUTED, Color.rgb(240, 242, 241));
        }
        return Ui.badge(activity, "待审阅", Ui.GOLD, Ui.SOFT_GOLD);
    }

    private void showReviewDialog(JSONObject proposal, boolean accept) {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText editedTitle = null;
        EditText editedContent = null;
        EditText editedKeywords = null;
        boolean isAppend = "append_entry".equals(proposal.optString("proposalType"));
        if (accept) {
            editedTitle = WorldbookScreen.addInput(form, "采纳词条标题", "词条标题", false);
            editedTitle.setText(proposal.optString("title"));
            editedContent = WorldbookScreen.addInput(
                form,
                isAppend ? "追加或整理后的内容（不改则自动追加到原词条末尾）" : "词条内容",
                "词条正文",
                true
            );
            editedContent.setMinLines(4);
            editedContent.setText(proposal.optString("content"));
            editedKeywords = WorldbookScreen.addInput(form, "关键词", "逗号分隔", false);
            editedKeywords.setText(keywordText(proposal.optJSONArray("keywords")));
        }
        EditText reviewNote = WorldbookScreen.addInput(
            form,
            "审阅说明（选填）",
            accept ? "可简述采纳或微调说明" : "可告知未采纳原因",
            true
        );
        reviewNote.setFilters(new InputFilter[]{new InputFilter.LengthFilter(200)});

        EditText finalTitle = editedTitle;
        EditText finalContent = editedContent;
        EditText finalKeywords = editedKeywords;
        String origContent = proposal.optString("content").trim();

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(accept ? "采纳词条建议" : "不采纳词条建议")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton(accept ? "确认采纳" : "确认不采纳", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            .setOnClickListener(view -> {
                JSONObject body = ScreenTools.json(
                    "decision", accept ? "accept" : "reject",
                    "reviewNote", reviewNote.getText().toString().trim()
                );
                if (accept) {
                    String nextTitle = finalTitle.getText().toString().trim();
                    String nextContent = finalContent.getText().toString().trim();
                    if (nextTitle.isEmpty() || nextContent.isEmpty()) {
                        Ui.toast(activity, "标题和内容不能为空");
                        return;
                    }
                    try {
                        body.put("editedTitle", nextTitle);
                        body.put("editedKeywords", finalKeywords.getText().toString().trim());
                        if (!isAppend || !nextContent.equals(origContent)) {
                            body.put("editedContent", nextContent);
                        }
                    } catch (Exception ignoredPut) {
                    }
                }
                Button positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(positive, true, accept ? "确认采纳" : "确认不采纳");
                activity.api().post(
                    "/worldbooks/" + worldbookId + "/proposals/" + proposal.optString("id") + "/review",
                    body,
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, accept ? "已采纳并写入正典世界书" : "已标记为未采纳");
                            load();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(positive, false, accept ? "确认采纳" : "确认不采纳");
                            Ui.toast(activity, message);
                        }
                    }
                );
            }));
        dialog.show();
    }

    private void withdrawProposal(String proposalId) {
        activity.api().delete(
            "/worldbooks/" + worldbookId + "/proposals/" + proposalId,
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "已撤回词条建议");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void renderRevisions(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "正典修订历史（" + revisions.length() + "）"));
        if (revisions.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "还没有正典修订记录",
                "当世界书进入正典保护后，每次修改或采纳词条建议都会透明留痕"
            ));
            return;
        }
        for (int i = 0; i < revisions.length(); i++) {
            JSONObject rev = revisions.optJSONObject(i);
            if (rev == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 10));
            LinearLayout panel = Ui.panel(activity);
            LinearLayout top = Ui.row(activity);
            top.addView(Ui.badge(
                activity,
                revisionTargetLabel(rev.optString("targetType")),
                Ui.BLUE,
                Ui.SOFT_BLUE
            ));
            TextView title = Ui.heading(
                activity,
                rev.optString("targetTitle", "正典设定"),
                15
            );
            title.setPadding(Ui.dp(activity, 8), 0, 0, 0);
            top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            panel.addView(top);

            String meta = revisionActionLabel(rev.optString("action")) + " · " +
                rev.optString("editorName", "作者") + " · " +
                ScreenTools.shortDate(rev.optString("createdAt"));
            TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
            metaText.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(metaText);

            String note = rev.optString("note").trim();
            if (!note.isEmpty()) {
                TextView noteText = Ui.text(activity, "修订说明：" + note, 13, Ui.TEXT);
                noteText.setPadding(0, Ui.dp(activity, 7), 0, 0);
                noteText.setLineSpacing(Ui.dp(activity, 4), 1f);
                panel.addView(noteText);
            }

            Button inspect = Ui.button(activity, "查看变更前后快照", false);
            LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 38)
            );
            btnParams.topMargin = Ui.dp(activity, 10);
            inspect.setOnClickListener(view -> showRevisionSnapshotDialog(rev));
            panel.addView(inspect, btnParams);
            page.addView(panel);
        }
    }

    private void showRevisionSnapshotDialog(JSONObject rev) {
        LinearLayout body = Ui.column(activity);
        body.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 12));
        String note = rev.optString("note").trim();
        if (!note.isEmpty()) {
            body.addView(Ui.heading(activity, "修订说明", 14));
            TextView noteText = Ui.text(activity, note, 13, Ui.TEXT);
            noteText.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 12));
            body.addView(noteText);
        }
        body.addView(Ui.heading(activity, "修订前", 14));
        TextView beforeText = Ui.text(
            activity,
            formatSnapshot(rev.optJSONObject("before")),
            13,
            Ui.MUTED
        );
        beforeText.setLineSpacing(Ui.dp(activity, 4), 1f);
        beforeText.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 12));
        body.addView(beforeText);

        body.addView(Ui.heading(activity, "修订后", 14));
        TextView afterText = Ui.text(
            activity,
            formatSnapshot(rev.optJSONObject("after")),
            13,
            Ui.TEXT
        );
        afterText.setLineSpacing(Ui.dp(activity, 4), 1f);
        afterText.setPadding(0, Ui.dp(activity, 5), 0, 0);
        body.addView(afterText);

        new AlertDialog.Builder(activity)
            .setTitle(rev.optString("targetTitle", "正典修订详情"))
            .setView(Ui.scroll(activity, body))
            .setPositiveButton("关闭", null)
            .show();
    }

    private void renderUniverse(LinearLayout page) {
        JSONArray linked = ScreenTools.array(worldbook, "linkedProjects");
        page.addView(Ui.sectionTitle(activity, "同宇宙作品（" + linked.length() + "）"));
        if (worldbook.optBoolean("canEdit")) {
            Button createNovel = Ui.button(activity, "以此世界观开新小说", true);
            createNovel.setOnClickListener(view -> activity.navigate(
                new NovelScreen(activity, worldbookId)
            ));
            LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
            );
            btnParams.bottomMargin = Ui.dp(activity, 12);
            page.addView(createNovel, btnParams);
        }
        if (linked.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "还没有绑定小说",
                "创建新小说或在既有小说详情页挂载本世界书，即可开启共享宇宙"
            ));
            return;
        }
        for (int i = 0; i < linked.length(); i++) {
            JSONObject proj = linked.optJSONObject(i);
            if (proj == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 9));
            LinearLayout card = Ui.panel(activity);
            String pid = proj.optString("id");
            boolean isCurrent = !projectId.isEmpty() && projectId.equals(pid);
            card.setClickable(true);
            card.setFocusable(true);
            card.setOnClickListener(view -> activity.navigate(
                new NovelScreen.NovelDetailScreen(activity, pid)
            ));
            LinearLayout top = Ui.row(activity);
            TextView title = Ui.heading(activity, proj.optString("name", "未命名小说"), 16);
            top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            boolean completed = "completed".equals(proj.optString("status"));
            top.addView(Ui.badge(
                activity,
                isCurrent ? "当前作品" : (completed ? "已完成" : "连载中"),
                isCurrent ? Ui.PRIMARY_DARK : (completed ? Ui.BLUE : Ui.PRIMARY_DARK),
                isCurrent ? Ui.SOFT_GREEN : (completed ? Ui.SOFT_BLUE : Ui.SOFT_GREEN)
            ));
            card.addView(top);
            String meta = proj.optInt("continuationCount") + " 段" +
                (proj.optBoolean("hasOtherAuthors") ? " · 多作者接力（已锁定正典）" : "") +
                " · 更新于 " + ScreenTools.shortDate(proj.optString("updatedAt"));
            TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
            metaText.setPadding(0, Ui.dp(activity, 6), 0, 0);
            card.addView(metaText);
            page.addView(card);
        }
    }

    private void addOverviewBlock(LinearLayout parent, String label, String value) {
        if (value == null || value.isEmpty()) return;
        parent.addView(Ui.label(activity, label));
        TextView text = Ui.text(activity, value, 14, Ui.TEXT);
        text.setLineSpacing(Ui.dp(activity, 4), 1f);
        parent.addView(text);
    }

    private static String revisionTargetLabel(String type) {
        if ("overview".equals(type)) return "世界总览";
        if ("entry".equals(type)) return "设定词条";
        if ("relation".equals(type)) return "设定关系";
        if ("binding".equals(type)) return "作品挂载";
        return "正典";
    }

    private static String revisionActionLabel(String action) {
        if ("accept_proposal".equals(action)) return "采纳建议";
        if ("attach_project".equals(action)) return "补挂正典";
        return "正典修订";
    }

    private static String formatSnapshot(JSONObject obj) {
        if (obj == null || obj.length() == 0) return "（无先前内容 / 新增）";
        StringBuilder sb = new StringBuilder();
        appendSnapField(sb, "标题", obj.optString("title"));
        appendSnapField(sb, "分类", obj.has("category") ? categoryLabel(obj.optString("category")) : "");
        appendSnapField(sb, "题材", obj.optString("genre"));
        appendSnapField(sb, "气质", obj.optString("tone"));
        appendSnapField(sb, "世界前提", obj.optString("premise"));
        appendSnapField(sb, "核心冲突", obj.optString("coreConflict"));
        appendSnapField(sb, "世界规则", obj.optString("worldRules"));
        appendSnapField(sb, "起点", obj.optString("sourceTitle"));
        appendSnapField(sb, "终点", obj.optString("targetTitle"));
        appendSnapField(sb, "关系名称", obj.optString("label"));
        appendSnapField(sb, "关系说明", obj.optString("description"));
        appendSnapField(sb, "内容", obj.optString("content"));
        appendSnapField(sb, "关键词", keywordText(obj.optJSONArray("keywords")));
        appendSnapField(sb, "世界书", obj.optString("worldbookTitle"));
        return sb.length() == 0 ? "（空）" : sb.toString();
    }

    private static void appendSnapField(StringBuilder sb, String label, String value) {
        if (value == null || value.trim().isEmpty()) return;
        if (sb.length() > 0) sb.append("\n\n");
        sb.append(label).append("：").append(value.trim());
    }

    public static String categoryLabel(String value) {
        for (int i = 0; i < CATEGORY_VALUES.length; i++) {
            if (CATEGORY_VALUES[i].equals(value)) return CATEGORY_LABELS[i];
        }
        return "设定";
    }

    public static String keywordText(JSONArray keywords) {
        if (keywords == null) return "";
        StringBuilder result = new StringBuilder();
        for (int i = 0; i < keywords.length(); i++) {
            String value = keywords.optString(i).trim();
            if (value.isEmpty()) continue;
            if (result.length() > 0) result.append("，");
            result.append(value);
        }
        return result.toString();
    }

    public static List<JSONObject> findMatchedEntries(JSONObject worldbook, String text) {
        List<JSONObject> found = new ArrayList<>();
        if (worldbook == null || text == null || text.isEmpty()) return found;
        JSONArray entries = worldbook.optJSONArray("entries");
        if (entries == null || entries.length() == 0) return found;

        Map<String, JSONObject> termToEntry = new HashMap<>();
        List<String> terms = new ArrayList<>();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null) continue;
            List<String> candidates = new ArrayList<>();
            candidates.add(entry.optString("title"));
            JSONArray kw = entry.optJSONArray("keywords");
            if (kw != null) {
                for (int k = 0; k < kw.length(); k++) candidates.add(kw.optString(k));
            }
            for (String raw : candidates) {
                if (raw == null) continue;
                String term = raw.trim();
                if (term.length() < 2) continue;
                String lower = term.toLowerCase(Locale.ROOT);
                if (!termToEntry.containsKey(lower)) {
                    termToEntry.put(lower, entry);
                    terms.add(term);
                }
            }
        }
        if (terms.isEmpty()) return found;
        terms.sort((a, b) -> Integer.compare(b.length(), a.length()));
        StringBuilder patternBuilder = new StringBuilder();
        for (int i = 0; i < terms.size(); i++) {
            if (i > 0) patternBuilder.append('|');
            patternBuilder.append(Pattern.quote(terms.get(i)));
        }
        Pattern pattern = Pattern.compile(patternBuilder.toString(), Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
        Matcher matcher = pattern.matcher(text);
        Set<String> seenIds = new HashSet<>();
        while (matcher.find()) {
            String hit = matcher.group();
            if (hit == null) continue;
            JSONObject entry = termToEntry.get(hit.toLowerCase(Locale.ROOT));
            if (entry != null) {
                String id = entry.optString("id");
                if (seenIds.add(id)) found.add(entry);
            }
        }
        return found;
    }

    public static void showTermDialog(
        MainActivity activity,
        JSONObject worldbook,
        JSONObject entry,
        String projectId,
        Runnable onProposalSubmitted
    ) {
        if (entry == null) return;
        LinearLayout body = Ui.column(activity);
        body.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 12));
        body.addView(Ui.badge(
            activity,
            categoryLabel(entry.optString("category")),
            Color.rgb(103, 70, 138),
            Color.rgb(239, 235, 246)
        ));
        TextView content = Ui.text(
            activity,
            entry.optString("content").trim().isEmpty() ? "暂无详细说明" : entry.optString("content"),
            14,
            Ui.TEXT
        );
        content.setLineSpacing(Ui.dp(activity, 5), 1f);
        content.setPadding(0, Ui.dp(activity, 10), 0, 0);
        body.addView(content);

        String keywords = keywordText(entry.optJSONArray("keywords"));
        if (!keywords.isEmpty()) {
            TextView kw = Ui.text(activity, "触发关键词：" + keywords, 12, Ui.MUTED);
            kw.setPadding(0, Ui.dp(activity, 8), 0, 0);
            body.addView(kw);
        }

        if (worldbook != null) {
            String entryId = entry.optString("id");
            JSONArray relations = worldbook.optJSONArray("relations");
            List<JSONObject> related = new ArrayList<>();
            if (relations != null) {
                for (int i = 0; i < relations.length(); i++) {
                    JSONObject rel = relations.optJSONObject(i);
                    if (rel == null) continue;
                    if (entryId.equals(rel.optString("sourceEntryId")) ||
                        entryId.equals(rel.optString("targetEntryId"))) {
                        related.add(rel);
                    }
                }
            }
            if (!related.isEmpty()) {
                body.addView(Ui.label(activity, "关联设定关系"));
                for (JSONObject rel : related) {
                    String line = rel.optString("sourceTitle") + " → " +
                        rel.optString("targetTitle") + "（" + rel.optString("label") + "）";
                    String desc = rel.optString("description").trim();
                    TextView relText = Ui.text(
                        activity,
                        desc.isEmpty() ? line : line + "\n" + desc,
                        13,
                        Ui.PRIMARY_DARK
                    );
                    relText.setPadding(0, Ui.dp(activity, 4), 0, Ui.dp(activity, 4));
                    body.addView(relText);
                }
            }
        }

        boolean canPropose = worldbook != null &&
            !worldbook.optBoolean("canEdit") &&
            projectId != null &&
            !projectId.isEmpty();

        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(entry.optString("title", "词条设定"))
            .setView(Ui.scroll(activity, body))
            .setPositiveButton("关闭", null);
        if (worldbook != null && !worldbook.optString("id").isEmpty()) {
            builder.setNeutralButton("完整世界书", (d, w) -> activity.navigate(
                new WorldbookCanonScreen(activity, worldbook.optString("id"), projectId, TAB_ENTRIES)
            ));
        }
        if (canPropose) {
            builder.setNegativeButton("建议补充本词条", (d, w) -> showProposalDialog(
                activity, worldbook, entry, projectId, onProposalSubmitted
            ));
        }
        builder.show();
    }

    public static void showProposalDialog(
        MainActivity activity,
        JSONObject worldbook,
        JSONObject targetEntry,
        String projectId,
        Runnable onSubmitted
    ) {
        if (worldbook == null) return;
        boolean isAppend = targetEntry != null;
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);

        Spinner categorySpinner = null;
        if (isAppend) {
            TextView targetHint = Ui.text(
                activity,
                "补充目标词条：" + categoryLabel(targetEntry.optString("category")) +
                    " · " + targetEntry.optString("title"),
                13,
                Ui.PRIMARY_DARK
            );
            targetHint.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 4));
            form.addView(targetHint);
        } else {
            form.addView(Ui.label(activity, "设定分类"));
            List<String> labels = new ArrayList<>();
            for (String l : CATEGORY_LABELS) labels.add(l);
            categorySpinner = WorldbookScreen.spinner(activity, labels);
            form.addView(categorySpinner, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
        }

        EditText title = WorldbookScreen.addInput(
            form,
            "词条标题",
            isAppend ? "保持或微调词条标题" : "新人物、地点、规则或阵营名称",
            false
        );
        title.setFilters(new InputFilter[]{new InputFilter.LengthFilter(80)});
        if (isAppend) title.setText(targetEntry.optString("title"));

        EditText content = WorldbookScreen.addInput(
            form,
            isAppend ? "建议补充的内容" : "词条详细内容",
            isAppend ? "写下剧情中新增的设定细节，采纳后将追加到词条" : "完整描述这条设定",
            true
        );
        content.setMinLines(4);
        content.setFilters(new InputFilter[]{new InputFilter.LengthFilter(4000)});

        EditText keywords = WorldbookScreen.addInput(
            form,
            "触发关键词（选填）",
            "逗号分隔，正文提及这些词时会自动浮现卡片",
            false
        );
        EditText reason = WorldbookScreen.addInput(
            form,
            "建议说明（选填）",
            "简述为何建议新增或补充（例如出自第几段剧情）",
            true
        );
        reason.setFilters(new InputFilter[]{new InputFilter.LengthFilter(300)});

        Spinner finalCategory = categorySpinner;
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(isAppend ? "建议补充词条" : "建议新增词条")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("提交建议", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            .setOnClickListener(view -> {
                String titleVal = title.getText().toString().trim();
                String contentVal = content.getText().toString().trim();
                if (titleVal.isEmpty()) {
                    Ui.toast(activity, "词条标题不能为空");
                    return;
                }
                if (contentVal.isEmpty()) {
                    Ui.toast(activity, "请填写建议的词条内容");
                    return;
                }
                Button submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(submit, true, "提交建议");
                JSONObject body = ScreenTools.json(
                    "projectId", projectId,
                    "proposalType", isAppend ? "append_entry" : "new_entry",
                    "targetEntryId", isAppend ? targetEntry.optString("id") : "",
                    "category", isAppend
                        ? targetEntry.optString("category")
                        : CATEGORY_VALUES[finalCategory.getSelectedItemPosition()],
                    "title", titleVal,
                    "content", contentVal,
                    "keywords", keywords.getText().toString().trim(),
                    "reason", reason.getText().toString().trim()
                );
                activity.api().post(
                    "/worldbooks/" + worldbook.optString("id") + "/proposals",
                    body,
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, "词条建议已提交，等待世界书创建者审阅");
                            if (onSubmitted != null) onSubmitted.run();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(submit, false, "提交建议");
                            Ui.toast(activity, message);
                        }
                    }
                );
            }));
        dialog.show();
    }
}
