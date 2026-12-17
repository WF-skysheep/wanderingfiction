package xyz.wanderingfiction.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public final class HomeScreen implements AppScreen {
    private record City(String name, String country, double latitude, double longitude) {
    }

    private static final City[] CITIES = {
        new City("东京", "日本", 35.6762, 139.6503),
        new City("首尔", "韩国", 37.5665, 126.9780),
        new City("新加坡", "新加坡", 1.3521, 103.8198),
        new City("曼谷", "泰国", 13.7563, 100.5018),
        new City("迪拜", "阿联酋", 25.2048, 55.2708),
        new City("伊斯坦布尔", "土耳其", 41.0082, 28.9784),
        new City("巴黎", "法国", 48.8566, 2.3522),
        new City("伦敦", "英国", 51.5072, -0.1276),
        new City("罗马", "意大利", 41.9028, 12.4964),
        new City("柏林", "德国", 52.5200, 13.4050),
        new City("马德里", "西班牙", 40.4168, -3.7038),
        new City("阿姆斯特丹", "荷兰", 52.3676, 4.9041),
        new City("纽约", "美国", 40.7128, -74.0060),
        new City("洛杉矶", "美国", 34.0522, -118.2437),
        new City("旧金山", "美国", 37.7749, -122.4194),
        new City("温哥华", "加拿大", 49.2827, -123.1207),
        new City("墨西哥城", "墨西哥", 19.4326, -99.1332),
        new City("里约热内卢", "巴西", -22.9068, -43.1729),
        new City("布宜诺斯艾利斯", "阿根廷", -34.6037, -58.3816),
        new City("开罗", "埃及", 30.0444, 31.2357),
        new City("内罗毕", "肯尼亚", -1.2921, 36.8219),
        new City("开普敦", "南非", -33.9249, 18.4241),
        new City("悉尼", "澳大利亚", -33.8688, 151.2093),
        new City("墨尔本", "澳大利亚", -37.8136, 144.9631),
        new City("奥克兰", "新西兰", -36.8509, 174.7645),
    };
    private static final String CITY_PREFERENCES = "wf_home_cache";
    private static final String CITY_CACHE_ID = "city_intro_id";
    private static final String CITY_CACHE_TEXT = "city_intro_text";

    private final MainActivity activity;

    public HomeScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "流浪地";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_HOME;
    }

    @Override
    public String assistantPath() {
        return "/";
    }

    @Override
    public View createView() {
        boolean compact = Ui.isCompact(activity);
        LinearLayout page = Ui.page(activity, 18, 28);

        LinearLayout hero = Ui.column(activity);
        hero.setPadding(
            Ui.dp(activity, compact ? 14 : 18),
            Ui.dp(activity, compact ? 14 : 18),
            Ui.dp(activity, compact ? 14 : 18),
            Ui.dp(activity, compact ? 14 : 18)
        );
        hero.setBackground(Ui.leftAccentCard(Ui.PANEL, Ui.GOLD_LINE, Ui.PRIMARY, activity));
        hero.addView(Ui.eyebrow(activity, "NOCTURNE ARCHIVE · WANDERINGFICTION"));
        TextView brand = Ui.heading(activity, "流浪地", compact ? 24 : 28);
        brand.setPadding(0, Ui.dp(activity, 8), 0, 0);
        hero.addView(brand);
        String greeting = activity.isLoggedIn()
            ? activity.user().optString("username") + "，写一个新开篇，或推进今日进度。"
            : "写一个新开篇，或接力续写已有的故事。";
        TextView subtitle = Ui.text(activity, greeting, 13, Ui.MUTED);
        subtitle.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
        hero.addView(subtitle);

        LinearLayout heroActions = Ui.row(activity);
        if (!activity.isLoggedIn()) {
            Button login = Ui.button(activity, "登录或注册", true);
            login.setOnClickListener(view -> activity.showAuthDialog(null));
            heroActions.addView(login, new LinearLayout.LayoutParams(0, Ui.dp(activity, 42), 1));
        }
        hero.addView(heroActions);
        page.addView(hero);

        // 与网页端首页一致：三大核心入口卡片。
        page.addView(Ui.sectionTitle(activity, "创作入口"));
        page.addView(buildEntryCards());

        if (activity.isLoggedIn()) {
            page.addView(Ui.sectionTitle(activity, "创作工作台"));
            page.addView(buildCreatorWorkspace());
        }

        page.addView(Ui.sectionTitle(activity, "今日城市"));
        page.addView(buildCityPanel());

        page.addView(Ui.sectionTitle(activity, "今日路径"));
        page.addView(FeaturesScreen.moduleGrid(activity, true));

        return Ui.scroll(activity, page);
    }

    /** 首页三大入口：流浪小说 / 练笔工坊 / 人生进度条。 */
    private View buildEntryCards() {
        LinearLayout column = Ui.column(activity);
        entryCard(
            column,
            "流浪小说",
            "接力续写已有的故事，或写一个新开篇",
            Ui.PRIMARY,
            () -> activity.navigate(new NovelScreen(activity))
        );
        column.addView(Ui.space(activity, 8));
        TextView practiceMeta = entryCardWithMeta(
            column,
            "练笔工坊",
            defaultPracticeMeta(),
            Ui.GOLD,
            () -> activity.navigate(new PracticeScreen(activity))
        );
        column.addView(Ui.space(activity, 8));
        entryCard(
            column,
            "人生进度条",
            "主线、支线、日常与生命商店",
            Ui.BLUE,
            () -> activity.requireLogin(() -> activity.navigate(new LifeProgressScreen(activity)))
        );
        loadPracticeOverview(practiceMeta);
        return column;
    }

    private String defaultPracticeMeta() {
        return "AI 出题续写，赚墨滴换站内权益";
    }

    /** 只读聚合 /auth/me?overview=1 的 overview.practice，展示今日练笔进度与墨滴余额。 */
    private void loadPracticeOverview(TextView meta) {
        activity.api().get("/auth/me?overview=1", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject overview = data.optJSONObject("overview");
                JSONObject practice = overview == null ? null : overview.optJSONObject("practice");
                if (practice == null) {
                    meta.setText(defaultPracticeMeta());
                    return;
                }
                int done = practice.optInt("todayCompletedCount", 0);
                int total = practice.optInt("todayDailyTotal", 3);
                String ink = Ui.formatNumber(practice.optInt("inkBalance", 0)) + " 墨滴";
                meta.setText(done > 0
                    ? "今日已练 " + done + " / " + total + " 题 · " + ink
                    : "今日 " + total + " 道新题待续写 · " + ink);
            }

            @Override
            public void onError(String message, int status) {
                meta.setText(defaultPracticeMeta());
            }
        });
    }

    private void entryCard(
        LinearLayout parent,
        String title,
        String detail,
        int accent,
        Runnable action
    ) {
        entryCardWithMeta(parent, title, detail, accent, action);
    }

    private TextView entryCardWithMeta(
        LinearLayout parent,
        String title,
        String detail,
        int accent,
        Runnable action
    ) {
        LinearLayout card = Ui.panel(activity);
        card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, accent, activity));
        card.setClickable(true);
        card.setFocusable(true);
        card.setOnClickListener(view -> action.run());
        card.addView(Ui.heading(activity, title, 16));
        TextView meta = Ui.text(activity, detail, 12, Ui.MUTED);
        meta.setPadding(0, Ui.dp(activity, 4), 0, 0);
        card.addView(meta);
        parent.addView(card);
        return meta;
    }

    private View buildCreatorWorkspace() {
        FrameLayout host = new FrameLayout(activity);
        host.setMinimumHeight(Ui.dp(activity, 120));
        showWorkspaceLoading(host);
        loadCreatorWorkspace(host);
        return host;
    }

    private void showWorkspaceLoading(FrameLayout host) {
        host.removeAllViews();
        TextView loading = Ui.text(activity, "正在整理草稿、任务与今日计划...", 14, Ui.MUTED);
        loading.setGravity(Gravity.CENTER);
        loading.setPadding(
            Ui.dp(activity, 16),
            Ui.dp(activity, 36),
            Ui.dp(activity, 16),
            Ui.dp(activity, 36)
        );
        host.addView(loading, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    private void loadCreatorWorkspace(FrameLayout host) {
        activity.api().get("/creator/workspace", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject workspace = data.optJSONObject("workspace");
                if (workspace == null) {
                    showWorkspaceFailure(host, "工作台数据暂时不可用");
                    return;
                }
                host.removeAllViews();
                host.addView(renderCreatorWorkspace(workspace), new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ));
            }

            @Override
            public void onError(String message, int status) {
                showWorkspaceFailure(host, message);
            }
        });
    }

    private void showWorkspaceFailure(FrameLayout host, String message) {
        host.removeAllViews();
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, message, 13, Ui.MUTED));
        Button retry = Ui.button(activity, "重新加载", false);
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Ui.dp(activity, 42)
        );
        retryParams.topMargin = Ui.dp(activity, 10);
        panel.addView(retry, retryParams);
        retry.setOnClickListener(view -> {
            showWorkspaceLoading(host);
            loadCreatorWorkspace(host);
        });
        host.addView(panel, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
    }

    private View renderCreatorWorkspace(JSONObject workspace) {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));

        JSONObject writingAwards = workspace.optJSONObject("writingAwards");
        if (writingAwards != null) {
            JSONObject equipped = writingAwards.optJSONObject("equippedAward");
            String titleText = equipped != null && !equipped.optString("title").isEmpty()
                ? "写作勋章 · " + equipped.optString("title")
                : "写作勋章 " + writingAwards.optInt("unlockedCount") + "/" + writingAwards.optInt("totalCount", 16);
            String detailText = "累计 " + Ui.formatNumber(writingAwards.optInt("totalWords")) +
                " 字 · 今日 " + Ui.formatNumber(writingAwards.optInt("todayWords")) +
                " 字 · 连更 " + writingAwards.optInt("currentStreak") + " 天";
            addWorkspaceRow(
                panel,
                titleText,
                detailText,
                "勋章墙",
                false,
                () -> activity.navigate(new CreatorCommunityScreen(
                    activity,
                    CreatorCommunityScreen.TAB_PROFILE,
                    true
                ))
            );
        }

        JSONArray activeWriting = ScreenTools.array(workspace, "activeWriting");
        int visibleWriting = Math.min(2, activeWriting.length());
        for (int index = 0; index < visibleWriting; index++) {
            JSONObject writing = activeWriting.optJSONObject(index);
            if (writing == null) continue;
            String projectId = writing.optString("projectId");
            int draftCharacters = writing.optInt("draftCharacterCount");
            String detail = draftCharacters > 0
                ? "续写草稿 " + draftCharacters + " 字 · " +
                    writing.optInt("continuationCount") + " 段正文"
                : writing.optInt("continuationCount") + " 段正文 · 续写权由你持有";
            addWorkspaceRow(
                panel,
                "继续《" + writing.optString("projectName") + "》",
                detail,
                draftCharacters > 0 ? "恢复" : "续写",
                true,
                () -> activity.navigate(
                    new NovelScreen.NovelDetailScreen(activity, projectId, true)
                )
            );
        }
        if (activeWriting.length() == 0) {
            addWorkspaceRow(
                panel,
                "寻找下一棒",
                "浏览连载项目并领取续写权",
                "项目",
                false,
                () -> activity.navigate(new NovelScreen(activity))
            );
        }

        JSONObject opening = workspace.optJSONObject("openingDraft");
        addWorkspaceRow(
            panel,
            opening == null
                ? "开始新的故事"
                : opening.optString("title", "未命名开篇"),
            opening == null
                ? "手写或使用 AI 生成标题与开头"
                : (opening.optString("openingMode").equals("ai") ? "AI 生成" : "手写") +
                    " · 草稿 " + opening.optInt("characterCount") + " 字",
            "开篇",
            opening != null,
            () -> activity.navigate(new NovelScreen(activity, true))
        );

        addWorkspaceRow(
            panel,
            "接力广场",
            "空笔待续等你接力，全站最新段落与追更动态",
            "打开",
            false,
            () -> activity.navigate(new CreatorCommunityScreen(activity))
        );

        TextView lifeMeta = addWorkspaceRowWithMeta(
            panel,
            "人生进度条",
            "正在同步今日清单...",
            "打开",
            false,
            () -> activity.navigate(new LifeProgressScreen(activity))
        );
        // 与网页首页一致：只读聚合今日进度，避免调用 day 接口生成重复日常项或改写清单。
        activity.api().get("/auth/me?overview=1", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject overview = data.optJSONObject("overview");
                JSONObject day = overview == null ? null : overview.optJSONObject("day");
                int todayWords = overview == null ? 0 : overview.optInt("todayWords", 0);
                if (day == null) {
                    lifeMeta.setText("主线、支线、日常与生命商店");
                    return;
                }
                int total = day.optInt("total", 0);
                int done = day.optInt("done", 0);
                String words = todayWords > 0 ? " · 今日已写 " + Ui.formatNumber(todayWords) + " 字" : "";
                lifeMeta.setText(total == 0
                    ? "今日暂无待办" + (words.isEmpty() ? " · 点击添加事项" : words)
                    : "今日已完成 " + done + " / " + total + " 项" + words);
            }

            @Override
            public void onError(String message, int status) {
                lifeMeta.setText("主线、支线、日常与生命商店");
            }
        });

        int unread = workspace.optInt("unreadCount");
        activity.setUnreadCount(unread);
        if (unread > 0) {
            JSONObject notification = ScreenTools.array(workspace, "unreadMessages")
                .optJSONObject(0);
            addWorkspaceRow(
                panel,
                notification == null
                    ? "创作通知"
                    : notification.optString("title", "创作通知"),
                notification == null
                    ? unread + " 条合作或项目通知待处理"
                    : notification.optString("senderName", "系统") + " · " +
                        notification.optString("content"),
                "查看",
                true,
                () -> {
                    if (notification == null) {
                        activity.showRoot(new ProfileScreen(activity));
                    } else {
                        activity.openNotification(notification);
                    }
                }
            );
        }
        return panel;
    }

    private void addWorkspaceRow(
        LinearLayout panel,
        String title,
        String detail,
        String actionLabel,
        boolean primary,
        Runnable action
    ) {
        addWorkspaceRowWithMeta(panel, title, detail, actionLabel, primary, action);
    }

    private TextView addWorkspaceRowWithMeta(
        LinearLayout panel,
        String title,
        String detail,
        String actionLabel,
        boolean primary,
        Runnable action
    ) {
        if (panel.getChildCount() > 0) panel.addView(Ui.divider(activity));
        LinearLayout row = Ui.row(activity);
        row.setPadding(0, Ui.dp(activity, 11), 0, Ui.dp(activity, 11));
        LinearLayout copy = Ui.column(activity);
        TextView heading = Ui.heading(activity, title, 15);
        heading.setMaxLines(2);
        copy.addView(heading);
        TextView meta = Ui.text(activity, detail, 12, Ui.MUTED);
        meta.setMaxLines(2);
        meta.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(meta);
        row.addView(copy, new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1
        ));
        Button button = primary
            ? Ui.smallButton(activity, actionLabel, true)
            : Ui.smallSoftButton(activity, actionLabel);
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Ui.dp(activity, 36)
        );
        buttonParams.leftMargin = Ui.dp(activity, 10);
        row.addView(button, buttonParams);
        button.setOnClickListener(view -> action.run());
        panel.addView(row);
        return meta;
    }

    private View buildCityPanel() {
        City city = dailyCity();
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, Ui.GOLD, activity));

        LinearLayout top = Ui.row(activity);
        TextView cityName = Ui.heading(activity, city.name() + " · " + city.country(), 20);
        top.addView(cityName, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView date = Ui.badge(activity, cityDate(), Ui.GOLD, Ui.SOFT_GOLD);
        top.addView(date);
        panel.addView(top);

        TextView intro = Ui.text(activity, "正在读取今日城市介绍...", 14, Ui.MUTED);
        intro.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 12));
        intro.setLineSpacing(Ui.dp(activity, 5), 1f);
        panel.addView(intro);

        Button map = Ui.button(activity, "在地图中查看", false);
        map.setOnClickListener(view -> {
            String query = city.latitude() + "," + city.longitude() + " (" + city.name() + ")";
            activity.openExternal(Uri.parse(
                "geo:" + city.latitude() + "," + city.longitude() + "?q=" + Uri.encode(query)
            ));
        });
        panel.addView(map);

        String cacheId = dateKey() + "|" + city.name() + "|" + city.country();
        SharedPreferences cache = activity.getSharedPreferences(
            CITY_PREFERENCES,
            Context.MODE_PRIVATE
        );
        if (cacheId.equals(cache.getString(CITY_CACHE_ID, ""))) {
            String cachedIntro = cache.getString(CITY_CACHE_TEXT, "").trim();
            if (!cachedIntro.isEmpty()) {
                intro.setText(cachedIntro);
                intro.setTextColor(Ui.TEXT);
                return panel;
            }
        }

        JSONObject body = new JSONObject();
        try {
            body.put("city", city.name());
            body.put("country", city.country());
            body.put("model", "deepseek-chat");
        } catch (Exception ignored) {
        }
        activity.api().post("/api/city-intro", body, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                String text = data.optString("intro", fallback(city));
                cache.edit()
                    .putString(CITY_CACHE_ID, cacheId)
                    .putString(CITY_CACHE_TEXT, text)
                    .apply();
                intro.setText(text);
                intro.setTextColor(Ui.TEXT);
            }

            @Override
            public void onError(String message, int status) {
                intro.setText(fallback(city));
                intro.setTextColor(Ui.TEXT);
            }
        });
        return panel;
    }

    private City dailyCity() {
        String key = dateKey() + "-wf-daily-city";
        int hash = 0;
        for (int i = 0; i < key.length(); i++) hash = 31 * hash + key.charAt(i);
        int index = Math.floorMod(hash == Integer.MIN_VALUE ? 0 : Math.abs(hash), CITIES.length);
        return CITIES[index];
    }

    private String dateKey() {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return format.format(new Date());
    }

    private String cityDate() {
        SimpleDateFormat format = new SimpleDateFormat("M月d日", Locale.CHINA);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return format.format(new Date());
    }

    private String fallback(City city) {
        return city.name() + "是一座在历史与现代交汇中持续生长的城市。沿着本地人的生活动线步行，"
            + "可以从街区、饮食与公共空间中感受它鲜明的地方气质，也会看见它在晨昏之间不同的表情。";
    }
}
