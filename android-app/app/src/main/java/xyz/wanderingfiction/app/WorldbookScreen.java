package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class WorldbookScreen implements AppScreen {
    private final MainActivity activity;
    private FrameLayout host;
    private JSONArray worldbooks = new JSONArray();
    private JSONArray projects = new JSONArray();
    private int pending;

    public WorldbookScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "流浪世界书";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/worldbook.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        load();
        return host;
    }

    private void load() {
        pending = 2;
        activity.api().get("/worldbooks", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                worldbooks = ScreenTools.array(data, "worldbooks");
                done();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
                done();
            }
        });
        activity.api().get("/worldbooks/projects", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                projects = ScreenTools.array(data, "projects");
                done();
            }

            @Override
            public void onError(String message, int status) {
                done();
            }
        });
    }

    private void done() {
        pending--;
        if (pending <= 0) render("");
    }

    private void render(String query) {
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 16, 28);

        LinearLayout header = Ui.row(activity);
        LinearLayout text = Ui.column(activity);
        text.addView(Ui.heading(activity, "世界设定库", 23));
        TextView detail = Ui.text(activity, "让人物、地点、阵营、时间线和规则彼此关联。", 13, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 5), 0, 0);
        text.addView(detail);
        header.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button create = Ui.button(activity, "新建", true);
        create.setOnClickListener(view -> showWorldbookForm(null));
        header.addView(create);
        page.addView(header);

        EditText search = Ui.input(activity, "搜索名称、题材或气质", false);
        search.setText(query);
        LinearLayout.LayoutParams searchParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        );
        searchParams.topMargin = Ui.dp(activity, 16);
        page.addView(search, searchParams);
        search.setOnEditorActionListener((view, actionId, event) -> {
            render(search.getText().toString().trim());
            return true;
        });

        int visible = 0;
        String normalized = query.toLowerCase(Locale.ROOT);
        for (int i = 0; i < worldbooks.length(); i++) {
            JSONObject book = worldbooks.optJSONObject(i);
            if (book == null) continue;
            String haystack = (
                book.optString("title") + " " + book.optString("genre") + " " + book.optString("tone")
            ).toLowerCase(Locale.ROOT);
            if (!normalized.isEmpty() && !haystack.contains(normalized)) continue;
            page.addView(Ui.space(activity, 10));
            page.addView(worldbookCard(book));
            visible++;
        }
        if (visible == 0) {
            page.addView(Ui.empty(
                activity,
                query.isEmpty() ? "还没有世界书" : "没有匹配的世界书",
                query.isEmpty() ? "先建立世界总览，再逐步补充设定" : "换个关键词再试"
            ));
        }
        host.addView(Ui.scroll(activity, page));
    }

    private View worldbookCard(JSONObject book) {
        LinearLayout panel = Ui.panel(activity);
        panel.setOnClickListener(view -> activity.navigate(
            new WorldbookDetailScreen(activity, book.optString("id"), projects)
        ));
        panel.setClickable(true);
        panel.setFocusable(true);

        LinearLayout top = Ui.row(activity);
        TextView name = Ui.heading(activity, book.optString("title"), 18);
        name.setMaxLines(2);
        top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(Ui.badge(
            activity,
            book.optInt("entryCount") + " 条设定",
            Color.rgb(103, 70, 138),
            Color.rgb(239, 235, 246)
        ));
        panel.addView(top);

        String meta = join(" · ", book.optString("genre"), book.optString("tone"));
        if (meta.isEmpty()) meta = "尚未填写题材与气质";
        TextView metaText = Ui.text(activity, meta, 13, Ui.MUTED);
        metaText.setPadding(0, Ui.dp(activity, 7), 0, Ui.dp(activity, 8));
        panel.addView(metaText);
        String linked = book.optString("linkedProjectName");
        panel.addView(Ui.text(
            activity,
            linked.isEmpty()
                ? book.optInt("relationCount") + " 条关系"
                : "关联《" + linked + "》 · " + book.optInt("relationCount") + " 条关系",
            12,
            Ui.MUTED
        ));
        return panel;
    }

    private void showWorldbookForm(JSONObject current) {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText title = addInput(form, "名称", "世界书名称", false);
        EditText genre = addInput(form, "题材", "如：都市奇幻、太空歌剧", false);
        EditText tone = addInput(form, "气质", "如：克制、明亮、荒诞", false);
        EditText premise = addInput(form, "世界前提", "这个世界最基本的状态", true);
        EditText conflict = addInput(form, "核心冲突", "推动人物与世界变化的矛盾", true);
        EditText rules = addInput(form, "世界规则", "不可违背的机制、边界与代价", true);
        form.addView(Ui.label(activity, "关联流浪小说"));
        Spinner linked = projectSpinner(activity, projects, current == null ? "" : current.optString("linkedProjectId"));
        form.addView(linked, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        ));

        if (current != null) {
            title.setText(current.optString("title"));
            genre.setText(current.optString("genre"));
            tone.setText(current.optString("tone"));
            premise.setText(current.optString("premise"));
            conflict.setText(current.optString("coreConflict"));
            rules.setText(current.optString("worldRules"));
        }

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(current == null ? "新建世界书" : "编辑世界总览")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            if (title.getText().toString().trim().isEmpty()) {
                Ui.toast(activity, "世界书名称不能为空");
                return;
            }
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(save, true, "保存");
            JSONObject body = ScreenTools.json(
                "title", title.getText().toString().trim(),
                "genre", genre.getText().toString().trim(),
                "tone", tone.getText().toString().trim(),
                "premise", premise.getText().toString().trim(),
                "coreConflict", conflict.getText().toString().trim(),
                "worldRules", rules.getText().toString().trim(),
                "linkedProjectId", projectIdAt(linked, projects)
            );
            String path = current == null ? "/worldbooks" : "/worldbooks/" + current.optString("id");
            activity.api().post(path, body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    dialog.dismiss();
                    Ui.toast(activity, "世界书已保存");
                    host.removeAllViews();
                    host.addView(Ui.loading(activity));
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(save, false, "保存");
                    Ui.toast(activity, message);
                }
            });
        }));
        dialog.show();
    }

    static EditText addInput(
        LinearLayout form,
        String label,
        String hint,
        boolean multiline
    ) {
        MainActivity activity = (MainActivity) form.getContext();
        form.addView(Ui.label(activity, label));
        EditText input = Ui.input(activity, hint, multiline);
        form.addView(input);
        return input;
    }

    static Spinner projectSpinner(MainActivity activity, JSONArray projects, String selectedId) {
        List<String> labels = new ArrayList<>();
        labels.add("不关联小说");
        int selected = 0;
        for (int i = 0; i < projects.length(); i++) {
            JSONObject project = projects.optJSONObject(i);
            if (project == null) continue;
            labels.add(project.optString("name"));
            if (selectedId.equals(project.optString("id"))) selected = labels.size() - 1;
        }
        Spinner spinner = spinner(activity, labels);
        spinner.setSelection(selected);
        return spinner;
    }

    static String projectIdAt(Spinner spinner, JSONArray projects) {
        int position = spinner.getSelectedItemPosition();
        if (position <= 0) return "";
        JSONObject project = projects.optJSONObject(position - 1);
        return project == null ? "" : project.optString("id");
    }

    static Spinner spinner(MainActivity activity, List<String> values) {
        Spinner spinner = new Spinner(activity);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(
            activity, android.R.layout.simple_spinner_dropdown_item, values
        );
        spinner.setAdapter(adapter);
        spinner.setPadding(Ui.dp(activity, 10), 0, Ui.dp(activity, 10), 0);
        spinner.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 6, activity));
        return spinner;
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

    static final class WorldbookDetailScreen implements AppScreen {
        private static final String[] CATEGORY_VALUES = {"character", "location", "faction", "timeline", "rule"};
        private static final String[] CATEGORY_LABELS = {"人物", "地点", "阵营", "时间线", "规则"};

        private final MainActivity activity;
        private final String id;
        private final JSONArray projects;
        private FrameLayout host;
        private JSONObject worldbook;
        private JSONArray entries = new JSONArray();
        private JSONArray relations = new JSONArray();
        private int section;
        private String categoryFilter = "";

        WorldbookDetailScreen(MainActivity activity, String id, JSONArray projects) {
            this.activity = activity;
            this.id = id;
            this.projects = projects;
        }

        @Override
        public String title() {
            return worldbook == null ? "世界书" : worldbook.optString("title", "世界书");
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_FEATURES;
        }

        @Override
        public String assistantPath() {
            return "/worldbook.html#book-" + id;
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            host.addView(Ui.loading(activity));
            load();
            return host;
        }

        private void load() {
            activity.api().get("/worldbooks/" + id, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    worldbook = data.optJSONObject("worldbook");
                    entries = ScreenTools.array(data, "entries");
                    relations = ScreenTools.array(data, "relations");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    host.removeAllViews();
                    host.addView(Ui.empty(activity, "世界书读取失败", message));
                }
            });
        }

        private void render() {
            if (worldbook == null || host == null) return;
            host.removeAllViews();
            LinearLayout root = Ui.column(activity);
            root.addView(tabBar());

            LinearLayout page = Ui.page(activity, 14, 30);
            if (section == 0) renderOverview(page);
            else if (section == 1) renderEntries(page);
            else if (section == 2) renderRelations(page);
            else renderAi(page);
            root.addView(Ui.scroll(activity, page), new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
            ));
            host.addView(root);
        }

        private View tabBar() {
            LinearLayout tabs = Ui.row(activity);
            tabs.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
            tabs.setBackgroundColor(Ui.SURFACE);
            String[] labels = {"总览", "设定", "关系", "AI 辅助"};
            for (int i = 0; i < labels.length; i++) {
                Button tab = Ui.button(activity, labels[i], i == section);
                int value = i;
                tab.setOnClickListener(view -> {
                    section = value;
                    render();
                });
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
                if (i > 0) params.leftMargin = Ui.dp(activity, 5);
                tabs.addView(tab, params);
            }
            return tabs;
        }

        private void renderOverview(LinearLayout page) {
            LinearLayout panel = Ui.panel(activity);
            LinearLayout titleRow = Ui.row(activity);
            TextView title = Ui.heading(activity, worldbook.optString("title"), 22);
            titleRow.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button edit = Ui.button(activity, "编辑", false);
            edit.setOnClickListener(view -> showOverviewForm());
            titleRow.addView(edit);
            panel.addView(titleRow);

            addOverviewField(panel, "题材与气质", WorldbookScreen.join(
                " · ", worldbook.optString("genre"), worldbook.optString("tone")
            ));
            addOverviewField(panel, "世界前提", worldbook.optString("premise"));
            addOverviewField(panel, "核心冲突", worldbook.optString("coreConflict"));
            addOverviewField(panel, "世界规则", worldbook.optString("worldRules"));
            addOverviewField(panel, "关联小说", worldbook.optString("linkedProjectName"));
            page.addView(panel);

            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 14), 0, 0);
            Button export = Ui.button(activity, "导出世界书 JSON", true);
            export.setOnClickListener(view -> exportWorldbook(export));
            actions.addView(export);
            Button delete = Ui.dangerButton(activity, "删除世界书");
            LinearLayout.LayoutParams deleteParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 44)
            );
            deleteParams.leftMargin = Ui.dp(activity, 8);
            actions.addView(delete, deleteParams);
            delete.setOnClickListener(view -> Ui.confirm(
                activity,
                "删除世界书",
                "总览、设定条目和关系都会永久删除。",
                "删除",
                this::deleteWorldbook
            ));
            page.addView(actions);
        }

        private void addOverviewField(LinearLayout panel, String label, String value) {
            panel.addView(Ui.label(activity, label));
            panel.addView(Ui.text(
                activity,
                value == null || value.isBlank() ? "未填写" : value,
                14,
                value == null || value.isBlank() ? Ui.MUTED : Ui.TEXT
            ));
        }

        private void renderEntries(LinearLayout page) {
            LinearLayout header = Ui.row(activity);
            TextView count = Ui.heading(activity, entries.length() + " 条设定", 19);
            header.addView(count, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button add = Ui.button(activity, "新建设定", true);
            add.setOnClickListener(view -> showEntryForm(null, null));
            header.addView(add);
            page.addView(header);

            List<String> filters = new ArrayList<>();
            filters.add("全部");
            for (String label : CATEGORY_LABELS) filters.add(label);
            Spinner filter = WorldbookScreen.spinner(activity, filters);
            int selected = 0;
            for (int i = 0; i < CATEGORY_VALUES.length; i++) {
                if (CATEGORY_VALUES[i].equals(categoryFilter)) selected = i + 1;
            }
            filter.setSelection(selected);
            LinearLayout.LayoutParams filterParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            );
            filterParams.topMargin = Ui.dp(activity, 12);
            page.addView(filter, filterParams);
            filter.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(AdapterView<?> parent, View view, int position, long itemId) {
                    String value = position == 0 ? "" : CATEGORY_VALUES[position - 1];
                    if (!value.equals(categoryFilter)) {
                        categoryFilter = value;
                        render();
                    }
                }

                @Override
                public void onNothingSelected(AdapterView<?> parent) {
                }
            });

            int visible = 0;
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry == null) continue;
                if (!categoryFilter.isEmpty() && !categoryFilter.equals(entry.optString("category"))) continue;
                page.addView(Ui.space(activity, 10));
                page.addView(entryCard(entry));
                visible++;
            }
            if (visible == 0) page.addView(Ui.empty(activity, "暂无设定", "选择新建设定开始整理世界"));
        }

        private View entryCard(JSONObject entry) {
            LinearLayout panel = Ui.panel(activity);
            LinearLayout top = Ui.row(activity);
            LinearLayout text = Ui.column(activity);
            text.addView(Ui.badge(
                activity,
                categoryLabel(entry.optString("category")),
                Color.rgb(103, 70, 138),
                Color.rgb(239, 235, 246)
            ));
            TextView title = Ui.heading(activity, entry.optString("title"), 17);
            title.setPadding(0, Ui.dp(activity, 8), 0, 0);
            text.addView(title);
            top.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button edit = Ui.button(activity, "编辑", false);
            edit.setOnClickListener(view -> showEntryForm(entry, null));
            top.addView(edit);
            panel.addView(top);
            TextView content = Ui.text(activity, entry.optString("content", "未填写内容"), 14, Ui.TEXT);
            content.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 8));
            content.setLineSpacing(Ui.dp(activity, 4), 1f);
            panel.addView(content);
            String keywords = keywordText(entry.optJSONArray("keywords"));
            if (!keywords.isEmpty()) panel.addView(Ui.text(activity, "关键词：" + keywords, 12, Ui.MUTED));
            return panel;
        }

        private void renderRelations(LinearLayout page) {
            LinearLayout header = Ui.row(activity);
            header.addView(Ui.heading(activity, relations.length() + " 条关系", 19), new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            ));
            Button add = Ui.button(activity, "新建关系", true);
            add.setEnabled(entries.length() >= 2);
            add.setAlpha(entries.length() >= 2 ? 1f : 0.5f);
            add.setOnClickListener(view -> showRelationForm(null));
            header.addView(add);
            page.addView(header);
            if (entries.length() < 2) {
                page.addView(Ui.empty(activity, "至少需要两条设定", "先在“设定”工作区补充人物、地点或阵营"));
                return;
            }
            if (relations.length() == 0) {
                page.addView(Ui.empty(activity, "还没有关系", "连接两条设定，让世界结构更清晰"));
                return;
            }
            for (int i = 0; i < relations.length(); i++) {
                JSONObject relation = relations.optJSONObject(i);
                if (relation == null) continue;
                page.addView(Ui.space(activity, 10));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.heading(
                    activity,
                    relation.optString("sourceTitle") + " → " + relation.optString("targetTitle"),
                    16
                ));
                TextView label = Ui.text(activity, relation.optString("label"), 14, Ui.PRIMARY_DARK);
                label.setPadding(0, Ui.dp(activity, 7), 0, Ui.dp(activity, 5));
                panel.addView(label);
                String description = relation.optString("description");
                if (!description.isEmpty()) panel.addView(Ui.text(activity, description, 13, Ui.MUTED));
                LinearLayout actions = Ui.row(activity);
                actions.setPadding(0, Ui.dp(activity, 10), 0, 0);
                Button edit = Ui.button(activity, "编辑", false);
                edit.setOnClickListener(view -> showRelationForm(relation));
                actions.addView(edit);
                Button delete = Ui.dangerButton(activity, "删除");
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
                );
                params.leftMargin = Ui.dp(activity, 7);
                actions.addView(delete, params);
                delete.setOnClickListener(view -> Ui.confirm(
                    activity, "删除关系", "设定条目本身不会被删除。", "删除",
                    () -> request(
                        "DELETE",
                        "/worldbooks/" + id + "/relations/" + relation.optString("id"),
                        null,
                        "关系已删除"
                    )
                ));
                panel.addView(actions);
                page.addView(panel);
            }
        }

        private void renderAi(LinearLayout page) {
            page.addView(Ui.heading(activity, "AI 世界书助手", 21));
            TextView detail = Ui.text(
                activity,
                "可以按要求生成一条设定，也可以检查现有世界书的一致性。",
                13,
                Ui.MUTED
            );
            detail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
            page.addView(detail);

            LinearLayout panel = Ui.panel(activity);
            LinearLayout modes = Ui.row(activity);
            Button entryMode = Ui.button(activity, "生成设定", true);
            Button reviewMode = Ui.button(activity, "一致性检查", false);
            modes.addView(entryMode, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
            LinearLayout.LayoutParams reviewParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
            reviewParams.leftMargin = Ui.dp(activity, 7);
            modes.addView(reviewMode, reviewParams);
            panel.addView(modes);

            panel.addView(Ui.label(activity, "设定分类"));
            List<String> labels = new ArrayList<>();
            for (String label : CATEGORY_LABELS) labels.add(label);
            Spinner category = WorldbookScreen.spinner(activity, labels);
            panel.addView(category, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
            EditText requirement = WorldbookScreen.addInput(
                panel, "生成要求", "例如：补充一位与主角目标冲突的城防官", true
            );
            Button run = Ui.button(activity, "开始生成", true);
            LinearLayout.LayoutParams runParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
            );
            runParams.topMargin = Ui.dp(activity, 12);
            panel.addView(run, runParams);
            LinearLayout output = Ui.column(activity);
            panel.addView(output);
            page.addView(panel);

            final boolean[] review = {false};
            entryMode.setOnClickListener(view -> {
                review[0] = false;
                setMode(entryMode, reviewMode, false);
                category.setVisibility(View.VISIBLE);
                requirement.setVisibility(View.VISIBLE);
                run.setText("开始生成");
                output.removeAllViews();
            });
            reviewMode.setOnClickListener(view -> {
                review[0] = true;
                setMode(entryMode, reviewMode, true);
                category.setVisibility(View.GONE);
                requirement.setVisibility(View.GONE);
                run.setText("检查世界书");
                output.removeAllViews();
            });
            run.setOnClickListener(view -> {
                String prompt = requirement.getText().toString().trim();
                if (!review[0] && prompt.isEmpty()) {
                    Ui.toast(activity, "请填写生成要求");
                    return;
                }
                Ui.setBusy(run, true, review[0] ? "检查世界书" : "开始生成");
                JSONObject body = ScreenTools.json(
                    "mode", review[0] ? "review" : "entry",
                    "category", CATEGORY_VALUES[category.getSelectedItemPosition()],
                    "requirement", prompt
                );
                activity.api().post("/worldbooks/" + id + "/ai-assist", body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.setBusy(run, false, review[0] ? "检查世界书" : "开始生成");
                        output.removeAllViews();
                        output.addView(Ui.space(activity, 14));
                        if ("review".equals(data.optString("mode"))) {
                            TextView reviewText = Ui.text(activity, data.optString("review"), 14, Ui.TEXT);
                            reviewText.setLineSpacing(Ui.dp(activity, 5), 1f);
                            output.addView(reviewText);
                        } else {
                            JSONObject draft = data.optJSONObject("entry");
                            if (draft == null) return;
                            output.addView(Ui.heading(activity, draft.optString("title"), 17));
                            TextView content = Ui.text(activity, draft.optString("content"), 14, Ui.TEXT);
                            content.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 10));
                            output.addView(content);
                            Button save = Ui.button(activity, "保存为设定", false);
                            save.setOnClickListener(view -> showEntryForm(null, draft));
                            output.addView(save);
                        }
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(run, false, review[0] ? "检查世界书" : "开始生成");
                        Ui.toast(activity, message);
                    }
                });
            });
        }

        private void setMode(Button entry, Button review, boolean reviewSelected) {
            entry.setTextColor(reviewSelected ? Ui.TEXT : Color.WHITE);
            entry.setBackground(Ui.background(
                reviewSelected ? Ui.SURFACE : Ui.PRIMARY,
                reviewSelected ? Ui.BORDER : Ui.PRIMARY,
                6,
                activity
            ));
            review.setTextColor(reviewSelected ? Color.WHITE : Ui.TEXT);
            review.setBackground(Ui.background(
                reviewSelected ? Ui.PRIMARY : Ui.SURFACE,
                reviewSelected ? Ui.PRIMARY : Ui.BORDER,
                6,
                activity
            ));
        }

        private void showOverviewForm() {
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            EditText title = WorldbookScreen.addInput(form, "名称", "世界书名称", false);
            EditText genre = WorldbookScreen.addInput(form, "题材", "题材", false);
            EditText tone = WorldbookScreen.addInput(form, "气质", "气质", false);
            EditText premise = WorldbookScreen.addInput(form, "世界前提", "世界前提", true);
            EditText conflict = WorldbookScreen.addInput(form, "核心冲突", "核心冲突", true);
            EditText rules = WorldbookScreen.addInput(form, "世界规则", "世界规则", true);
            form.addView(Ui.label(activity, "关联流浪小说"));
            Spinner linked = WorldbookScreen.projectSpinner(activity, projects, worldbook.optString("linkedProjectId"));
            form.addView(linked, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
            title.setText(worldbook.optString("title"));
            genre.setText(worldbook.optString("genre"));
            tone.setText(worldbook.optString("tone"));
            premise.setText(worldbook.optString("premise"));
            conflict.setText(worldbook.optString("coreConflict"));
            rules.setText(worldbook.optString("worldRules"));

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("编辑世界总览")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                if (title.getText().toString().trim().isEmpty()) {
                    Ui.toast(activity, "名称不能为空");
                    return;
                }
                Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(save, true, "保存");
                JSONObject body = ScreenTools.json(
                    "title", title.getText().toString().trim(),
                    "genre", genre.getText().toString().trim(),
                    "tone", tone.getText().toString().trim(),
                    "premise", premise.getText().toString().trim(),
                    "coreConflict", conflict.getText().toString().trim(),
                    "worldRules", rules.getText().toString().trim(),
                    "linkedProjectId", WorldbookScreen.projectIdAt(linked, projects)
                );
                activity.api().post("/worldbooks/" + id, body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "总览已更新");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                });
            }));
            dialog.show();
        }

        private void showEntryForm(JSONObject current, JSONObject draft) {
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            form.addView(Ui.label(activity, "分类"));
            List<String> labels = new ArrayList<>();
            for (String label : CATEGORY_LABELS) labels.add(label);
            Spinner category = WorldbookScreen.spinner(activity, labels);
            form.addView(category, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
            EditText title = WorldbookScreen.addInput(form, "标题", "设定标题", false);
            EditText content = WorldbookScreen.addInput(form, "内容", "完整描述这条设定", true);
            EditText keywords = WorldbookScreen.addInput(form, "关键词", "用逗号分隔触发关键词", false);

            JSONObject source = current == null ? draft : current;
            if (source != null) {
                int categoryIndex = categoryIndex(source.optString("category"));
                category.setSelection(Math.max(0, categoryIndex));
                title.setText(source.optString("title"));
                content.setText(source.optString("content"));
                keywords.setText(keywordText(source.optJSONArray("keywords")));
            }

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(current == null ? "新建设定" : "编辑设定")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                String titleValue = title.getText().toString().trim();
                if (titleValue.isEmpty()) {
                    Ui.toast(activity, "设定标题不能为空");
                    return;
                }
                Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(save, true, "保存");
                JSONObject body = ScreenTools.json(
                    "category", CATEGORY_VALUES[category.getSelectedItemPosition()],
                    "title", titleValue,
                    "content", content.getText().toString().trim(),
                    "keywords", keywords.getText().toString().trim()
                );
                String path = "/worldbooks/" + id + "/entries" + (
                    current == null ? "" : "/" + current.optString("id")
                );
                activity.api().post(path, body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        section = 1;
                        Ui.toast(activity, "设定已保存");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                });
            }));
            if (current != null) {
                dialog.setOnShowListener(ignored -> {
                    Button positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    positive.setOnClickListener(view -> saveEntryDialog(
                        dialog, positive, current, category, title, content, keywords
                    ));
                    Button negative = dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
                    negative.setText("删除");
                    negative.setTextColor(Ui.RED);
                    negative.setOnClickListener(view -> Ui.confirm(
                        activity, "删除设定", "与这条设定相关的关系也会被删除。", "删除",
                        () -> {
                            dialog.dismiss();
                            request(
                                "DELETE",
                                "/worldbooks/" + id + "/entries/" + current.optString("id"),
                                null,
                                "设定已删除"
                            );
                        }
                    ));
                });
            }
            dialog.show();
        }

        private void saveEntryDialog(
            AlertDialog dialog,
            Button save,
            JSONObject current,
            Spinner category,
            EditText title,
            EditText content,
            EditText keywords
        ) {
            String titleValue = title.getText().toString().trim();
            if (titleValue.isEmpty()) {
                Ui.toast(activity, "设定标题不能为空");
                return;
            }
            Ui.setBusy(save, true, "保存");
            JSONObject body = ScreenTools.json(
                "category", CATEGORY_VALUES[category.getSelectedItemPosition()],
                "title", titleValue,
                "content", content.getText().toString().trim(),
                "keywords", keywords.getText().toString().trim(),
                "sortOrder", current.optInt("sortOrder")
            );
            activity.api().post(
                "/worldbooks/" + id + "/entries/" + current.optString("id"),
                body,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "设定已更新");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void showRelationForm(JSONObject current) {
            if (entries.length() < 2) return;
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            List<String> names = new ArrayList<>();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                names.add(entry == null ? "未命名设定" : entry.optString("title"));
            }
            form.addView(Ui.label(activity, "起点"));
            Spinner source = WorldbookScreen.spinner(activity, names);
            form.addView(source, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
            form.addView(Ui.label(activity, "终点"));
            Spinner target = WorldbookScreen.spinner(activity, names);
            target.setSelection(Math.min(1, entries.length() - 1));
            form.addView(target, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
            ));
            EditText label = WorldbookScreen.addInput(form, "关系名称", "例如：守护、敌对、隶属", false);
            EditText description = WorldbookScreen.addInput(form, "关系说明", "补充方向、条件或变化", true);
            if (current != null) {
                source.setSelection(entryPosition(current.optString("sourceEntryId")));
                target.setSelection(entryPosition(current.optString("targetEntryId")));
                label.setText(current.optString("label"));
                description.setText(current.optString("description"));
            }
            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(current == null ? "新建关系" : "编辑关系")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                if (source.getSelectedItemPosition() == target.getSelectedItemPosition()) {
                    Ui.toast(activity, "请选择两条不同的设定");
                    return;
                }
                if (label.getText().toString().trim().isEmpty()) {
                    Ui.toast(activity, "关系名称不能为空");
                    return;
                }
                Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(save, true, "保存");
                JSONObject body = ScreenTools.json(
                    "sourceEntryId", entryIdAt(source.getSelectedItemPosition()),
                    "targetEntryId", entryIdAt(target.getSelectedItemPosition()),
                    "label", label.getText().toString().trim(),
                    "description", description.getText().toString().trim()
                );
                String path = "/worldbooks/" + id + "/relations" + (
                    current == null ? "" : "/" + current.optString("id")
                );
                activity.api().post(path, body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "关系已保存");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                });
            }));
            dialog.show();
        }

        private void request(String method, String path, JSONObject body, String success) {
            ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, success);
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            };
            if ("DELETE".equals(method)) activity.api().delete(path, callback);
            else activity.api().post(path, body == null ? new JSONObject() : body, callback);
        }

        private void exportWorldbook(Button button) {
            Ui.setBusy(button, true, "导出世界书 JSON");
            activity.api().download("/worldbooks/" + id + "/export", new ApiClient.BinaryCallback() {
                @Override
                public void onSuccess(byte[] data, String contentType, String fileName) {
                    Ui.setBusy(button, false, "导出世界书 JSON");
                    String name = fileName.isEmpty()
                        ? ScreenTools.safeFileName(worldbook.optString("title"), "世界书") + "-世界书.json"
                        : fileName;
                    activity.saveDownload(name, contentType, data);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, "导出世界书 JSON");
                    Ui.toast(activity, message);
                }
            });
        }

        private void deleteWorldbook() {
            activity.api().delete("/worldbooks/" + id, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "世界书已删除");
                    activity.showRoot(new WorldbookScreen(activity));
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            });
        }

        private String categoryLabel(String value) {
            int index = categoryIndex(value);
            return index < 0 ? "其他" : CATEGORY_LABELS[index];
        }

        private int categoryIndex(String value) {
            for (int i = 0; i < CATEGORY_VALUES.length; i++) {
                if (CATEGORY_VALUES[i].equals(value)) return i;
            }
            return -1;
        }

        private String keywordText(JSONArray keywords) {
            if (keywords == null) return "";
            StringBuilder result = new StringBuilder();
            for (int i = 0; i < keywords.length(); i++) {
                String value = keywords.optString(i);
                if (value.isEmpty()) continue;
                if (result.length() > 0) result.append("，");
                result.append(value);
            }
            return result.toString();
        }

        private int entryPosition(String entryId) {
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry != null && entryId.equals(entry.optString("id"))) return i;
            }
            return 0;
        }

        private String entryIdAt(int position) {
            JSONObject entry = entries.optJSONObject(position);
            return entry == null ? "" : entry.optString("id");
        }
    }
}
