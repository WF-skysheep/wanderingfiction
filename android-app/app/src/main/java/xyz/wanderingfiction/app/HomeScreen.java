package xyz.wanderingfiction.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.ImageView;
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

        LinearLayout intro = Ui.row(activity);
        LinearLayout introText = Ui.column(activity);
        if (!compact) {
            TextView brand = Ui.heading(activity, "流浪地", 28);
            introText.addView(brand);
        }
        String greeting = activity.isLoggedIn()
            ? activity.user().optString("username") + "，今天想从哪里开始？"
            : "把故事、计划与生活收进同一个地方";
        TextView subtitle = compact
            ? Ui.heading(activity, greeting, 14)
            : Ui.text(activity, greeting, 14, Ui.MUTED);
        subtitle.setPadding(0, compact ? 0 : Ui.dp(activity, 6), 0, 0);
        introText.addView(subtitle);
        intro.addView(introText, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (!activity.isLoggedIn()) {
            Button login = Ui.button(activity, "登录", false);
            login.setOnClickListener(view -> activity.showAuthDialog(null));
            intro.addView(login);
        }
        page.addView(intro);

        if (activity.isLoggedIn()) {
            page.addView(Ui.sectionTitle(activity, "创作工作台"));
            page.addView(buildCreatorWorkspace());
        }

        page.addView(Ui.sectionTitle(activity, "今日城市"));
        page.addView(buildCityPanel());

        page.addView(Ui.sectionTitle(activity, "今日路径"));
        page.addView(buildFlowSummary());

        return Ui.scroll(activity, page);
    }

    private View buildFlowSummary() {
        FrameLayout host = new FrameLayout(activity);
        host.setMinimumHeight(Ui.dp(activity, 150));
        host.addView(Ui.text(activity, "正在读取六个功能的关联进度...", 13, Ui.MUTED));
        activity.api().get("/flow/summary", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject flow = data.optJSONObject("flow");
                if (flow == null) {
                    showFlowFailure(host);
                    return;
                }
                host.removeAllViews();
                host.addView(renderFlowSummary(flow));
            }

            @Override
            public void onError(String message, int status) {
                showFlowFailure(host);
            }
        });
        return host;
    }

    private void showFlowFailure(FrameLayout host) {
        host.removeAllViews();
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, "登录后可看到你的关联进度。", 13, Ui.MUTED));
        Button open = Ui.button(activity, "查看六个功能", false);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Ui.dp(activity, 42)
        );
        params.topMargin = Ui.dp(activity, 10);
        panel.addView(open, params);
        open.setOnClickListener(view -> activity.showRoot(new FeaturesScreen(activity)));
        host.addView(panel);
    }

    private View renderFlowSummary(JSONObject flow) {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.background(
            Color.rgb(250, 252, 251),
            Color.rgb(204, 219, 211),
            8,
            activity
        ));
        panel.addView(Ui.heading(activity, "参考 → 设定 → 试演 → 创作 → 行动 → 整理", 16));
        JSONObject focus = flow.optJSONObject("focusProject");
        String focusText = focus == null
            ? "先从图书馆找参考，或直接建立第一本世界书。"
            : "当前作品：《" + focus.optString("name") + "》 · " +
                focus.optInt("worldbookCount") + " 本世界书 · " +
                focus.optInt("openTaskCount") + " 项待办";
        TextView detail = Ui.text(activity, focusText, 12, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 12));
        panel.addView(detail);

        GridLayout grid = new GridLayout(activity);
        grid.setColumnCount(Ui.isCompact(activity) ? 1 : 2);
        JSONArray steps = ScreenTools.array(flow, "steps");
        for (int i = 0; i < steps.length(); i++) {
            JSONObject step = steps.optJSONObject(i);
            if (step == null) continue;
            String id = step.optString("id");
            LinearLayout item = Ui.row(activity);
            item.setGravity(Gravity.CENTER_VERTICAL);
            item.setPadding(Ui.dp(activity, 9), Ui.dp(activity, 8), Ui.dp(activity, 9), Ui.dp(activity, 8));
            item.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 7, activity));
            TextView number = Ui.badge(activity, String.format(Locale.CHINA, "%02d", i + 1), Ui.PRIMARY, Ui.SOFT_GREEN);
            item.addView(number);
            LinearLayout copy = Ui.column(activity);
            copy.setPadding(Ui.dp(activity, 8), 0, 0, 0);
            copy.addView(Ui.heading(activity, step.optString("label"), 13));
            copy.addView(Ui.text(activity, step.optString("phase") + " · " + step.optString("detail"), 11, Ui.MUTED));
            item.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            item.setOnClickListener(view -> openFlowStep(id));
            GridLayout.LayoutParams params = new GridLayout.LayoutParams();
            params.width = 0;
            params.height = ViewGroup.LayoutParams.WRAP_CONTENT;
            params.columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f);
            params.setMargins(Ui.dp(activity, 3), Ui.dp(activity, 3), Ui.dp(activity, 3), Ui.dp(activity, 3));
            grid.addView(item, params);
        }
        panel.addView(grid);
        return panel;
    }

    private void openFlowStep(String id) {
        switch (id) {
            case "library" -> activity.navigate(new LibraryScreen(activity));
            case "worldbook" -> activity.requireLogin(() -> activity.navigate(new WorldbookScreen(activity)));
            case "tavern" -> activity.openTavern();
            case "novel" -> activity.requireLogin(() -> activity.navigate(new NovelScreen(activity)));
            case "paca" -> activity.requireLogin(() -> activity.navigate(new PacaScreen(activity)));
            case "keeper" -> activity.requireLogin(() -> activity.navigate(new KeeperScreen(activity)));
            default -> activity.showRoot(new FeaturesScreen(activity));
        }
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
        panel.setBackground(Ui.background(
            Color.rgb(250, 252, 251),
            Color.rgb(204, 219, 211),
            8,
            activity
        ));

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

        int assignedTaskCount = workspace.optInt("assignedTaskCount");
        JSONArray assignedTasks = ScreenTools.array(workspace, "assignedTasks");
        JSONObject firstTask = assignedTasks.optJSONObject(0);
        if (firstTask != null) {
            String projectId = firstTask.optString("projectId");
            String projectName = firstTask.optString("projectName");
            addWorkspaceRow(
                panel,
                firstTask.optString("title", "协作任务"),
                assignedTaskCount + " 项待推进 · 《" + projectName + "》",
                "任务",
                true,
                () -> activity.navigate(new NovelScreen.CollaborationScreen(
                    activity,
                    projectId,
                    projectName,
                    NovelScreen.CollaborationScreen.TAB_TASKS
                ))
            );
        } else {
            addWorkspaceRow(
                panel,
                "协作任务",
                "当前没有分配给你的待办任务",
                "社区",
                false,
                () -> activity.navigate(new CreatorCommunityScreen(
                    activity,
                    CreatorCommunityScreen.TAB_COLLABORATION
                ))
            );
        }

        JSONObject todayPaca = workspace.optJSONObject("todayPaca");
        JSONObject totals = todayPaca == null ? null : todayPaca.optJSONObject("totals");
        int actualScore = totals == null ? 0 : totals.optInt("actualScore");
        int plannedScore = totals == null ? 0 : totals.optInt("plannedScore");
        int taskCount = totals == null ? 0 : totals.optInt("taskCount");
        JSONObject activeTimer = todayPaca == null ? null : todayPaca.optJSONObject("activeTimer");
        addWorkspaceRow(
            panel,
            activeTimer == null
                ? "今日 PACA"
                : "正在进行：" + activeTimer.optString("taskTitle"),
            actualScore + " / " + plannedScore + " 分 · " + taskCount + " 项任务",
            "PACA",
            activeTimer != null,
            () -> activity.navigate(new PacaScreen(activity))
        );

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
        Button button = Ui.button(activity, actionLabel, primary);
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Ui.dp(activity, 42)
        );
        buttonParams.leftMargin = Ui.dp(activity, 10);
        row.addView(button, buttonParams);
        button.setOnClickListener(view -> action.run());
        panel.addView(row);
    }

    private View buildCityPanel() {
        City city = dailyCity();
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.background(Color.rgb(236, 242, 239), Color.rgb(204, 219, 211), 8, activity));

        LinearLayout top = Ui.row(activity);
        TextView cityName = Ui.heading(activity, city.name() + " · " + city.country(), 21);
        top.addView(cityName, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView date = Ui.badge(activity, cityDate(), Ui.PRIMARY_DARK, Color.rgb(218, 234, 226));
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
