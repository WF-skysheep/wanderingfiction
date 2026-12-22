package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.text.Editable;
import android.text.InputFilter;
import android.text.TextWatcher;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 练笔工坊：今日练笔 / 档案成长 / 墨滴商城 / 墨滴流水四个主标签。
 * 全部颜色走 Ui.* 动态令牌，随全端 6 套主题切换；未登录时展示引导门禁。
 */
public final class PracticeScreen implements AppScreen {
    static final int TAB_WRITE = 0;
    static final int TAB_HISTORY = 1;
    static final int TAB_STORE = 2;
    static final int TAB_LEDGER = 3;

    private static final String[] TAB_LABELS = {"今日练笔", "档案成长", "墨滴商城", "墨滴流水"};
    private static final String[] DIMENSION_KEYS = {
        "coherence", "focus", "imagery", "emotion", "pacing"
    };
    private static final String[] DIMENSION_LABELS = {
        "衔接与逻辑", "专项达成", "画面细节", "人物情绪", "语言节奏"
    };
    private static final String[] BUILTIN_THEME_KEYS = {"night", "paper"};
    private static final String[] BUILTIN_THEME_TITLES = {"暗夜活字", "日间纸色"};
    private static final int PAGE_SIZE = 20;
    static final String DRAFT_PREFERENCES = "wf_practice_drafts";
    static final int MIN_EFFECTIVE_CHARS = 100;
    static final int MAX_EFFECTIVE_CHARS = 1500;
    static final int MAX_RAW_CHARS = 4000;
    static final int MAX_INSPIRATION_LENGTH = 120;
    static final int MAX_ATTEMPTS = 3;

    private final MainActivity activity;
    private final int initialTab;
    private FrameLayout host;
    private int activeTab;

    private JSONObject home;
    private boolean homeLoading;
    private String homeError;

    private JSONObject historyStats;
    private JSONArray historyItems = new JSONArray();
    private int historyOffset;
    private boolean historyHasMore;
    private boolean historyLoading;
    private String historyError;

    private JSONObject store;
    private boolean storeLoading;
    private String storeError;
    private String selectedBoostProjectId = "";
    private Spinner boostSpinner;
    private LinearLayout boostControlsHost;

    private JSONArray ledgerItems = new JSONArray();
    private int ledgerOffset;
    private boolean ledgerHasMore;
    private boolean ledgerLoading;
    private String ledgerError;

    private String pendingSkillKey = "";

    public PracticeScreen(MainActivity activity) {
        this(activity, TAB_WRITE);
    }

    PracticeScreen(MainActivity activity, int tab) {
        this.activity = activity;
        this.initialTab = Math.max(TAB_WRITE, Math.min(TAB_LEDGER, tab));
        this.activeTab = this.initialTab;
    }

    @Override
    public String title() {
        return "练笔工坊";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_PRACTICE;
    }

    @Override
    public String assistantPath() {
        return "/practice.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        if (!activity.isLoggedIn()) {
            host.addView(Ui.scroll(activity, buildLoginGate()));
            return host;
        }
        selectTab(activeTab);
        return host;
    }

    // ------------------------------------------------------------------
    // 骨架
    // ------------------------------------------------------------------

    private void selectTab(int tab) {
        activeTab = Math.max(TAB_WRITE, Math.min(TAB_LEDGER, tab));
        switch (activeTab) {
            case TAB_HISTORY:
                if (historyStats == null && !historyLoading) loadHistory(true);
                break;
            case TAB_STORE:
                if (store == null && !storeLoading) loadStore();
                break;
            case TAB_LEDGER:
                if (ledgerItems.length() == 0 && !ledgerLoading) loadLedger(true);
                break;
            default:
                if (home == null && !homeLoading) loadHome();
                break;
        }
        render();
    }

    private void render() {
        if (host == null) return;
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 14, 30);
        page.addView(buildHeader());
        page.addView(Ui.space(activity, 8));
        page.addView(buildTabs());
        page.addView(Ui.space(activity, 4));
        if (activeTab == TAB_HISTORY) {
            renderHistoryTab(page);
        } else if (activeTab == TAB_STORE) {
            renderStoreTab(page);
        } else if (activeTab == TAB_LEDGER) {
            renderLedgerTab(page);
        } else {
            renderWriteTab(page);
        }
        host.addView(Ui.scroll(activity, page));
    }

    private View buildLoginGate() {
        LinearLayout page = Ui.page(activity, 18, 28);
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        panel.addView(Ui.eyebrow(activity, "PRACTICE ATELIER"));
        panel.addView(Ui.heading(activity, "登录后开启练笔工坊", 21));
        String[] points = {
            "每日三道精选题 + 题材 × 专项 × 难度自选出题",
            "AI 五维批改与改稿复评，最多三稿对比",
            "墨滴独立积分，无上限，可长期累积",
            "四大站内权益：限定皮肤 / 限定称号 / 名片装扮 / 作品限时置顶"
        };
        for (String point : points) {
            TextView line = Ui.text(activity, "· " + point, 14, Ui.MUTED);
            line.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(line);
        }
        Button login = Ui.button(activity, "登录或注册", true);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        );
        params.topMargin = Ui.dp(activity, 18);
        panel.addView(login, params);
        login.setOnClickListener(view -> activity.showAuthDialog(null));
        page.addView(panel);
        return page;
    }

    private View buildHeader() {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        LinearLayout top = Ui.row(activity);
        LinearLayout copy = Ui.column(activity);
        copy.addView(Ui.eyebrow(activity, "PRACTICE ATELIER"));
        TextView heading = Ui.heading(activity, "练笔工坊", 20);
        heading.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(heading);
        String who = activity.user() == null ? "" : activity.user().optString("username");
        TextView whoami = Ui.text(activity, "当前账号：" + who, 12, Ui.MUTED);
        whoami.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(whoami);
        top.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        int balance = home != null ? home.optInt("inkBalance", activity.inkBalance()) : activity.inkBalance();
        Button ink = Ui.smallSoftButton(activity, "墨滴 " + Ui.formatNumber(balance));
        ink.setOnClickListener(view -> selectTab(TAB_STORE));
        top.addView(ink);
        panel.addView(top);

        TextView usage = Ui.text(activity, buildUsageText(), 12, Ui.MUTED);
        usage.setPadding(0, Ui.dp(activity, 8), 0, 0);
        panel.addView(usage);
        return panel;
    }

    private String buildUsageText() {
        JSONObject usage = home == null ? null : home.optJSONObject("dailyAiUsage");
        if (usage == null) return "今日 AI 评改余量：登录后同步";
        return "今日已评 " + usage.optInt("gradesUsed", 0) + " / " + usage.optInt("gradesLimit", 30);
    }

    private View buildTabs() {
        LinearLayout row = Ui.row(activity);
        for (int index = 0; index < TAB_LABELS.length; index++) {
            final int tab = index;
            boolean selected = index == activeTab;
            Button button = Ui.smallButton(activity, TAB_LABELS[index], selected);
            button.setPadding(Ui.dp(activity, 2), 0, Ui.dp(activity, 2), 0);
            button.setOnClickListener(view -> selectTab(tab));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 40), 1
            );
            if (index > 0) params.leftMargin = Ui.dp(activity, 6);
            row.addView(button, params);
        }
        return row;
    }

    private LinearLayout.LayoutParams fullButton(int topMarginDp) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        params.topMargin = Ui.dp(activity, topMarginDp);
        return params;
    }

    private void addBadge(LinearLayout row, String value, int foreground, int background, boolean first) {
        if (value == null || value.trim().isEmpty()) return;
        TextView badge = Ui.badge(activity, value, foreground, background);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        if (!first) params.leftMargin = Ui.dp(activity, 6);
        row.addView(badge, params);
    }

    private View loadingBlock() {
        TextView text = Ui.text(activity, "正在读取...", 14, Ui.MUTED);
        text.setPadding(0, Ui.dp(activity, 24), 0, Ui.dp(activity, 24));
        return text;
    }

    private void addErrorBlock(LinearLayout page, String title, String message, Runnable retry) {
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, title + "：" + message, 13, Ui.RED));
        Button button = Ui.button(activity, "重试", false);
        panel.addView(button, fullButton(10));
        button.setOnClickListener(view -> retry.run());
        page.addView(panel);
    }

    // ------------------------------------------------------------------
    // 数据加载
    // ------------------------------------------------------------------

    private void loadHome() {
        homeLoading = true;
        homeError = null;
        activity.api().getPracticeHome(new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                homeLoading = false;
                home = data;
                activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                render();
            }

            @Override
            public void onError(String message, int status) {
                homeLoading = false;
                homeError = message;
                render();
            }
        });
    }

    private void loadHistory(final boolean reset) {
        if (historyLoading) return;
        historyLoading = true;
        if (reset) {
            historyError = null;
            historyOffset = 0;
        }
        final int offset = reset ? 0 : historyOffset;
        activity.api().getPracticeHistory(PAGE_SIZE, offset, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                historyLoading = false;
                historyStats = data.optJSONObject("stats");
                JSONArray items = ScreenTools.array(data, "items");
                if (reset) {
                    historyItems = items;
                } else {
                    for (int i = 0; i < items.length(); i++) {
                        historyItems.put(items.optJSONObject(i));
                    }
                }
                historyOffset = offset + items.length();
                historyHasMore = data.optBoolean("hasMore", false);
                render();
            }

            @Override
            public void onError(String message, int status) {
                historyLoading = false;
                historyError = message;
                render();
            }
        });
    }

    private void loadStore() {
        storeLoading = true;
        storeError = null;
        activity.api().getInkStore("", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                storeLoading = false;
                store = data;
                JSONObject account = data.optJSONObject("account");
                if (account != null) {
                    activity.setInkBalance(account.optInt("balance", activity.inkBalance()));
                }
                render();
            }

            @Override
            public void onError(String message, int status) {
                storeLoading = false;
                storeError = message;
                render();
            }
        });
    }

    private void loadLedger(final boolean reset) {
        if (ledgerLoading) return;
        ledgerLoading = true;
        if (reset) {
            ledgerError = null;
            ledgerOffset = 0;
        }
        final int offset = reset ? 0 : ledgerOffset;
        activity.api().getInkLedger(PAGE_SIZE, offset, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                ledgerLoading = false;
                JSONArray items = ScreenTools.array(data, "items");
                if (reset) {
                    ledgerItems = items;
                } else {
                    for (int i = 0; i < items.length(); i++) {
                        ledgerItems.put(items.optJSONObject(i));
                    }
                }
                ledgerOffset = offset + items.length();
                ledgerHasMore = data.optBoolean("hasMore", false);
                render();
            }

            @Override
            public void onError(String message, int status) {
                ledgerLoading = false;
                ledgerError = message;
                render();
            }
        });
    }

    // ------------------------------------------------------------------
    // 标签 1：今日练笔
    // ------------------------------------------------------------------

    private void renderWriteTab(LinearLayout page) {
        if (homeLoading && home == null) {
            page.addView(loadingBlock());
            return;
        }
        if (homeError != null && home == null) {
            addErrorBlock(page, "练笔工坊读取失败", homeError, this::loadHome);
            return;
        }
        if (home == null) {
            page.addView(loadingBlock());
            return;
        }

        page.addView(Ui.sectionTitle(activity, "每日精选三题"));
        if (home.optBoolean("dailyUnavailable", false)) {
            LinearLayout panel = Ui.panel(activity);
            panel.addView(Ui.text(activity, "今日题目暂时生成失败，稍后可重新加载。", 13, Ui.GOLD));
            Button retry = Ui.button(activity, "重新加载今日题目", false);
            panel.addView(retry, fullButton(10));
            retry.setOnClickListener(view -> loadHome());
            page.addView(panel);
        }
        JSONArray daily = ScreenTools.array(home, "dailyPrompts");
        if (daily.length() == 0 && !home.optBoolean("dailyUnavailable", false)) {
            page.addView(Ui.empty(activity, "今日题目还在准备中", "稍后下拉重试或先自选出一道题"));
        }
        for (int i = 0; i < daily.length(); i++) {
            JSONObject item = daily.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 8));
            page.addView(promptCard(item));
        }

        page.addView(Ui.sectionTitle(activity, "自由自选出题"));
        page.addView(buildCustomForm());

        page.addView(Ui.sectionTitle(activity, "最近自选题"));
        JSONArray custom = ScreenTools.array(home, "recentCustomPrompts");
        if (custom.length() == 0) {
            page.addView(Ui.empty(activity, "还没有自选题", "选好题材、专项与难度后生成一道专属题"));
        }
        for (int i = 0; i < custom.length(); i++) {
            JSONObject item = custom.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 8));
            page.addView(promptCard(item));
        }
    }

    private View promptCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        panel.setClickable(true);
        panel.setFocusable(true);
        panel.setOnClickListener(view -> activity.navigate(
            new PracticeSessionScreen(activity, item.optString("id"))
        ));

        LinearLayout top = Ui.row(activity);
        TextView title = Ui.heading(activity, item.optString("title", "未命名题目"), 16);
        title.setMaxLines(2);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(statusBadge(item.optString("status")));
        panel.addView(top);

        LinearLayout tags = Ui.row(activity);
        tags.setPadding(0, Ui.dp(activity, 6), 0, 0);
        addBadge(tags, item.optString("genreLabel"), Ui.BLUE, Ui.SOFT_BLUE, true);
        addBadge(tags, item.optString("skillLabel"), Ui.GOLD, Ui.SOFT_GOLD, false);
        addBadge(tags, item.optString("difficultyLabel"), Ui.PRIMARY_INK, Ui.PRIMARY_SOFT, false);
        panel.addView(tags);

        String passage = ScreenTools.string(item, "passage");
        String excerpt = passage.length() > 96 ? passage.substring(0, 96) + "…" : passage;
        TextView quote = Ui.text(activity, excerpt, 13, Ui.MUTED);
        quote.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
        quote.setLineSpacing(Ui.dp(activity, 4), 1f);
        panel.addView(quote);

        JSONObject session = item.optJSONObject("session");
        int best = session == null ? 0 : session.optInt("bestScore", 0);
        int ink = session == null ? 0 : session.optInt("totalInkAwarded", 0);
        int attempts = session == null ? 0 : session.optInt("attemptCount", 0);
        String meta = attempts > 0
            ? "已提交 " + attempts + " 稿 · 最高 " + best + " 分 · 已获 " + ink + " 墨滴"
            : "尚未提交 · 墨滴倍率 ×" + difficultyMultiplier(item.optString("difficulty"));
        panel.addView(Ui.text(activity, meta, 12, Ui.MUTED));
        return panel;
    }

    private TextView statusBadge(String status) {
        if ("transferred".equals(status)) return Ui.badge(activity, "已转开篇", Ui.GOLD, Ui.SOFT_GOLD);
        if ("graded".equals(status)) return Ui.badge(activity, "已评", Ui.OK, Ui.SOFT_OK);
        if ("draft".equals(status)) return Ui.badge(activity, "草稿", Ui.BLUE, Ui.SOFT_BLUE);
        return Ui.badge(activity, "待练", Ui.MUTED, Ui.SURFACE_2);
    }

    private View buildCustomForm() {
        LinearLayout panel = Ui.panel(activity);
        JSONObject catalogs = home.optJSONObject("catalogs");
        JSONArray genres = catalogs == null ? new JSONArray() : ScreenTools.array(catalogs, "genres");
        JSONArray skills = catalogs == null ? new JSONArray() : ScreenTools.array(catalogs, "skills");
        JSONArray difficulties = catalogs == null
            ? new JSONArray()
            : ScreenTools.array(catalogs, "difficulties");

        final List<String> genreKeys = new ArrayList<>();
        final List<String> genreLabels = new ArrayList<>();
        for (int i = 0; i < genres.length(); i++) {
            JSONObject item = genres.optJSONObject(i);
            if (item == null) continue;
            genreKeys.add(item.optString("key"));
            genreLabels.add(item.optString("label"));
        }
        final List<String> skillKeys = new ArrayList<>();
        final List<String> skillLabels = new ArrayList<>();
        for (int i = 0; i < skills.length(); i++) {
            JSONObject item = skills.optJSONObject(i);
            if (item == null) continue;
            skillKeys.add(item.optString("key"));
            skillLabels.add(item.optString("label"));
        }
        final List<String> difficultyKeys = new ArrayList<>();
        final List<String> difficultyLabels = new ArrayList<>();
        for (int i = 0; i < difficulties.length(); i++) {
            JSONObject item = difficulties.optJSONObject(i);
            if (item == null) continue;
            difficultyKeys.add(item.optString("key"));
            difficultyLabels.add(item.optString("label") + " · 墨滴 ×" + item.optDouble("inkMultiplier", 1.0));
        }
        if (genreKeys.isEmpty() || skillKeys.isEmpty() || difficultyKeys.isEmpty()) {
            panel.addView(Ui.text(activity, "出题目录暂时不可用，请稍后重试。", 13, Ui.MUTED));
            return panel;
        }

        panel.addView(Ui.label(activity, "题材流派"));
        final Spinner genreSpinner = Ui.darkSpinner(activity, genreLabels);
        panel.addView(genreSpinner);

        panel.addView(Ui.label(activity, "训练专项"));
        final Spinner skillSpinner = Ui.darkSpinner(activity, skillLabels);
        panel.addView(skillSpinner);
        int preselect = skillKeys.indexOf(pendingSkillKey);
        if (preselect >= 0) skillSpinner.setSelection(preselect);

        panel.addView(Ui.label(activity, "难度"));
        final Spinner difficultySpinner = Ui.darkSpinner(activity, difficultyLabels);
        panel.addView(difficultySpinner);

        panel.addView(Ui.label(activity, "一句话灵感（可选，最多 " + MAX_INSPIRATION_LENGTH + " 字）"));
        final EditText inspiration = Ui.input(activity, "想让题目围绕什么展开？", false);
        inspiration.setFilters(new InputFilter[]{new InputFilter.LengthFilter(MAX_INSPIRATION_LENGTH)});
        panel.addView(inspiration);

        final Button generate = Ui.button(activity, "AI 生成专属题", true);
        panel.addView(generate, fullButton(12));
        generate.setOnClickListener(view -> {
            int genreIndex = Math.max(0, genreSpinner.getSelectedItemPosition());
            int skillIndex = Math.max(0, skillSpinner.getSelectedItemPosition());
            int difficultyIndex = Math.max(0, difficultySpinner.getSelectedItemPosition());
            final String label = "AI 生成专属题";
            Ui.setBusy(generate, true, label);
            activity.api().createCustomPracticePrompt(
                genreKeys.get(genreIndex),
                skillKeys.get(skillIndex),
                difficultyKeys.get(difficultyIndex),
                inspiration.getText().toString().trim(),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.setBusy(generate, false, label);
                        pendingSkillKey = "";
                        Ui.toast(activity, "专属题目已生成");
                        home = null;
                        loadHome();
                        JSONObject prompt = data.optJSONObject("prompt");
                        if (prompt != null) {
                            activity.navigate(new PracticeSessionScreen(activity, prompt.optString("id")));
                        }
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(generate, false, label);
                        Ui.toast(activity, status == 503
                            ? "AI 出题服务暂时繁忙，请稍后重试"
                            : message);
                    }
                }
            );
        });
        return panel;
    }

    static double difficultyMultiplier(String difficulty) {
        if ("challenge".equals(difficulty)) return 1.5;
        if ("intermediate".equals(difficulty)) return 1.2;
        return 1.0;
    }

    // ------------------------------------------------------------------
    // 标签 2：档案成长
    // ------------------------------------------------------------------

    private void renderHistoryTab(LinearLayout page) {
        if (historyLoading && historyStats == null) {
            page.addView(loadingBlock());
            return;
        }
        if (historyError != null && historyStats == null) {
            addErrorBlock(page, "练笔档案读取失败", historyError, () -> loadHistory(true));
            return;
        }
        JSONObject stats = historyStats == null ? new JSONObject() : historyStats;

        page.addView(Ui.sectionTitle(activity, "练笔总览"));
        LinearLayout overview = Ui.panel(activity);
        LinearLayout row1 = Ui.row(activity);
        row1.addView(statTile("累计题数", String.valueOf(stats.optInt("totalSessions", 0))), halfParams(false));
        row1.addView(statTile("提交稿次", String.valueOf(stats.optInt("totalAttempts", 0))), halfParams(true));
        overview.addView(row1);
        overview.addView(Ui.space(activity, 8));
        LinearLayout row2 = Ui.row(activity);
        row2.addView(statTile("平均分", String.valueOf(stats.optDouble("avgScore", 0))), halfParams(false));
        row2.addView(statTile("最高分", String.valueOf(stats.optInt("bestScore", 0))), halfParams(true));
        overview.addView(row2);
        overview.addView(Ui.space(activity, 8));
        LinearLayout row3 = Ui.row(activity);
        row3.addView(statTile("累计练笔墨滴", Ui.formatNumber(stats.optInt("totalInkFromPractice", 0))), halfParams(false));
        row3.addView(statTile("历史记录", String.valueOf(historyItems.length())), halfParams(true));
        overview.addView(row3);
        page.addView(overview);

        page.addView(Ui.sectionTitle(activity, "五维能力均分"));
        LinearLayout dims = Ui.panel(activity);
        JSONObject avg = stats.optJSONObject("avgDimensions");
        String weakest = ScreenTools.string(stats, "weakestDimension");
        for (int i = 0; i < DIMENSION_KEYS.length; i++) {
            String key = DIMENSION_KEYS[i];
            double value = avg == null ? 0 : avg.optDouble(key, 0);
            boolean weak = key.equals(weakest);
            LinearLayout line = Ui.column(activity);
            line.setPadding(0, i == 0 ? 0 : Ui.dp(activity, 10), 0, 0);
            LinearLayout head = Ui.row(activity);
            TextView name = Ui.text(activity, DIMENSION_LABELS[i], 13, weak ? Ui.GOLD : Ui.TEXT);
            head.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            head.addView(Ui.text(activity, String.valueOf(value), 13, weak ? Ui.GOLD : Ui.MUTED));
            line.addView(head);
            View track = Ui.progressTrack(activity, (int) Math.round(value), weak ? Ui.GOLD : Ui.PRIMARY_INK);
            LinearLayout.LayoutParams trackParams = (LinearLayout.LayoutParams) track.getLayoutParams();
            trackParams.topMargin = Ui.dp(activity, 5);
            line.addView(track);
            dims.addView(line);
        }
        if (!weakest.isEmpty()) {
            TextView tip = Ui.text(
                activity,
                "当前最需提升：" + dimensionLabel(weakest),
                13,
                Ui.GOLD
            );
            tip.setPadding(0, Ui.dp(activity, 12), 0, 0);
            dims.addView(tip);
            Button focus = Ui.button(activity, "针对该弱项出一题", true);
            dims.addView(focus, fullButton(10));
            focus.setOnClickListener(view -> {
                pendingSkillKey = skillKeyForDimension(weakest);
                selectTab(TAB_WRITE);
            });
        }
        page.addView(dims);

        page.addView(Ui.sectionTitle(activity, "近期得分走势"));
        JSONArray trend = ScreenTools.array(stats, "recentTrend");
        if (trend.length() == 0) {
            page.addView(Ui.empty(activity, "还没有提交记录", "完成第一道题后这里会出现走势"));
        } else {
            LinearLayout trendPanel = Ui.panel(activity);
            for (int i = 0; i < trend.length(); i++) {
                JSONObject item = trend.optJSONObject(i);
                if (item == null) continue;
                if (i > 0) trendPanel.addView(Ui.divider(activity));
                LinearLayout line = Ui.row(activity);
                line.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                LinearLayout copy = Ui.column(activity);
                copy.addView(Ui.text(activity, item.optString("promptTitle", "练笔"), 13, Ui.TEXT));
                copy.addView(Ui.text(
                    activity,
                    "第 " + item.optInt("attemptNo", 1) + " 稿 · " + ScreenTools.shortDate(item.optString("createdAt")),
                    11,
                    Ui.MUTED
                ));
                line.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                line.addView(Ui.badge(
                    activity,
                    item.optInt("score", 0) + " 分 · " + item.optString("grade", "D"),
                    Ui.GOLD,
                    Ui.SOFT_GOLD
                ));
                trendPanel.addView(line);
            }
            page.addView(trendPanel);
        }

        page.addView(Ui.sectionTitle(activity, "练笔历史"));
        if (historyItems.length() == 0) {
            page.addView(Ui.empty(activity, "暂无练笔历史", "去今日练笔写第一道题"));
        }
        for (int i = 0; i < historyItems.length(); i++) {
            JSONObject item = historyItems.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 8));
            page.addView(promptCard(item));
        }
        if (historyHasMore) {
            Button more = Ui.button(activity, historyLoading ? "加载中..." : "加载更多", false);
            more.setEnabled(!historyLoading);
            page.addView(more, fullButton(10));
            more.setOnClickListener(view -> loadHistory(false));
        }
    }

    private View statTile(String label, String value) {
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, label, 12, Ui.MUTED));
        TextView number = Ui.heading(activity, value, 17);
        number.setPadding(0, Ui.dp(activity, 5), 0, 0);
        panel.addView(number);
        return panel;
    }

    private LinearLayout.LayoutParams halfParams(boolean right) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        );
        if (right) params.leftMargin = Ui.dp(activity, 8);
        return params;
    }

    private static String dimensionLabel(String key) {
        for (int i = 0; i < DIMENSION_KEYS.length; i++) {
            if (DIMENSION_KEYS[i].equals(key)) return DIMENSION_LABELS[i];
        }
        return key;
    }

    private static String skillKeyForDimension(String key) {
        if ("imagery".equals(key)) return "sensory";
        if ("emotion".equals(key)) return "emotion";
        if ("pacing".equals(key)) return "pacing";
        return "general";
    }

    // ------------------------------------------------------------------
    // 标签 3：墨滴商城
    // ------------------------------------------------------------------

    private void renderStoreTab(LinearLayout page) {
        if (storeLoading && store == null) {
            page.addView(loadingBlock());
            return;
        }
        if (storeError != null && store == null) {
            addErrorBlock(page, "墨滴商城读取失败", storeError, this::loadStore);
            return;
        }
        if (store == null) {
            page.addView(loadingBlock());
            return;
        }

        JSONObject account = store.optJSONObject("account");
        JSONObject catalog = store.optJSONObject("catalog");
        JSONArray unlocked = ScreenTools.array(store, "unlockedKeys");
        JSONObject preferences = store.optJSONObject("preferences");

        page.addView(Ui.sectionTitle(activity, "墨滴账户"));
        LinearLayout accountPanel = Ui.panel(activity);
        accountPanel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        LinearLayout row = Ui.row(activity);
        row.addView(statTile("当前余额", Ui.formatNumber(account == null ? 0 : account.optInt("balance", 0))), halfParams(false));
        row.addView(statTile("累计获得", Ui.formatNumber(account == null ? 0 : account.optInt("totalEarned", 0))), halfParams(true));
        accountPanel.addView(row);
        accountPanel.addView(Ui.space(activity, 8));
        LinearLayout row2 = Ui.row(activity);
        row2.addView(statTile("累计消耗", Ui.formatNumber(account == null ? 0 : account.optInt("totalSpent", 0))), halfParams(false));
        row2.addView(statTile("已解锁权益", String.valueOf(unlocked.length())), halfParams(true));
        accountPanel.addView(row2);
        page.addView(accountPanel);

        page.addView(Ui.sectionTitle(activity, "全站主题皮肤"));
        page.addView(Ui.text(activity, "内置两套免费主题，限定皮肤解锁后永久可用并随账号跨设备同步。", 12, Ui.MUTED));
        for (int i = 0; i < BUILTIN_THEME_KEYS.length; i++) {
            if (i > 0) page.addView(Ui.space(activity, 8));
            page.addView(themeCard(BUILTIN_THEME_KEYS[i], BUILTIN_THEME_TITLES[i], "内置免费主题", 0, true));
        }
        JSONArray themes = catalog == null ? new JSONArray() : ScreenTools.array(catalog, "themes");
        for (int i = 0; i < themes.length(); i++) {
            JSONObject item = themes.optJSONObject(i);
            if (item == null) continue;
            page.addView(Ui.space(activity, 8));
            page.addView(themeCard(
                item.optString("key"),
                item.optString("title"),
                item.optString("description"),
                item.optInt("costInk", 0),
                containsKey(unlocked, item.optString("key"))
            ));
        }

        page.addView(Ui.sectionTitle(activity, "限定练笔称号"));
        page.addView(Ui.text(activity, "佩戴后可与流浪小说字数 / 连更勋章并列展示。", 12, Ui.MUTED));
        JSONArray titles = catalog == null ? new JSONArray() : ScreenTools.array(catalog, "titles");
        String equippedTitle = preferences == null ? "" : preferences.optString("equippedPracticeTitleKey", "");
        for (int i = 0; i < titles.length(); i++) {
            JSONObject item = titles.optJSONObject(i);
            if (item == null) continue;
            page.addView(Ui.space(activity, 8));
            page.addView(perkCard(item, "title", containsKey(unlocked, item.optString("key")),
                equippedTitle.equals(item.optString("key"))));
        }

        page.addView(Ui.sectionTitle(activity, "作者名片装扮"));
        JSONArray cards = catalog == null ? new JSONArray() : ScreenTools.array(catalog, "namecards");
        String equippedCard = preferences == null ? "" : preferences.optString("equippedNamecardKey", "");
        for (int i = 0; i < cards.length(); i++) {
            JSONObject item = cards.optJSONObject(i);
            if (item == null) continue;
            page.addView(Ui.space(activity, 8));
            page.addView(perkCard(item, "namecard", containsKey(unlocked, item.optString("key")),
                equippedCard.equals(item.optString("key"))));
        }

        page.addView(Ui.sectionTitle(activity, "流浪小说作品限时置顶"));
        page.addView(buildBoostSection(catalog));
    }

    private static boolean containsKey(JSONArray array, String key) {
        if (key == null || key.isEmpty()) return false;
        for (int i = 0; i < array.length(); i++) {
            if (key.equals(array.optString(i, ""))) return true;
        }
        return false;
    }

    private View themeCard(String key, String title, String description, int costInk, boolean unlocked) {
        LinearLayout panel = Ui.panel(activity);
        boolean active = key.equals(Ui.currentTheme());
        LinearLayout top = Ui.row(activity);
        TextView name = Ui.heading(activity, title, 15);
        top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (active) top.addView(Ui.badge(activity, "使用中", Ui.OK, Ui.SOFT_OK));
        panel.addView(top);
        if (description != null && !description.isEmpty()) {
            TextView detail = Ui.text(activity, description, 12, Ui.MUTED);
            detail.setPadding(0, Ui.dp(activity, 4), 0, 0);
            panel.addView(detail);
        }

        int[] swatch = Ui.themePreviewSwatch(key);
        LinearLayout strip = Ui.row(activity);
        strip.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
        for (int color : swatch) {
            View cell = new View(activity);
            cell.setBackground(Ui.background(color, Ui.BORDER, 2, activity));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 16), 1);
            strip.addView(cell, params);
        }
        panel.addView(strip);

        if (unlocked) {
            final String label = active ? "当前使用中" : "立即应用";
            Button apply = Ui.button(activity, label, !active);
            apply.setEnabled(!active);
            panel.addView(apply, fullButton(4));
            apply.setOnClickListener(view -> activity.switchTheme(key, true));
        } else {
            final String label = "解锁（" + costInk + " 墨滴）";
            Button unlock = Ui.button(activity, label, true);
            panel.addView(unlock, fullButton(4));
            unlock.setOnClickListener(view -> Ui.confirm(
                activity,
                "解锁主题皮肤",
                "确认用 " + costInk + " 墨滴解锁「" + title + "」？解锁后永久可用。",
                "解锁",
                () -> unlockPerk(key, unlock, label)
            ));
        }
        return panel;
    }

    private View perkCard(JSONObject item, String type, boolean unlocked, boolean equipped) {
        LinearLayout panel = Ui.panel(activity);
        String key = item.optString("key");
        String title = item.optString("title");
        int costInk = item.optInt("costInk", 0);

        LinearLayout top = Ui.row(activity);
        if ("title".equals(type)) {
            top.addView(Ui.practiceTitleBadge(activity, title, item.optString("tier")));
        } else {
            top.addView(Ui.badge(activity, title, Ui.GOLD, Ui.SOFT_GOLD));
        }
        if (equipped) {
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            params.leftMargin = Ui.dp(activity, 8);
            top.addView(Ui.badge(activity, "佩戴中", Ui.OK, Ui.SOFT_OK), params);
        }
        panel.addView(top);

        if ("namecard".equals(type)) {
            LinearLayout preview = Ui.column(activity);
            preview.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10));
            Ui.applyNamecardStyle(preview, item.optString("style"));
            preview.addView(Ui.text(activity, "名片预览 · " + title, 12, Ui.MUTED));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            params.topMargin = Ui.dp(activity, 8);
            panel.addView(preview, params);
        }

        if (unlocked) {
            final String label = equipped ? "卸下" : "佩戴";
            Button action = Ui.button(activity, label, !equipped);
            panel.addView(action, fullButton(8));
            action.setOnClickListener(view -> equipPerk(type, equipped ? "" : key, action, label,
                equipped ? "已卸下" : "已佩戴「" + title + "」"));
        } else {
            final String label = "解锁（" + costInk + " 墨滴）";
            Button unlock = Ui.button(activity, label, true);
            panel.addView(unlock, fullButton(8));
            unlock.setOnClickListener(view -> Ui.confirm(
                activity,
                "title".equals(type) ? "解锁限定称号" : "解锁名片装扮",
                "确认用 " + costInk + " 墨滴解锁「" + title + "」？解锁后永久可用。",
                "解锁",
                () -> unlockPerk(key, unlock, label)
            ));
        }
        return panel;
    }

    private void unlockPerk(String perkKey, Button button, String label) {
        Ui.setBusy(button, true, label);
        activity.api().unlockInkPerk(perkKey, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                Ui.toast(activity, "解锁成功");
                store = null;
                loadStore();
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(button, false, label);
                Ui.toast(activity, message);
            }
        });
    }

    private void equipPerk(String type, String key, Button button, String label, String doneText) {
        Ui.setBusy(button, true, label);
        activity.api().equipInkPerk(type, key, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, doneText);
                store = null;
                loadStore();
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(button, false, label);
                Ui.toast(activity, message);
            }
        });
    }

    private View buildBoostSection(JSONObject catalog) {
        LinearLayout panel = Ui.panel(activity);
        final JSONArray projects = ScreenTools.array(store, "projects");
        final JSONArray boosts = catalog == null ? new JSONArray() : ScreenTools.array(catalog, "boosts");
        if (projects.length() == 0) {
            panel.addView(Ui.text(activity, "暂时没有连载中的作品可置顶。", 13, Ui.MUTED));
            return panel;
        }

        final List<String> names = new ArrayList<>();
        final List<String> ids = new ArrayList<>();
        for (int i = 0; i < projects.length(); i++) {
            JSONObject item = projects.optJSONObject(i);
            if (item == null) continue;
            names.add("《" + item.optString("name", "未命名") + "》");
            ids.add(item.optString("id"));
        }
        if (ids.isEmpty()) {
            panel.addView(Ui.text(activity, "暂时没有连载中的作品可置顶。", 13, Ui.MUTED));
            return panel;
        }
        if (selectedBoostProjectId.isEmpty() || !ids.contains(selectedBoostProjectId)) {
            selectedBoostProjectId = ids.get(0);
        }

        panel.addView(Ui.label(activity, "选择连载中作品"));
        boostSpinner = Ui.darkSpinner(activity, names);
        boostSpinner.setSelection(Math.max(0, ids.indexOf(selectedBoostProjectId)));
        panel.addView(boostSpinner);

        boostControlsHost = Ui.column(activity);
        panel.addView(boostControlsHost);
        buildBoostControls(boosts, ids);

        boostSpinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (position < 0 || position >= ids.size()) return;
                String next = ids.get(position);
                if (next.equals(selectedBoostProjectId)) return;
                selectedBoostProjectId = next;
                buildBoostControls(boosts, ids);
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {
            }
        });
        return panel;
    }

    private void buildBoostControls(JSONArray boosts, List<String> ids) {
        if (boostControlsHost == null) return;
        boostControlsHost.removeAllViews();
        JSONObject project = null;
        JSONArray projects = ScreenTools.array(store, "projects");
        for (int i = 0; i < projects.length(); i++) {
            JSONObject item = projects.optJSONObject(i);
            if (item != null && item.optString("id").equals(selectedBoostProjectId)) {
                project = item;
                break;
            }
        }
        if (project == null) return;

        JSONObject activeBoost = project.optJSONObject("activeBoost");
        String cooldown = ScreenTools.string(project, "boostCooldownUntil");
        TextView status;
        if (activeBoost != null) {
            status = Ui.text(
                activity,
                "限时置顶中 · 由 " + activeBoost.optString("boosterName", "已删除用户")
                    + " 助力 · 至 " + ScreenTools.shortDate(activeBoost.optString("expiresAt")),
                12,
                Ui.PRIMARY_INK
            );
        } else if (!cooldown.isEmpty()) {
            status = Ui.text(
                activity,
                "冷却期内，暂不可再次置顶（至 " + ScreenTools.shortDate(cooldown) + "）",
                12,
                Ui.GOLD
            );
        } else {
            status = Ui.text(activity, "当前可助力置顶。", 12, Ui.OK);
        }
        status.setPadding(0, Ui.dp(activity, 8), 0, 0);
        boostControlsHost.addView(status);

        boolean canBoost = project.optBoolean("canBoost", false);
        for (int i = 0; i < boosts.length(); i++) {
            JSONObject tier = boosts.optJSONObject(i);
            if (tier == null) continue;
            final String tierKey = tier.optString("key");
            final String label = tier.optString("title") + "（" + tier.optInt("costInk", 0) + " 墨滴）";
            Button button = Ui.button(activity, label, canBoost);
            button.setEnabled(canBoost);
            button.setAlpha(canBoost ? 1f : 0.56f);
            boostControlsHost.addView(button, fullButton(8));
            button.setOnClickListener(view -> {
                Ui.setBusy(button, true, label);
                activity.api().boostProject(selectedBoostProjectId, tierKey, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                        Ui.toast(activity, "限时置顶已开启");
                        store = null;
                        loadStore();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(button, false, label);
                        Ui.toast(activity, message);
                    }

                    @Override
                    public void onError(String message, int statusCode, JSONObject data) {
                        Ui.setBusy(button, false, label);
                        String until = ScreenTools.string(data, "cooldownUntil");
                        Ui.toast(activity, until.isEmpty() ? message : message + "（至 " + ScreenTools.shortDate(until) + "）");
                    }
                });
            });
        }
    }

    // ------------------------------------------------------------------
    // 标签 4：墨滴流水
    // ------------------------------------------------------------------

    private void renderLedgerTab(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "墨滴流水"));
        if (ledgerLoading && ledgerItems.length() == 0) {
            page.addView(loadingBlock());
            return;
        }
        if (ledgerError != null && ledgerItems.length() == 0) {
            addErrorBlock(page, "墨滴流水读取失败", ledgerError, () -> loadLedger(true));
            return;
        }
        if (ledgerItems.length() == 0) {
            page.addView(Ui.empty(activity, "还没有墨滴记录", "完成练笔或解锁权益后这里会出现明细"));
            return;
        }
        for (int i = 0; i < ledgerItems.length(); i++) {
            JSONObject item = ledgerItems.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 8));
            page.addView(ledgerRow(item));
        }
        if (ledgerHasMore) {
            Button more = Ui.button(activity, ledgerLoading ? "加载中..." : "加载更多", false);
            more.setEnabled(!ledgerLoading);
            page.addView(more, fullButton(10));
            more.setOnClickListener(view -> loadLedger(false));
        }
    }

    private View ledgerRow(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout row = Ui.row(activity);
        int delta = item.optInt("delta", 0);
        TextView amount = Ui.heading(activity, (delta > 0 ? "+" : "") + delta, 17);
        amount.setTextColor(delta >= 0 ? Ui.OK : Ui.RED);
        row.addView(amount);

        LinearLayout copy = Ui.column(activity);
        copy.setPadding(Ui.dp(activity, 10), 0, 0, 0);
        String note = ScreenTools.string(item, "note");
        copy.addView(Ui.text(activity, note.isEmpty() ? ledgerKindLabel(item.optString("kind")) : note, 13, Ui.TEXT));
        copy.addView(Ui.text(
            activity,
            ScreenTools.shortDate(item.optString("createdAt"))
                + " · 变动后余额 " + Ui.formatNumber(item.optInt("balanceAfter", 0)),
            11,
            Ui.MUTED
        ));
        row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        panel.addView(row);
        return panel;
    }

    private static String ledgerKindLabel(String kind) {
        if ("practice_reward".equals(kind)) return "练笔奖励";
        if ("perk_purchase".equals(kind)) return "权益解锁";
        if ("project_boost".equals(kind)) return "作品限时置顶";
        if ("gift_sent".equals(kind)) return "赠送文房礼物";
        if ("gift_received".equals(kind)) return "收到文房礼物";
        return kind == null || kind.isEmpty() ? "墨滴变动" : kind;
    }

    /** 供静态内部类使用的徽章追加助手。 */
    private static void appendBadge(
        Context context,
        LinearLayout row,
        String value,
        int foreground,
        int background,
        boolean first
    ) {
        if (value == null || value.trim().isEmpty()) return;
        TextView badge = Ui.badge(context, value, foreground, background);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        if (!first) params.leftMargin = Ui.dp(context, 6);
        row.addView(badge, params);
    }

    // ------------------------------------------------------------------
    // 单题作答与批改详情
    // ------------------------------------------------------------------

    static final class PracticeSessionScreen implements AppScreen {
        private final MainActivity activity;
        private final String promptId;
        private final String ownerId;
        private FrameLayout host;
        private JSONObject prompt;
        private JSONObject session;
        private JSONArray attempts = new JSONArray();
        private int selectedAttemptNo;
        private boolean loading;
        private String error;
        private EditText editor;
        private TextView counter;
        private boolean submitting;

        PracticeSessionScreen(MainActivity activity, String promptId) {
            this.activity = activity;
            this.promptId = promptId;
            this.ownerId = activity.session().id;
        }

        private boolean activeAccount() {
            return activity.session().ownsWorkspace(ownerId);
        }

        @Override
        public String title() {
            return prompt == null ? "练笔作答" : prompt.optString("title", "练笔作答");
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_PRACTICE;
        }

        @Override
        public String assistantPath() {
            return "/practice.html#write";
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            if (!activeAccount()) {
                host.addView(Ui.scroll(activity, buildGate()));
                return host;
            }
            load();
            return host;
        }

        private View buildGate() {
            LinearLayout page = Ui.page(activity, 18, 28);
            LinearLayout panel = Ui.panel(activity);
            panel.addView(Ui.heading(activity, "登录后继续作答", 20));
            TextView detail = Ui.text(activity, "练笔记录与墨滴奖励需要登录账号。", 14, Ui.MUTED);
            detail.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 18));
            panel.addView(detail);
            Button login = Ui.button(activity, "登录或注册", true);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
            );
            panel.addView(login, params);
            login.setOnClickListener(view -> activity.showAuthDialog(null));
            page.addView(panel);
            return page;
        }

        private SharedPreferences drafts() {
            return activity.getSharedPreferences(DRAFT_PREFERENCES, Context.MODE_PRIVATE);
        }

        private void load() {
            if (!activeAccount()) return;
            loading = true;
            error = null;
            if (host != null) {
                host.removeAllViews();
                host.addView(Ui.loading(activity));
            }
            activity.api().getPracticePromptDetail(promptId, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (!activeAccount()) return;
                    loading = false;
                    prompt = data.optJSONObject("prompt");
                    session = data.optJSONObject("session");
                    attempts = ScreenTools.array(data, "attempts");
                    activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                    selectedAttemptNo = latestAttemptNo();
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    loading = false;
                    error = message;
                    render();
                }
            });
        }

        private int latestAttemptNo() {
            int latest = 0;
            for (int i = 0; i < attempts.length(); i++) {
                JSONObject item = attempts.optJSONObject(i);
                if (item == null) continue;
                latest = Math.max(latest, item.optInt("attemptNo", 0));
            }
            return latest;
        }

        private JSONObject findAttempt(int attemptNo) {
            for (int i = 0; i < attempts.length(); i++) {
                JSONObject item = attempts.optJSONObject(i);
                if (item != null && item.optInt("attemptNo", -1) == attemptNo) return item;
            }
            return null;
        }

        private void render() {
            if (host == null || !activeAccount()) return;
            host.removeAllViews();
            if (loading) {
                host.addView(Ui.loading(activity));
                return;
            }
            if (error != null || prompt == null) {
                LinearLayout page = Ui.page(activity, 18, 28);
                page.addView(Ui.empty(activity, "题目读取失败", error == null ? "请返回后重试" : error));
                Button retry = Ui.button(activity, "重新加载", true);
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                params.topMargin = Ui.dp(activity, 12);
                page.addView(retry, params);
                retry.setOnClickListener(view -> load());
                host.addView(Ui.scroll(activity, page));
                return;
            }

            LinearLayout page = Ui.page(activity, 16, 30);
            page.addView(buildPromptCard());
            page.addView(Ui.space(activity, 10));
            page.addView(buildEditorCard());
            if (attempts.length() > 0) {
                page.addView(Ui.sectionTitle(activity, "AI 批改报告"));
                page.addView(buildAttemptTabs());
                page.addView(Ui.space(activity, 8));
                JSONObject attempt = findAttempt(selectedAttemptNo);
                if (attempt != null) page.addView(buildReport(attempt));
            }
            page.addView(Ui.space(activity, 10));
            page.addView(buildFollowUp());
            host.addView(Ui.scroll(activity, page));
        }

        private View buildPromptCard() {
            LinearLayout panel = Ui.panel(activity);
            panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
            panel.addView(Ui.heading(activity, prompt.optString("title", "未命名题目"), 19));

            LinearLayout tags = Ui.row(activity);
            tags.setPadding(0, Ui.dp(activity, 8), 0, 0);
            appendBadge(activity, tags, prompt.optString("genreLabel"), Ui.BLUE, Ui.SOFT_BLUE, true);
            appendBadge(activity, tags, prompt.optString("skillLabel"), Ui.GOLD, Ui.SOFT_GOLD, false);
            appendBadge(activity, tags, prompt.optString("difficultyLabel"), Ui.PRIMARY_INK, Ui.PRIMARY_SOFT, false);
            panel.addView(tags);

            TextView multiplier = Ui.text(
                activity,
                "墨滴倍率 ×" + difficultyMultiplier(prompt.optString("difficulty")) + " · 60 分及格可得墨滴",
                12,
                Ui.MUTED
            );
            multiplier.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(multiplier);

            panel.addView(Ui.label(activity, "AI 引文"));
            TextView passage = Ui.text(activity, prompt.optString("passage"), 15, Ui.TEXT);
            passage.setLineSpacing(Ui.dp(activity, 6), 1f);
            panel.addView(passage);

            LinearLayout focus = Ui.column(activity);
            focus.setPadding(
                Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10)
            );
            focus.setBackground(Ui.leftAccentCard(Ui.SURFACE_2, Ui.GOLD_LINE, Ui.GOLD, activity));
            focus.addView(Ui.text(activity, "本题训练要点", 12, Ui.GOLD));
            TextView focusText = Ui.text(activity, prompt.optString("focusTip"), 14, Ui.TEXT);
            focusText.setPadding(0, Ui.dp(activity, 4), 0, 0);
            focus.addView(focusText);
            LinearLayout.LayoutParams focusParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            focusParams.topMargin = Ui.dp(activity, 12);
            panel.addView(focus, focusParams);
            return panel;
        }

        private String initialContent(String draftKey) {
            String server = session == null ? "" : ScreenTools.string(session, "draftContent");
            if (!server.isEmpty()) return server;
            JSONObject latest = findAttempt(latestAttemptNo());
            if (latest != null) {
                String content = ScreenTools.string(latest, "content");
                if (!content.isEmpty()) return content;
            }
            return drafts().getString(draftKey, "");
        }

        private String submitLabel(int attemptCount) {
            if (attemptCount <= 0) return "提交给 AI 批改";
            return "提交修订稿复评（第 " + (attemptCount + 1) + " 稿）";
        }

        private String draftHint(int attemptCount) {
            if (attemptCount <= 0) {
                return "提交后 AI 会给出五维批改；草稿会自动保存在本机。";
            }
            return "已提交 " + attemptCount + " 稿，还可修订 " + (MAX_ATTEMPTS - attemptCount)
                + " 次；修订提分只补差额墨滴。";
        }

        private void refreshCounter() {
            if (counter == null || editor == null) return;
            int count = Ui.countEffectiveChars(editor.getText());
            String state;
            int color;
            if (count < MIN_EFFECTIVE_CHARS) {
                state = "还差 " + (MIN_EFFECTIVE_CHARS - count) + " 字达标";
                color = Ui.GOLD;
            } else if (count > MAX_EFFECTIVE_CHARS) {
                state = "超出 " + (count - MAX_EFFECTIVE_CHARS) + " 字";
                color = Ui.RED;
            } else {
                state = "已达标";
                color = Ui.OK;
            }
            counter.setText(activity.getString(R.string.practice_word_count, count, state));
            counter.setTextColor(color);
        }

        private View buildEditorCard() {
            LinearLayout panel = Ui.panel(activity);
            int attemptCount = session == null ? 0 : session.optInt("attemptCount", 0);
            panel.addView(Ui.label(
                activity,
                "续写正文（" + MIN_EFFECTIVE_CHARS + " ~ " + MAX_EFFECTIVE_CHARS + " 有效字）"
            ));

            editor = Ui.input(activity, "接着引文往下写…", true);
            editor.setFilters(new InputFilter[]{new InputFilter.LengthFilter(MAX_RAW_CHARS)});
            editor.setMinLines(8);
            editor.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
            panel.addView(editor);

            counter = Ui.text(activity, "", 12, Ui.MUTED);
            counter.setGravity(android.view.Gravity.END);
            counter.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(counter);

            String draftKey = activity.session().practiceDraftKey(promptId);
            EditText field = editor;
            editor.setText(initialContent(draftKey));
            editor.setSelection(editor.getText().length());
            editor.addTextChangedListener(new TextWatcher() {
                @Override
                public void beforeTextChanged(CharSequence s, int start, int count, int after) {
                }

                @Override
                public void onTextChanged(CharSequence s, int start, int before, int count) {
                }

                @Override
                public void afterTextChanged(Editable s) {
                    if (field != editor || !activeAccount()) return;
                    drafts().edit().putString(draftKey, s == null ? "" : s.toString()).apply();
                    refreshCounter();
                }
            });
            refreshCounter();

            LinearLayout actions = Ui.row(activity);
            final Button save = Ui.button(activity, "保存草稿", false);
            actions.addView(save, new LinearLayout.LayoutParams(0, Ui.dp(activity, 42), 1));
            final String label = submitLabel(attemptCount);
            final Button submit = Ui.button(activity, label, true);
            LinearLayout.LayoutParams submitParams = new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 42), 1
            );
            submitParams.leftMargin = Ui.dp(activity, 8);
            actions.addView(submit, submitParams);
            LinearLayout.LayoutParams actionsParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            actionsParams.topMargin = Ui.dp(activity, 10);
            panel.addView(actions, actionsParams);

            save.setOnClickListener(view -> saveDraft(save));
            if (attemptCount >= MAX_ATTEMPTS) {
                submit.setEnabled(false);
                submit.setAlpha(0.56f);
                submit.setText(activity.getString(R.string.practice_attempts_used, MAX_ATTEMPTS));
            } else {
                submit.setOnClickListener(view -> submitAttempt(submit, label));
            }

            TextView hint = Ui.text(activity, draftHint(attemptCount), 12, Ui.MUTED);
            hint.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(hint);
            return panel;
        }

        private void saveDraft(Button button) {
            if (!activeAccount()) return;
            final String label = "保存草稿";
            Ui.setBusy(button, true, label);
            activity.api().savePracticeDraft(promptId, editor.getText().toString(), new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.setBusy(button, false, label);
                    session = data.optJSONObject("session");
                    Ui.toast(activity, "草稿已保存");
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, label);
                    Ui.toast(activity, message);
                }
            });
        }

        private void submitAttempt(Button button, String label) {
            if (submitting || !activeAccount()) return;
            String draftKey = activity.session().practiceDraftKey(promptId);
            String content = editor.getText().toString();
            int effective = Ui.countEffectiveChars(content);
            if (effective < MIN_EFFECTIVE_CHARS || effective > MAX_EFFECTIVE_CHARS) {
                Ui.toast(activity, "练笔有效字数需在 " + MIN_EFFECTIVE_CHARS + " 到 " + MAX_EFFECTIVE_CHARS + " 字之间");
                return;
            }
            submitting = true;
            Ui.setBusy(button, true, label);
            activity.api().submitPracticeAttempt(promptId, content, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    submitting = false;
                    if (!activeAccount()) return;
                    JSONObject attempt = data.optJSONObject("attempt");
                    session = data.optJSONObject("session");
                    if (attempt != null) {
                        attempts.put(attempt);
                        selectedAttemptNo = attempt.optInt("attemptNo", selectedAttemptNo);
                    }
                    activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                    if (content.equals(drafts().getString(draftKey, ""))) {
                        drafts().edit().remove(draftKey).apply();
                    }
                    int delta = data.optInt("deltaInk", 0);
                    Ui.toast(activity, delta > 0 ? "批改完成，获得 +" + delta + " 墨滴" : "批改完成");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    submitting = false;
                    Ui.setBusy(button, false, label);
                    Ui.toast(activity, status == 503
                        ? "AI 批改服务暂时繁忙，草稿已安全保留，请稍后重试"
                        : message);
                }
            });
        }

        private View buildAttemptTabs() {
            LinearLayout row = Ui.row(activity);
            for (int i = 0; i < attempts.length(); i++) {
                JSONObject attempt = attempts.optJSONObject(i);
                if (attempt == null) continue;
                final int no = attempt.optInt("attemptNo", i + 1);
                Button tab = Ui.smallButton(activity, "第 " + no + " 稿", no == selectedAttemptNo);
                tab.setOnClickListener(view -> {
                    selectedAttemptNo = no;
                    render();
                });
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
                if (row.getChildCount() > 0) params.leftMargin = Ui.dp(activity, 6);
                row.addView(tab, params);
            }
            return row;
        }

        private TextView gradeBadge(String grade) {
            if ("S".equals(grade) || "A".equals(grade)) return Ui.badge(activity, grade + " 级", Ui.GOLD, Ui.SOFT_GOLD);
            if ("B".equals(grade)) return Ui.badge(activity, grade + " 级", Ui.BLUE, Ui.SOFT_BLUE);
            if ("C".equals(grade)) return Ui.badge(activity, grade + " 级", Ui.OK, Ui.SOFT_OK);
            return Ui.badge(activity, grade + " 级", Ui.RED, Ui.SOFT_RED);
        }

        private View buildReport(JSONObject attempt) {
            LinearLayout column = Ui.column(activity);
            int score = attempt.optInt("score", 0);
            String grade = attempt.optString("grade", "D");
            int attemptNo = attempt.optInt("attemptNo", 1);
            int earned = attempt.optInt("earnedInk", 0);
            int target = attempt.optInt("targetInk", 0);

            LinearLayout head = Ui.panel(activity);
            head.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
            LinearLayout top = Ui.row(activity);
            top.addView(Ui.heading(activity, score + " 分", 24), new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            ));
            top.addView(gradeBadge(grade));
            head.addView(top);

            String inkText;
            if (target <= 0) {
                inkText = "60 分及格可得墨滴";
            } else if (attemptNo <= 1) {
                inkText = "本次获得 +" + earned + " 墨滴";
            } else if (earned <= 0) {
                inkText = "本次未提分，暂无补差墨滴";
            } else {
                inkText = "本次补差 +" + earned + " 墨滴";
            }
            TextView inkLine = Ui.text(activity, inkText, 13, earned > 0 ? Ui.GOLD : Ui.MUTED);
            inkLine.setPadding(0, Ui.dp(activity, 8), 0, 0);
            head.addView(inkLine);
            TextView meta = Ui.text(
                activity,
                "第 " + attemptNo + " 稿 · " + attempt.optInt("effectiveChars", 0) + " 有效字 · "
                    + ScreenTools.shortDate(attempt.optString("createdAt")),
                11,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 6), 0, 0);
            head.addView(meta);
            column.addView(head);
            column.addView(Ui.space(activity, 8));

            LinearLayout dims = Ui.panel(activity);
            dims.addView(Ui.label(activity, "五维细分评分"));
            JSONObject dimensions = attempt.optJSONObject("dimensions");
            for (int i = 0; i < DIMENSION_KEYS.length; i++) {
                int value = dimensions == null ? 0 : dimensions.optInt(DIMENSION_KEYS[i], 0);
                LinearLayout line = Ui.column(activity);
                line.setPadding(0, i == 0 ? Ui.dp(activity, 4) : Ui.dp(activity, 10), 0, 0);
                LinearLayout row = Ui.row(activity);
                row.addView(
                    Ui.text(activity, DIMENSION_LABELS[i], 13, Ui.TEXT),
                    new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1)
                );
                row.addView(Ui.text(activity, value + " 分", 13, Ui.MUTED));
                line.addView(row);
                View track = Ui.progressTrack(activity, value, Ui.PRIMARY_INK);
                LinearLayout.LayoutParams trackParams = (LinearLayout.LayoutParams) track.getLayoutParams();
                trackParams.topMargin = Ui.dp(activity, 5);
                line.addView(track);
                dims.addView(line);
            }
            column.addView(dims);

            String progressNote = ScreenTools.string(attempt, "progressNote");
            if (!progressNote.isEmpty()) {
                column.addView(Ui.space(activity, 8));
                LinearLayout note = Ui.column(activity);
                note.setPadding(
                    Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10)
                );
                note.setBackground(Ui.leftAccentCard(Ui.SURFACE_2, Ui.GOLD_LINE, Ui.GOLD, activity));
                note.addView(Ui.text(activity, "相较上一稿的进步与遗留", 12, Ui.GOLD));
                TextView noteText = Ui.text(activity, progressNote, 14, Ui.TEXT);
                noteText.setPadding(0, Ui.dp(activity, 4), 0, 0);
                note.addView(noteText);
                column.addView(note);
            }

            String summary = ScreenTools.string(attempt, "summary");
            if (!summary.isEmpty()) {
                column.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.label(activity, "整体点评"));
                panel.addView(Ui.text(activity, summary, 14, Ui.TEXT));
                column.addView(panel);
            }

            JSONArray highlights = ScreenTools.array(attempt, "highlights");
            if (highlights.length() > 0) {
                column.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.label(activity, "亮点原句"));
                for (int i = 0; i < highlights.length(); i++) {
                    String value = highlights.optString(i, "");
                    if (value.isEmpty()) continue;
                    TextView line = Ui.text(activity, "「" + value + "」", 14, Ui.TEXT);
                    line.setPadding(0, Ui.dp(activity, 4), 0, 0);
                    panel.addView(line);
                }
                column.addView(panel);
            }

            JSONArray suggestions = ScreenTools.array(attempt, "suggestions");
            if (suggestions.length() > 0) {
                column.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.label(activity, "具体修改意见"));
                for (int i = 0; i < suggestions.length(); i++) {
                    JSONObject item = suggestions.optJSONObject(i);
                    if (item == null) continue;
                    if (i > 0) panel.addView(Ui.divider(activity));
                    LinearLayout block = Ui.column(activity);
                    block.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                    block.addView(Ui.text(activity, (i + 1) + ". 原文定位", 12, Ui.GOLD));
                    block.addView(Ui.text(activity, item.optString("quote"), 13, Ui.MUTED));
                    block.addView(Ui.text(activity, "问题", 12, Ui.GOLD));
                    block.addView(Ui.text(activity, item.optString("issue"), 13, Ui.TEXT));
                    block.addView(Ui.text(activity, "改法", 12, Ui.GOLD));
                    block.addView(Ui.text(activity, item.optString("advice"), 13, Ui.TEXT));
                    panel.addView(block);
                }
                column.addView(panel);
            }

            JSONArray rewrites = ScreenTools.array(attempt, "rewrites");
            if (rewrites.length() > 0) {
                column.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.label(activity, "关键句示范改写"));
                for (int i = 0; i < rewrites.length(); i++) {
                    JSONObject item = rewrites.optJSONObject(i);
                    if (item == null) continue;
                    if (i > 0) panel.addView(Ui.divider(activity));
                    LinearLayout block = Ui.column(activity);
                    block.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                    block.addView(Ui.text(activity, "原文", 12, Ui.MUTED));
                    block.addView(Ui.text(activity, item.optString("original"), 13, Ui.MUTED));
                    block.addView(Ui.text(activity, "示范改写", 12, Ui.GOLD));
                    block.addView(Ui.text(activity, item.optString("improved"), 13, Ui.TEXT));
                    String reason = ScreenTools.string(item, "reason");
                    if (!reason.isEmpty()) {
                        block.addView(Ui.text(activity, "原因", 12, Ui.MUTED));
                        block.addView(Ui.text(activity, reason, 13, Ui.TEXT));
                    }
                    panel.addView(block);
                }
                column.addView(panel);
            }
            return column;
        }

        private View buildFollowUp() {
            LinearLayout panel = Ui.panel(activity);
            int attemptCount = session == null ? 0 : session.optInt("attemptCount", 0);
            boolean canRevise = attemptCount > 0 && attemptCount < MAX_ATTEMPTS;
            if (canRevise) {
                Button revise = Ui.button(activity, "按意见继续修订", false);
                panel.addView(revise, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                ));
                revise.setOnClickListener(view -> {
                    JSONObject latest = findAttempt(latestAttemptNo());
                    if (latest != null && editor != null) {
                        editor.setText(ScreenTools.string(latest, "content"));
                        editor.setSelection(editor.getText().length());
                        editor.requestFocus();
                    }
                    Ui.toast(activity, "已带入上一稿正文，可按意见修订");
                });
            }
            Button transfer = Ui.button(activity, "一键转入流浪小说开篇", true);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
            );
            params.topMargin = canRevise ? Ui.dp(activity, 8) : 0;
            panel.addView(transfer, params);
            transfer.setOnClickListener(view -> showTransferDialog());
            return panel;
        }

        private void showTransferDialog() {
            LinearLayout form = Ui.column(activity);
            int pad = Ui.dp(activity, 20);
            form.setPadding(pad, 0, pad, 0);
            final EditText title = Ui.input(activity, "开篇标题", false);
            title.setText(prompt.optString("title"));
            final CheckBox include = new CheckBox(activity);
            include.setText(R.string.include_prompt);
            include.setChecked(true);
            include.setTextColor(Ui.TEXT);
            final TextView status = Ui.text(activity, "", 12, Ui.MUTED);
            status.setPadding(0, Ui.dp(activity, 8), 0, 0);
            form.addView(Ui.label(activity, "标题"));
            form.addView(title);
            form.addView(include);
            form.addView(status);

            final AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("转入流浪小说开篇")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("转入", null)
                .create();
            dialog.setOnShowListener(ignored -> {
                final Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                action.setOnClickListener(view -> submitTransfer(dialog, title, include, status, action, false));
            });
            dialog.show();
        }

        private void submitTransfer(
            final AlertDialog dialog,
            final EditText title,
            final CheckBox include,
            final TextView status,
            final Button action,
            final boolean force
        ) {
            final String label = force ? "确认覆盖并转入" : "转入";
            Ui.setBusy(action, true, label);
            activity.api().transferPracticeToOpening(
                promptId,
                include.isChecked(),
                title.getText().toString().trim(),
                force,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.setBusy(action, false, label);
                        dialog.dismiss();
                        Ui.toast(activity, "已转入开篇草稿");
                        load();
                        Ui.confirm(
                            activity,
                            "已转入开篇草稿",
                            "练笔正文已写入流浪小说开篇草稿，可继续编辑后发布。",
                            "前往流浪小说继续编辑",
                            activity::openNovelOpeningDraft
                        );
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(action, false, label);
                        Ui.toast(activity, message);
                    }

                    @Override
                    public void onError(String message, int statusCode, JSONObject data) {
                        Ui.setBusy(action, false, label);
                        if (statusCode == 409) {
                            String existingTitle = ScreenTools.string(data, "existingTitle");
                            status.setText(existingTitle.isEmpty()
                                ? activity.getString(R.string.opening_conflict)
                                : activity.getString(R.string.opening_conflict_titled, existingTitle));
                            status.setTextColor(Ui.GOLD);
                            action.setText("确认覆盖并转入");
                            action.setOnClickListener(view ->
                                submitTransfer(dialog, title, include, status, action, true)
                            );
                            return;
                        }
                        Ui.toast(activity, message);
                    }
                }
            );
        }
    }
}

