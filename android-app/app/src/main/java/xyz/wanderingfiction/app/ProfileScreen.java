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

        // 全员强制绑定邮箱：未绑定账号会被全局门禁拦在绑定界面，这里只展示已绑定的脱敏邮箱。
        String emailMasked = activity.user().optString("emailMasked", "");
        if (activity.user().optBoolean("emailBound", false)) {
            TextView emailText = Ui.text(
                activity,
                emailMasked.isEmpty() ? "已绑定邮箱" : "已绑定邮箱：" + emailMasked,
                12,
                Ui.GOLD
            );
            emailText.setPadding(0, Ui.dp(activity, 8), 0, 0);
            account.addView(emailText);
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
        addShortcut(
            shortcuts,
            "接力广场",
            "等你接力、新鲜接力流、追更动态与写作勋章墙",
            () -> activity.navigate(new CreatorCommunityScreen(activity))
        );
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

    private LinearLayout messagesPanel;
    private LinearLayout messagesHost;
    private int messagesOffset;
    private int messagesTotal;
    private boolean messagesUnreadOnly = true;
    private boolean messagesLoading;
    private int messagesRequest;

    private void loadMessages(LinearLayout panel) {
        messagesPanel = panel;
        panel.removeAllViews();
        LinearLayout header = Ui.row(activity);
        header.addView(Ui.heading(activity, "通知中心", 16),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button toggle = Ui.smallSoftButton(activity, messagesUnreadOnly ? "查看全部" : "只看未读");
        toggle.setOnClickListener(view -> {
            messagesUnreadOnly = !messagesUnreadOnly;
            loadMessages(panel);
        });
        header.addView(toggle);
        panel.addView(header);
        TextView hint = Ui.text(
            activity,
            "默认先看未读，逐页加载；打开通知后才会标记已读。",
            12,
            Ui.MUTED
        );
        hint.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 8));
        panel.addView(hint);
        messagesHost = Ui.column(activity);
        panel.addView(messagesHost);
        messagesOffset = 0;
        messagesTotal = 0;
        messagesLoading = false;
        final int request = ++messagesRequest;
        loadMessagesHeaderToggle(toggle);
        loadMessagesPage(true, request);
    }

    private void loadMessagesHeaderToggle(Button toggle) {
        toggle.setText(messagesUnreadOnly ? "查看全部" : "只看未读");
    }

    private void loadMessagesPage(boolean reset, int request) {
        if (request != messagesRequest) return;
        if (messagesLoading) return;
        messagesLoading = true;
        if (messagesHost == null) return;
        if (reset) {
            messagesHost.removeAllViews();
            messagesHost.addView(Ui.text(activity, "正在读取消息...", 14, Ui.MUTED));
        }
        final int offset = reset ? 0 : messagesOffset;
        StringBuilder url = new StringBuilder("/messages?limit=20&offset=").append(offset);
        if (messagesUnreadOnly) url.append("&unread=1");
        activity.api().get(url.toString(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                messagesLoading = false;
                if (request != messagesRequest || messagesHost == null) return;
                if (reset) messagesHost.removeAllViews();
                JSONArray messages = ScreenTools.array(data, "messages");
                int total = data.optInt("total", offset + messages.length());
                int unread = data.optInt("unreadCount", 0);
                if (reset && messages.length() == 0) {
                    messagesHost.addView(Ui.empty(
                        activity,
                        messagesUnreadOnly ? "暂无未读通知" : "暂无通知",
                        messagesUnreadOnly && unread == 0 ? "账号动态会显示在这里" : "没有更多消息了"
                    ));
                    if (messagesUnreadOnly && unread == 0) {
                        Button all = Ui.button(activity, "查看全部消息", false);
                        LinearLayout.LayoutParams allParams = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
                        );
                        allParams.topMargin = Ui.dp(activity, 8);
                        messagesHost.addView(all, allParams);
                        all.setOnClickListener(view -> {
                            messagesUnreadOnly = false;
                            loadMessages(messagesPanel);
                        });
                    }
                    return;
                }
                for (int i = 0; i < messages.length(); i++) {
                    JSONObject item = messages.optJSONObject(i);
                    if (item != null) addMessageCard(messagesHost, item);
                }
                messagesOffset = offset + messages.length();
                messagesTotal = total;
                if (messagesOffset < messagesTotal && messages.length() > 0) {
                    Button more = Ui.button(activity, "加载更多", false);
                    LinearLayout.LayoutParams moreParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 40)
                    );
                    moreParams.topMargin = Ui.dp(activity, 8);
                    messagesHost.addView(more, moreParams);
                    more.setOnClickListener(view -> loadMessagesPage(false, request));
                }
            }

            @Override
            public void onError(String message, int status) {
                messagesLoading = false;
                if (request != messagesRequest || messagesHost == null) return;
                if (reset) {
                    messagesHost.removeAllViews();
                }
                LinearLayout errorRow = Ui.column(activity);
                errorRow.addView(Ui.text(activity, reset ? "消息读取失败：" + message : "加载更多失败：" + message, 13, Ui.RED));
                Button retry = Ui.smallSoftButton(activity, "重试");
                LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
                );
                retryParams.topMargin = Ui.dp(activity, 6);
                errorRow.addView(retry, retryParams);
                retry.setOnClickListener(view -> {
                    errorRow.setVisibility(View.GONE);
                    loadMessagesPage(reset, request);
                });
                messagesHost.addView(errorRow);
            }
        });
    }

    private void addMessageCard(LinearLayout parent, JSONObject item) {
        LinearLayout card = Ui.panel(activity);
        if (!item.optBoolean("isRead", true)) {
            card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        }
        LinearLayout titleRow = Ui.row(activity);
        titleRow.addView(Ui.heading(
            activity,
            item.optString("title", item.optString("kindLabel", "创作通知")),
            15
        ), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (!item.optBoolean("isRead", true)) {
            titleRow.addView(Ui.badge(activity, "未读", Ui.GOLD, Ui.SOFT_GOLD));
        }
        card.addView(titleRow);
        String source = item.optString("senderName", "系统") +
            " · " + item.optString("kindLabel", "通知");
        String projectName = item.optString("projectName");
        if (!projectName.isEmpty()) source += " · 《" + projectName + "》";
        TextView sender = Ui.text(activity, source, 12, Ui.MUTED);
        sender.setPadding(0, Ui.dp(activity, 4), 0, 0);
        card.addView(sender);
        TextView content = Ui.text(activity, item.optString("content"), 14, Ui.TEXT);
        content.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 5));
        card.addView(content);
        card.addView(Ui.text(activity, ScreenTools.shortDate(item.optString("createdAt")), 11, Ui.MUTED));
        if (!item.optString("actionLabel").isEmpty()) {
            Button action = Ui.button(activity, item.optString("actionLabel"), false);
            LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
            );
            actionParams.topMargin = Ui.dp(activity, 9);
            card.addView(action, actionParams);
            action.setOnClickListener(view -> activity.openNotification(item));
        }
        parent.addView(card);
        parent.addView(Ui.space(activity, 8));
    }

    private String firstCharacter() {
        String name = activity.user().optString("username", "W");
        return name.isEmpty() ? "W" : name.substring(0, 1).toUpperCase(Locale.ROOT);
    }
}
