package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.Color;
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

import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public final class KeeperScreen implements AppScreen {
    private final MainActivity activity;
    private FrameLayout host;
    private JSONObject snapshot;
    private JSONArray categories = new JSONArray();
    private JSONArray items = new JSONArray();
    private int section;
    private String query = "";
    private String categoryId = "";

    public KeeperScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "极简扶正器";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/keeper.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        load();
        return host;
    }

    private void load() {
        activity.api().get("/keeper", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                applySnapshot(data);
                render();
            }

            @Override
            public void onError(String message, int status) {
                host.removeAllViews();
                host.addView(Ui.empty(activity, "扶正器读取失败", message));
            }
        });
    }

    private void applySnapshot(JSONObject data) {
        snapshot = data;
        categories = ScreenTools.array(data, "categories");
        items = ScreenTools.array(data, "items");
    }

    private void render() {
        if (snapshot == null || host == null) return;
        host.removeAllViews();
        LinearLayout root = Ui.column(activity);
        root.addView(tabBar());
        LinearLayout page = Ui.page(activity, 14, 30);
        if (section <= 2) renderItems(page);
        else if (section == 3) renderStats(page);
        else renderBackup(page);
        root.addView(Ui.scroll(activity, page), new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        host.addView(root);
    }

    private View tabBar() {
        LinearLayout tabs = Ui.row(activity);
        tabs.setPadding(Ui.dp(activity, 8), Ui.dp(activity, 7), Ui.dp(activity, 8), Ui.dp(activity, 7));
        tabs.setBackgroundColor(Ui.SURFACE);
        String[] labels = {"物品", "家", "历史", "统计", "备份"};
        for (int i = 0; i < labels.length; i++) {
            Button tab = Ui.button(activity, labels[i], i == section);
            int value = i;
            tab.setOnClickListener(view -> {
                section = value;
                query = "";
                categoryId = "";
                render();
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 4);
            tabs.addView(tab, params);
        }
        return tabs;
    }

    private void renderItems(LinearLayout page) {
        LinearLayout header = Ui.row(activity);
        LinearLayout intro = Ui.column(activity);
        String heading = section == 0 ? "物品清单" : section == 1 ? "家中归位" : "优化历史";
        intro.addView(Ui.heading(activity, heading, 22));
        TextView detail = Ui.text(
            activity,
            section == 0
                ? "暂存与待整理的物品"
                : section == 1 ? "已经明确归位的物品" : "已移除或不再保留的物品",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 5), 0, 0);
        intro.addView(detail);
        header.addView(intro, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button add = Ui.button(activity, "添加", true);
        add.setOnClickListener(view -> showItemForm(null));
        header.addView(add);
        page.addView(header);

        LinearLayout tools = Ui.row(activity);
        tools.setPadding(0, Ui.dp(activity, 14), 0, 0);
        EditText search = Ui.input(activity, "搜索物品", false);
        search.setText(query);
        tools.addView(search, new LinearLayout.LayoutParams(0, Ui.dp(activity, 48), 1));
        Button find = Ui.button(activity, "搜索", false);
        LinearLayout.LayoutParams findParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        findParams.leftMargin = Ui.dp(activity, 7);
        tools.addView(find, findParams);
        find.setOnClickListener(view -> {
            query = search.getText().toString().trim();
            render();
        });
        search.setOnEditorActionListener((view, actionId, event) -> {
            query = search.getText().toString().trim();
            render();
            return true;
        });
        page.addView(tools);

        List<String> categoryLabels = new ArrayList<>();
        categoryLabels.add("全部分类");
        int categorySelection = 0;
        for (int i = 0; i < categories.length(); i++) {
            JSONObject category = categories.optJSONObject(i);
            if (category == null) continue;
            categoryLabels.add(category.optString("name"));
            if (category.optString("id").equals(categoryId)) categorySelection = categoryLabels.size() - 1;
        }
        Spinner filter = WorldbookScreen.spinner(activity, categoryLabels);
        filter.setSelection(categorySelection);
        LinearLayout.LayoutParams filterParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        );
        filterParams.topMargin = Ui.dp(activity, 9);
        page.addView(filter, filterParams);
        filter.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                String value = position == 0 ? "" : categoryAt(position - 1).optString("id");
                if (!value.equals(categoryId)) {
                    categoryId = value;
                    render();
                }
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });

        int visible = 0;
        String normalized = query.toLowerCase(Locale.ROOT);
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null || !matchesSection(item)) continue;
            if (!categoryId.isEmpty() && !categoryId.equals(item.optString("categoryId"))) continue;
            String haystack = (item.optString("name") + " " + item.optString("description")).toLowerCase(Locale.ROOT);
            if (!normalized.isEmpty() && !haystack.contains(normalized)) continue;
            page.addView(Ui.space(activity, 9));
            page.addView(itemCard(item));
            visible++;
        }
        if (visible == 0) {
            page.addView(Ui.empty(
                activity,
                section == 2 ? "还没有优化历史" : "这里还没有物品",
                section == 2 ? "优化后的物品会留在历史中，可随时恢复" : "添加一件物品开始梳理"
            ));
        }
    }

    private boolean matchesSection(JSONObject item) {
        boolean optimized = !item.optString("optimizedAt").isEmpty();
        if (section == 2) return optimized;
        if (optimized) return false;
        return section == 1
            ? "home".equals(item.optString("location"))
            : !"home".equals(item.optString("location"));
    }

    private View itemCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        LinearLayout text = Ui.column(activity);
        text.addView(Ui.heading(activity, item.optString("name"), 17));
        String category = item.optString("categoryName");
        TextView meta = Ui.text(
            activity,
            (category.isEmpty() ? "未分类" : category) + " · 存入 " + ScreenTools.shortDate(item.optString("storedAt")),
            12,
            Ui.MUTED
        );
        meta.setPadding(0, Ui.dp(activity, 5), 0, 0);
        text.addView(meta);
        top.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        String status = !item.optString("optimizedAt").isEmpty()
            ? "已优化"
            : ("home".equals(item.optString("location")) ? "家" : "物品");
        int accent = !item.optString("optimizedAt").isEmpty() ? Ui.GOLD : Color.rgb(79, 108, 47);
        int soft = !item.optString("optimizedAt").isEmpty() ? Ui.SOFT_GOLD : Color.rgb(238, 242, 232);
        top.addView(Ui.badge(activity, status, accent, soft));
        panel.addView(top);

        String description = item.optString("description");
        if (!description.isEmpty()) {
            TextView desc = Ui.text(activity, description, 14, Ui.TEXT);
            desc.setPadding(0, Ui.dp(activity, 10), 0, 0);
            panel.addView(desc);
        }
        if (!item.optString("optimizedReason").isEmpty()) {
            TextView reason = Ui.text(activity, "优化原因：" + item.optString("optimizedReason"), 13, Ui.MUTED);
            reason.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(reason);
        }

        LinearLayout actions = Ui.row(activity);
        actions.setPadding(0, Ui.dp(activity, 11), 0, 0);
        if (!item.optString("optimizedAt").isEmpty()) {
            Button restore = Ui.button(activity, "恢复", false);
            restore.setOnClickListener(view -> request(
                "POST",
                "/keeper/items/" + item.optString("id") + "/restore",
                new JSONObject(),
                "物品已恢复"
            ));
            actions.addView(restore);
        } else {
            Button transfer = Ui.button(
                activity,
                "home".equals(item.optString("location")) ? "移回物品" : "归位到家",
                false
            );
            transfer.setOnClickListener(view -> request(
                "POST",
                "/keeper/items/" + item.optString("id") + "/transfer",
                ScreenTools.json(
                    "location",
                    "home".equals(item.optString("location")) ? "items" : "home"
                ),
                "位置已更新"
            ));
            actions.addView(transfer);
            Button optimize = Ui.button(activity, "优化", false);
            LinearLayout.LayoutParams optimizeParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            optimizeParams.leftMargin = Ui.dp(activity, 7);
            actions.addView(optimize, optimizeParams);
            optimize.setOnClickListener(view -> showOptimizeDialog(item));
        }
        Button edit = Ui.button(activity, "编辑", false);
        LinearLayout.LayoutParams editParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
        );
        editParams.leftMargin = Ui.dp(activity, 7);
        actions.addView(edit, editParams);
        edit.setOnClickListener(view -> showItemForm(item));
        panel.addView(actions);
        return panel;
    }

    private void renderStats(LinearLayout page) {
        JSONObject summary = snapshot.optJSONObject("summary");
        JSONArray monthly = ScreenTools.array(snapshot, "monthly");
        page.addView(Ui.heading(activity, "空间统计", 22));
        TextView detail = Ui.text(activity, "只记录文字信息，不保存任何图片。", 13, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 14));
        page.addView(detail);

        LinearLayout grid = Ui.row(activity);
        addStat(grid, summary == null ? 0 : summary.optInt("items"), "物品");
        addStat(grid, summary == null ? 0 : summary.optInt("home"), "家中");
        addStat(grid, summary == null ? 0 : summary.optInt("history"), "已优化");
        addStat(grid, summary == null ? 0 : summary.optInt("categories"), "分类");
        page.addView(grid);

        page.addView(Ui.sectionTitle(activity, "月度变化"));
        if (monthly.length() == 0) {
            page.addView(Ui.empty(activity, "暂无月度数据", "添加或优化物品后会形成趋势"));
        } else {
            LinearLayout panel = Ui.panel(activity);
            for (int i = 0; i < monthly.length(); i++) {
                JSONObject row = monthly.optJSONObject(i);
                if (row == null) continue;
                LinearLayout line = Ui.row(activity);
                line.addView(Ui.heading(activity, row.optString("month"), 15), new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                ));
                line.addView(Ui.text(
                    activity,
                    "新增 " + row.optInt("addedCount") + " · 优化 " + row.optInt("optimizedCount"),
                    13,
                    Ui.MUTED
                ));
                panel.addView(line);
                if (i < monthly.length() - 1) {
                    panel.addView(Ui.space(activity, 10));
                    panel.addView(Ui.divider(activity));
                    panel.addView(Ui.space(activity, 10));
                }
            }
            page.addView(panel);
        }

        page.addView(Ui.sectionTitle(activity, "分类管理"));
        LinearLayout categoriesPanel = Ui.panel(activity);
        Button addCategory = Ui.button(activity, "新建分类", true);
        addCategory.setOnClickListener(view -> showCategoryDialog(null));
        categoriesPanel.addView(addCategory, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        ));
        for (int i = 0; i < categories.length(); i++) {
            JSONObject category = categories.optJSONObject(i);
            if (category == null) continue;
            LinearLayout line = Ui.row(activity);
            line.setPadding(0, Ui.dp(activity, 9), 0, 0);
            line.addView(Ui.text(activity, category.optString("name"), 14, Ui.TEXT), new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            ));
            Button rename = Ui.button(activity, "重命名", false);
            rename.setOnClickListener(view -> showCategoryDialog(category));
            line.addView(rename);
            categoriesPanel.addView(line);
        }
        page.addView(categoriesPanel);
    }

    private void addStat(LinearLayout row, int value, String label) {
        LinearLayout box = Ui.column(activity);
        box.setPadding(Ui.dp(activity, 8), Ui.dp(activity, 13), Ui.dp(activity, 8), Ui.dp(activity, 13));
        box.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 7, activity));
        TextView number = Ui.heading(activity, String.valueOf(value), 22);
        number.setGravity(android.view.Gravity.CENTER);
        box.addView(number);
        TextView labelView = Ui.text(activity, label, 11, Ui.MUTED);
        labelView.setGravity(android.view.Gravity.CENTER);
        labelView.setPadding(0, Ui.dp(activity, 4), 0, 0);
        box.addView(labelView);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        if (row.getChildCount() > 0) params.leftMargin = Ui.dp(activity, 6);
        row.addView(box, params);
    }

    private void renderBackup(LinearLayout page) {
        page.addView(Ui.heading(activity, "文字备份", 22));
        TextView detail = Ui.text(
            activity,
            "备份包含分类、物品、位置与优化历史，不包含图片数据。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 16));
        page.addView(detail);

        LinearLayout exportPanel = Ui.panel(activity);
        exportPanel.addView(Ui.heading(activity, "导出备份", 17));
        TextView exportDetail = Ui.text(activity, "生成 JSON 文件并保存到手机“下载”目录。", 13, Ui.MUTED);
        exportDetail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 12));
        exportPanel.addView(exportDetail);
        Button export = Ui.button(activity, "导出 JSON", true);
        export.setOnClickListener(view -> exportBackup(export));
        exportPanel.addView(export, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        ));
        page.addView(exportPanel);

        page.addView(Ui.space(activity, 12));
        LinearLayout importPanel = Ui.panel(activity);
        importPanel.addView(Ui.heading(activity, "恢复备份", 17));
        TextView importDetail = Ui.text(
            activity,
            "恢复会覆盖当前扶正器中的全部分类和物品。",
            13,
            Ui.MUTED
        );
        importDetail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 12));
        importPanel.addView(importDetail);
        Button restore = Ui.dangerButton(activity, "选择备份文件");
        restore.setOnClickListener(view -> chooseBackup());
        importPanel.addView(restore, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        ));
        page.addView(importPanel);
    }

    private void showItemForm(JSONObject current) {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText name = WorldbookScreen.addInput(form, "物品名称", "名称", false);
        EditText description = WorldbookScreen.addInput(form, "说明", "用途、数量或存放提示", true);
        form.addView(Ui.label(activity, "分类"));
        List<String> categoryNames = new ArrayList<>();
        categoryNames.add("未分类");
        int categorySelection = 0;
        for (int i = 0; i < categories.length(); i++) {
            JSONObject category = categories.optJSONObject(i);
            categoryNames.add(category == null ? "未命名分类" : category.optString("name"));
            if (current != null && category != null
                && category.optString("id").equals(current.optString("categoryId"))) {
                categorySelection = i + 1;
            }
        }
        Spinner category = WorldbookScreen.spinner(activity, categoryNames);
        category.setSelection(categorySelection);
        form.addView(category, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        ));
        form.addView(Ui.label(activity, "位置"));
        List<String> locations = new ArrayList<>();
        locations.add("物品清单");
        locations.add("家中归位");
        Spinner location = WorldbookScreen.spinner(activity, locations);
        if (current != null && "home".equals(current.optString("location"))) location.setSelection(1);
        form.addView(location, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        ));
        EditText storedAt = WorldbookScreen.addInput(
            form, "存入时间", "例如 2026-07-28T20:00:00+08:00", false
        );
        storedAt.setText(current == null ? nowIso() : current.optString("storedAt"));
        if (current != null) {
            name.setText(current.optString("name"));
            description.setText(current.optString("description"));
        }

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(current == null ? "添加物品" : "编辑物品")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setNeutralButton(current == null ? null : "删除", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> {
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            save.setOnClickListener(view -> {
                String itemName = name.getText().toString().trim();
                if (itemName.isEmpty()) {
                    Ui.toast(activity, "物品名称不能为空");
                    return;
                }
                Ui.setBusy(save, true, "保存");
                JSONObject body = ScreenTools.json(
                    "name", itemName,
                    "description", description.getText().toString().trim(),
                    "categoryId", category.getSelectedItemPosition() == 0
                        ? JSONObject.NULL
                        : categoryAt(category.getSelectedItemPosition() - 1).optString("id"),
                    "location", location.getSelectedItemPosition() == 1 ? "home" : "items",
                    "storedAt", storedAt.getText().toString().trim()
                );
                String path = "/keeper/items" + (
                    current == null ? "" : "/" + current.optString("id")
                );
                activity.api().post(path, body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        applySnapshot(data);
                        Ui.toast(activity, "物品已保存");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                });
            });
            if (current != null) {
                Button delete = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
                delete.setTextColor(Ui.RED);
                delete.setOnClickListener(view -> Ui.confirm(
                    activity,
                    "删除物品",
                    "这条记录会永久删除。",
                    "删除",
                    () -> {
                        dialog.dismiss();
                        request(
                            "DELETE",
                            "/keeper/items/" + current.optString("id"),
                            null,
                            "物品已删除"
                        );
                    }
                ));
            }
        });
        dialog.show();
    }

    private void showOptimizeDialog(JSONObject item) {
        EditText reason = Ui.input(activity, "为什么不再保留或需要移除", true);
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        form.addView(reason);
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("优化“" + item.optString("name") + "”")
            .setMessage("物品会移入历史，可随时恢复。")
            .setView(form)
            .setNegativeButton("取消", null)
            .setPositiveButton("确认优化", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String value = reason.getText().toString().trim();
            if (value.isEmpty()) {
                Ui.toast(activity, "请填写优化原因");
                return;
            }
            dialog.dismiss();
            request(
                "POST",
                "/keeper/items/" + item.optString("id") + "/optimize",
                ScreenTools.json("reason", value),
                "已移入优化历史"
            );
        }));
        dialog.show();
    }

    private void showCategoryDialog(JSONObject current) {
        EditText name = Ui.input(activity, "分类名称", false);
        if (current != null) name.setText(current.optString("name"));
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        form.addView(name);
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(current == null ? "新建分类" : "重命名分类")
            .setView(form)
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String value = name.getText().toString().trim();
            if (value.isEmpty()) return;
            activity.api().post(
                "/keeper/categories" + (current == null ? "" : "/" + current.optString("id")),
                ScreenTools.json("name", value),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        applySnapshot(data);
                        Ui.toast(activity, "分类已保存");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }));
        dialog.show();
    }

    private void request(String method, String path, JSONObject body, String success) {
        ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                applySnapshot(data);
                Ui.toast(activity, success);
                render();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        };
        if ("DELETE".equals(method)) activity.api().delete(path, callback);
        else activity.api().post(path, body == null ? new JSONObject() : body, callback);
    }

    private void exportBackup(Button button) {
        Ui.setBusy(button, true, "导出 JSON");
        activity.api().download("/keeper/export", new ApiClient.BinaryCallback() {
            @Override
            public void onSuccess(byte[] data, String contentType, String fileName) {
                Ui.setBusy(button, false, "导出 JSON");
                activity.saveDownload(
                    fileName.isEmpty() ? "minimal-keeper-" + ScreenTools.today() + ".json" : fileName,
                    contentType,
                    data
                );
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(button, false, "导出 JSON");
                Ui.toast(activity, message);
            }
        });
    }

    private void chooseBackup() {
        activity.openDocument("application/json", (uri, fileName, mimeType, bytes) -> {
            try {
                JSONObject payload = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                Ui.confirm(
                    activity,
                    "恢复“" + fileName + "”",
                    "当前扶正器中的全部分类和物品将被备份内容覆盖。",
                    "恢复",
                    () -> importBackup(payload)
                );
            } catch (Exception error) {
                Ui.toast(activity, "备份文件格式无效");
            }
        });
    }

    private void importBackup(JSONObject payload) {
        activity.api().post(
            "/keeper/import",
            ScreenTools.json("data", payload),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    applySnapshot(data);
                    Ui.toast(activity, "备份已恢复");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private JSONObject categoryAt(int index) {
        JSONObject category = categories.optJSONObject(index);
        return category == null ? new JSONObject() : category;
    }

    private String nowIso() {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.CHINA);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return format.format(new Date());
    }
}
