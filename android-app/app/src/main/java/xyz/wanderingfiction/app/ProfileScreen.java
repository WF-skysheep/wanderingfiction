package xyz.wanderingfiction.app;

import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

public final class ProfileScreen implements AppScreen {
    private final MainActivity activity;

    public ProfileScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "我的";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_PROFILE;
    }

    @Override
    public String assistantPath() {
        return "/profile";
    }

    @Override
    public View createView() {
        LinearLayout page = Ui.page(activity, 18, 28);
        if (!activity.isLoggedIn()) {
            LinearLayout panel = Ui.panel(activity);
            panel.addView(Ui.heading(activity, "登录后同步全部数据", 21));
            TextView detail = Ui.text(activity, "流浪小说与人生进度条使用同一账号。", 14, Ui.MUTED);
            detail.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 18));
            panel.addView(detail);
            Button login = Ui.button(activity, "登录或注册", true);
            login.setOnClickListener(view -> activity.showAuthDialog(null));
            panel.addView(login, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
            ));
            page.addView(panel);
            addUpdateSection(page);
            addVersion(page);
            return Ui.scroll(activity, page);
        }

        LinearLayout account = Ui.panel(activity);
        LinearLayout row = Ui.row(activity);
        TextView avatar = Ui.heading(activity, firstCharacter(), 22);
        avatar.setGravity(Gravity.CENTER);
        avatar.setTextColor(Ui.ON_PRIMARY);
        avatar.setBackground(Ui.background(Ui.PRIMARY, Ui.GOLD_LINE, 4, activity));
        row.addView(avatar, new LinearLayout.LayoutParams(Ui.dp(activity, 54), Ui.dp(activity, 54)));
        LinearLayout names = Ui.column(activity);
        names.setPadding(Ui.dp(activity, 13), 0, 0, 0);
        names.addView(Ui.heading(activity, activity.user().optString("username"), 20));
        String role = activity.isAdmin() ? "管理员账号" : "流浪地账号";
        TextView roleText = Ui.text(activity, role, 13, Ui.MUTED);
        roleText.setPadding(0, Ui.dp(activity, 5), 0, 0);
        names.addView(roleText);
        row.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        account.addView(row, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        boolean emailBound = activity.user().optBoolean("emailBound", false);
        String emailMasked = activity.user().optString("emailMasked", "");
        if (emailBound) {
            TextView emailText = Ui.text(
                activity,
                emailMasked.isEmpty() ? "已绑定邮箱" : "已绑定邮箱：" + emailMasked,
                12,
                Ui.GOLD
            );
            emailText.setPadding(0, Ui.dp(activity, 8), 0, 0);
            account.addView(emailText);
        } else {
            View divider = Ui.divider(activity);
            LinearLayout.LayoutParams dividerParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 1)
            );
            dividerParams.topMargin = Ui.dp(activity, 12);
            dividerParams.bottomMargin = Ui.dp(activity, 10);
            account.addView(divider, dividerParams);
            TextView hint = Ui.text(
                activity,
                "账号尚未绑定邮箱：绑定主流邮箱后可用邮箱登录并找回用户名或密码，绑定后不可更换或解绑。",
                12,
                Ui.GOLD
            );
            hint.setLineSpacing(Ui.dp(activity, 2), 1f);
            account.addView(hint);
            Button bind = Ui.softButton(activity, "绑定邮箱");
            LinearLayout.LayoutParams bindParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
            );
            bindParams.topMargin = Ui.dp(activity, 10);
            account.addView(bind, bindParams);
            bind.setOnClickListener(view -> EmailAuthDialogs.showBindEmail(activity, null));
        }
        page.addView(account);

        page.addView(Ui.sectionTitle(activity, "创作通知"));
        LinearLayout messages = Ui.panel(activity);
        LinearLayout messageRow = Ui.row(activity);
        TextView messageText = Ui.heading(
            activity,
            activity.unreadCount() > 0 ? activity.unreadCount() + " 条未读通知" : "通知中心",
            16
        );
        messageRow.addView(messageText, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button openMessages = Ui.button(activity, "查看", false);
        openMessages.setOnClickListener(view -> loadMessages(messages));
        messageRow.addView(openMessages);
        messages.addView(messageRow);
        page.addView(messages);

        page.addView(Ui.sectionTitle(activity, "快捷入口"));
        LinearLayout shortcuts = Ui.panel(activity);
        addShortcut(shortcuts, "写作勋章与称号", "查看有效字数里程碑、连更记录并佩戴称号", () -> activity.navigate(new WritingAwardsScreen(activity)));
        shortcuts.addView(Ui.divider(activity));
        addShortcut(shortcuts, "全局 AI 助手", "询问网站功能和操作", () -> AssistantDialog.show(activity));
        page.addView(shortcuts);

        LinearLayout archiveSlot = Ui.column(activity);
        page.addView(archiveSlot);
        loadArchivedWorldbookEntry(archiveSlot);

        addUpdateSection(page);

        Button logout = Ui.dangerButton(activity, "退出登录");
        LinearLayout.LayoutParams logoutParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        );
        logoutParams.topMargin = Ui.dp(activity, 24);
        page.addView(logout, logoutParams);
        logout.setOnClickListener(view -> Ui.confirm(
            activity, "退出登录", "本机登录状态会被清除，云端数据不会删除。", "退出", activity::logout
        ));
        addVersion(page);
        return Ui.scroll(activity, page);
    }

    /** 仅当本人名下有存量历史世界书时，展示只读归档入口（与网页端个人主页规则一致）。 */
    private void loadArchivedWorldbookEntry(LinearLayout slot) {
        activity.api().get("/community/profile", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject profile = data.optJSONObject("profile");
                if (profile == null) return;
                int count = profile.optInt("archivedWorldbookCount", 0);
                if (count <= 0) return;
                slot.removeAllViews();
                slot.addView(Ui.sectionTitle(activity, "历史归档"));
                LinearLayout panel = Ui.panel(activity);
                addShortcut(
                    panel,
                    "历史世界书归档（" + count + " 本）",
                    "仅本人可见的只读归档，可浏览、复制全文与导出 TXT / JSON",
                    () -> activity.navigate(new WorldbookScreen(activity))
                );
                slot.addView(panel);
            }

            @Override
            public void onError(String message, int status) {
            }
        });
    }

    private void addUpdateSection(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "应用更新"));
        LinearLayout update = Ui.panel(activity);
        LinearLayout row = Ui.row(activity);
        LinearLayout text = Ui.column(activity);
        text.addView(Ui.heading(activity, "流浪地 Android " + activity.currentVersionName(), 15));
        TextView detail = Ui.text(activity, "检查新版本并查看完整更新说明", 12, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 4), 0, 0);
        text.addView(detail);
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button check = Ui.button(activity, "检查更新", false);
        check.setOnClickListener(view -> activity.checkForUpdates());
        row.addView(check);
        update.addView(row);
        page.addView(update);
    }

    private void addVersion(LinearLayout page) {
        TextView version = Ui.text(
            activity,
            "流浪地 Android " + activity.currentVersionName(),
            12,
            Ui.MUTED
        );
        version.setGravity(Gravity.CENTER);
        version.setPadding(0, Ui.dp(activity, 20), 0, 0);
        page.addView(version);
    }

    private void addShortcut(LinearLayout parent, String title, String detail, Runnable action) {
        LinearLayout row = Ui.row(activity);
        row.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 10));
        LinearLayout text = Ui.column(activity);
        text.addView(Ui.heading(activity, title, 15));
        TextView subtitle = Ui.text(activity, detail, 12, Ui.MUTED);
        subtitle.setPadding(0, Ui.dp(activity, 4), 0, 0);
        text.addView(subtitle);
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button open = Ui.button(activity, "打开", false);
        open.setOnClickListener(view -> action.run());
        row.addView(open);
        parent.addView(row);
    }

    private void loadMessages(LinearLayout panel) {
        panel.removeAllViews();
        panel.addView(Ui.text(activity, "正在读取消息...", 14, Ui.MUTED));
        activity.api().get("/messages", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                panel.removeAllViews();
                JSONArray messages = data.optJSONArray("messages");
                if (messages == null || messages.length() == 0) {
                    panel.addView(Ui.empty(activity, "暂无通知", "账号动态会显示在这里"));
                    return;
                }
                for (int i = 0; i < messages.length(); i++) {
                    JSONObject item = messages.optJSONObject(i);
                    if (item == null) continue;
                    panel.addView(Ui.heading(
                        activity,
                        item.optString("title", item.optString("kindLabel", "创作通知")),
                        15
                    ));
                    String source = item.optString("senderName", "系统") +
                        " · " + item.optString("kindLabel", "通知");
                    String projectName = item.optString("projectName");
                    if (!projectName.isEmpty()) source += " · 《" + projectName + "》";
                    TextView sender = Ui.text(activity, source, 12, Ui.MUTED);
                    sender.setPadding(0, Ui.dp(activity, 4), 0, 0);
                    panel.addView(sender);
                    TextView content = Ui.text(activity, item.optString("content"), 14, Ui.TEXT);
                    content.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 5));
                    panel.addView(content);
                    panel.addView(Ui.text(activity, ScreenTools.shortDate(item.optString("createdAt")), 11, Ui.MUTED));
                    if (!item.optString("actionLabel").isEmpty()) {
                        Button action = Ui.button(activity, item.optString("actionLabel"), false);
                        LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            Ui.dp(activity, 42)
                        );
                        actionParams.topMargin = Ui.dp(activity, 9);
                        panel.addView(action, actionParams);
                        action.setOnClickListener(view -> activity.openNotification(item));
                    }
                    if (i < messages.length() - 1) {
                        View divider = Ui.divider(activity);
                        LinearLayout.LayoutParams params = (LinearLayout.LayoutParams) divider.getLayoutParams();
                        params.setMargins(0, Ui.dp(activity, 13), 0, Ui.dp(activity, 13));
                        panel.addView(divider, params);
                    }
                }
                activity.api().post("/messages/mark-all-read", new JSONObject(), new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject ignored) {
                        activity.setUnreadCount(0);
                    }

                    @Override
                    public void onError(String message, int status) {
                    }
                });
            }

            @Override
            public void onError(String message, int status) {
                panel.removeAllViews();
                panel.addView(Ui.empty(activity, "消息读取失败", message));
            }
        });
    }

    private String firstCharacter() {
        String name = activity.user().optString("username", "W");
        return name.isEmpty() ? "W" : name.substring(0, 1).toUpperCase(Locale.ROOT);
    }
}
