package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

public final class NovelAdminScreen implements AppScreen {
    private final MainActivity activity;
    private FrameLayout host;
    private JSONArray users = new JSONArray();
    private JSONArray projects = new JSONArray();
    private JSONArray logs = new JSONArray();
    private int pending = 3;

    public NovelAdminScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "小说管理";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/wf.html#admin";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        loadAll();
        return host;
    }

    private void loadAll() {
        pending = 3;
        load("/admin/users", "users");
        load("/admin/projects", "projects");
        load("/admin/audit-logs", "logs");
    }

    private void load(String path, String key) {
        activity.api().get(path, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONArray value = ScreenTools.array(data, key);
                if ("users".equals(key)) users = value;
                else if ("projects".equals(key)) projects = value;
                else logs = value;
                done();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
                done();
            }
        });
    }

    private void done() {
        pending--;
        if (pending <= 0) render();
    }

    private void render() {
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 14, 30);

        page.addView(Ui.sectionTitle(activity, "用户"));
        for (int i = 0; i < users.length(); i++) {
            JSONObject user = users.optJSONObject(i);
            if (user == null) continue;
            LinearLayout panel = Ui.panel(activity);
            TextView name = Ui.heading(activity, user.optString("username"), 16);
            panel.addView(name);
            panel.addView(Ui.text(
                activity,
                user.optString("role") + " · " + user.optInt("project_count") + " 个项目 · " + ScreenTools.shortDate(user.optString("created_at")),
                12,
                Ui.MUTED
            ));
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 10), 0, 0);
            Button message = Ui.button(activity, "发消息", false);
            message.setOnClickListener(view -> messageUser(user));
            actions.addView(message);
            if (!"admin".equals(user.optString("role"))) {
                Button delete = Ui.dangerButton(activity, "删除用户");
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 42)
                );
                params.leftMargin = Ui.dp(activity, 8);
                actions.addView(delete, params);
                delete.setOnClickListener(view -> Ui.confirm(
                    activity,
                    "删除用户",
                    "该账号及其关联数据会永久删除。",
                    "删除",
                    () -> request("DELETE", "/admin/users/" + user.optString("id"), null)
                ));
            }
            panel.addView(actions);
            page.addView(panel);
            page.addView(Ui.space(activity, 8));
        }

        page.addView(Ui.sectionTitle(activity, "项目"));
        for (int i = 0; i < projects.length(); i++) {
            JSONObject project = projects.optJSONObject(i);
            if (project == null) continue;
            LinearLayout panel = Ui.panel(activity);
            panel.addView(Ui.heading(activity, project.optString("name"), 16));
            panel.addView(Ui.text(
                activity,
                project.optString("creator_name", "已删除用户") + " · "
                    + ("completed".equals(project.optString("status")) ? "已完成" : "进行中")
                    + (ScreenTools.string(project, "writer_name").isEmpty() ? "" : " · " + ScreenTools.string(project, "writer_name") + " 持有续写权"),
                12,
                Ui.MUTED
            ));
            JSONObject activeBoost = project.optJSONObject("activeBoost");
            String boostCooldownUntil = ScreenTools.string(project, "boostCooldownUntil");
            if (activeBoost != null) {
                String boosterName = activeBoost.optString("boosterName", "").trim();
                if (boosterName.isEmpty()) boosterName = "书友";
                String expiresAt = ScreenTools.shortDate(activeBoost.optString("expiresAt"));
                LinearLayout boostRow = Ui.row(activity);
                boostRow.setPadding(0, Ui.dp(activity, 8), 0, 0);
                boostRow.addView(Ui.badge(activity, "限时置顶中", Ui.PRIMARY_INK, Ui.PRIMARY_SOFT));
                TextView boostText = Ui.text(
                    activity,
                    "由 " + boosterName + " 助力" + (expiresAt.isEmpty() ? "" : " · 至 " + expiresAt),
                    12,
                    Ui.TEXT
                );
                LinearLayout.LayoutParams boostTextParams = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                );
                boostTextParams.leftMargin = Ui.dp(activity, 8);
                boostRow.addView(boostText, boostTextParams);
                panel.addView(boostRow);

                LinearLayout revokeRow = Ui.row(activity);
                revokeRow.setPadding(0, Ui.dp(activity, 8), 0, 0);
                Button revoke = Ui.dangerButton(activity, "撤回限时置顶");
                final String boostProjectId = project.optString("id");
                final String boostProjectName = project.optString("name", "");
                final String boosterLabel = boosterName;
                revoke.setOnClickListener(view -> Ui.confirm(
                    activity,
                    "撤回限时置顶",
                    "将立即撤回《" + boostProjectName + "》当前生效的限时置顶（由 "
                        + boosterLabel + " 助力）。",
                    "撤回",
                    () -> revokeBoost(boostProjectId)
                ));
                revokeRow.addView(revoke);
                panel.addView(revokeRow);
            } else if (!boostCooldownUntil.isEmpty()) {
                TextView cooldown = Ui.text(
                    activity,
                    "上次限时置顶刚结束，冷却至 " + ScreenTools.shortDate(boostCooldownUntil) + "，暂不可再次置顶",
                    12,
                    Ui.MUTED
                );
                cooldown.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(cooldown);
            }

            LinearLayout first = Ui.row(activity);
            first.setPadding(0, Ui.dp(activity, 10), 0, 0);
            boolean complete = "completed".equals(project.optString("status"));
            Button state = Ui.button(activity, complete ? "重新开放" : "标记完成", false);
            state.setOnClickListener(view -> request(
                "POST",
                "/admin/projects/" + project.optString("id") + (complete ? "/reopen" : "/complete"),
                new JSONObject()
            ));
            first.addView(state);
            Button pin = Ui.button(activity, project.optInt("is_pinned") == 1 ? "取消置顶" : "置顶", false);
            LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 42)
            );
            actionParams.leftMargin = Ui.dp(activity, 7);
            first.addView(pin, actionParams);
            pin.setOnClickListener(view -> request(
                "POST",
                "/admin/projects/" + project.optString("id") + (
                    project.optInt("is_pinned") == 1 ? "/unpin" : "/pin"
                ),
                new JSONObject()
            ));
            panel.addView(first);

            LinearLayout second = Ui.row(activity);
            second.setPadding(0, Ui.dp(activity, 8), 0, 0);
            if (!ScreenTools.string(project, "current_writer_id").isEmpty()) {
                Button release = Ui.button(activity, "释放续写权", false);
                release.setOnClickListener(view -> request(
                    "POST",
                    "/admin/projects/" + project.optString("id") + "/release-writer",
                    new JSONObject()
                ));
                second.addView(release);
            }
            Button delete = Ui.dangerButton(activity, "删除");
            LinearLayout.LayoutParams deleteParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 42)
            );
            deleteParams.leftMargin = second.getChildCount() > 0 ? Ui.dp(activity, 7) : 0;
            second.addView(delete, deleteParams);
            delete.setOnClickListener(view -> Ui.confirm(
                activity, "删除项目", "项目和全部段落都会永久删除。", "删除",
                () -> request("DELETE", "/admin/projects/" + project.optString("id"), null)
            ));
            panel.addView(second);
            page.addView(panel);
            page.addView(Ui.space(activity, 8));
        }

        page.addView(Ui.sectionTitle(activity, "最近管理记录"));
        LinearLayout audit = Ui.panel(activity);
        int count = Math.min(50, logs.length());
        if (count == 0) {
            audit.addView(Ui.text(activity, "暂无记录", 14, Ui.MUTED));
        }
        for (int i = 0; i < count; i++) {
            JSONObject log = logs.optJSONObject(i);
            if (log == null) continue;
            audit.addView(Ui.heading(activity, log.optString("action"), 13));
            audit.addView(Ui.text(
                activity,
                log.optString("target_type") + " · " + ScreenTools.shortDate(log.optString("created_at")),
                11,
                Ui.MUTED
            ));
            if (i < count - 1) {
                audit.addView(Ui.space(activity, 10));
                audit.addView(Ui.divider(activity));
                audit.addView(Ui.space(activity, 10));
            }
        }
        page.addView(audit);
        host.addView(Ui.scroll(activity, page));
    }

    private void messageUser(JSONObject user) {
        EditText input = Ui.input(activity, "输入管理员消息", true);
        LinearLayout holder = Ui.column(activity);
        holder.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        holder.addView(input);
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("发送给 " + user.optString("username"))
            .setView(holder)
            .setNegativeButton("取消", null)
            .setPositiveButton("发送", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String content = input.getText().toString().trim();
            if (content.isEmpty()) return;
            activity.api().post(
                "/admin/messages",
                ScreenTools.json("toUserId", user.optString("id"), "content", content),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "消息已发送");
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

    private void revokeBoost(String projectId) {
        activity.api().adminRevokeProjectBoost(projectId, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, "已撤回限时置顶");
                host.removeAllViews();
                host.addView(Ui.loading(activity));
                loadAll();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void request(String method, String path, JSONObject body) {
        ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, "操作已完成");
                host.removeAllViews();
                host.addView(Ui.loading(activity));
                loadAll();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        };
        if ("DELETE".equals(method)) activity.api().delete(path, callback);
        else activity.api().post(path, body == null ? new JSONObject() : body, callback);
    }
}
