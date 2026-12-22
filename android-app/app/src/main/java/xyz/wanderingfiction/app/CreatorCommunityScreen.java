package xyz.wanderingfiction.app;

import android.text.Editable;
import android.text.InputFilter;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 接力广场：暗夜活字风三标签（接力广场 / 追更与动态 / 我的）。
 * 标签 1 对接 GET /wf/api/community/plaza，标签 3 合并极简资料、完整写作勋章墙与我的作品。
 * 「去接力」「读这一段」只打开作品详情并定位段落，绝不自动调用 /claim 锁笔。
 */
public final class CreatorCommunityScreen implements AppScreen {
    static final int TAB_PLAZA = 0;
    static final int TAB_ACTIVITY = 1;
    static final int TAB_PROFILE = 2;
    // 兼容既有引用：旧「发现创作者 / 招募 / 协作中心」入口已收敛到现有三标签。
    static final int TAB_DISCOVER = TAB_PLAZA;
    static final int TAB_RECRUITMENTS = TAB_PLAZA;
    static final int TAB_FEED = TAB_ACTIVITY;
    static final int TAB_SUBSCRIPTIONS = TAB_ACTIVITY;
    static final int TAB_COLLABORATION = TAB_ACTIVITY;

    private static final int MAX_DISPLAY_NAME_LENGTH = 40;
    private static final int MAX_BIO_LENGTH = 60;
    private static final String[] TAB_LABELS = {"接力广场", "追更与动态", "我的"};

    private final MainActivity activity;
    private FrameLayout host;
    private int activeTab;
    private boolean awardsFocusPending;
    private View awardsAnchor;
    private JSONArray openRelayProjects = new JSONArray();
    private JSONArray recentRelays = new JSONArray();
    private JSONArray subscriptions = new JSONArray();
    private JSONArray activities = new JSONArray();
    private JSONObject profile;
    private JSONArray profileProjects = new JSONArray();
    private JSONObject awardsPayload;

    public CreatorCommunityScreen(MainActivity activity) {
        this(activity, TAB_PLAZA, false);
    }

    CreatorCommunityScreen(MainActivity activity, int activeTab) {
        this(activity, activeTab, false);
    }

    /** focusAwards=true 时打开「我的」标签并自动滚动定位到写作勋章墙。 */
    CreatorCommunityScreen(MainActivity activity, int activeTab, boolean focusAwards) {
        this.activity = activity;
        this.activeTab = Math.max(TAB_PLAZA, Math.min(TAB_PROFILE, activeTab));
        this.awardsFocusPending = focusAwards;
    }

    @Override
    public String title() {
        return "接力广场";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/wf.html#community";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        if (!activity.isLoggedIn()) {
            showLoginRequired();
            return host;
        }
        loadActiveTab();
        return host;
    }

    private void loadActiveTab() {
        showLoading();
        if (activeTab == TAB_ACTIVITY) {
            loadActivityTab();
            return;
        }
        if (activeTab == TAB_PROFILE) {
            loadProfileTab();
            return;
        }
        activity.api().get("/community/plaza", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                openRelayProjects = ScreenTools.array(data, "openRelayProjects");
                recentRelays = ScreenTools.array(data, "recentRelays");
                render();
            }

            @Override
            public void onError(String message, int status) {
                showFailure(message);
            }
        });
    }

    private void loadActivityTab() {
        final boolean[] done = {false, false};
        final String[] firstError = {null};
        Runnable checkDone = () -> {
            if (!done[0] || !done[1]) return;
            if (firstError[0] != null && subscriptions.length() == 0 && activities.length() == 0) {
                showFailure(firstError[0]);
            } else {
                render();
            }
        };
        activity.api().get("/community/subscriptions", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                subscriptions = ScreenTools.array(data, "subscriptions");
                done[0] = true;
                checkDone.run();
            }

            @Override
            public void onError(String message, int status) {
                if (firstError[0] == null) firstError[0] = message;
                done[0] = true;
                checkDone.run();
            }
        });
        activity.api().get("/community/feed", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                activities = ScreenTools.array(data, "activities");
                done[1] = true;
                checkDone.run();
            }

            @Override
            public void onError(String message, int status) {
                if (firstError[0] == null) firstError[0] = message;
                done[1] = true;
                checkDone.run();
            }
        });
    }

    private void loadProfileTab() {
        final boolean[] done = {false, false};
        final String[] firstError = {null};
        Runnable checkDone = () -> {
            if (!done[0] || !done[1]) return;
            if (profile == null && firstError[0] != null) {
                showFailure(firstError[0]);
                return;
            }
            render();
        };
        activity.api().get("/community/profile", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                profile = data.optJSONObject("profile");
                profileProjects = ScreenTools.array(data, "projects");
                done[0] = true;
                checkDone.run();
            }

            @Override
            public void onError(String message, int status) {
                if (firstError[0] == null) firstError[0] = message;
                done[0] = true;
                checkDone.run();
            }
        });
        activity.api().get("/writing-awards/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                awardsPayload = data;
                done[1] = true;
                checkDone.run();
            }

            @Override
            public void onError(String message, int status) {
                if (firstError[0] == null) firstError[0] = message;
                done[1] = true;
                checkDone.run();
            }
        });
    }

    private void showLoading() {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.loading(activity));
    }

    private void showFailure(String message) {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.empty(activity, "接力广场读取失败", message));
    }

    private void showLoginRequired() {
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 18, 28);
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.heading(activity, "登录后查看接力广场", 21));
        TextView detail = Ui.text(activity, "接力广场、追更与动态、写作勋章墙都需要登录账号。", 14, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 18));
        panel.addView(detail);
        Button login = Ui.button(activity, "登录或注册", true);
        login.setOnClickListener(view -> activity.showAuthDialog(null));
        panel.addView(login, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        ));
        page.addView(panel);
        host.addView(Ui.scroll(activity, page));
    }

    private void selectTab(int tab) {
        if (activeTab == tab) return;
        activeTab = tab;
        awardsFocusPending = false;
        loadActiveTab();
    }

    private void render() {
        if (host == null) return;
        host.removeAllViews();
        awardsAnchor = null;
        LinearLayout page = Ui.page(activity, 16, 30);

        page.addView(Ui.heading(activity, "接力广场", 23));
        TextView detail = Ui.text(
            activity,
            activeTab == TAB_PLAZA
                ? "空笔待续的作品等你接力，全站最新发布的段落一眼看到。"
                : activeTab == TAB_ACTIVITY
                    ? "集中查看追更作品与已关注创作者的近期动态。"
                    : "极简资料、写作勋章墙与我的作品。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
        page.addView(detail);
        page.addView(buildTabs());
        page.addView(Ui.space(activity, 14));

        if (activeTab == TAB_PLAZA) {
            renderPlaza(page);
        } else if (activeTab == TAB_ACTIVITY) {
            renderActivity(page);
        } else {
            renderProfile(page);
        }

        ScrollView scroll = Ui.scroll(activity, page);
        host.addView(scroll);
        if (activeTab == TAB_PROFILE && awardsFocusPending && awardsAnchor != null) {
            awardsFocusPending = false;
            final View anchor = awardsAnchor;
            scroll.post(() -> scroll.smoothScrollTo(
                0,
                Math.max(0, anchor.getTop() - Ui.dp(activity, 12))
            ));
        }
    }

    private View buildTabs() {
        LinearLayout tabs = Ui.row(activity);
        for (int i = 0; i < TAB_LABELS.length; i++) {
            int tab = i;
            Button button = Ui.button(activity, TAB_LABELS[i], activeTab == i);
            button.setOnClickListener(view -> selectTab(tab));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 44), 1
            );
            if (i > 0) params.leftMargin = Ui.dp(activity, 7);
            tabs.addView(button, params);
        }
        return tabs;
    }

    // ---------- 标签 1：接力广场 ----------

    private void renderPlaza(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "等你接力（空笔待续）"));
        if (openRelayProjects.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "暂时没有空笔待续的作品，去写个新开篇吧",
                "有人释放续写权后，空笔待续的作品会出现在这里"
            ));
            Button start = Ui.button(activity, "写新开篇", true);
            start.setOnClickListener(view -> activity.navigate(new NovelScreen(activity, true)));
            page.addView(start, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
            ));
        } else {
            for (int i = 0; i < openRelayProjects.length(); i++) {
                JSONObject item = openRelayProjects.optJSONObject(i);
                if (item == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 10));
                page.addView(openRelayCard(item));
            }
        }

        page.addView(Ui.sectionTitle(activity, "全站新鲜接力流"));
        if (recentRelays.length() == 0) {
            page.addView(Ui.empty(activity, "还没有人发布新段落", "去写第一段吧"));
            return;
        }
        for (int i = 0; i < recentRelays.length(); i++) {
            JSONObject item = recentRelays.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 10));
            page.addView(recentRelayCard(item));
        }
    }

    private View openRelayCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        TextView title = Ui.heading(activity, "《" + item.optString("name") + "》", 17);
        title.setMaxLines(2);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(Ui.badge(activity, "空笔待续", Ui.PRIMARY_DARK, Ui.SOFT_GREEN));
        panel.addView(top);

        TextView stats = Ui.text(
            activity,
            item.optInt("continuationCount") + " 段 · " +
                Ui.formatNumber(item.optInt("totalWords")) + " 字",
            12,
            Ui.MUTED
        );
        stats.setPadding(0, Ui.dp(activity, 6), 0, 0);
        panel.addView(stats);

        LinearLayout byline = Ui.row(activity);
        byline.setPadding(0, Ui.dp(activity, 8), 0, 0);
        TextView label = Ui.text(activity, "上一棒：", 12, Ui.MUTED);
        byline.addView(label);
        byline.addView(authorLink(
            activity,
            ScreenTools.string(item, "lastAuthorId"),
            item.optString("lastAuthorName", "已删除用户")
        ));
        View badges = badgeStrip(
            activity,
            item.optJSONObject("lastAuthorAward"),
            item.optJSONObject("lastAuthorPracticeTitle")
        );
        if (badges != null) {
            LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            );
            badgeParams.leftMargin = Ui.dp(activity, 8);
            byline.addView(badges, badgeParams);
        }
        panel.addView(byline);

        TextView time = Ui.text(
            activity,
            "更新于 " + ScreenTools.shortDate(item.optString("lastUpdatedAt")),
            12,
            Ui.MUTED
        );
        time.setPadding(0, Ui.dp(activity, 4), 0, 0);
        panel.addView(time);

        panel.addView(quoteBlock(item.optString("endingSnippet"), "这部作品还没有正文。"));

        LinearLayout actions = Ui.row(activity);
        Button go = Ui.button(activity, "去接力", true);
        // 只打开作品详情并定位最后一段，绝不自动调用 /claim 锁笔。
        go.setOnClickListener(view -> activity.navigate(
            NovelScreen.NovelDetailScreen.focusLast(activity, item.optString("id"))
        ));
        actions.addView(go, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
        boolean subscribed = item.optBoolean("isSubscribed");
        TextView flag = Ui.badge(
            activity,
            subscribed ? "已追更" : "未追更",
            subscribed ? Ui.GOLD : Ui.MUTED,
            subscribed ? Ui.SOFT_GOLD : Ui.SURFACE_2
        );
        LinearLayout.LayoutParams flagParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        flagParams.leftMargin = Ui.dp(activity, 10);
        actions.addView(flag, flagParams);
        panel.addView(actions);
        return panel;
    }

    private View recentRelayCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout head = Ui.row(activity);
        LinearLayout identity = Ui.column(activity);
        LinearLayout authorRow = Ui.row(activity);
        authorRow.addView(authorLink(
            activity,
            ScreenTools.string(item, "authorId"),
            item.optString("authorName", "已删除用户")
        ));
        View badges = badgeStrip(
            activity,
            item.optJSONObject("authorAward"),
            item.optJSONObject("authorPracticeTitle")
        );
        if (badges != null) {
            LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            );
            badgeParams.leftMargin = Ui.dp(activity, 8);
            authorRow.addView(badges, badgeParams);
        }
        identity.addView(authorRow);
        identity.addView(Ui.text(
            activity,
            ScreenTools.shortDate(item.optString("createdAt")),
            12,
            Ui.MUTED
        ));
        head.addView(identity, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (item.optBoolean("isOpenForRelay")) {
            head.addView(Ui.badge(activity, "空笔待续", Ui.PRIMARY_DARK, Ui.SOFT_GREEN));
        }
        panel.addView(head);

        TextView meta = Ui.text(
            activity,
            "《" + item.optString("projectName") + "》第 " + Math.max(1, item.optInt("seq")) +
                " 段 · " + Ui.formatNumber(item.optInt("wordCount")) + " 字",
            12,
            Ui.MUTED
        );
        meta.setPadding(0, Ui.dp(activity, 8), 0, 0);
        panel.addView(meta);

        panel.addView(quoteBlock(item.optString("excerpt"), ""));

        Button read = Ui.button(activity, "读这一段", false);
        read.setOnClickListener(view -> activity.navigate(
            NovelScreen.NovelDetailScreen.focusContinuation(
                activity,
                item.optString("projectId"),
                item.optString("id")
            )
        ));
        LinearLayout.LayoutParams readParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        readParams.topMargin = Ui.dp(activity, 12);
        panel.addView(read, readParams);
        return panel;
    }

    private View quoteBlock(String rawQuote, String emptyText) {
        String quote = rawQuote == null ? "" : rawQuote.trim();
        LinearLayout box = Ui.column(activity);
        box.setPadding(
            Ui.dp(activity, 12),
            Ui.dp(activity, 10),
            Ui.dp(activity, 12),
            Ui.dp(activity, 10)
        );
        box.setBackground(Ui.leftAccentCard(Ui.SURFACE_2, Ui.BORDER, Ui.GOLD, activity));
        TextView text = Ui.text(
            activity,
            quote.isEmpty() ? emptyText : quote,
            14,
            quote.isEmpty() ? Ui.MUTED : Ui.TEXT
        );
        text.setMaxLines(5);
        text.setLineSpacing(Ui.dp(activity, 5), 1f);
        box.addView(text);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = Ui.dp(activity, 12);
        params.bottomMargin = Ui.dp(activity, 12);
        box.setLayoutParams(params);
        return box;
    }

    /**
     * 双称号并列：写作勋章与墨滴限定称号并排放进可横向滚动的行内，窄屏不溢出。
     * 任一为 null 或 title 为空时不渲染对应徽章；两枚都没有时返回 null（不占位）。
     */
    private static View badgeStrip(MainActivity activity, JSONObject award, JSONObject practiceTitle) {
        boolean hasAward = award != null && !award.optString("title").isEmpty();
        boolean hasTitle = practiceTitle != null && !practiceTitle.optString("title").trim().isEmpty();
        if (!hasAward && !hasTitle) return null;
        LinearLayout badges = Ui.row(activity);
        if (hasAward) {
            badges.addView(WritingAwards.awardBadge(activity, award));
        }
        if (hasTitle) {
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            if (hasAward) titleParams.leftMargin = Ui.dp(activity, 6);
            badges.addView(Ui.practiceTitleBadge(activity, practiceTitle), titleParams);
        }
        HorizontalScrollView scroll = new HorizontalScrollView(activity);
        scroll.setHorizontalScrollBarEnabled(false);
        scroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        scroll.addView(badges, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        return scroll;
    }

    // ---------- 标签 2：追更与动态 ----------

    private void renderActivity(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "正在追更"));
        if (subscriptions.length() == 0) {
            page.addView(Ui.empty(activity, "还没有追更作品", "打开感兴趣的流浪小说即可开始追更"));
        } else {
            for (int i = 0; i < subscriptions.length(); i++) {
                JSONObject item = subscriptions.optJSONObject(i);
                if (item == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 10));
                page.addView(subscriptionCard(item));
            }
        }

        page.addView(Ui.sectionTitle(activity, "关注与追更动态"));
        if (activities.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "还没有关注动态",
                "关注创作者或追更作品后，新的创作进展会出现在这里"
            ));
            return;
        }
        for (int i = 0; i < activities.length(); i++) {
            JSONObject item = activities.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 10));
            page.addView(activityCard(activity, item));
        }
    }

    private View subscriptionCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        TextView title = Ui.heading(activity, "《" + item.optString("projectName") + "》", 17);
        title.setMaxLines(2);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        boolean complete = "completed".equals(item.optString("status"));
        top.addView(Ui.badge(
            activity,
            complete ? "已完结" : "连载中",
            complete ? Ui.MUTED : Ui.PRIMARY_DARK,
            complete ? Ui.SURFACE_2 : Ui.SOFT_GREEN
        ));
        panel.addView(top);

        LinearLayout byline = Ui.row(activity);
        byline.setPadding(0, Ui.dp(activity, 6), 0, 0);
        byline.addView(authorLink(
            activity,
            ScreenTools.string(item, "creatorId"),
            item.optString("creatorName", "已删除用户")
        ));
        byline.addView(Ui.text(
            activity,
            " · " + ScreenTools.shortDate(item.optString("updatedAt")),
            12,
            Ui.MUTED
        ));
        panel.addView(byline);

        String preview = item.optString("latestPreview").trim();
        TextView previewText = Ui.text(
            activity,
            preview.isEmpty() ? "这部作品还没有正文预览。" : preview,
            14,
            preview.isEmpty() ? Ui.MUTED : Ui.TEXT
        );
        previewText.setMaxLines(4);
        previewText.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 10));
        panel.addView(previewText);

        panel.addView(Ui.text(
            activity,
            item.optInt("continuationCount") + " 段正文 · " +
                item.optInt("authorCount") + " 位作者 · " +
                item.optInt("subscriberCount") + " 人追更",
            12,
            Ui.MUTED
        ));

        LinearLayout actions = Ui.row(activity);
        actions.setPadding(0, Ui.dp(activity, 12), 0, 0);
        Button open = Ui.button(activity, "继续阅读", true);
        open.setOnClickListener(view -> activity.navigate(
            new NovelScreen.NovelDetailScreen(activity, item.optString("projectId"))
        ));
        actions.addView(open, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
        Button unsubscribe = Ui.button(activity, "取消追更", false);
        LinearLayout.LayoutParams unsubscribeParams = new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        );
        unsubscribeParams.leftMargin = Ui.dp(activity, 8);
        actions.addView(unsubscribe, unsubscribeParams);
        unsubscribe.setOnClickListener(view -> {
            Ui.setBusy(unsubscribe, true, "取消追更");
            activity.api().delete(
                "/projects/" + item.optString("projectId") + "/subscription",
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "已取消追更");
                        // 取消追更后同步失效广场数据，回到广场标签会重新拉取。
                        openRelayProjects = new JSONArray();
                        recentRelays = new JSONArray();
                        loadActiveTab();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(unsubscribe, false, "取消追更");
                        Ui.toast(activity, message);
                    }
                }
            );
        });
        panel.addView(actions);
        return panel;
    }

    // ---------- 标签 3：我的 ----------

    private void renderProfile(LinearLayout page) {
        if (profile == null) {
            page.addView(Ui.empty(activity, "资料暂不可用", "请稍后重试"));
            return;
        }
        renderInkPanel(page);
        renderProfileForm(page);
        renderAwardsWall(page);
        renderMyProjects(page);
        renderArchiveEntry(page);
    }

    /** 本人墨滴余额、已佩戴限定装扮、收到文房赞赏与快捷主题切换。 */
    private void renderInkPanel(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "墨滴与装扮"));
        LinearLayout panel = Ui.panel(activity);

        LinearLayout balanceRow = Ui.row(activity);
        LinearLayout balanceInfo = Ui.column(activity);
        balanceInfo.addView(Ui.text(activity, "本人墨滴余额", 12, Ui.MUTED));
        TextView balanceValue = Ui.heading(
            activity,
            Ui.formatNumber(profile.optInt("inkBalance", activity.inkBalance())),
            20
        );
        balanceValue.setPadding(0, Ui.dp(activity, 4), 0, 0);
        balanceInfo.addView(balanceValue);
        balanceRow.addView(balanceInfo, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        balanceRow.addView(Ui.badge(activity, "墨滴", Ui.GOLD, Ui.SOFT_GOLD));
        panel.addView(balanceRow);

        panel.addView(Ui.label(activity, "已佩戴限定称号"));
        JSONObject practiceTitle = profile.optJSONObject("equippedPracticeTitle");
        if (practiceTitle != null && !practiceTitle.optString("title").trim().isEmpty()) {
            panel.addView(Ui.practiceTitleBadge(activity, practiceTitle), new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            ));
        } else {
            panel.addView(Ui.text(activity, "尚未佩戴限定称号", 12, Ui.MUTED));
        }

        panel.addView(Ui.label(activity, "已佩戴名片装扮"));
        JSONObject namecard = profile.optJSONObject("equippedNamecard");
        if (namecard != null && !namecard.optString("title").trim().isEmpty()) {
            panel.addView(
                Ui.badge(activity, namecard.optString("title"), Ui.GOLD, Ui.SOFT_GOLD),
                new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                )
            );
        } else {
            panel.addView(Ui.text(activity, "尚未佩戴名片装扮", 12, Ui.MUTED));
        }

        panel.addView(Ui.label(activity, "收到的文房赞赏"));
        panel.addView(Ui.text(
            activity,
            Ui.formatNumber(profile.optInt("receivedGiftsCount", 0)) + " 份 · 共 "
                + Ui.formatNumber(profile.optInt("receivedGiftsInk", 0)) + " 墨滴",
            13,
            Ui.TEXT
        ));

        panel.addView(Ui.label(activity, "外观主题"));
        LinearLayout themeRow = Ui.row(activity);
        LinearLayout themeInfo = Ui.column(activity);
        themeInfo.addView(Ui.heading(
            activity,
            "当前主题：" + Ui.themeName(Ui.currentTheme()),
            15
        ));
        TextView skinCount = Ui.text(
            activity,
            "已解锁限定皮肤 " + activity.unlockedThemes().size() + " 套",
            12,
            Ui.MUTED
        );
        skinCount.setPadding(0, Ui.dp(activity, 4), 0, 0);
        themeInfo.addView(skinCount);
        themeRow.addView(themeInfo, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        Button switchTheme = Ui.button(activity, "切换主题", false);
        switchTheme.setOnClickListener(view -> activity.cycleTheme());
        themeRow.addView(switchTheme);
        panel.addView(themeRow);

        LinearLayout actions = Ui.row(activity);
        Button workshop = Ui.button(activity, "前往练笔工坊", true);
        workshop.setOnClickListener(view -> activity.navigate(new PracticeScreen(activity)));
        actions.addView(workshop, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
        Button store = Ui.button(activity, "墨滴权益商城", false);
        store.setOnClickListener(view -> activity.openPracticeStore());
        LinearLayout.LayoutParams storeParams = new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        );
        storeParams.leftMargin = Ui.dp(activity, 8);
        actions.addView(store, storeParams);
        LinearLayout.LayoutParams actionsParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        actionsParams.topMargin = Ui.dp(activity, 14);
        panel.addView(actions, actionsParams);

        page.addView(panel);
    }

    private void renderProfileForm(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "我的资料"));
        LinearLayout form = Ui.panel(activity);

        form.addView(Ui.label(activity, "笔名（显示名，最多 " + MAX_DISPLAY_NAME_LENGTH + " 字）"));
        EditText displayName = Ui.input(activity, "留空时使用登录用户名", false);
        String currentName = profile.optString("displayName");
        displayName.setText(currentName.equals(profile.optString("username")) ? "" : currentName);
        // 先回显历史值再挂长度过滤，避免历史内容被截断。
        displayName.setFilters(new InputFilter[]{new InputFilter.LengthFilter(MAX_DISPLAY_NAME_LENGTH)});
        form.addView(displayName);

        form.addView(Ui.label(activity, "一句话签名（最多 " + MAX_BIO_LENGTH + " 字）"));
        EditText bio = Ui.input(activity, "一句话介绍你在写什么", true);
        bio.setText(profile.optString("bio"));
        TextView bioHint = Ui.text(activity, "", 12, Ui.MUTED);
        bioHint.setPadding(0, Ui.dp(activity, 6), 0, 0);
        form.addView(bioHint);
        Runnable refreshHint = () -> {
            int length = bio.getText() == null ? 0 : bio.getText().length();
            if (length > MAX_BIO_LENGTH) {
                bioHint.setTextColor(Ui.GOLD);
                bioHint.setText(activity.getString(R.string.bio_over_limit, length, MAX_BIO_LENGTH));
            } else {
                bioHint.setTextColor(Ui.MUTED);
                bioHint.setText(activity.getString(R.string.bio_count, length, MAX_BIO_LENGTH));
            }
        };
        refreshHint.run();
        bio.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                refreshHint.run();
            }
        });

        final String saveLabel = "保存资料";
        Button save = Ui.button(activity, saveLabel, true);
        LinearLayout.LayoutParams saveParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        );
        saveParams.topMargin = Ui.dp(activity, 14);
        form.addView(save, saveParams);
        save.setOnClickListener(view -> {
            Ui.setBusy(save, true, saveLabel);
            // 只提交笔名与签名；擅长方向与合作状态由后端保留既有值。
            JSONObject body = ScreenTools.json(
                "displayName", displayName.getText().toString().trim(),
                "bio", bio.getText().toString().trim()
            );
            activity.api().post("/community/profile", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    profile = data.optJSONObject("profile");
                    profileProjects = ScreenTools.array(data, "projects");
                    Ui.toast(activity, "资料已保存");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(save, false, saveLabel);
                    Ui.toast(activity, message);
                }
            });
        });
        page.addView(form);
    }

    private void renderAwardsWall(LinearLayout page) {
        JSONObject payload = awardsPayload == null ? new JSONObject() : awardsPayload;
        JSONObject summary = payload.optJSONObject("summary");
        if (summary == null) summary = new JSONObject();
        JSONArray awards = ScreenTools.array(payload, "awards");

        TextView anchor = Ui.sectionTitle(activity, "写作勋章与称号");
        page.addView(anchor);
        awardsAnchor = anchor;

        TextView hint = Ui.text(
            activity,
            "按已发布小说正文的不含空白有效字数（最高 50 万字）与连续创作天数（最高 365 天）解锁，"
                + "历史正文自动追溯，每档永久解锁一次。点击已解锁勋章即可佩戴或卸下称号。",
            12,
            Ui.MUTED
        );
        hint.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
        page.addView(hint);

        LinearLayout row1 = Ui.row(activity);
        row1.addView(
            WritingAwards.statTile(activity, "累计有效字数", Ui.formatNumber(summary.optInt("totalWords")) + " 字"),
            halfParams(false)
        );
        row1.addView(
            WritingAwards.statTile(activity, "今日有效字数", Ui.formatNumber(summary.optInt("todayWords")) + " 字"),
            halfParams(true)
        );
        page.addView(row1);
        page.addView(Ui.space(activity, 8));
        LinearLayout row2 = Ui.row(activity);
        row2.addView(
            WritingAwards.statTile(activity, "当前连续创作", summary.optInt("currentStreak") + " 天"),
            halfParams(false)
        );
        row2.addView(
            WritingAwards.statTile(activity, "历史最长连更", summary.optInt("longestStreak") + " 天"),
            halfParams(true)
        );
        page.addView(row2);

        page.addView(Ui.space(activity, 12));
        LinearLayout equippedPanel = Ui.panel(activity);
        LinearLayout equippedRow = Ui.row(activity);
        LinearLayout equippedInfo = Ui.column(activity);
        equippedInfo.addView(Ui.text(activity, "当前佩戴称号", 12, Ui.MUTED));
        JSONObject equipped = summary.optJSONObject("equippedAward");
        if (equipped != null && !equipped.optString("title").isEmpty()) {
            TextView pill = WritingAwards.awardBadge(activity, equipped);
            LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            pillParams.topMargin = Ui.dp(activity, 6);
            equippedInfo.addView(pill, pillParams);
        } else {
            TextView none = Ui.text(activity, "暂未佩戴（从下方已解锁勋章中选择）", 13, Ui.TEXT);
            none.setPadding(0, Ui.dp(activity, 6), 0, 0);
            equippedInfo.addView(none);
        }
        equippedRow.addView(equippedInfo, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        if (equipped != null && !equipped.optString("key").isEmpty()) {
            Button unequip = Ui.button(activity, "卸下", false);
            unequip.setOnClickListener(view -> equip("", unequip));
            equippedRow.addView(unequip);
        }
        equippedPanel.addView(equippedRow);
        page.addView(equippedPanel);

        addTrackSection(page, awards, "words", "字数里程碑（500 字 → 50 万字）");
        addTrackSection(page, awards, "streak", "连续创作里程碑（3 天 → 365 天）");
    }

    private void addTrackSection(
        LinearLayout page,
        JSONArray awards,
        String track,
        String sectionHeading
    ) {
        int unlocked = 0;
        int total = 0;
        for (int i = 0; i < awards.length(); i++) {
            JSONObject item = awards.optJSONObject(i);
            if (item == null || !track.equals(item.optString("track"))) continue;
            total++;
            if (item.optBoolean("unlocked")) unlocked++;
        }
        page.addView(Ui.sectionTitle(activity, sectionHeading + "  " + unlocked + "/" + total));
        if (total == 0) {
            page.addView(Ui.empty(activity, "勋章数据暂不可用", "请稍后重试"));
            return;
        }
        boolean first = true;
        for (int i = 0; i < awards.length(); i++) {
            JSONObject item = awards.optJSONObject(i);
            if (item == null || !track.equals(item.optString("track"))) continue;
            if (!first) page.addView(Ui.space(activity, 10));
            first = false;
            page.addView(awardCard(item));
        }
    }

    private View awardCard(JSONObject item) {
        boolean unlocked = item.optBoolean("unlocked");
        boolean equipped = item.optBoolean("equipped");
        LinearLayout panel = Ui.panel(activity);
        if (equipped) {
            panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD, Ui.GOLD, activity));
        } else if (!unlocked) {
            panel.setAlpha(0.68f);
        }

        LinearLayout top = Ui.row(activity);
        top.addView(WritingAwards.awardBadge(activity, item));
        View spacer = new View(activity);
        top.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1));
        String thresholdText = Ui.formatNumber(item.optInt("threshold")) + " " + item.optString("unit");
        top.addView(Ui.text(activity, thresholdText, 12, Ui.GOLD));
        panel.addView(top);

        TextView desc = Ui.text(activity, item.optString("description"), 13, Ui.TEXT);
        desc.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 10));
        panel.addView(desc);

        int pct = unlocked ? 100 : item.optInt("progressPct", 0);
        panel.addView(Ui.progressTrack(activity, pct, unlocked ? Ui.GOLD : Ui.PRIMARY));

        LinearLayout foot = Ui.row(activity);
        foot.setPadding(0, Ui.dp(activity, 10), 0, 0);
        String statusText;
        if (unlocked) {
            String at = ScreenTools.shortDate(item.optString("unlockedAt"));
            statusText = at.isEmpty() ? "已解锁" : "已解锁 · " + at;
        } else {
            statusText = Ui.formatNumber(item.optInt("currentValue")) + " / " + thresholdText;
        }
        foot.addView(Ui.text(activity, statusText, 12, Ui.MUTED), new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        if (unlocked) {
            Button action = Ui.button(activity, equipped ? "卸下称号" : "佩戴称号", !equipped);
            action.setOnClickListener(view -> equip(equipped ? "" : item.optString("key"), action));
            foot.addView(action);
        } else {
            foot.addView(Ui.text(activity, "未解锁", 12, Ui.MUTED));
        }
        panel.addView(foot);
        return panel;
    }

    private void equip(String awardKey, Button button) {
        String label = awardKey.isEmpty() ? "卸下称号" : "佩戴称号";
        Ui.setBusy(button, true, label);
        activity.api().post(
            "/writing-awards/equip",
            ScreenTools.json("awardKey", awardKey),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    awardsPayload = data;
                    JSONObject equipped = data.optJSONObject("equippedAward");
                    Ui.toast(
                        activity,
                        equipped != null && !equipped.optString("title").isEmpty()
                            ? "已佩戴写作称号「" + equipped.optString("title") + "」"
                            : "已卸下写作称号"
                    );
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, label);
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void renderMyProjects(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "我的作品"));
        if (profileProjects.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "你还没有发起或参与任何作品",
                "创建开篇或参与续写后会显示在这里"
            ));
            return;
        }
        for (int i = 0; i < profileProjects.length(); i++) {
            JSONObject project = profileProjects.optJSONObject(i);
            if (project == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 8));
            LinearLayout panel = Ui.panel(activity);
            panel.setClickable(true);
            panel.setFocusable(true);
            panel.setOnClickListener(view -> activity.navigate(
                new NovelScreen.NovelDetailScreen(activity, project.optString("id"))
            ));
            TextView name = Ui.heading(activity, "《" + project.optString("name") + "》", 16);
            name.setMaxLines(2);
            panel.addView(name);
            String meta = ("completed".equals(project.optString("status")) ? "已完结" : "连载中")
                + " · " + project.optInt("continuationCount") + " 段"
                + (project.optBoolean("isCreator")
                    ? " · 我发起"
                    : " · 我写 " + project.optInt("myCount") + " 段");
            TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
            metaText.setPadding(0, Ui.dp(activity, 5), 0, 0);
            panel.addView(metaText);
            page.addView(panel);
        }
    }

    private void renderArchiveEntry(LinearLayout page) {
        int count = profile.optInt("archivedWorldbookCount", 0);
        if (count <= 0) return;
        page.addView(Ui.sectionTitle(activity, "历史归档"));
        LinearLayout panel = Ui.panel(activity);
        LinearLayout row = Ui.row(activity);
        LinearLayout copy = Ui.column(activity);
        copy.addView(Ui.heading(activity, "历史世界书归档（" + count + " 本）", 15));
        TextView detail = Ui.text(activity, "仅本人可见的只读归档，可浏览、复制全文与导出", 12, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(detail);
        row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button open = Ui.button(activity, "查看", false);
        open.setOnClickListener(view -> activity.navigate(new WorldbookScreen(activity)));
        row.addView(open);
        panel.addView(row);
        page.addView(panel);
    }

    private LinearLayout.LayoutParams halfParams(boolean right) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        );
        if (right) params.leftMargin = Ui.dp(activity, 8);
        return params;
    }

    // ---------- 共用展示件 ----------

    /** 作者名：可点击打开极简作者卡。 */
    static TextView authorLink(MainActivity activity, String creatorId, String name) {
        String label = name == null || name.isEmpty() ? "已删除用户" : name;
        TextView link = Ui.heading(activity, label, 14);
        if (creatorId == null || creatorId.isEmpty()) return link;
        link.setTextColor(Ui.PRIMARY);
        link.setClickable(true);
        link.setFocusable(true);
        link.setOnClickListener(view -> activity.navigate(
            new CreatorDetailScreen(activity, creatorId)
        ));
        return link;
    }

    static View activityCard(MainActivity activity, JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        panel.addView(authorLink(
            activity,
            ScreenTools.string(item, "actorId"),
            item.optString("actorName", "已删除用户")
        ));
        TextView time = Ui.text(
            activity,
            ScreenTools.shortDate(item.optString("createdAt")),
            12,
            Ui.MUTED
        );
        time.setPadding(0, Ui.dp(activity, 3), 0, Ui.dp(activity, 8));
        panel.addView(time);
        panel.addView(Ui.heading(activity, item.optString("verb"), 15));
        String summary = item.optString("summary").trim();
        if (!summary.isEmpty()) {
            TextView summaryText = Ui.text(activity, summary, 13, Ui.MUTED);
            summaryText.setMaxLines(3);
            summaryText.setPadding(0, Ui.dp(activity, 7), 0, 0);
            panel.addView(summaryText);
        }
        boolean recruitment = "recruitment".equals(item.optString("type"));
        Button project = Ui.button(
            activity,
            recruitment
                ? "查看《" + item.optString("projectName") + "》招募"
                : "查看《" + item.optString("projectName") + "》",
            false
        );
        project.setMaxLines(2);
        LinearLayout.LayoutParams projectParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        projectParams.topMargin = Ui.dp(activity, 10);
        panel.addView(project, projectParams);
        project.setOnClickListener(view -> {
            if (recruitment) {
                activity.navigate(new NovelScreen.CollaborationScreen(
                    activity,
                    item.optString("projectId"),
                    item.optString("projectName"),
                    NovelScreen.CollaborationScreen.TAB_TEAM
                ));
            } else {
                activity.navigate(
                    new NovelScreen.NovelDetailScreen(activity, item.optString("projectId"))
                );
            }
        });
        return panel;
    }

    static String initial(JSONObject creator) {
        String name = creator.optString("displayName", creator.optString("username", "创")).trim();
        if (name.isEmpty()) return "创";
        return name.substring(0, name.offsetByCodePoints(0, 1));
    }

    // ---------- 极简作者卡 ----------

    static final class CreatorDetailScreen implements AppScreen {
        private final MainActivity activity;
        private final String creatorId;
        private FrameLayout host;
        private JSONObject data;

        CreatorDetailScreen(MainActivity activity, String creatorId) {
            this.activity = activity;
            this.creatorId = creatorId;
        }

        @Override
        public String title() {
            JSONObject creator = data == null ? null : data.optJSONObject("profile");
            return creator == null
                ? "创作者名片"
                : creator.optString("displayName", creator.optString("username"));
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_FEATURES;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#community-creator";
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            load();
            return host;
        }

        private void load() {
            host.removeAllViews();
            host.addView(Ui.loading(activity));
            activity.api().get(
                "/community/creators/" + creatorId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject response) {
                        data = response;
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        host.removeAllViews();
                        host.addView(Ui.empty(activity, "创作者名片读取失败", message));
                    }
                }
            );
        }

        private void render() {
            JSONObject creator = data == null ? null : data.optJSONObject("profile");
            if (creator == null || host == null) return;
            host.removeAllViews();
            LinearLayout page = Ui.page(activity, 16, 30);

            Button back = Ui.button(activity, "← 返回", false);
            back.setOnClickListener(view -> activity.navigateBack());
            page.addView(back, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            ));

            page.addView(Ui.space(activity, 10));
            page.addView(summaryPanel(creator));

            JSONArray coWritten = ScreenTools.array(data, "coWrittenProjects");
            if (coWritten.length() > 0) {
                page.addView(Ui.sectionTitle(activity, "同舟笔友 · 合写过 " + coWritten.length() + " 部作品"));
                for (int i = 0; i < coWritten.length(); i++) {
                    JSONObject item = coWritten.optJSONObject(i);
                    if (item == null) continue;
                    if (i > 0) page.addView(Ui.space(activity, 8));
                    page.addView(projectLink(
                        item.optString("id"),
                        item.optString("name"),
                        "我 " + item.optInt("myCount") + " 段 · TA " + item.optInt("theirCount") + " 段"
                    ));
                }
            }

            page.addView(Ui.sectionTitle(activity, "TA 参与的作品"));
            JSONArray projects = ScreenTools.array(data, "projects");
            if (projects.length() == 0) {
                page.addView(Ui.empty(activity, "还没有参与任何作品", "之后的作品会显示在这里"));
            } else {
                for (int i = 0; i < projects.length(); i++) {
                    JSONObject project = projects.optJSONObject(i);
                    if (project == null) continue;
                    if (i > 0) page.addView(Ui.space(activity, 8));
                    page.addView(projectLink(
                        project.optString("id"),
                        project.optString("name"),
                        ("completed".equals(project.optString("status")) ? "已完结" : "连载中")
                            + " · " + project.optInt("continuationCount") + " 段"
                    ));
                }
            }

            page.addView(Ui.sectionTitle(activity, "近期创作动态"));
            JSONArray creatorActivities = ScreenTools.array(data, "activities");
            if (creatorActivities.length() == 0) {
                page.addView(Ui.empty(activity, "还没有创作动态", "新小说、续写和修订会自动汇总"));
            } else {
                for (int i = 0; i < creatorActivities.length(); i++) {
                    JSONObject item = creatorActivities.optJSONObject(i);
                    if (item == null) continue;
                    if (i > 0) page.addView(Ui.space(activity, 10));
                    page.addView(activityCard(activity, item));
                }
            }
            host.addView(Ui.scroll(activity, page));
        }

        private View summaryPanel(JSONObject creator) {
            LinearLayout panel = Ui.panel(activity);
            // 名片装扮：覆盖 Ui.panel 默认背景；未佩戴时传 null 回落为普通卡片。
            JSONObject namecard = creator.optJSONObject("equippedNamecard");
            Ui.applyNamecardStyle(panel, namecard == null ? null : namecard.optString("style"));
            LinearLayout top = Ui.row(activity);

            TextView avatar = Ui.heading(activity, initial(creator), 18);
            avatar.setGravity(android.view.Gravity.CENTER);
            avatar.setTextColor(Ui.ON_PRIMARY);
            avatar.setBackground(Ui.background(Ui.PRIMARY, Ui.GOLD_LINE, 4, activity));
            top.addView(avatar, new LinearLayout.LayoutParams(
                Ui.dp(activity, 44), Ui.dp(activity, 44)
            ));

            LinearLayout identity = Ui.column(activity);
            TextView name = Ui.heading(
                activity,
                creator.optString("displayName", creator.optString("username")),
                17
            );
            name.setMaxLines(2);
            identity.addView(name);
            View badges = badgeStrip(
                activity,
                creator.optJSONObject("equippedAward"),
                creator.optJSONObject("equippedPracticeTitle")
            );
            if (badges != null) {
                LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                badgeParams.topMargin = Ui.dp(activity, 4);
                identity.addView(badges, badgeParams);
            }
            identity.addView(Ui.text(activity, "@" + creator.optString("username"), 12, Ui.MUTED));
            LinearLayout.LayoutParams identityParams = new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            );
            identityParams.leftMargin = Ui.dp(activity, 10);
            top.addView(identity, identityParams);
            panel.addView(top);

            String bio = creator.optString("bio").trim();
            TextView bioText = Ui.text(
                activity,
                bio.isEmpty() ? "这位作者还没有写签名。" : bio,
                14,
                bio.isEmpty() ? Ui.MUTED : Ui.TEXT
            );
            bioText.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 10));
            panel.addView(bioText);

            JSONObject stats = creator.optJSONObject("stats");
            if (stats == null) stats = new JSONObject();
            LinearLayout statRow = Ui.row(activity);
            addStat(statRow, Ui.formatNumber(stats.optInt("words")), "累计有效字数");
            addStat(statRow, String.valueOf(stats.optInt("contributions")), "段落");
            addStat(statRow, String.valueOf(stats.optInt("currentStreak")), "天连更");
            addStat(statRow, String.valueOf(stats.optInt("followers")), "关注者");
            panel.addView(statRow);

            int giftsCount = creator.optInt("receivedGiftsCount", 0);
            int giftsInk = creator.optInt("receivedGiftsInk", 0);
            TextView giftsText = Ui.text(
                activity,
                "收到文房赞赏 " + Ui.formatNumber(giftsCount) + " 份 · 共 "
                    + Ui.formatNumber(giftsInk) + " 墨滴",
                12,
                Ui.MUTED
            );
            giftsText.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(giftsText);

            JSONArray awards = ScreenTools.array(creator, "awards");
            if (awards.length() > 0) {
                LinearLayout wall = Ui.column(activity);
                wall.setPadding(0, Ui.dp(activity, 12), 0, 0);
                for (int i = 0; i < awards.length(); i++) {
                    JSONObject award = awards.optJSONObject(i);
                    if (award == null || award.optString("title").isEmpty()) continue;
                    TextView pill = WritingAwards.awardBadge(activity, award);
                    LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    pillParams.topMargin = Ui.dp(activity, 6);
                    wall.addView(pill, pillParams);
                }
                panel.addView(wall);
            }

            if (!creator.optBoolean("isSelf")) {
                boolean following = creator.optBoolean("isFollowing");
                Button follow = Ui.button(activity, following ? "已关注" : "关注", !following);
                LinearLayout.LayoutParams followParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                followParams.topMargin = Ui.dp(activity, 14);
                panel.addView(follow, followParams);
                follow.setOnClickListener(view -> toggleFollow(creator, follow));
            }
            return panel;
        }

        private void addStat(LinearLayout row, String value, String label) {
            LinearLayout cell = Ui.column(activity);
            TextView valueText = Ui.heading(activity, value, 16);
            cell.addView(valueText);
            cell.addView(Ui.text(activity, label, 11, Ui.MUTED));
            row.addView(cell, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        }

        private View projectLink(String projectId, String projectName, String meta) {
            LinearLayout panel = Ui.panel(activity);
            panel.setClickable(true);
            panel.setFocusable(true);
            panel.setOnClickListener(view -> activity.navigate(
                new NovelScreen.NovelDetailScreen(activity, projectId)
            ));
            TextView name = Ui.heading(activity, "《" + projectName + "》", 16);
            name.setMaxLines(2);
            panel.addView(name);
            TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
            metaText.setPadding(0, Ui.dp(activity, 5), 0, 0);
            panel.addView(metaText);
            return panel;
        }

        private void toggleFollow(JSONObject creator, Button button) {
            boolean following = creator.optBoolean("isFollowing");
            Ui.setBusy(button, true, following ? "已关注" : "关注");
            ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject response) {
                    Ui.toast(activity, following ? "已取消关注" : "已关注");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, following ? "已关注" : "关注");
                    Ui.toast(activity, message);
                }
            };
            String path = "/community/creators/" + creatorId + "/follow";
            if (following) activity.api().delete(path, callback);
            else activity.api().post(path, new JSONObject(), callback);
        }
    }
}
