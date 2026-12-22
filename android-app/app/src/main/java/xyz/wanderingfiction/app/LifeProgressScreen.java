package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

/**
 * 原生「人生进度条」界面：与网页端 life.html 共享同一套 /wf/api/life 接口与 Nocturne Atelier 暗夜活字视觉。
 * 覆盖：今日清单（含顺延、日常快加与重复）、主线/支线任务树（任意位置插入、套上层目标、上移下移、子树累计积分）、生命商店与流水。
 */
public final class LifeProgressScreen implements AppScreen {
    private static final String[] TRACKS = {"main", "side", "daily"};
    private static final String[] TREE_TRACKS = {"main", "side"};
    private static final String[] REVIEW_TRACKS = {"all", "main", "side", "daily"};
    private static final String[] REVIEW_TRACK_LABELS = {"全部", "主线", "支线", "日常"};
    private static final String[] REVIEW_RANGES = {"7d", "30d", "90d", "all"};
    private static final String[] REVIEW_RANGE_LABELS = {"近7天", "近30天", "近90天", "全部"};
    private static final String SIDE_LOOSE_ID = "__side_loose__";
    private static final String MIN_DATE = "2000-01-01";
    private static final String MAX_DATE = "2100-12-31";
    private static final int MAX_NODE_DEPTH = 10;
    private static final int TAB_DAY = 0;
    private static final int TAB_GOALS = 1;
    private static final int TAB_REVIEW = 2;
    private static final int TAB_SHOP = 3;

    private final MainActivity activity;
    private final Set<String> collapsed = new HashSet<>();
    private final Set<String> expandedGoalTasks = new HashSet<>();
    private final Set<String> goalDoneOpen = new HashSet<>();
    private final Set<String> subgoalDoneOpen = new HashSet<>();
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private FrameLayout host;
    private int activeTab = TAB_DAY;
    private String date = boundedDate(ScreenTools.today());
    private String lastTrack = "main";
    private String treeToday = "";

    private JSONArray nodes = new JSONArray();
    private JSONObject wallet = new JSONObject();
    private JSONObject day;
    private JSONObject shop;
    private final Map<String, String> pendingRedeemKeys = new HashMap<>();
    private String dayError;
    private String shopError;
    private boolean initialLoad;
    private long nextRequest;
    private long treeRead;
    private long dayRead;
    private long shopRead;
    private long walletRevision;
    private int scrollY;

    // 目标工作台
    private String selectedGoalId = "";
    private boolean goalPaneDetail = false;
    private boolean goalMoreOpen = false;
    private boolean subgoalComposerOpen = false;
    private boolean subgoalOngoing = false;

    // 复盘驾驶舱
    private JSONObject review;
    private String reviewError;
    private long reviewRead;
    private boolean reviewLoaded;
    private String reviewRange = "30d";
    private String reviewTrack = "all";
    private String reviewTrendMode = "weekly";
    private String reviewSelectedDate = "";
    private JSONObject reviewDayDetail;
    private long reviewDayRead;

    // 今日清单
    private boolean dayDoneOpen = false;
    private JSONArray pendingUndo;
    private String pendingUndoDate = "";

    public LifeProgressScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "人生进度条";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_LIFE;
    }

    @Override
    public String assistantPath() {
        return "/life.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.setBackgroundColor(Ui.BG);
        host.addView(Ui.loading(activity));
        initialLoad = true;
        refreshAll();
        return host;
    }

    // ---------- 数据加载 ----------

    private void refreshAll() {
        final long request = treeRead = ++nextRequest;
        activity.api().get("/life/tree", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (treeRead != request) return;
                treeRead = 0;
                applyTree(data, request);
                renderAfterReads();
            }

            @Override
            public void onError(String message, int status) {
                if (treeRead != request) return;
                treeRead = 0;
                Ui.toast(activity, message);
                renderAfterReads();
            }
        });
        loadDayOnly();
        if (activeTab == TAB_SHOP) loadShopOnly();
        if (activeTab == TAB_REVIEW) loadReviewOnly();
    }

    private void loadReviewOnly() {
        if (reviewLoaded && review != null) return;
        final long request = reviewRead = ++nextRequest;
        reviewError = null;
        activity.api().get("/life/review", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (reviewRead != request) return;
                reviewRead = 0;
                review = data;
                reviewError = null;
                reviewLoaded = true;
                render();
            }

            @Override
            public void onError(String message, int status) {
                if (reviewRead != request) return;
                reviewRead = 0;
                reviewError = message;
                render();
            }
        });
    }

    private void loadReviewDayDetail(String dateKey) {
        if (dateKey == null || dateKey.isEmpty()) return;
        final long request = ++reviewDayRead;
        reviewSelectedDate = dateKey;
        reviewDayDetail = ScreenTools.json("date", dateKey, "loading", true);
        render();
        activity.api().get("/life/day/" + ScreenTools.encode(dateKey), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (reviewDayRead != request || !dateKey.equals(reviewSelectedDate)) return;
                JSONObject dayData = data.optJSONObject("day");
                reviewDayDetail = ScreenTools.json("date", dateKey, "loading", false, "day", dayData);
                render();
            }

            @Override
            public void onError(String message, int status) {
                if (reviewDayRead != request || !dateKey.equals(reviewSelectedDate)) return;
                reviewDayDetail = ScreenTools.json("date", dateKey, "loading", false, "error", message);
                render();
            }
        });
    }

    private void loadDayOnly() {
        final String requestedDate = date;
        final long request = dayRead = ++nextRequest;
        dayError = null;
        activity.api().get("/life/day/" + ScreenTools.encode(requestedDate), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (dayRead != request) return;
                JSONObject result = data.optJSONObject("day");
                if (result == null || !requestedDate.equals(result.optString("date"))) {
                    onError("返回的清单日期不符", 0);
                    return;
                }
                dayRead = 0;
                day = result;
                renderAfterReads();
            }

            @Override
            public void onError(String message, int status) {
                if (dayRead != request) return;
                dayRead = 0;
                day = null;
                dayError = message;
                renderAfterReads();
            }
        });
    }

    private void loadShopOnly() {
        final long request = shopRead = ++nextRequest;
        shopError = null;
        activity.api().get("/life/shop", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (shopRead != request) return;
                shopRead = 0;
                shop = data;
                applyWallet(data.optJSONObject("wallet"), request);
                renderAfterReads();
            }

            @Override
            public void onError(String message, int status) {
                if (shopRead != request) return;
                shopRead = 0;
                shopError = message;
                renderAfterReads();
            }
        });
    }

    private void renderAfterReads() {
        if (initialLoad && treeRead != 0) return;
        if (activeTab == TAB_DAY && dayRead != 0) return;
        if (activeTab == TAB_SHOP && shopRead != 0) return;
        initialLoad = false;
        render();
    }

    private void applyWallet(JSONObject balance, long request) {
        if (balance != null && request >= walletRevision) {
            wallet = balance;
            walletRevision = request;
        }
    }

    private void applyTree(JSONObject data, long request) {
        JSONObject tree = data.optJSONObject("tree");
        if (tree == null) tree = data;
        if (tree.optJSONArray("nodes") != null) {
            nodes = tree.optJSONArray("nodes");
            treeRead = 0;
        }
        if (!ScreenTools.string(tree, "today").isEmpty()) {
            treeToday = tree.optString("today");
        }
        JSONObject balance = data.optJSONObject("wallet");
        applyWallet(balance != null ? balance : tree.optJSONObject("wallet"), request);
    }

    // 写入重叠或跨日时，读取提交后的状态，以涵盖顺延项和每日重复项。
    private abstract class WriteCallback implements ApiClient.JsonCallback {
        final long request = ++nextRequest;

        WriteCallback() {
            // 任何写入后复盘聚合缓存都失效，下次进入复盘重新汇总
            reviewLoaded = false;
        }
    }

    private void afterTreeWrite(JSONObject data, long request) {
        if (request == nextRequest) applyTree(data, request);
        refreshAll();
    }

    private void afterDayWrite(JSONObject data, String targetDate, long request) {
        if (request == nextRequest) applyTree(data, request);
        JSONObject result = data.optJSONObject("day");
        if (!date.equals(targetDate) || result == null || !targetDate.equals(result.optString("date"))) {
            refreshAll();
            return;
        }
        dayRead = 0;
        dayError = null;
        day = result;
        if (activeTab == TAB_SHOP) loadShopOnly();
        render();
    }

    private void afterShopWrite(JSONObject data, long request) {
        if (request == nextRequest) applyWallet(data.optJSONObject("wallet"), request);
        loadShopOnly();
        render();
    }

    private boolean showingDay(String targetDate) {
        return day != null && date.equals(targetDate) && targetDate.equals(day.optString("date"));
    }

    private void showLoadState(LinearLayout page, String loading, String error, Runnable retry) {
        if (error == null) {
            page.addView(Ui.empty(activity, loading, ""));
        } else {
            page.addView(Ui.empty(activity, "读取失败", error));
            Button button = Ui.smallSoftButton(activity, "重试");
            button.setOnClickListener(v -> {
                retry.run();
                render();
            });
            page.addView(button);
        }
    }

    // ---------- 树查询辅助 ----------

    private JSONObject nodeById(String id) {
        if (id == null || id.isEmpty()) return null;
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n != null && id.equals(n.optString("id"))) return n;
        }
        return null;
    }

    private List<JSONObject> childrenOf(String parentId) {
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n != null && parentId.equals(ScreenTools.string(n, "parentId"))) list.add(n);
        }
        return list;
    }

    private List<JSONObject> rootsOf(String track) {
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n != null && track.equals(n.optString("track")) && ScreenTools.string(n, "parentId").isEmpty()) {
                list.add(n);
            }
        }
        return list;
    }

    private List<JSONObject> siblingsOf(JSONObject node) {
        String parentId = ScreenTools.string(node, "parentId");
        return parentId.isEmpty() ? rootsOf(node.optString("track")) : childrenOf(parentId);
    }

    private List<String> pathOf(JSONObject node) {
        List<String> titles = new ArrayList<>();
        JSONObject cursor = node;
        int guard = 0;
        while (cursor != null && guard < 64) {
            String pid = ScreenTools.string(cursor, "parentId");
            if (pid.isEmpty()) break;
            JSONObject parent = nodeById(pid);
            if (parent == null) break;
            titles.add(0, parent.optString("title"));
            cursor = parent;
            guard++;
        }
        return titles;
    }

    private Set<String> scheduledNodeIds() {
        Set<String> set = new HashSet<>();
        if (day == null) return set;
        JSONArray items = ScreenTools.array(day, "items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null) set.add(item.optString("nodeId"));
        }
        return set;
    }

    private int trackColor(String track) {
        if ("side".equals(track)) return Ui.GOLD;
        if ("daily".equals(track)) return Ui.BLUE;
        return Ui.PRIMARY_INK;
    }

    private int trackSoft(String track) {
        if ("side".equals(track)) return Ui.SOFT_GOLD;
        if ("daily".equals(track)) return Ui.SOFT_BLUE;
        return Ui.PRIMARY_SOFT;
    }

    private String trackLabel(String track) {
        if ("side".equals(track)) return "支线";
        if ("daily".equals(track)) return "日常";
        return "主线";
    }

    private String reasonLabel(String reason) {
        if ("goal".equals(reason)) return "完成目标";
        if ("redeem".equals(reason)) return "兑换奖励";
        return "完成事情";
    }

    // ---------- 主渲染 ----------

    private void render() {
        if (host == null) return;
        int previousScrollY = 0;
        if (host.getChildCount() > 0) {
            View oldRoot = host.getChildAt(0);
            if (oldRoot instanceof ViewGroup) {
                ViewGroup oldGroup = (ViewGroup) oldRoot;
                for (int i = 0; i < oldGroup.getChildCount(); i++) {
                    if (oldGroup.getChildAt(i) instanceof ScrollView) {
                        previousScrollY = oldGroup.getChildAt(i).getScrollY();
                        break;
                    }
                }
            }
        }
        host.removeAllViews();

        LinearLayout root = Ui.column(activity);
        root.setBackgroundColor(Ui.BG);
        root.addView(buildWalletHeader());
        root.addView(buildTabBar());

        LinearLayout page = Ui.page(activity, 12, 30);
        if (activeTab == TAB_DAY) renderDayTab(page);
        else if (activeTab == TAB_GOALS) renderGoalsTab(page);
        else if (activeTab == TAB_REVIEW) renderReviewTab(page);
        else renderShopTab(page);

        ScrollView scroll = Ui.scroll(activity, page);
        root.addView(scroll, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        host.addView(root, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
        final int restoreY = Math.max(0, previousScrollY);
        scroll.post(() -> {
            scrollY = restoreY;
            scroll.scrollTo(0, restoreY);
        });
    }

    private View buildWalletHeader() {
        LinearLayout wrap = Ui.column(activity);
        wrap.setBackgroundColor(Ui.PANEL);
        wrap.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 8));

        LinearLayout trackRow = Ui.row(activity);
        JSONObject earnedToday = day == null ? null : day.optJSONObject("earned");
        String prefix = date.equals(ScreenTools.today()) ? "今日" : shortDate(date);
        for (int i = 0; i < TRACKS.length; i++) {
            String track = TRACKS[i];
            int accent = trackColor(track);
            LinearLayout card = Ui.column(activity);
            card.setPadding(Ui.dp(activity, 9), Ui.dp(activity, 7), Ui.dp(activity, 9), Ui.dp(activity, 7));
            card.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
            card.setClickable(true);
            card.setFocusable(true);
            card.setOnClickListener(view -> switchTab(TAB_SHOP));

            card.addView(Ui.text(activity, trackLabel(track) + "积分", 11, Ui.MUTED));
            LinearLayout numRow = Ui.row(activity);
            numRow.setPadding(0, Ui.dp(activity, 3), 0, 0);
            int balance = wallet.optInt(track);
            TextView val = Ui.heading(activity, String.valueOf(balance), 20);
            numRow.addView(val, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            int gained = earnedToday == null ? 0 : earnedToday.optInt(track);
            if (gained > 0) {
                numRow.addView(Ui.text(activity, prefix + " +" + gained, 10, accent));
            }
            card.addView(numRow);

            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 6);
            trackRow.addView(card, params);
        }
        wrap.addView(trackRow);

        List<JSONObject> mainRoots = rootsOf("main");
        JSONObject mainRoot = mainRoots.isEmpty() ? null : mainRoots.get(0);
        LinearLayout mainBar = Ui.row(activity);
        mainBar.setPadding(Ui.dp(activity, 11), Ui.dp(activity, 8), Ui.dp(activity, 11), Ui.dp(activity, 8));
        mainBar.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, Ui.PRIMARY_INK, activity));
        LinearLayout.LayoutParams mainBarParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        mainBarParams.topMargin = Ui.dp(activity, 6);

        if (mainRoot != null) {
            mainBar.setClickable(true);
            mainBar.setFocusable(true);
            mainBar.setOnClickListener(view -> openGoal(mainRoot.optString("id")));

            LinearLayout titleCol = Ui.column(activity);
            titleCol.addView(Ui.eyebrow(activity, "人生主线"));
            TextView title = Ui.heading(activity, mainRoot.optString("title"), 15);
            title.setMaxLines(1);
            title.setEllipsize(android.text.TextUtils.TruncateAt.END);
            title.setPadding(0, Ui.dp(activity, 2), 0, 0);
            titleCol.addView(title);
            mainBar.addView(titleCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

            LinearLayout earnedCol = Ui.row(activity);
            earnedCol.addView(Ui.text(activity, "已获得 ", 11, Ui.MUTED));
            TextView earnedNum = Ui.heading(activity, String.valueOf(mainRoot.optInt("earnedPoints")), 19);
            earnedNum.setTextColor(Ui.PRIMARY_INK);
            earnedCol.addView(earnedNum);
            earnedCol.addView(Ui.text(activity, " 分", 11, Ui.MUTED));
            mainBar.addView(earnedCol);
        } else {
            LinearLayout titleCol = Ui.column(activity);
            titleCol.addView(Ui.eyebrow(activity, "人生主线"));
            TextView none = Ui.text(activity, "尚未设定", 14, Ui.MUTED);
            none.setPadding(0, Ui.dp(activity, 2), 0, 0);
            titleCol.addView(none);
            mainBar.addView(titleCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button setMain = Ui.smallSoftButton(activity, "设定主线");
            setMain.setOnClickListener(view -> showNodeDialog("create", null, null, "main", "ongoing", "", false));
            mainBar.addView(setMain);
        }
        wrap.addView(mainBar, mainBarParams);
        return wrap;
    }

    private View buildTabBar() {
        LinearLayout bar = Ui.row(activity);
        bar.setBackgroundColor(Ui.PANEL);
        bar.setPadding(Ui.dp(activity, 8), Ui.dp(activity, 4), Ui.dp(activity, 8), Ui.dp(activity, 8));

        String[] labels = {"今日清单", "目标", "复盘", "生命商店"};
        for (int i = 0; i < labels.length; i++) {
            int tabIndex = i;
            boolean active = activeTab == i;
            String count = tabBadgeCount(i);
            String label = count.isEmpty() ? labels[i] : labels[i] + " " + count;
            Button btn = Ui.smallButton(activity, label, active);
            btn.setTextSize(Ui.isCompact(activity) ? 11 : 12);
            btn.setPadding(Ui.dp(activity, 2), 0, Ui.dp(activity, 2), 0);
            if (!active) {
                btn.setTextColor(Ui.MUTED);
                btn.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
            }
            btn.setOnClickListener(view -> switchTab(tabIndex));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 4);
            bar.addView(btn, params);
        }

        LinearLayout container = Ui.column(activity);
        container.addView(bar);
        container.addView(Ui.divider(activity));
        return container;
    }

    private String tabBadgeCount(int tab) {
        if (tab == TAB_DAY && day != null) {
            JSONObject summary = day.optJSONObject("summary");
            if (summary == null) return "";
            int pending = 0;
            for (String track : TRACKS) {
                JSONObject b = summary.optJSONObject(track);
                if (b != null) pending += Math.max(0, b.optInt("total") - b.optInt("done"));
            }
            return pending > 0 ? String.valueOf(pending) : "";
        }
        if (tab == TAB_GOALS) {
            int count = 0;
            for (int i = 0; i < nodes.length(); i++) {
                JSONObject n = nodes.optJSONObject(i);
                if (n != null && "goal".equals(n.optString("kind")) && ScreenTools.string(n, "parentId").isEmpty()) {
                    count++;
                }
            }
            return count > 0 ? String.valueOf(count) : "";
        }
        if (tab == TAB_SHOP && shop != null) {
            JSONArray rewards = ScreenTools.array(shop, "rewards");
            int ready = 0;
            for (int i = 0; i < rewards.length(); i++) {
                JSONObject r = rewards.optJSONObject(i);
                if (r != null && canRedeem(r)) ready++;
            }
            return ready > 0 ? String.valueOf(ready) : "";
        }
        return "";
    }

    private void switchTab(int nextTab) {
        boolean enteringShop = nextTab == TAB_SHOP && activeTab != TAB_SHOP;
        boolean enteringReview = nextTab == TAB_REVIEW && activeTab != TAB_REVIEW;
        activeTab = nextTab;
        if (enteringShop) loadShopOnly();
        if (enteringReview) loadReviewOnly();
        render();
    }

    private void openGoal(String goalId) {
        if (goalId != null && !goalId.isEmpty()) {
            if (!goalId.equals(selectedGoalId)) {
                goalMoreOpen = false;
                subgoalComposerOpen = false;
            }
            selectedGoalId = goalId;
            goalPaneDetail = true;
        }
        activeTab = TAB_GOALS;
        render();
    }

    // ---------- Tab 0：今日清单 ----------

    private void renderDayTab(LinearLayout page) {
        final String targetDate = date;
        String today = ScreenTools.today();
        boolean isToday = targetDate.equals(today);
        boolean isFuture = targetDate.compareTo(today) > 0 || (day != null && day.optBoolean("isFuture"));

        LinearLayout dateBar = Ui.row(activity);
        Button prev = Ui.smallButton(activity, "‹", false);
        prev.setContentDescription("前一天");
        prev.setEnabled(targetDate.compareTo(MIN_DATE) > 0);
        prev.setTextSize(18);
        prev.setOnClickListener(view -> shiftDate(-1));
        dateBar.addView(prev, new LinearLayout.LayoutParams(Ui.dp(activity, 40), Ui.dp(activity, 40)));

        String badgeTag = isToday ? "今天" : (isFuture ? "未来" : "历史");
        Button datePick = Ui.smallButton(activity, prettyDate(targetDate) + " · " + badgeTag, false);
        datePick.setTextColor(Ui.TEXT);
        datePick.setOnClickListener(view -> chooseDate());
        LinearLayout.LayoutParams dateParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
        dateParams.leftMargin = Ui.dp(activity, 6);
        dateParams.rightMargin = Ui.dp(activity, 6);
        dateBar.addView(datePick, dateParams);

        Button next = Ui.smallButton(activity, "›", false);
        next.setContentDescription("后一天");
        next.setEnabled(targetDate.compareTo(MAX_DATE) < 0);
        next.setTextSize(18);
        next.setOnClickListener(view -> shiftDate(1));
        dateBar.addView(next, new LinearLayout.LayoutParams(Ui.dp(activity, 40), Ui.dp(activity, 40)));

        if (!isToday) {
            Button todayBtn = Ui.smallSoftButton(activity, "今天");
            todayBtn.setOnClickListener(view -> selectDate(ScreenTools.today()));
            LinearLayout.LayoutParams todayParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            todayParams.leftMargin = Ui.dp(activity, 6);
            dateBar.addView(todayBtn, todayParams);
        }
        page.addView(dateBar);

        if (day == null) {
            showLoadState(page, "正在读取清单...", dayError, this::loadDayOnly);
            return;
        }

        if (pendingUndo != null && pendingUndo.length() > 0) {
            LinearLayout undoBar = Ui.row(activity);
            undoBar.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 5), Ui.dp(activity, 8), Ui.dp(activity, 5));
            undoBar.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 3, activity));
            TextView undoText = Ui.text(activity, "改期已生效（5 秒内可撤销）", 12, Ui.GOLD);
            undoBar.addView(undoText, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button undoBtn = Ui.smallButton(activity, "撤销", false);
            undoBtn.setOnClickListener(view -> undoReschedule());
            undoBar.addView(undoBtn);
            LinearLayout.LayoutParams undoParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            undoParams.topMargin = Ui.dp(activity, 8);
            page.addView(undoBar, undoParams);
        }

        Button pickerBtn = Ui.button(activity, "＋ 从目标挑选事情", true);
        pickerBtn.setOnClickListener(view -> showPickerDialog(targetDate));
        LinearLayout.LayoutParams pickParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 40)
        );
        pickParams.topMargin = Ui.dp(activity, 8);
        page.addView(pickerBtn, pickParams);

        if (isFuture) {
            TextView futureNote = Ui.text(activity, "未来日期 · 可先安排，当天可勾选完成", 12, Ui.BLUE);
            futureNote.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 7), Ui.dp(activity, 10), Ui.dp(activity, 7));
            futureNote.setBackground(Ui.background(Ui.SOFT_BLUE, Ui.BLUE_LINE, 3, activity));
            LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            fp.topMargin = Ui.dp(activity, 8);
            page.addView(futureNote, fp);
        }

        JSONObject summary = day.optJSONObject("summary");
        LinearLayout statsRow = Ui.row(activity);
        LinearLayout.LayoutParams statsRowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        statsRowParams.topMargin = Ui.dp(activity, 10);
        for (int i = 0; i < TRACKS.length; i++) {
            String track = TRACKS[i];
            JSONObject bucket = summary == null ? null : summary.optJSONObject(track);
            int done = bucket == null ? 0 : bucket.optInt("done");
            int total = bucket == null ? 0 : bucket.optInt("total");
            int pct = total > 0 ? Math.round((done * 100f) / total) : 0;

            LinearLayout box = Ui.column(activity);
            box.setPadding(Ui.dp(activity, 9), Ui.dp(activity, 7), Ui.dp(activity, 9), Ui.dp(activity, 7));
            box.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
            LinearLayout head = Ui.row(activity);
            head.addView(Ui.text(activity, trackLabel(track), 11, Ui.MUTED),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            TextView ratio = Ui.heading(activity, done + "/" + total, 13);
            ratio.setTextColor(trackColor(track));
            head.addView(ratio);
            box.addView(head);
            View bar = Ui.progressTrack(activity, pct, trackColor(track));
            LinearLayout.LayoutParams barParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 5)
            );
            barParams.topMargin = Ui.dp(activity, 5);
            box.addView(bar, barParams);

            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) p.leftMargin = Ui.dp(activity, 6);
            statsRow.addView(box, p);
        }
        page.addView(statsRow, statsRowParams);

        JSONArray items = ScreenTools.array(day, "items");
        List<JSONObject> doneItems = new ArrayList<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it != null && !ScreenTools.string(it, "doneAt").isEmpty()) doneItems.add(it);
        }
        for (String track : TRACKS) {
            List<JSONObject> groupItems = new ArrayList<>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null || !track.equals(it.optString("track"))) continue;
                if (ScreenTools.string(it, "doneAt").isEmpty()) groupItems.add(it);
            }
            if (groupItems.isEmpty() && !"daily".equals(track)) continue;

            JSONObject bucket = summary == null ? null : summary.optJSONObject(track);
            int done = bucket == null ? 0 : bucket.optInt("done");
            int total = bucket == null ? 0 : bucket.optInt("total");

            LinearLayout groupHead = Ui.row(activity);
            groupHead.setPadding(0, Ui.dp(activity, 14), 0, Ui.dp(activity, 6));
            TextView gt = Ui.heading(activity, trackLabel(track), 16);
            gt.setTextColor(trackColor(track));
            groupHead.addView(gt);
            TextView gc = Ui.text(activity, "  " + done + " / " + total, 12, Ui.MUTED);
            groupHead.addView(gc, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            if ("daily".equals(track)) {
                Button newDaily = Ui.smallButton(activity, "详细新建", false);
                newDaily.setOnClickListener(view -> {
                    if (showingDay(targetDate)) showNodeDialog("create", null, null, "daily", "task", "", false);
                });
                groupHead.addView(newDaily);
            }
            page.addView(groupHead);

            if ("daily".equals(track)) {
                page.addView(buildDailyQuickAdd(targetDate));
                page.addView(Ui.space(activity, 8));
            }

            if (groupItems.isEmpty()) {
                TextView emptyDaily = Ui.text(activity, "暂无待办，可在上方随手记一条日常。", 12, Ui.MUTED);
                emptyDaily.setPadding(Ui.dp(activity, 2), Ui.dp(activity, 4), 0, Ui.dp(activity, 4));
                page.addView(emptyDaily);
            } else {
                for (JSONObject item : groupItems) {
                    page.addView(buildDayItemCard(item, targetDate, isFuture));
                    page.addView(Ui.space(activity, 7));
                }
            }
        }

        if (doneItems.isEmpty() && items.length() == 0) {
            LinearLayout emptyPanel = Ui.panel(activity);
            emptyPanel.setGravity(Gravity.CENTER);
            emptyPanel.addView(Ui.text(activity, "这一天还是空的，可以从目标里挑选今天要做的事，或直接记一条日常。", 13, Ui.MUTED));
            Button pick = Ui.smallSoftButton(activity, "从目标挑选");
            pick.setOnClickListener(view -> showPickerDialog(targetDate));
            emptyPanel.addView(pick);
            LinearLayout.LayoutParams ep = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            ep.topMargin = Ui.dp(activity, 12);
            page.addView(emptyPanel, ep);
        }

        if (!doneItems.isEmpty()) {
            int donePoints = 0;
            for (JSONObject it : doneItems) donePoints += it.optInt("earnedPoints", 0);
            Button fold = Ui.smallSoftButton(activity,
                (dayDoneOpen ? "▾ " : "▸ ") + "已完成 " + doneItems.size() + " 项" + (donePoints > 0 ? " · +" + donePoints + " 分" : ""));
            fold.setOnClickListener(view -> {
                dayDoneOpen = !dayDoneOpen;
                render();
            });
            LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 38)
            );
            fp.topMargin = Ui.dp(activity, 12);
            page.addView(fold, fp);
            if (dayDoneOpen) {
                page.addView(Ui.space(activity, 8));
                for (JSONObject item : doneItems) {
                    page.addView(buildDayItemCard(item, targetDate, isFuture));
                    page.addView(Ui.space(activity, 7));
                }
            }
        }

        // 可领取的阶段目标
        if (isToday) {
            List<JSONObject> claimable = new ArrayList<>();
            for (int i = 0; i < nodes.length(); i++) {
                JSONObject n = nodes.optJSONObject(i);
                if (n != null && n.optBoolean("readyToClaim")) claimable.add(n);
            }
            if (!claimable.isEmpty()) {
                page.addView(Ui.sectionTitle(activity, "阶段目标可领取"));
                LinearLayout claimPanel = Ui.panel(activity);
                for (JSONObject n : claimable) {
                    LinearLayout row = Ui.row(activity);
                    row.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 5));
                    row.addView(Ui.badge(activity, trackLabel(n.optString("track")), trackColor(n.optString("track")), trackSoft(n.optString("track"))));
                    addGap(row, 6);
                    TextView title = Ui.text(activity, n.optString("title"), 13, Ui.TEXT);
                    title.setMaxLines(1);
                    title.setEllipsize(android.text.TextUtils.TruncateAt.END);
                    row.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                    Button claim = Ui.smallSoftButton(activity, n.optInt("points") > 0 ? "领取 " + n.optInt("points") + " 分" : "完成目标");
                    claim.setOnClickListener(view -> completeNode(n));
                    row.addView(claim);
                    claimPanel.addView(row);
                }
                page.addView(claimPanel);
            }
        }

        // 当日入账
        JSONArray credits = ScreenTools.array(day, "credits");
        int dayTotal = 0;
        for (int i = 0; i < credits.length(); i++) {
            JSONObject row = credits.optJSONObject(i);
            if (row != null) dayTotal += row.optInt("delta", 0);
        }
        if (credits.length() > 0 || dayTotal > 0) {
            LinearLayout creditPanel = Ui.panel(activity);
            LinearLayout ch = Ui.row(activity);
            ch.addView(Ui.heading(activity, "当日入账", 15), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            TextView totalView = Ui.heading(activity, "+" + dayTotal + " 分", 15);
            totalView.setTextColor(Ui.PRIMARY_INK);
            ch.addView(totalView);
            creditPanel.addView(ch);
            for (int i = 0; i < credits.length() && i < 12; i++) {
                JSONObject row = credits.optJSONObject(i);
                if (row == null) continue;
                LinearLayout r = Ui.row(activity);
                r.setPadding(0, Ui.dp(activity, 6), 0, 0);
                r.addView(Ui.badge(activity,
                    trackLabel(row.optString("track")) + ("goal".equals(row.optString("reason")) ? "目标" : ""),
                    trackColor(row.optString("track")), trackSoft(row.optString("track"))));
                addGap(r, 6);
                TextView t = Ui.text(activity, row.optString("title"), 12, Ui.TEXT);
                t.setMaxLines(1);
                t.setEllipsize(android.text.TextUtils.TruncateAt.END);
                r.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                r.addView(Ui.text(activity, "+" + row.optInt("delta"), 12, trackColor(row.optString("track"))));
                creditPanel.addView(r);
            }
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            cp.topMargin = Ui.dp(activity, 12);
            page.addView(creditPanel, cp);
        }
    }

    private View buildDailyQuickAdd(String targetDate) {
        LinearLayout box = Ui.column(activity);
        box.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
        box.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BLUE_LINE, 4, activity));

        EditText titleInput = Ui.input(activity, "快速添加日常事项", false);
        box.addView(titleInput);

        LinearLayout bottom = Ui.row(activity);
        bottom.setPadding(0, Ui.dp(activity, 7), 0, 0);

        EditText ptsInput = Ui.numberInput(activity, "积分");
        ptsInput.setText(R.string.daily_default_points);
        bottom.addView(ptsInput, new LinearLayout.LayoutParams(Ui.dp(activity, 72), Ui.dp(activity, 38)));

        CheckBox repeatBox = new CheckBox(activity);
        repeatBox.setText("每天");
        repeatBox.setTextColor(Ui.MUTED);
        repeatBox.setTextSize(13);
        LinearLayout.LayoutParams rp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        rp.leftMargin = Ui.dp(activity, 8);
        bottom.addView(repeatBox, rp);

        Button add = Ui.smallButton(activity, "添加", true);
        add.setOnClickListener(view -> {
            if (!showingDay(targetDate)) return;
            String title = titleInput.getText().toString().trim();
            if (title.isEmpty()) {
                Ui.toast(activity, "请输入日常事项");
                return;
            }
            String pts = ptsInput.getText().toString().trim();
            String repeat = repeatBox.isChecked() ? "daily" : "once";
            Ui.setBusy(add, true, "添加");
            activity.api().post(
                "/life/day/" + ScreenTools.encode(targetDate) + "/daily",
                ScreenTools.json(
                    "title", title,
                    "description", "",
                    "points", pts.isEmpty() ? "10" : pts,
                    "repeat", repeat
                ),
                new WriteCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "daily".equals(repeat) ? "已添加每日重复日常" : "已加入日常");
                        afterDayWrite(data, targetDate, request);
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(add, false, "添加");
                        Ui.toast(activity, message);
                    }
                }
            );
        });
        bottom.addView(add);
        box.addView(bottom);
        return box;
    }

    private View buildDayItemCard(JSONObject item, String targetDate, boolean isFuture) {
        String track = item.optString("track", "main");
        boolean done = !ScreenTools.string(item, "doneAt").isEmpty();
        boolean isDaily = "daily".equals(track);
        boolean repeatDaily = "daily".equals(item.optString("repeat"));
        int accent = trackColor(track);
        String today = ScreenTools.today();

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 11), Ui.dp(activity, 10), Ui.dp(activity, 11), Ui.dp(activity, 10));
        card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
        if (done) card.setAlpha(0.68f);

        LinearLayout top = Ui.row(activity);
        top.setGravity(Gravity.TOP);

        Button check = new Button(activity);
        check.setText(done ? "✓" : "");
        check.setTextSize(15);
        check.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        check.setMinWidth(0);
        check.setMinimumWidth(0);
        check.setMinHeight(0);
        check.setMinimumHeight(0);
        check.setPadding(0, 0, 0, 0);
        check.setStateListAnimator(null);
        check.setTextColor(done ? Ui.BG : Color.TRANSPARENT);
        check.setBackground(Ui.background(
            done ? accent : Ui.BG_ELEVATED,
            done ? accent : Ui.BORDER_STRONG,
            3,
            activity
        ));
        check.setEnabled(!isFuture);
        check.setAlpha(isFuture ? 0.4f : 1f);
        check.setContentDescription(done ? "撤销完成" : "标记完成");
        check.setOnClickListener(view -> toggleDayItemDone(item, targetDate, !done));
        top.addView(check, new LinearLayout.LayoutParams(Ui.dp(activity, 36), Ui.dp(activity, 36)));

        LinearLayout main = Ui.column(activity);
        main.setPadding(Ui.dp(activity, 10), 0, 0, 0);
        TextView title = Ui.heading(activity, item.optString("title"), 15);
        if (done) {
            title.setTextColor(Ui.MUTED);
            title.setPaintFlags(title.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        }
        main.addView(title);

        JSONArray path = ScreenTools.array(item, "path");
        if (path.length() > 0) {
            StringBuilder crumb = new StringBuilder();
            for (int i = 0; i < path.length(); i++) {
                if (i > 0) crumb.append(" › ");
                crumb.append(path.optString(i));
            }
            TextView crumbView = Ui.text(activity, crumb.toString(), 11, Ui.MUTED);
            crumbView.setPadding(0, Ui.dp(activity, 3), 0, 0);
            main.addView(crumbView);
        }
        top.addView(main, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        card.addView(top);

        // 标签行
        LinearLayout meta = Ui.row(activity);
        meta.setPadding(Ui.dp(activity, 46), Ui.dp(activity, 7), 0, 0);
        String carriedFrom = ScreenTools.string(item, "carriedFrom");
        if (!carriedFrom.isEmpty()) {
            int days = Math.max(1, item.optInt("carriedDays", 1));
            meta.addView(Ui.badge(activity, "已顺延 " + days + " 天（原 " + shortDate(carriedFrom) + "）", Ui.GOLD, Ui.SOFT_GOLD));
            addGap(meta, 5);
        }
        int pts = done ? item.optInt("earnedPoints", item.optInt("points")) : item.optInt("points");
        meta.addView(Ui.badge(activity, (done ? "+" : "") + pts + " 分", accent, trackSoft(track)));
        if (repeatDaily) {
            addGap(meta, 5);
            String repeatLabel = isDaily ? "每天" : ("routine".equals(item.optString("source")) ? "每日固定" : "可重复");
            meta.addView(Ui.badge(activity, repeatLabel, Ui.MUTED, Ui.SURFACE_2));
        }
        card.addView(meta);

        // 操作行
        boolean canReschedule = !done && item.optBoolean("canReschedule", !(isDaily && repeatDaily));
        boolean removable = !done && (!isDaily || repeatDaily);
        boolean hasActions = canReschedule || removable || isDaily;
        if (hasActions) {
            HorizontalScrollView hsv = new HorizontalScrollView(activity);
            hsv.setHorizontalScrollBarEnabled(false);
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(Ui.dp(activity, 46), Ui.dp(activity, 8), 0, 0);

            if (canReschedule) {
                if (!carriedFrom.isEmpty() && targetDate.equals(today)) {
                    Button goToday = Ui.smallSoftButton(activity, "归到今天");
                    goToday.setOnClickListener(view -> rescheduleItem(item, targetDate, today));
                    actions.addView(goToday);
                    addGap(actions, 6);
                }
                String quickTargetDate = "";
                String quickLabel = "";
                if (targetDate.equals(today)) {
                    quickTargetDate = addDays(today, 1);
                    quickLabel = "推到明天";
                } else if (targetDate.compareTo(today) < 0) {
                    quickTargetDate = today;
                    quickLabel = "移到今天";
                } else if (addDays(targetDate, 1).compareTo(MAX_DATE) <= 0) {
                    quickTargetDate = addDays(targetDate, 1);
                    quickLabel = "推迟一天";
                }
                if (!quickTargetDate.isEmpty()) {
                    final String qt = quickTargetDate;
                    Button quick = Ui.smallSoftButton(activity, quickLabel);
                    quick.setOnClickListener(view -> rescheduleItem(item, targetDate, qt));
                    actions.addView(quick);
                    addGap(actions, 6);
                }
                Button resched = Ui.smallButton(activity, "改期…", false);
                resched.setOnClickListener(view -> showRescheduleDialog(item, targetDate));
                actions.addView(resched);
                addGap(actions, 6);
            }
            if (removable) {
                Button remove = Ui.smallButton(activity, carriedFrom.isEmpty() ? "移出当天" : "移回目标池", false);
                remove.setTextColor(Ui.MUTED);
                remove.setOnClickListener(view -> removeDayItem(item, targetDate));
                actions.addView(remove);
                addGap(actions, 6);
            }
            if (isDaily) {
                Button edit = Ui.smallButton(activity, "编辑", false);
                edit.setOnClickListener(view -> {
                    if (showingDay(targetDate)) showNodeDialog("edit", dailyNodeFromItem(item), null, "daily", "task", "", false);
                });
                actions.addView(edit);
            }
            hsv.addView(actions);
            card.addView(hsv);
        }
        return card;
    }

    private JSONObject dailyNodeFromItem(JSONObject item) {
        return ScreenTools.json(
            "id", item.optString("nodeId"),
            "track", "daily",
            "parentId", "",
            "kind", "task",
            "title", item.optString("title"),
            "description", item.optString("description"),
            "points", item.optInt("points"),
            "repeat", item.optString("repeat", "once"),
            "isRoutine", "daily".equals(item.optString("repeat")),
            "status", item.optString("status", "active"),
            "childCount", 0
        );
    }

    private void toggleDayItemDone(JSONObject item, String targetDate, boolean nextDone) {
        if (!showingDay(targetDate) || day.optBoolean("isFuture") || targetDate.compareTo(ScreenTools.today()) > 0) return;
        activity.api().post(
            "/life/day/" + ScreenTools.encode(targetDate) + "/items/" + ScreenTools.encode(item.optString("id")) + "/done",
            ScreenTools.json("done", nextDone),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (nextDone) {
                        JSONObject awarded = data.optJSONObject("awarded");
                        Ui.toast(activity, awarded != null
                            ? "完成「" + item.optString("title") + "」，+" + awarded.optInt("points") + " " + trackLabel(awarded.optString("track")) + "积分"
                            : "已完成「" + item.optString("title") + "」");
                    } else {
                        Ui.toast(activity, "已撤销「" + item.optString("title") + "」");
                    }
                    afterDayWrite(data, targetDate, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void removeDayItem(JSONObject item, String targetDate) {
        if (!showingDay(targetDate)) return;
        activity.api().delete(
            "/life/day/" + ScreenTools.encode(targetDate) + "/items/" + ScreenTools.encode(item.optString("id")),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, !ScreenTools.string(item, "carriedFrom").isEmpty()
                        ? "已移出清单，不再顺延" : "已移出清单");
                    afterDayWrite(data, targetDate, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    // ---------- 清单改期与撤销 ----------

    private String addDays(String dateKey, int days) {
        Calendar cal = calendarFor(dateKey);
        cal.add(Calendar.DAY_OF_MONTH, days);
        return ScreenTools.formatDate(cal.getTime(), "yyyy-MM-dd");
    }

    private String relativeDateLabel(String dateKey) {
        String today = ScreenTools.today();
        if (dateKey.equals(today)) return "今天";
        if (dateKey.equals(addDays(today, 1))) return "明天";
        if (dateKey.equals(addDays(today, 2))) return "后天";
        return shortDate(dateKey);
    }

    private List<String[]> buildReschedulePresets(String currentPlanDate) {
        String today = ScreenTools.today();
        Calendar cal = calendarFor(today);
        int weekday = cal.get(Calendar.DAY_OF_WEEK);
        // Calendar.DAY_OF_WEEK: 周日=1，周一=2 ... 周六=7；到下一个周一的偏移
        int deltaMonday = weekday == Calendar.SUNDAY ? 1 : (9 - weekday);
        String nextMonday = addDays(today, deltaMonday);
        String[][] candidates = {
            {"今天", today},
            {"明天", addDays(today, 1)},
            {"后天", addDays(today, 2)},
            {"下周一", nextMonday},
            {"一周后", addDays(today, 7)},
        };
        List<String[]> presets = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String[] c : candidates) {
            String d = c[1];
            if (d.compareTo(today) < 0 || d.compareTo(MAX_DATE) > 0) continue;
            if (d.equals(currentPlanDate)) continue;
            if (!seen.add(d)) continue;
            presets.add(c);
            if (presets.size() >= 4) break;
        }
        return presets;
    }

    private void showRescheduleDialog(JSONObject item, String dayDate) {
        if (item == null) return;
        String currentPlan = ScreenTools.string(item, "planDate");
        if (currentPlan.isEmpty()) currentPlan = ScreenTools.string(item, "carriedFrom");
        if (currentPlan.isEmpty()) currentPlan = dayDate;
        List<String[]> presets = buildReschedulePresets(currentPlan);
        List<String> labels = new ArrayList<>();
        for (String[] p : presets) labels.add(p[0] + " · " + shortDate(p[1]));
        labels.add("自选日期…");
        final String planDate = currentPlan;
        new AlertDialog.Builder(activity)
            .setTitle("改期：" + item.optString("title"))
            .setMessage("原计划 " + shortDate(currentPlan) + " · 选择今天及以后的新日期")
            .setItems(labels.toArray(new String[0]), (dialog, which) -> {
                if (which >= 0 && which < presets.size()) {
                    rescheduleItem(item, dayDate, presets.get(which)[1]);
                } else {
                    chooseRescheduleDate(item, dayDate, planDate);
                }
            })
            .setNegativeButton("取消", null)
            .show();
    }

    private void chooseRescheduleDate(JSONObject item, String dayDate, String currentPlan) {
        String today = ScreenTools.today();
        String initial = currentPlan.compareTo(today) >= 0 ? currentPlan : today;
        Calendar initialCal = calendarFor(initial);
        DatePickerDialog picker = new DatePickerDialog(
            activity,
            (view, year, month, dayOfMonth) -> {
                String target = String.format(Locale.US, "%04d-%02d-%02d", year, month + 1, dayOfMonth);
                rescheduleItem(item, dayDate, target);
            },
            initialCal.get(Calendar.YEAR),
            initialCal.get(Calendar.MONTH),
            initialCal.get(Calendar.DAY_OF_MONTH)
        );
        picker.getDatePicker().setMinDate(calendarFor(today).getTimeInMillis());
        picker.getDatePicker().setMaxDate(calendarFor(MAX_DATE).getTimeInMillis());
        picker.show();
    }

    private void rescheduleItem(JSONObject item, String dayDate, String targetDate) {
        if (item == null || !showingDay(dayDate)) return;
        String today = ScreenTools.today();
        if (targetDate == null || targetDate.isEmpty() || targetDate.compareTo(today) < 0 || targetDate.compareTo(MAX_DATE) > 0) {
            Ui.toast(activity, "请选择今天及以后的有效日期");
            return;
        }
        activity.api().post(
            "/life/day/" + ScreenTools.encode(dayDate) + "/items/" + ScreenTools.encode(item.optString("id")) + "/reschedule",
            ScreenTools.json("targetDate", targetDate),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    boolean moved = data.optBoolean("moved");
                    boolean merged = data.optBoolean("merged");
                    String label = relativeDateLabel(targetDate);
                    JSONArray undo = data.optJSONArray("undo");
                    if (!moved) {
                        Ui.toast(activity, "该事项已在这一天");
                    } else if (merged) {
                        Ui.toast(activity, "目标日期已有「" + item.optString("title") + "」，已合并至" + label);
                    } else {
                        Ui.toast(activity, "已将「" + item.optString("title") + "」改期到" + label);
                    }
                    if (undo != null && undo.length() > 0) {
                        pendingUndo = undo;
                        pendingUndoDate = dayDate;
                        final JSONArray thisUndo = pendingUndo;
                        uiHandler.postDelayed(() -> {
                            if (pendingUndo == thisUndo) {
                                pendingUndo = null;
                                pendingUndoDate = "";
                                if (host != null && activeTab == TAB_DAY) render();
                            }
                        }, 5000L);
                    }
                    afterDayWrite(data, dayDate, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void undoReschedule() {
        if (pendingUndo == null || pendingUndo.length() == 0) return;
        final String dayDate = pendingUndoDate;
        final JSONArray entries = pendingUndo;
        pendingUndo = null;
        pendingUndoDate = "";
        if (!showingDay(dayDate)) {
            refreshAll();
            return;
        }
        activity.api().post(
            "/life/day/" + ScreenTools.encode(dayDate) + "/items/reschedule-batch",
            ScreenTools.json("restore", entries),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "已撤销改期");
                    afterDayWrite(data, dayDate, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    // ---------- Tab 1：目标工作台 ----------

    private boolean isNarrowScreen() {
        return activity.getResources().getConfiguration().screenWidthDp < 600;
    }

    private boolean isOngoingGoal(JSONObject node) {
        return node != null && "goal".equals(node.optString("kind")) && node.optBoolean("isOngoing", false);
    }

    private int earnedOf(JSONObject node) {
        return node == null ? 0 : node.optInt("earnedPoints", 0);
    }

    private List<JSONObject> looseSideTasks() {
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n != null && "side".equals(n.optString("track"))
                && ScreenTools.string(n, "parentId").isEmpty()
                && "task".equals(n.optString("kind"))) {
                list.add(n);
            }
        }
        return list;
    }

    private String ensureSelectedGoalId() {
        if (SIDE_LOOSE_ID.equals(selectedGoalId)) {
            if (!looseSideTasks().isEmpty()) return SIDE_LOOSE_ID;
        } else if (!selectedGoalId.isEmpty()) {
            JSONObject current = nodeById(selectedGoalId);
            if (current != null && "goal".equals(current.optString("kind"))) return current.optString("id");
        }
        List<JSONObject> mainRoots = rootsOf("main");
        if (!mainRoots.isEmpty()) {
            selectedGoalId = mainRoots.get(0).optString("id");
            return selectedGoalId;
        }
        for (JSONObject n : rootsOf("side")) {
            if ("goal".equals(n.optString("kind"))) {
                selectedGoalId = n.optString("id");
                return selectedGoalId;
            }
        }
        if (!looseSideTasks().isEmpty()) {
            selectedGoalId = SIDE_LOOSE_ID;
            return SIDE_LOOSE_ID;
        }
        selectedGoalId = "";
        return "";
    }

    private void selectGoal(String goalId) {
        if (goalId == null || goalId.isEmpty()) return;
        if (!goalId.equals(selectedGoalId)) {
            selectedGoalId = goalId;
            goalMoreOpen = false;
            subgoalComposerOpen = false;
        }
        goalPaneDetail = true;
        render();
    }

    private void renderGoalsTab(LinearLayout page) {
        String selectedId = ensureSelectedGoalId();
        if (selectedId.isEmpty()) goalPaneDetail = false;
        if (isNarrowScreen()) {
            if (goalPaneDetail && !selectedId.isEmpty()) {
                page.addView(buildGoalDetail(selectedId));
            } else {
                page.addView(buildGoalNav(selectedId));
            }
            return;
        }
        LinearLayout shell = Ui.row(activity);
        shell.setGravity(Gravity.TOP);
        LinearLayout navCol = Ui.column(activity);
        navCol.addView(buildGoalNav(selectedId));
        LinearLayout.LayoutParams navParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 0.4f);
        navParams.rightMargin = Ui.dp(activity, 10);
        shell.addView(navCol, navParams);
        LinearLayout detailCol = Ui.column(activity);
        detailCol.addView(buildGoalDetail(selectedId));
        shell.addView(detailCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 0.6f));
        page.addView(shell);
    }

    private View buildGoalNav(String selectedId) {
        LinearLayout nav = Ui.column(activity);
        nav.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 10), Ui.dp(activity, 10), Ui.dp(activity, 10));
        nav.setBackground(Ui.background(Ui.PANEL, Ui.BORDER, 4, activity));

        // 人生主线
        LinearLayout mainHead = Ui.row(activity);
        mainHead.addView(Ui.heading(activity, "人生主线", 15), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        nav.addView(mainHead);
        LinearLayout mainList = Ui.column(activity);
        mainList.setPadding(0, Ui.dp(activity, 6), 0, 0);
        appendGoalNavItems(mainList, "main", "", 0, selectedId);
        if (mainList.getChildCount() == 0) {
            Button addMain = Ui.smallSoftButton(activity, "＋ 设定人生主线");
            addMain.setOnClickListener(view -> showNodeDialog("create", null, null, "main", "ongoing", "", false));
            mainList.addView(addMain, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 38)
            ));
        }
        nav.addView(mainList);

        // 支线
        LinearLayout sideHead = Ui.row(activity);
        sideHead.setPadding(0, Ui.dp(activity, 14), 0, 0);
        sideHead.addView(Ui.heading(activity, "支线", 15), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button addSide = Ui.smallSoftButton(activity, "＋ 新建");
        addSide.setOnClickListener(view -> showNodeDialog("create", null, null, "side", "ongoing", "", false));
        sideHead.addView(addSide);
        nav.addView(sideHead);

        LinearLayout sideList = Ui.column(activity);
        sideList.setPadding(0, Ui.dp(activity, 6), 0, 0);
        appendGoalNavItems(sideList, "side", "", 0, selectedId);
        List<JSONObject> loose = looseSideTasks();
        if (!loose.isEmpty()) {
            int activeLoose = 0;
            for (JSONObject t : loose) if (!"completed".equals(t.optString("status"))) activeLoose++;
            sideList.addView(buildGoalNavRow("·", "其他支线事情", activeLoose + " 项", "side", 0, SIDE_LOOSE_ID.equals(selectedId), () -> selectGoal(SIDE_LOOSE_ID)));
        }
        if (sideList.getChildCount() == 0) {
            Button addFirstSide = Ui.smallSoftButton(activity, "＋ 新建第一条支线");
            addFirstSide.setOnClickListener(view -> showNodeDialog("create", null, null, "side", "ongoing", "", false));
            sideList.addView(addFirstSide, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 38)
            ));
        }
        nav.addView(sideList);
        return nav;
    }

    private void appendGoalNavItems(LinearLayout list, String track, String parentId, int depth, String selectedId) {
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n == null || !track.equals(n.optString("track"))) continue;
            if (!"goal".equals(n.optString("kind"))) continue;
            if (!parentId.equals(ScreenTools.string(n, "parentId"))) continue;
            final String id = n.optString("id");
            boolean ongoing = isOngoingGoal(n);
            boolean done = "completed".equals(n.optString("status"));
            int earned = earnedOf(n);
            String glyph = ongoing ? "∞" : (done ? "✓" : "○");
            String score = (earned > 0 || ongoing) ? earned + " 分" : "";
            final int d = depth;
            list.addView(buildGoalNavRow(glyph, n.optString("title"), score, track, depth, id.equals(selectedId), () -> selectGoal(id)));
            appendGoalNavItems(list, track, id, d + 1, selectedId);
        }
    }

    private View buildGoalNavRow(
        String glyph,
        String title,
        String score,
        String track,
        int depth,
        boolean active,
        Runnable onClick
    ) {
        LinearLayout row = Ui.row(activity);
        int padLeft = 8 + Math.min(depth, 4) * 12;
        row.setPadding(Ui.dp(activity, padLeft), Ui.dp(activity, 8), Ui.dp(activity, 8), Ui.dp(activity, 8));
        row.setBackground(active
            ? Ui.background(Ui.PRIMARY_SOFT, Ui.PRIMARY_LINE, 3, activity)
            : Ui.background(Color.TRANSPARENT, Color.TRANSPARENT, 3, activity));
        TextView glyphView = Ui.text(activity, glyph, 13, "∞".equals(glyph) ? Ui.GOLD : Ui.MUTED);
        row.addView(glyphView, new LinearLayout.LayoutParams(Ui.dp(activity, 18), ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView titleView = Ui.text(activity, title, 13, active ? Ui.TEXT : Ui.TEXT);
        titleView.setMaxLines(1);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (score != null && !score.isEmpty()) {
            TextView scoreView = Ui.text(activity, score, 11, Ui.GOLD);
            scoreView.setPadding(Ui.dp(activity, 6), 0, 0, 0);
            row.addView(scoreView);
        }
        row.setOnClickListener(view -> onClick.run());
        row.setClickable(true);
        row.setFocusable(true);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = Ui.dp(activity, 4);
        row.setLayoutParams(params);
        return row;
    }

    private View buildGoalDetail(String selectedId) {
        LinearLayout detail = Ui.column(activity);

        if (isNarrowScreen()) {
            Button back = Ui.smallSoftButton(activity, "← 返回目标目录");
            back.setOnClickListener(view -> {
                goalPaneDetail = false;
                render();
            });
            detail.addView(back, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            ));
            detail.addView(Ui.space(activity, 8));
        }

        if (SIDE_LOOSE_ID.equals(selectedId)) {
            buildLooseSideDetail(detail);
            return detail;
        }

        JSONObject goal = nodeById(selectedId);
        if (goal == null) {
            LinearLayout empty = Ui.panel(activity);
            empty.setGravity(Gravity.CENTER);
            empty.addView(Ui.heading(activity, "开始规划你的目标", 19));
            TextView hint = Ui.text(activity, "在这里设定一条人生主线或多条支线，拆解子目标与具体事情。新建的事情会留在目标里，每天按需挑进今日清单。", 13, Ui.MUTED);
            hint.setGravity(Gravity.CENTER);
            hint.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 14));
            empty.addView(hint);
            Button mainBtn = Ui.button(activity, "设定人生主线", true);
            mainBtn.setOnClickListener(view -> showNodeDialog("create", null, null, "main", "ongoing", "", false));
            empty.addView(mainBtn, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
            ));
            Button sideBtn = Ui.softButton(activity, "新建支线");
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
            );
            sp.topMargin = Ui.dp(activity, 8);
            sideBtn.setOnClickListener(view -> showNodeDialog("create", null, null, "side", "ongoing", "", false));
            empty.addView(sideBtn, sp);
            detail.addView(empty);
            return detail;
        }

        boolean ongoing = isOngoingGoal(goal);
        boolean done = "completed".equals(goal.optString("status"));
        int accent = trackColor(goal.optString("track"));
        List<JSONObject> kids = childrenOf(goal.optString("id"));
        List<JSONObject> subgoals = new ArrayList<>();
        List<JSONObject> tasks = new ArrayList<>();
        for (JSONObject kid : kids) {
            if ("goal".equals(kid.optString("kind"))) subgoals.add(kid);
            else if ("task".equals(kid.optString("kind"))) tasks.add(kid);
        }

        // 面包屑
        List<JSONObject> ancestors = new ArrayList<>();
        JSONObject cursor = goal;
        int guard = 0;
        while (cursor != null && guard < 64) {
            String pid = ScreenTools.string(cursor, "parentId");
            if (pid.isEmpty()) break;
            JSONObject parent = nodeById(pid);
            if (parent == null) break;
            ancestors.add(0, parent);
            cursor = parent;
            guard++;
        }
        if (!ancestors.isEmpty()) {
            HorizontalScrollView crumbScroll = new HorizontalScrollView(activity);
            crumbScroll.setHorizontalScrollBarEnabled(false);
            LinearLayout crumbs = Ui.row(activity);
            for (JSONObject anc : ancestors) {
                final String ancId = anc.optString("id");
                Button b = Ui.smallButton(activity, anc.optString("title"), false);
                b.setTextColor(Ui.MUTED);
                b.setBackground(Ui.background(Color.TRANSPARENT, Color.TRANSPARENT, 3, activity));
                b.setOnClickListener(view -> selectGoal(ancId));
                crumbs.addView(b);
                crumbs.addView(Ui.text(activity, "›", 14, Ui.FAINT));
            }
            crumbScroll.addView(crumbs);
            detail.addView(crumbScroll);
            detail.addView(Ui.space(activity, 5));
        }

        // Hero 卡片
        LinearLayout hero = Ui.column(activity);
        hero.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 11), Ui.dp(activity, 12), Ui.dp(activity, 11));
        hero.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, accent, activity));

        LinearLayout titleRow = Ui.row(activity);
        titleRow.setGravity(Gravity.TOP);
        TextView title = Ui.heading(activity, goal.optString("title"), 19);
        titleRow.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        titleRow.addView(Ui.badge(activity, ongoing ? "∞ 长期目标" : "阶段目标 · " + goal.optInt("points") + " 分",
            ongoing ? Ui.GOLD : Ui.PRIMARY_INK, ongoing ? Ui.SOFT_GOLD : Ui.PRIMARY_SOFT));
        if (done) {
            addGap(titleRow, 5);
            titleRow.addView(Ui.badge(activity, "已完成", Ui.OK, Ui.SOFT_OK));
        }
        hero.addView(titleRow);

        String desc = goal.optString("description", "").trim();
        if (!desc.isEmpty()) {
            TextView descView = Ui.text(activity, desc, 12, Ui.MUTED);
            descView.setLineSpacing(Ui.dp(activity, 3), 1f);
            descView.setPadding(0, Ui.dp(activity, 6), 0, 0);
            hero.addView(descView);
        }

        LinearLayout earnedRow = Ui.row(activity);
        earnedRow.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 4));
        earnedRow.addView(Ui.text(activity, "已获得 ", 12, Ui.MUTED));
        TextView earnedNum = Ui.heading(activity, String.valueOf(earnedOf(goal)), 19);
        earnedNum.setTextColor(accent);
        earnedRow.addView(earnedNum);
        earnedRow.addView(Ui.text(activity, " 分", 12, Ui.MUTED));
        hero.addView(earnedRow);

        HorizontalScrollView actionScroll = new HorizontalScrollView(activity);
        actionScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout heroActions = Ui.row(activity);
        if (!ongoing && !done) {
            if (goal.optBoolean("canComplete")) {
                boolean ready = goal.optBoolean("readyToClaim");
                Button claim = Ui.smallButton(activity, ready ? "领取 " + goal.optInt("points") + " 分" : "完成目标", ready);
                claim.setOnClickListener(view -> completeNode(goal));
                heroActions.addView(claim);
            } else {
                String waitingText = goal.optBoolean("repeatOnly") ? "需添加一次性子项" : "待完成 " + goal.optInt("pendingCount");
                Button waiting = Ui.smallButton(activity, waitingText, false);
                waiting.setEnabled(false);
                waiting.setAlpha(0.55f);
                heroActions.addView(waiting);
            }
            addGap(heroActions, 6);
        }
        if (done) {
            Button reopen = Ui.smallButton(activity, "撤销完成", false);
            reopen.setOnClickListener(view -> reopenNode(goal));
            heroActions.addView(reopen);
            addGap(heroActions, 6);
        }
        Button edit = Ui.smallButton(activity, "编辑", false);
        edit.setOnClickListener(view -> showNodeDialog("edit", goal, null, goal.optString("track"), kindKeyOf(goal), "", false));
        heroActions.addView(edit);
        addGap(heroActions, 6);
        Button more = Ui.smallButton(activity, goalMoreOpen ? "收起 •••" : "•••", false);
        more.setOnClickListener(view -> {
            goalMoreOpen = !goalMoreOpen;
            render();
        });
        heroActions.addView(more);
        actionScroll.addView(heroActions);
        hero.addView(actionScroll);

        if (goalMoreOpen) {
            LinearLayout moreBar = Ui.row(activity);
            moreBar.setPadding(0, Ui.dp(activity, 8), 0, 0);
            Button wrap = Ui.smallSoftButton(activity, "⤴ 套上层目标");
            wrap.setOnClickListener(view -> showNodeDialog("wrap", goal, null, goal.optString("track"), "", "", false));
            moreBar.addView(wrap);
            List<JSONObject> siblings = siblingsOf(goal);
            int idx = -1;
            for (int i = 0; i < siblings.size(); i++) {
                if (goal.optString("id").equals(siblings.get(i).optString("id"))) { idx = i; break; }
            }
            boolean isMainRoot = "main".equals(goal.optString("track")) && ScreenTools.string(goal, "parentId").isEmpty();
            if (!isMainRoot && siblings.size() > 1) {
                addGap(moreBar, 6);
                Button up = Ui.smallButton(activity, "↑上移", false);
                up.setEnabled(idx > 0);
                up.setAlpha(idx > 0 ? 1f : 0.45f);
                up.setOnClickListener(view -> moveGoalNode(goal, "up"));
                moreBar.addView(up);
                addGap(moreBar, 6);
                Button down = Ui.smallButton(activity, "↓下移", false);
                down.setEnabled(idx >= 0 && idx < siblings.size() - 1);
                down.setAlpha(down.isEnabled() ? 1f : 0.45f);
                down.setOnClickListener(view -> moveGoalNode(goal, "down"));
                moreBar.addView(down);
            }
            addGap(moreBar, 6);
            Button del = Ui.smallDangerButton(activity, "删除此目标");
            del.setOnClickListener(view -> confirmDeleteNode(goal));
            moreBar.addView(del);
            HorizontalScrollView moreScroll = new HorizontalScrollView(activity);
            moreScroll.setHorizontalScrollBarEnabled(false);
            moreScroll.addView(moreBar);
            hero.addView(moreScroll);
        }

        // 进度可视化
        if (ongoing) {
            hero.addView(buildMomentumCard(goal));
        } else {
            hero.addView(buildGoalProgressCard(goal, done));
        }
        detail.addView(hero);

        // 子目标
        boolean canAddSubgoal = !done && goal.optInt("depth", 0) < MAX_NODE_DEPTH - 1;
        if (!subgoals.isEmpty() || canAddSubgoal) {
            LinearLayout subHead = Ui.row(activity);
            subHead.setPadding(0, Ui.dp(activity, 14), 0, Ui.dp(activity, 6));
            subHead.addView(Ui.heading(activity, "子目标" + (subgoals.isEmpty() ? "" : " " + subgoals.size()), 16),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            if (canAddSubgoal) {
                Button addSub = Ui.smallSoftButton(activity, subgoalComposerOpen ? "收起" : "＋ 新建子目标");
                addSub.setOnClickListener(view -> {
                    subgoalComposerOpen = !subgoalComposerOpen;
                    subgoalOngoing = false;
                    render();
                });
                subHead.addView(addSub);
            }
            detail.addView(subHead);

            if (subgoalComposerOpen && canAddSubgoal) {
                detail.addView(buildSubgoalComposer(goal));
            }

            List<JSONObject> activeSubs = new ArrayList<>();
            List<JSONObject> doneSubs = new ArrayList<>();
            for (JSONObject sg : subgoals) {
                boolean sgDone = "completed".equals(sg.optString("status"));
                if (ongoing && sgDone) doneSubs.add(sg);
                else activeSubs.add(sg);
            }
            for (JSONObject sg : activeSubs) detail.addView(buildSubgoalRow(sg));
            if (!doneSubs.isEmpty()) {
                int donePoints = 0;
                for (JSONObject sg : doneSubs) donePoints += earnedOf(sg);
                boolean open = subgoalDoneOpen.contains(goal.optString("id"));
                Button fold = Ui.smallSoftButton(activity,
                    (open ? "▾ " : "▸ ") + "已完成子目标 " + doneSubs.size() + " 项" + (donePoints > 0 ? " · +" + donePoints + " 分" : ""));
                fold.setOnClickListener(view -> {
                    String gid = goal.optString("id");
                    if (subgoalDoneOpen.contains(gid)) subgoalDoneOpen.remove(gid);
                    else subgoalDoneOpen.add(gid);
                    render();
                });
                LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 36)
                );
                fp.topMargin = Ui.dp(activity, 4);
                detail.addView(fold, fp);
                if (open) {
                    for (JSONObject sg : doneSubs) detail.addView(buildSubgoalRow(sg));
                }
            }
        }

        // 具体事情
        LinearLayout taskHead = Ui.row(activity);
        taskHead.setPadding(0, Ui.dp(activity, 14), 0, Ui.dp(activity, 6));
        int activeTaskCount = 0;
        List<JSONObject> activeTasks = new ArrayList<>();
        List<JSONObject> doneTasks = new ArrayList<>();
        for (JSONObject t : tasks) {
            if ("completed".equals(t.optString("status"))) doneTasks.add(t);
            else { activeTasks.add(t); activeTaskCount++; }
        }
        taskHead.addView(Ui.heading(activity, "具体事情 " + activeTaskCount, 16),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        detail.addView(taskHead);

        if (!done) detail.addView(buildGoalQuickAdd(goal));
        Set<String> scheduled = scheduledNodeIds();
        if (activeTasks.isEmpty()) {
            TextView emptyTasks = Ui.text(activity, done ? "该阶段目标已完成" : "还没有具体事情，在上方输入即可保存到目标。", 12, Ui.MUTED);
            emptyTasks.setPadding(Ui.dp(activity, 2), Ui.dp(activity, 4), 0, Ui.dp(activity, 4));
            detail.addView(emptyTasks);
        } else {
            for (JSONObject t : activeTasks) detail.addView(buildGoalTaskRow(t, tasks, scheduled));
        }
        if (!doneTasks.isEmpty()) {
            int doneTaskPoints = 0;
            for (JSONObject t : doneTasks) doneTaskPoints += earnedOf(t);
            boolean open = goalDoneOpen.contains(goal.optString("id"));
            Button fold = Ui.smallSoftButton(activity,
                (open ? "▾ " : "▸ ") + "已完成 " + doneTasks.size() + " 项" + (doneTaskPoints > 0 ? " · +" + doneTaskPoints + " 分" : ""));
            fold.setOnClickListener(view -> {
                String gid = goal.optString("id");
                if (goalDoneOpen.contains(gid)) goalDoneOpen.remove(gid);
                else goalDoneOpen.add(gid);
                render();
            });
            LinearLayout.LayoutParams fp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 36)
            );
            fp.topMargin = Ui.dp(activity, 8);
            detail.addView(fold, fp);
            if (open) {
                detail.addView(Ui.space(activity, 6));
                for (JSONObject t : doneTasks) detail.addView(buildGoalTaskRow(t, tasks, scheduled));
            }
        }
        return detail;
    }

    private String kindKeyOf(JSONObject node) {
        if ("task".equals(node.optString("kind"))) return "task";
        return isOngoingGoal(node) ? "ongoing" : "goal";
    }

    private View buildMomentumCard(JSONObject goal) {
        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
        card.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cp.topMargin = Ui.dp(activity, 10);
        card.setLayoutParams(cp);

        JSONObject recent = goal.optJSONObject("recent");
        int points7 = recent == null ? 0 : recent.optInt("points7", 0);
        int points30 = recent == null ? 0 : recent.optInt("points30", 0);
        int activeDays30 = recent == null ? 0 : recent.optInt("activeDays30", 0);
        JSONArray spark = recent == null ? null : recent.optJSONArray("spark14");
        JSONArray sparkActive = recent == null ? null : recent.optJSONArray("spark14Active");

        boolean activeIn7 = false;
        int maxSpark = 1;
        for (int i = 0; i < 14; i++) {
            int pts = spark == null ? 0 : spark.optInt(i, 0);
            boolean active = sparkActive != null ? sparkActive.optInt(i, 0) > 0 : pts > 0;
            if (i >= 7 && (active || pts > 0)) activeIn7 = true;
            if (pts > maxSpark) maxSpark = pts;
        }
        String stateLabel = activeIn7 ? "近期推进中" : (activeDays30 > 0 ? "近 7 天暂无推进" : "等待首次推进");
        int stateColor = activeIn7 ? Ui.OK : (activeDays30 > 0 ? Ui.GOLD : Ui.MUTED);

        LinearLayout stats = Ui.row(activity);
        String[][] items = {
            {"近 7 天", "+" + points7 + " 分"},
            {"近 30 天", "+" + points30 + " 分"},
            {"30 天活跃", activeDays30 + " 天"},
        };
        for (int i = 0; i < items.length; i++) {
            LinearLayout col = Ui.column(activity);
            col.addView(Ui.text(activity, items[i][0], 10, Ui.MUTED));
            TextView v = Ui.heading(activity, items[i][1], 14);
            v.setTextColor(Ui.GOLD);
            col.addView(v);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) p.leftMargin = Ui.dp(activity, 6);
            stats.addView(col, p);
        }
        card.addView(stats);

        LinearLayout stateRow = Ui.row(activity);
        stateRow.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 4));
        stateRow.addView(Ui.badge(activity, stateLabel, stateColor, Ui.SURFACE_2));
        stateRow.addView(Ui.text(activity, "  近 14 天节奏（最右为今天）", 10, Ui.MUTED));
        card.addView(stateRow);

        LinearLayout bars = Ui.row(activity);
        bars.setGravity(Gravity.BOTTOM);
        bars.setPadding(Ui.dp(activity, 2), Ui.dp(activity, 4), Ui.dp(activity, 2), 0);
        int chartHeight = Ui.dp(activity, 44);
        for (int i = 0; i < 14; i++) {
            int pts = spark == null ? 0 : spark.optInt(i, 0);
            boolean active = sparkActive != null ? sparkActive.optInt(i, 0) > 0 : pts > 0;
            int heightDp = pts > 0 ? Math.max(8, Math.round(pts * 38f / maxSpark)) : (active ? 7 : 4);
            View bar = new View(activity);
            bar.setBackground(Ui.background(active ? Ui.GOLD : Ui.BORDER, Color.TRANSPARENT, 2, activity));
            if (active) bar.setAlpha(pts > 0 ? 0.92f : 0.45f);
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(0, Ui.dp(activity, heightDp), 1);
            if (i > 0) bp.leftMargin = Ui.dp(activity, 2);
            LinearLayout holder = Ui.column(activity);
            LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(0, chartHeight, 1);
            if (i > 0) hp.leftMargin = Ui.dp(activity, 2);
            holder.setGravity(Gravity.BOTTOM);
            holder.addView(bar, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, heightDp)
            ));
            bars.addView(holder, hp);
        }
        card.addView(bars);
        return card;
    }

    private View buildGoalProgressCard(JSONObject goal, boolean done) {
        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
        card.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cp.topMargin = Ui.dp(activity, 10);
        card.setLayoutParams(cp);

        JSONObject progress = goal.optJSONObject("progress");
        int total = progress == null ? 0 : progress.optInt("total", 0);
        int pdone = progress == null ? 0 : progress.optInt("done", 0);
        int percent = done ? 100 : (progress == null ? 0 : progress.optInt("percent", 0));
        String status;
        if (done) status = "阶段目标已达成";
        else if (goal.optBoolean("readyToClaim")) status = "全部子项已完成，可领取 " + goal.optInt("points") + " 分";
        else if (goal.optBoolean("repeatOnly")) status = "每日重复事项不计入阶段目标完成";
        else if (total > 0) status = "已完成 " + pdone + " / " + total + " 项";
        else status = "尚未拆解待办子项";

        LinearLayout head = Ui.row(activity);
        head.addView(Ui.text(activity, status, 12, done ? Ui.OK : Ui.TEXT),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView pct = Ui.heading(activity, percent + "%", 17);
        pct.setTextColor(done ? Ui.OK : Ui.PRIMARY_INK);
        head.addView(pct);
        card.addView(head);
        View bar = Ui.progressTrack(activity, percent, done ? Ui.OK : Ui.PRIMARY_INK);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 6)
        );
        bp.topMargin = Ui.dp(activity, 7);
        card.addView(bar, bp);
        return card;
    }

    private View buildSubgoalComposer(JSONObject parentGoal) {
        LinearLayout box = Ui.column(activity);
        box.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
        box.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        bp.bottomMargin = Ui.dp(activity, 8);
        box.setLayoutParams(bp);

        final boolean parentOngoing = isOngoingGoal(parentGoal);
        EditText titleInput = Ui.input(activity, parentOngoing ? "子目标名称（可设为长期或阶段目标）" : "子阶段目标名称", false);
        box.addView(titleInput);
        LinearLayout row = Ui.row(activity);
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        rowParams.topMargin = Ui.dp(activity, 7);
        box.addView(row, rowParams);

        final Spinner[] kindSpinnerRef = new Spinner[1];
        final boolean[] ongoingChoice = {parentOngoing && subgoalOngoing};
        if (parentOngoing) {
            List<String> kinds = new ArrayList<>();
            kinds.add("阶段目标");
            kinds.add("长期目标");
            Spinner ks = Ui.darkSpinner(activity, kinds);
            ks.setSelection(ongoingChoice[0] ? 1 : 0);
            row.addView(ks, new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1));
            kindSpinnerRef[0] = ks;
            addGap(row, 6);
        }
        EditText pointsInput = Ui.numberInput(activity, "积分");
        pointsInput.setText(ongoingChoice[0] ? "" : String.valueOf(!parentOngoing && parentGoal.optInt("points") > 0 ? parentGoal.optInt("points") : 10));
        pointsInput.setEnabled(!ongoingChoice[0]);
        pointsInput.setVisibility(ongoingChoice[0] ? View.GONE : View.VISIBLE);
        row.addView(pointsInput, new LinearLayout.LayoutParams(Ui.dp(activity, 62), Ui.dp(activity, 40)));
        addGap(row, 6);
        Button create = Ui.smallButton(activity, "创建", true);
        row.addView(create, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)));
        addGap(row, 5);
        Button cancel = Ui.smallButton(activity, "取消", false);
        cancel.setOnClickListener(view -> {
            subgoalComposerOpen = false;
            render();
        });
        row.addView(cancel, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)));

        if (kindSpinnerRef[0] != null) {
            kindSpinnerRef[0].setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long id) {
                    ongoingChoice[0] = parentOngoing && pos == 1;
                    pointsInput.setVisibility(ongoingChoice[0] ? View.GONE : View.VISIBLE);
                    pointsInput.setEnabled(!ongoingChoice[0]);
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> p) {
                }
            });
        }

        create.setOnClickListener(view -> {
            String title = titleInput.getText().toString().trim();
            if (title.isEmpty()) {
                Ui.toast(activity, "请填写子目标名称");
                return;
            }
            boolean isOngoing = parentOngoing && ongoingChoice[0];
            String pts = pointsInput.getText().toString().trim();
            JSONObject body = ScreenTools.json(
                "parentId", parentGoal.optString("id"),
                "kind", "goal",
                "isOngoing", isOngoing,
                "title", title,
                "description", "",
                "points", isOngoing ? "0" : (pts.isEmpty() ? "10" : pts)
            );
            Ui.setBusy(create, true, "创建");
            activity.api().post("/life/nodes", body, new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    subgoalComposerOpen = false;
                    subgoalOngoing = false;
                    Ui.toast(activity, isOngoing ? "子长期目标已创建" : "子阶段目标已创建");
                    afterTreeWrite(data, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(create, false, "创建");
                    Ui.toast(activity, message);
                }
            });
        });
        return box;
    }

    private View buildSubgoalRow(JSONObject node) {
        boolean ongoing = isOngoingGoal(node);
        boolean done = "completed".equals(node.optString("status"));
        JSONObject progress = node.optJSONObject("progress");
        int total = progress == null ? 0 : progress.optInt("total", 0);
        int pdone = progress == null ? 0 : progress.optInt("done", 0);
        int percent = done ? 100 : (progress == null ? 0 : progress.optInt("percent", 0));
        JSONObject recent = node.optJSONObject("recent");
        String meta;
        if (ongoing) {
            int p7 = recent == null ? 0 : recent.optInt("points7", 0);
            meta = p7 > 0 ? "近 7 天 +" + p7 + " 分" : "长期目标";
        } else if (done) {
            meta = "已完成";
        } else if (node.optBoolean("readyToClaim")) {
            meta = "可领取 " + node.optInt("points") + " 分";
        } else if (node.optBoolean("repeatOnly")) {
            meta = "需添加一次性子项";
        } else if (total > 0) {
            meta = pdone + "/" + total + " · " + percent + "%";
        } else {
            meta = "阶段 " + node.optInt("points") + " 分";
        }
        meta += " · 已获 " + earnedOf(node) + " 分";

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 11), Ui.dp(activity, 9), Ui.dp(activity, 11), Ui.dp(activity, 9));
        card.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
        if (done) card.setAlpha(0.68f);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cp.bottomMargin = Ui.dp(activity, 6);
        card.setLayoutParams(cp);

        LinearLayout top = Ui.row(activity);
        top.addView(Ui.text(activity, ongoing ? "∞" : (done ? "✓" : "○"), 14, ongoing ? Ui.GOLD : (done ? Ui.OK : Ui.MUTED)),
            new LinearLayout.LayoutParams(Ui.dp(activity, 20), ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView title = Ui.text(activity, node.optString("title"), 14, done ? Ui.MUTED : Ui.TEXT);
        title.setMaxLines(1);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        top.addView(Ui.text(activity, "›", 15, Ui.FAINT));
        card.addView(top);

        if (!ongoing && total > 0) {
            View bar = Ui.progressTrack(activity, percent, trackColor(node.optString("track")));
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 4)
            );
            bp.topMargin = Ui.dp(activity, 6);
            card.addView(bar, bp);
        }
        TextView metaView = Ui.text(activity, meta, 11, Ui.MUTED);
        metaView.setPadding(Ui.dp(activity, 20), Ui.dp(activity, 5), 0, 0);
        card.addView(metaView);

        final String id = node.optString("id");
        card.setOnClickListener(view -> selectGoal(id));
        card.setClickable(true);
        card.setFocusable(true);
        return card;
    }

    private View buildGoalQuickAdd(JSONObject goal) {
        LinearLayout box = Ui.column(activity);
        box.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
        box.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));
        LinearLayout.LayoutParams outer = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        outer.bottomMargin = Ui.dp(activity, 8);
        box.setLayoutParams(outer);

        EditText titleInput = Ui.input(activity, "添加具体事情，保存到目标池...", false);
        box.addView(titleInput);
        LinearLayout controls = Ui.row(activity);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cp.topMargin = Ui.dp(activity, 7);
        box.addView(controls, cp);

        EditText pointsInput = Ui.numberInput(activity, "积分");
        boolean goalPhase = !isOngoingGoal(goal);
        String defaultPts = goalPhase && goal.optInt("points") > 0 ? String.valueOf(goal.optInt("points")) : "10";
        pointsInput.setText(defaultPts);
        controls.addView(pointsInput, new LinearLayout.LayoutParams(Ui.dp(activity, 54), Ui.dp(activity, 38)));
        addGap(controls, 5);

        CheckBox repeatBox = new CheckBox(activity);
        repeatBox.setText("可重复");
        repeatBox.setTextColor(Ui.MUTED);
        repeatBox.setTextSize(11);
        controls.addView(repeatBox);
        addGap(controls, 4);

        View spacer = new View(activity);
        controls.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1));

        Button detail = Ui.smallButton(activity, "详细", false);
        detail.setOnClickListener(view -> showNodeDialog("create", null, goal, goal.optString("track"), "task", "inside", false));
        controls.addView(detail, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
        ));
        addGap(controls, 5);

        Button add = Ui.smallButton(activity, "添加", true);
        controls.addView(add, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
        ));
        add.setOnClickListener(view -> {
            String title = titleInput.getText().toString().trim();
            if (title.isEmpty()) {
                Ui.toast(activity, "请填写事情名称");
                return;
            }
            String pts = pointsInput.getText().toString().trim();
            String repeat = repeatBox.isChecked() ? "daily" : "once";
            Ui.setBusy(add, true, "添加");
            JSONObject body = ScreenTools.json(
                "parentId", goal.optString("id"),
                "kind", "task",
                "title", title,
                "description", "",
                "points", pts.isEmpty() ? "10" : pts,
                "repeat", repeat,
                "isRoutine", false
            );
            activity.api().post("/life/nodes", body, new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "已保存到目标，需要时可在目标或今日清单排入");
                    afterTreeWrite(data, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(add, false, "添加");
                    Ui.toast(activity, message);
                }
            });
        });
        return box;
    }

    private View buildGoalTaskRow(JSONObject task, List<JSONObject> siblings, Set<String> scheduled) {
        boolean done = "completed".equals(task.optString("status"));
        boolean repeat = "daily".equals(task.optString("repeat"));
        boolean active = "active".equals(task.optString("status"));
        int accent = trackColor(task.optString("track"));
        String id = task.optString("id");

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 9), Ui.dp(activity, 8), Ui.dp(activity, 9), Ui.dp(activity, 8));
        card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
        if (done) card.setAlpha(0.68f);
        LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cp.bottomMargin = Ui.dp(activity, 6);
        card.setLayoutParams(cp);

        LinearLayout top = Ui.row(activity);
        top.setGravity(Gravity.TOP);

        if (repeat) {
            TextView glyph = Ui.text(activity, "↻", 17, Ui.GOLD);
            glyph.setGravity(Gravity.CENTER);
            glyph.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER_STRONG, 3, activity));
            top.addView(glyph, new LinearLayout.LayoutParams(Ui.dp(activity, 32), Ui.dp(activity, 32)));
        } else {
            Button check = new Button(activity);
            check.setText(done ? "✓" : "");
            check.setTextSize(14);
            check.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
            check.setMinWidth(0);
            check.setMinimumWidth(0);
            check.setMinHeight(0);
            check.setMinimumHeight(0);
            check.setPadding(0, 0, 0, 0);
            check.setStateListAnimator(null);
            check.setTextColor(done ? Ui.BG : Color.TRANSPARENT);
            check.setBackground(Ui.background(done ? accent : Ui.BG_ELEVATED, done ? accent : Ui.BORDER_STRONG, 3, activity));
            check.setContentDescription(done ? "撤销完成" : "直接完成");
            check.setOnClickListener(view -> {
                if (done) reopenNode(task);
                else completeNode(task);
            });
            top.addView(check, new LinearLayout.LayoutParams(Ui.dp(activity, 32), Ui.dp(activity, 32)));
        }

        LinearLayout main = Ui.column(activity);
        main.setPadding(Ui.dp(activity, 8), 0, 0, 0);
        LinearLayout titleLine = Ui.row(activity);
        TextView title = Ui.text(activity, task.optString("title"), 14, done ? Ui.MUTED : Ui.TEXT);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        if (done) title.setPaintFlags(title.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        titleLine.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (repeat) {
            addGap(titleLine, 5);
            titleLine.addView(Ui.badge(activity,
                task.optBoolean("isRoutine") ? "每日固定" : "可重复", Ui.GOLD, Ui.SOFT_GOLD));
        }
        main.addView(titleLine);
        String desc = task.optString("description", "").trim();
        if (!desc.isEmpty()) {
            TextView descView = Ui.text(activity, desc, 11, Ui.MUTED);
            descView.setMaxLines(2);
            descView.setPadding(0, Ui.dp(activity, 3), 0, 0);
            main.addView(descView);
        }
        top.addView(main, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        LinearLayout side = Ui.column(activity);
        side.setGravity(Gravity.END);
        TextView pts = Ui.text(activity, (done ? "+" + earnedOf(task) : String.valueOf(task.optInt("points"))) + " 分", 12, accent);
        pts.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        side.addView(pts);
        if (active && !done) {
            if (scheduled.contains(id)) {
                side.addView(Ui.badge(activity, "已在清单", Ui.OK, Ui.SOFT_OK));
            } else {
                Button sched = Ui.smallSoftButton(activity, "排入" + (date.equals(ScreenTools.today()) ? "今日" : shortDate(date)));
                sched.setOnClickListener(view -> scheduleNode(task, date));
                LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 32)
                );
                sp.topMargin = Ui.dp(activity, 5);
                side.addView(sched, sp);
            }
        }
        top.addView(side);
        addGap(top, 4);
        Button more = Ui.smallButton(activity, expandedGoalTasks.contains(id) ? "▴" : "•••", false);
        more.setOnClickListener(view -> {
            if (expandedGoalTasks.contains(id)) expandedGoalTasks.remove(id);
            else expandedGoalTasks.add(id);
            render();
        });
        top.addView(more, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 32)
        ));
        card.addView(top);

        if (expandedGoalTasks.contains(id)) {
            HorizontalScrollView hsv = new HorizontalScrollView(activity);
            hsv.setHorizontalScrollBarEnabled(false);
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 8), 0, 0);
            Button wrap = Ui.smallSoftButton(activity, "⤴ 套上层目标");
            wrap.setOnClickListener(view -> showNodeDialog("wrap", task, null, task.optString("track"), "", "", false));
            actions.addView(wrap);
            int idx = -1;
            for (int i = 0; i < siblings.size(); i++) {
                if (id.equals(siblings.get(i).optString("id"))) { idx = i; break; }
            }
            boolean isMainRoot = "main".equals(task.optString("track")) && ScreenTools.string(task, "parentId").isEmpty();
            if (!isMainRoot && siblings.size() > 1) {
                addGap(actions, 6);
                Button up = Ui.smallButton(activity, "↑上移", false);
                up.setEnabled(idx > 0);
                up.setAlpha(idx > 0 ? 1f : 0.45f);
                up.setOnClickListener(view -> moveGoalNode(task, "up"));
                actions.addView(up);
                addGap(actions, 6);
                Button down = Ui.smallButton(activity, "↓下移", false);
                down.setEnabled(idx >= 0 && idx < siblings.size() - 1);
                down.setAlpha(down.isEnabled() ? 1f : 0.45f);
                down.setOnClickListener(view -> moveGoalNode(task, "down"));
                actions.addView(down);
            }
            if (done) {
                addGap(actions, 6);
                Button reopen = Ui.smallButton(activity, "撤销完成", false);
                reopen.setOnClickListener(view -> reopenNode(task));
                actions.addView(reopen);
            }
            addGap(actions, 6);
            Button edit = Ui.smallButton(activity, "编辑", false);
            edit.setOnClickListener(view -> showNodeDialog("edit", task, null, task.optString("track"), "task", "", false));
            actions.addView(edit);
            addGap(actions, 6);
            Button del = Ui.smallDangerButton(activity, "删除");
            del.setOnClickListener(view -> confirmDeleteNode(task));
            actions.addView(del);
            hsv.addView(actions);
            card.addView(hsv);
        }
        return card;
    }

    private void buildLooseSideDetail(LinearLayout detail) {
        List<JSONObject> tasks = looseSideTasks();
        List<JSONObject> active = new ArrayList<>();
        List<JSONObject> done = new ArrayList<>();
        for (JSONObject t : tasks) {
            if ("completed".equals(t.optString("status"))) done.add(t);
            else active.add(t);
        }
        LinearLayout hero = Ui.column(activity);
        hero.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 11), Ui.dp(activity, 12), Ui.dp(activity, 11));
        hero.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, Ui.GOLD, activity));
        LinearLayout tr = Ui.row(activity);
        tr.addView(Ui.heading(activity, "其他支线事情", 19), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        tr.addView(Ui.badge(activity, "未归类支线", Ui.GOLD, Ui.SOFT_GOLD));
        hero.addView(tr);
        TextView desc = Ui.text(activity, "此前直接建在支线顶层的零散事情，可在此排入今日、完成或编辑。", 12, Ui.MUTED);
        desc.setPadding(0, Ui.dp(activity, 6), 0, 0);
        hero.addView(desc);
        detail.addView(hero);
        detail.addView(Ui.space(activity, 10));

        Set<String> scheduled = scheduledNodeIds();
        for (JSONObject t : active) detail.addView(buildGoalTaskRow(t, tasks, scheduled));
        if (!done.isEmpty()) {
            boolean open = goalDoneOpen.contains(SIDE_LOOSE_ID);
            Button fold = Ui.smallSoftButton(activity,
                (open ? "▾ " : "▸ ") + "已完成 " + done.size() + " 项");
            fold.setOnClickListener(view -> {
                if (goalDoneOpen.contains(SIDE_LOOSE_ID)) goalDoneOpen.remove(SIDE_LOOSE_ID);
                else goalDoneOpen.add(SIDE_LOOSE_ID);
                render();
            });
            detail.addView(fold, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 36)
            ));
            if (open) {
                detail.addView(Ui.space(activity, 6));
                for (JSONObject t : done) detail.addView(buildGoalTaskRow(t, tasks, scheduled));
            }
        }
    }

    private void completeNode(JSONObject node) {
        activity.api().post("/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/complete", new JSONObject(), new WriteCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject awarded = data.optJSONObject("awarded");
                Ui.toast(activity, awarded != null
                    ? "完成「" + node.optString("title") + "」，+" + awarded.optInt("points") + " " + trackLabel(awarded.optString("track")) + "积分"
                    : "已完成「" + node.optString("title") + "」");
                if (request == nextRequest) applyTree(data, request);
                refreshAll();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void reopenNode(JSONObject node) {
        activity.api().post("/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/reopen", new JSONObject(), new WriteCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, "已撤销完成，对应积分已收回");
                if (request == nextRequest) applyTree(data, request);
                refreshAll();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void scheduleNode(JSONObject node, String targetDate) {
        if (!showingDay(targetDate)) return;
        activity.api().post(
            "/life/day/" + ScreenTools.encode(targetDate) + "/items",
            ScreenTools.json("nodeId", node.optString("id")),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "「" + node.optString("title") + "」已排入" + relativeDateLabel(targetDate));
                    afterDayWrite(data, targetDate, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void moveGoalNode(JSONObject node, String direction) {
        activity.api().post(
            "/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/move",
            ScreenTools.json("direction", direction),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (!data.optBoolean("moved")) {
                        Ui.toast(activity, "up".equals(direction) ? "已在最上方" : "已在最下方");
                    }
                    if (request == nextRequest) {
                        applyTree(data, request);
                        render();
                    } else {
                        refreshAll();
                    }
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    // ---------- Tab 2：复盘驾驶舱 ----------

    private void renderReviewTab(LinearLayout page) {
        if (review == null) {
            if (reviewError != null) {
                LinearLayout fail = Ui.panel(activity);
                fail.addView(Ui.empty(activity, "复盘数据读取失败", reviewError));
                Button retry = Ui.smallSoftButton(activity, "重试");
                retry.setOnClickListener(view -> {
                    reviewLoaded = false;
                    reviewError = null;
                    loadReviewOnly();
                    render();
                });
                fail.addView(retry);
                page.addView(fail);
            } else {
                page.addView(Ui.empty(activity, "正在汇总复盘数据...", ""));
            }
            return;
        }

        int rangeIdx = 1;
        for (int i = 0; i < REVIEW_RANGES.length; i++) if (REVIEW_RANGES[i].equals(reviewRange)) rangeIdx = i;
        String rangeId = REVIEW_RANGES[rangeIdx];
        int trackIdx = 0;
        for (int i = 0; i < REVIEW_TRACKS.length; i++) if (REVIEW_TRACKS[i].equals(reviewTrack)) trackIdx = i;
        String trackFilter = REVIEW_TRACKS[trackIdx];

        JSONObject rangeData = review.optJSONObject("ranges") == null ? null : review.optJSONObject("ranges").optJSONObject(rangeId);
        if (rangeData == null) rangeData = new JSONObject();
        JSONObject summary = rangeData.optJSONObject("summary");
        JSONObject kpi = summary == null ? null : summary.optJSONObject(trackFilter);
        int pointsVal = kpi == null ? 0 : kpi.optInt("points", 0);
        boolean hasPrev = kpi != null && !kpi.isNull("deltaPoints") && !kpi.isNull("prevPoints");
        int deltaPoints = kpi == null ? 0 : kpi.optInt("deltaPoints", 0);
        int activeDays = kpi == null ? 0 : kpi.optInt("activeDays", 0);
        int doneCount = kpi == null ? 0 : kpi.optInt("doneCount", 0);
        JSONObject streaks = review.optJSONObject("streaks");
        JSONObject streak = streaks == null ? null : streaks.optJSONObject(trackFilter);
        int currentStreak = streak == null ? 0 : streak.optInt("current", 0);
        int longestStreak = streak == null ? 0 : streak.optInt("longest", 0);
        boolean pendingToday = streak != null && streak.optBoolean("pendingToday", false);
        boolean activeToday = streak != null && streak.optBoolean("activeToday", false);

        // 头部：周期 + 轨道筛选
        LinearLayout headCard = Ui.panel(activity);
        headCard.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER, Ui.GOLD, activity));
        headCard.addView(Ui.heading(activity, "复盘与进度轨迹", 19));
        String rangeDesc;
        String start = rangeData.optString("start", "");
        String end = rangeData.optString("end", "");
        if (!start.isEmpty() && !end.isEmpty()) rangeDesc = REVIEW_RANGE_LABELS[rangeIdx] + " · " + start + " 至 " + end;
        else if ("all".equals(rangeId)) rangeDesc = "全部历史正向记录";
        else rangeDesc = REVIEW_RANGE_LABELS[rangeIdx];
        TextView rd = Ui.text(activity, rangeDesc, 12, Ui.MUTED);
        rd.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 8));
        headCard.addView(rd);
        LinearLayout rangeRow = Ui.row(activity);
        for (int i = 0; i < REVIEW_RANGES.length; i++) {
            final int idx = i;
            boolean active = i == rangeIdx;
            Button b = Ui.smallButton(activity, REVIEW_RANGE_LABELS[i], active);
            if (!active) {
                b.setTextColor(Ui.MUTED);
                b.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
            }
            b.setOnClickListener(view -> {
                reviewRange = REVIEW_RANGES[idx];
                render();
            });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
            if (i > 0) p.leftMargin = Ui.dp(activity, 5);
            rangeRow.addView(b, p);
        }
        headCard.addView(rangeRow);
        LinearLayout trackRow = Ui.row(activity);
        LinearLayout.LayoutParams trackRowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        trackRowParams.topMargin = Ui.dp(activity, 7);
        for (int i = 0; i < REVIEW_TRACKS.length; i++) {
            final String tr = REVIEW_TRACKS[i];
            boolean active = i == trackIdx;
            Button b = Ui.smallButton(activity, REVIEW_TRACK_LABELS[i], false);
            if (active) {
                b.setTextColor(Ui.ON_PRIMARY);
                b.setBackground(Ui.background(Ui.PRIMARY, Ui.PRIMARY, 3, activity));
            } else {
                b.setTextColor(Ui.MUTED);
                b.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
            }
            b.setOnClickListener(view -> {
                reviewTrack = tr;
                render();
            });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
            if (i > 0) p.leftMargin = Ui.dp(activity, 5);
            trackRow.addView(b, p);
        }
        headCard.addView(trackRow, trackRowParams);
        page.addView(headCard);

        // KPI 2×2
        LinearLayout kpiRow1 = Ui.row(activity);
        LinearLayout.LayoutParams kpiRow1Params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        kpiRow1Params.topMargin = Ui.dp(activity, 10);
        int periodDays = "7d".equals(rangeId) ? 7 : ("30d".equals(rangeId) ? 30 : ("90d".equals(rangeId) ? 90 : 0));
        String prevLabel = "7d".equals(rangeId) ? "前 7 天" : ("30d".equals(rangeId) ? "前 30 天" : ("90d".equals(rangeId) ? "前 90 天" : ""));
        String deltaSub;
        int deltaColor;
        if (!hasPrev) {
            deltaSub = "全部历史正向累计";
            deltaColor = Ui.MUTED;
        } else if (deltaPoints == 0) {
            deltaSub = "较" + prevLabel + "持平";
            deltaColor = Ui.MUTED;
        } else {
            deltaSub = "较" + prevLabel + " " + (deltaPoints > 0 ? "+" : "") + deltaPoints + " 分";
            deltaColor = deltaPoints > 0 ? Ui.OK : Ui.RED;
        }
        String activeSub = periodDays > 0
            ? "占周期 " + Math.round(activeDays * 100f / periodDays) + "%（共 " + periodDays + " 天）"
            : "有正向推进记录的自然日";
        String streakSub = pendingToday
            ? "今日待延续 · 历史最长 " + longestStreak + " 天"
            : (activeToday && currentStreak > 0 ? "今日已延续 · 历史最长 " + longestStreak + " 天" : "历史最长 " + longestStreak + " 天");
        String doneSub = periodDays > 0
            ? String.format(Locale.US, "日均 %.1f 项（含事情与目标）", doneCount / (float) periodDays)
            : "含完成事情与阶段目标";
        kpiRow1.addView(buildKpiCard("累计获分", "+" + pointsVal, "分", deltaSub, deltaColor),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        LinearLayout.LayoutParams kp2 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        kp2.leftMargin = Ui.dp(activity, 6);
        kpiRow1.addView(buildKpiCard("活跃天数", String.valueOf(activeDays), "天", activeSub, Ui.MUTED), kp2);
        page.addView(kpiRow1, kpiRow1Params);

        LinearLayout kpiRow2 = Ui.row(activity);
        LinearLayout.LayoutParams kpiRow2Params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        kpiRow2Params.topMargin = Ui.dp(activity, 6);
        kpiRow2.addView(buildKpiCard("连续推进", String.valueOf(currentStreak), "天", streakSub, pendingToday ? Ui.GOLD : Ui.MUTED),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        LinearLayout.LayoutParams kp4 = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        kp4.leftMargin = Ui.dp(activity, 6);
        kpiRow2.addView(buildKpiCard("完成事项", String.valueOf(doneCount), "项", doneSub, Ui.MUTED), kp4);
        page.addView(kpiRow2, kpiRow2Params);

        // 热力图
        page.addView(Ui.sectionTitle(activity, "近一年活跃热力图"));
        page.addView(buildReviewHeatmap(trackFilter));

        // 投入趋势
        page.addView(Ui.sectionTitle(activity, "投入趋势"));
        page.addView(buildReviewTrend(trackFilter));

        // 目标精力分布 + 里程碑
        page.addView(Ui.sectionTitle(activity, "目标精力分布"));
        page.addView(buildReviewGoalDistribution(rangeData, rangeIdx, trackFilter));

        page.addView(Ui.sectionTitle(activity, "人生里程碑"));
        page.addView(buildReviewMilestones(trackFilter));
    }

    private View buildKpiCard(String label, String value, String unit, String sub, int subColor) {
        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
        card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, Ui.GOLD, activity));
        card.addView(Ui.text(activity, label, 11, Ui.MUTED));
        LinearLayout valRow = Ui.row(activity);
        valRow.setPadding(0, Ui.dp(activity, 3), 0, Ui.dp(activity, 2));
        TextView val = Ui.heading(activity, value, 21);
        valRow.addView(val);
        valRow.addView(Ui.text(activity, " " + unit, 11, Ui.MUTED));
        card.addView(valRow);
        TextView subView = Ui.text(activity, sub, 10, subColor);
        subView.setMaxLines(2);
        card.addView(subView);
        return card;
    }

    private int reviewPointsOf(JSONObject record, String trackFilter) {
        if (record == null) return 0;
        JSONObject p = record.optJSONObject("points");
        if (p == null) return 0;
        return "all".equals(trackFilter) ? p.optInt("total", 0) : p.optInt(trackFilter, 0);
    }

    private int reviewDoneOf(JSONObject record, String trackFilter) {
        if (record == null) return 0;
        JSONObject d = record.optJSONObject("doneCount");
        if (d == null) return 0;
        return "all".equals(trackFilter) ? d.optInt("total", 0) : d.optInt(trackFilter, 0);
    }

    private View buildReviewHeatmap(String trackFilter) {
        LinearLayout card = Ui.panel(activity);
        String today = review.optString("today", ScreenTools.today());
        String startKey = review.optString("heatmapStart", addDays(today, -364));
        JSONArray heatmapDays = ScreenTools.array(review, "heatmapDays");
        java.util.Map<String, JSONObject> dayByDate = new java.util.HashMap<>();
        List<Integer> positives = new ArrayList<>();
        for (int i = 0; i < heatmapDays.length(); i++) {
            JSONObject rec = heatmapDays.optJSONObject(i);
            if (rec == null) continue;
            dayByDate.put(rec.optString("date"), rec);
            int pts = reviewPointsOf(rec, trackFilter);
            if (pts > 0) positives.add(pts);
        }
        java.util.Collections.sort(positives);
        int t1;
        int t2;
        int t3;
        if (positives.isEmpty()) {
            t1 = 1; t2 = 10; t3 = 25;
        } else {
            int n = positives.size();
            t1 = Math.max(1, positives.get(Math.min(n - 1, (int) Math.floor((n - 1) * 0.25))));
            t2 = Math.max(t1 + 1, positives.get(Math.min(n - 1, (int) Math.floor((n - 1) * 0.55))));
            t3 = Math.max(t2 + 1, positives.get(Math.min(n - 1, (int) Math.floor((n - 1) * 0.82))));
        }

        int yearActive = 0;
        int yearPoints = 0;
        for (JSONObject rec : dayByDate.values()) {
            int pts = reviewPointsOf(rec, trackFilter);
            int done = reviewDoneOf(rec, trackFilter);
            if (pts > 0 || done > 0) yearActive++;
            yearPoints += pts;
        }
        TextView sub = Ui.text(activity, "活跃 " + yearActive + " 天 · 累计 +" + yearPoints + " 分（点击格子可看当日摘要）", 12, Ui.MUTED);
        sub.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 10));
        card.addView(sub);

        HorizontalScrollView hsv = new HorizontalScrollView(activity);
        hsv.setHorizontalScrollBarEnabled(false);
        LinearLayout columns = Ui.row(activity);
        columns.setGravity(Gravity.TOP);
        String cursor = startKey;
        int guard = 0;
        while (cursor.compareTo(today) <= 0 && guard < 60) {
            LinearLayout col = Ui.column(activity);
            for (int d = 0; d < 7; d++) {
                String dateKey = addDays(cursor, d);
                View cell;
                if (dateKey.compareTo(today) > 0) {
                    cell = new View(activity);
                } else {
                    JSONObject rec = dayByDate.get(dateKey);
                    int pts = reviewPointsOf(rec, trackFilter);
                    int dn = reviewDoneOf(rec, trackFilter);
                    int level;
                    if (pts <= 0 && dn <= 0) level = 0;
                    else if (pts <= 0) level = 1;
                    else if (pts < t1) level = 1;
                    else if (pts < t2) level = 2;
                    else if (pts < t3) level = 3;
                    else level = 4;
                    cell = new View(activity);
                    int base = "all".equals(trackFilter) ? Ui.PRIMARY_INK
                        : ("main".equals(trackFilter) ? Ui.PRIMARY_INK : ("side".equals(trackFilter) ? Ui.GOLD : Ui.BLUE));
                    int fill;
                    if (level == 0) fill = Ui.BG_ELEVATED;
                    else if (level == 1) fill = Color.argb(80, Color.red(base), Color.green(base), Color.blue(base));
                    else if (level == 2) fill = Color.argb(130, Color.red(base), Color.green(base), Color.blue(base));
                    else if (level == 3) fill = Color.argb(190, Color.red(base), Color.green(base), Color.blue(base));
                    else fill = base;
                    cell.setBackground(Ui.background(fill, level == 0 ? Ui.BORDER : Color.TRANSPARENT, 2, activity));
                    if (level > 0) cell.setAlpha(level == 4 ? 1f : 0.95f);
                    final String clickDate = dateKey;
                    cell.setOnClickListener(view -> {
                        if (clickDate.equals(reviewSelectedDate)) {
                            reviewSelectedDate = "";
                            reviewDayDetail = null;
                            render();
                        } else {
                            loadReviewDayDetail(clickDate);
                        }
                    });
                }
                LinearLayout.LayoutParams cellParams = new LinearLayout.LayoutParams(
                    Ui.dp(activity, 13), Ui.dp(activity, 13)
                );
                cellParams.bottomMargin = Ui.dp(activity, 2);
                col.addView(cell, cellParams);
            }
            LinearLayout.LayoutParams colParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            colParams.rightMargin = Ui.dp(activity, 2);
            columns.addView(col, colParams);
            cursor = addDays(cursor, 7);
            guard++;
        }
        hsv.addView(columns);
        card.addView(hsv);
        hsv.post(() -> hsv.fullScroll(View.FOCUS_RIGHT));

        // 当日摘要
        String selected = reviewSelectedDate;
        if (selected != null && !selected.isEmpty()) {
            JSONObject record = dayByDate.get(selected);
            int totalPts = record == null ? 0 : (record.optJSONObject("points") == null ? 0 : record.optJSONObject("points").optInt("total", 0));
            int totalDn = record == null ? 0 : (record.optJSONObject("doneCount") == null ? 0 : record.optJSONObject("doneCount").optInt("total", 0));
            LinearLayout preview = Ui.column(activity);
            preview.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
            preview.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));

            LinearLayout phead = Ui.row(activity);
            LinearLayout ptitle = Ui.column(activity);
            ptitle.addView(Ui.heading(activity, prettyDate(selected), 15));
            ptitle.addView(Ui.text(activity, selected + " · 共 +" + totalPts + " 分 · " + totalDn + " 项完成", 11, Ui.MUTED));
            phead.addView(ptitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button openDay = Ui.smallSoftButton(activity, "查看该日清单 →");
            openDay.setOnClickListener(view -> openDayFromReview(selected));
            phead.addView(openDay);
            addGap(phead, 5);
            Button close = Ui.smallButton(activity, "×", false);
            close.setOnClickListener(view -> {
                reviewSelectedDate = "";
                reviewDayDetail = null;
                render();
            });
            phead.addView(close);
            preview.addView(phead);

            LinearLayout chips = Ui.row(activity);
            chips.setPadding(0, Ui.dp(activity, 8), 0, 0);
            if (record != null) {
                for (String t : TRACKS) {
                    int tp = record.optJSONObject("points") == null ? 0 : record.optJSONObject("points").optInt(t, 0);
                    int td = record.optJSONObject("doneCount") == null ? 0 : record.optJSONObject("doneCount").optInt(t, 0);
                    TextView chip = Ui.badge(activity, trackLabel(t) + " +" + tp + " 分 · " + td + " 项",
                        trackColor(t), trackSoft(t));
                    LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    if (chips.getChildCount() > 0) cp.leftMargin = Ui.dp(activity, 5);
                    chips.addView(chip, cp);
                }
            }
            preview.addView(chips);

            JSONObject detail = reviewDayDetail != null && selected.equals(reviewDayDetail.optString("date")) ? reviewDayDetail : null;
            if (detail == null || detail.optBoolean("loading", false)) {
                TextView loading = Ui.text(activity, "正在读取当日完成事项...", 12, Ui.MUTED);
                loading.setPadding(0, Ui.dp(activity, 8), 0, 0);
                preview.addView(loading);
            } else if (!ScreenTools.string(detail, "error").isEmpty()) {
                TextView err = Ui.text(activity, "当日明细读取失败：" + detail.optString("error"), 12, Ui.RED);
                err.setPadding(0, Ui.dp(activity, 8), 0, 0);
                preview.addView(err);
            } else {
                JSONObject detailDay = detail.optJSONObject("day");
                int rowsShown = 0;
                if (detailDay != null) {
                    JSONArray credits = ScreenTools.array(detailDay, "credits");
                    for (int i = 0; i < credits.length(); i++) {
                        JSONObject row = credits.optJSONObject(i);
                        if (row == null || !"goal".equals(row.optString("reason"))) continue;
                        rowsShown++;
                        preview.addView(buildPreviewRow(trackLabel(row.optString("track")) + "目标",
                            row.optString("title"), "+" + row.optInt("delta") + " 分", row.optString("track")));
                    }
                    JSONArray items = ScreenTools.array(detailDay, "items");
                    for (int i = 0; i < items.length(); i++) {
                        JSONObject it = items.optJSONObject(i);
                        if (it == null || ScreenTools.string(it, "doneAt").isEmpty()) continue;
                        rowsShown++;
                        int ep = it.optInt("earnedPoints", 0);
                        preview.addView(buildPreviewRow(trackLabel(it.optString("track")),
                            it.optString("title"), ep > 0 ? "+" + ep + " 分" : "已完成", it.optString("track")));
                    }
                }
                if (rowsShown == 0) {
                    TextView none = Ui.text(activity, totalPts == 0 && totalDn == 0
                        ? "这一天暂无完成记录，可前往该日清单补录或查看。"
                        : "当日记录来自目标直接完成或已删除的历史事项。", 12, Ui.MUTED);
                    none.setPadding(0, Ui.dp(activity, 8), 0, 0);
                    preview.addView(none);
                }
            }
            LinearLayout wrapper = Ui.column(activity);
            wrapper.setPadding(0, Ui.dp(activity, 10), 0, 0);
            wrapper.addView(preview);
            card.addView(wrapper);
        }
        return card;
    }

    private View buildPreviewRow(String label, String title, String value, String track) {
        LinearLayout row = Ui.row(activity);
        row.setPadding(0, Ui.dp(activity, 5), 0, 0);
        row.addView(Ui.badge(activity, label, trackColor(track), trackSoft(track)));
        addGap(row, 6);
        TextView t = Ui.text(activity, title, 12, Ui.TEXT);
        t.setMaxLines(1);
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        row.addView(Ui.text(activity, value, 12, trackColor(track)));
        return row;
    }

    private View buildReviewTrend(String trackFilter) {
        LinearLayout card = Ui.panel(activity);
        boolean monthly = "monthly".equals(reviewTrendMode);
        JSONArray series = ScreenTools.array(review, monthly ? "monthly" : "weekly");
        int maxVal = 0;
        int totalTrend = 0;
        for (int i = 0; i < series.length(); i++) {
            JSONObject bucket = series.optJSONObject(i);
            if (bucket == null) continue;
            int v = "all".equals(trackFilter) ? bucket.optInt("total", 0) : bucket.optInt(trackFilter, 0);
            if (v > maxVal) maxVal = v;
            totalTrend += v;
        }

        LinearLayout head = Ui.row(activity);
        LinearLayout titleCol = Ui.column(activity);
        titleCol.addView(Ui.heading(activity, "投入趋势", 15));
        titleCol.addView(Ui.text(activity, (monthly ? "近 12 个自然月" : "近 12 个自然周（周一至周日）") + " · 共 +" + totalTrend + " 分", 11, Ui.MUTED));
        head.addView(titleCol, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button weeklyBtn = Ui.smallButton(activity, "按周", !monthly);
        if (monthly) {
            weeklyBtn.setTextColor(Ui.MUTED);
            weeklyBtn.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
        }
        weeklyBtn.setOnClickListener(view -> {
            reviewTrendMode = "weekly";
            render();
        });
        head.addView(weeklyBtn);
        addGap(head, 5);
        Button monthlyBtn = Ui.smallButton(activity, "按月", monthly);
        if (!monthly) {
            monthlyBtn.setTextColor(Ui.MUTED);
            monthlyBtn.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
        }
        monthlyBtn.setOnClickListener(view -> {
            reviewTrendMode = "monthly";
            render();
        });
        head.addView(monthlyBtn);
        card.addView(head);

        // 图例
        LinearLayout legend = Ui.row(activity);
        legend.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 6));
        for (String t : ("all".equals(trackFilter) ? TRACKS : new String[]{trackFilter})) {
            View dot = new View(activity);
            dot.setBackground(Ui.background(trackColor(t), Color.TRANSPARENT, 2, activity));
            legend.addView(dot, new LinearLayout.LayoutParams(Ui.dp(activity, 8), Ui.dp(activity, 8)));
            TextView l = Ui.text(activity, " " + trackLabel(t), 11, Ui.MUTED);
            l.setPadding(0, 0, Ui.dp(activity, 10), 0);
            legend.addView(l);
        }
        card.addView(legend);

        if (maxVal <= 0) {
            card.addView(Ui.empty(activity, "该筛选条件下近 12 个周期还没有正向积分记录。", ""));
            return card;
        }

        LinearLayout chart = Ui.row(activity);
        chart.setGravity(Gravity.BOTTOM);
        chart.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BORDER, 3, activity));
        chart.setPadding(Ui.dp(activity, 4), Ui.dp(activity, 8), Ui.dp(activity, 4), Ui.dp(activity, 6));
        int chartHeightDp = 150;
        for (int i = 0; i < series.length(); i++) {
            JSONObject bucket = series.optJSONObject(i);
            if (bucket == null) continue;
            int val = "all".equals(trackFilter) ? bucket.optInt("total", 0) : bucket.optInt(trackFilter, 0);
            boolean isCurrent = bucket.optBoolean("isCurrent", false);
            LinearLayout col = Ui.column(activity);
            col.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);
            col.setLayoutParams(new LinearLayout.LayoutParams(0, Ui.dp(activity, chartHeightDp), 1));

            TextView valView = Ui.text(activity, val > 0 ? String.valueOf(val) : "", 9, isCurrent ? Ui.GOLD : Ui.MUTED);
            valView.setGravity(Gravity.CENTER);
            col.addView(valView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 12)
            ));

            FrameLayout slot = new FrameLayout(activity);
            col.addView(slot, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 108)));

            int barHeightDp = val > 0 ? Math.max(6, Math.round(val * 104f / maxVal)) : 0;
            if (barHeightDp > 0) {
                LinearLayout stack = Ui.column(activity);
                stack.setBackground(Ui.background(Ui.SURFACE_2, Color.TRANSPARENT, 2, activity));
                List<String> segOrder = new ArrayList<>();
                if ("all".equals(trackFilter)) {
                    segOrder.add("main");
                    segOrder.add("side");
                    segOrder.add("daily");
                } else {
                    segOrder.add(trackFilter);
                }
                for (String t : segOrder) {
                    int tv = bucket.optInt(t, 0);
                    if (tv <= 0) continue;
                    View seg = new View(activity);
                    seg.setBackground(Ui.background(trackColor(t), Color.TRANSPARENT, 2, activity));
                    stack.addView(seg, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, 0, tv
                    ));
                }
                FrameLayout.LayoutParams stackParams = new FrameLayout.LayoutParams(
                    Ui.dp(activity, 14), Ui.dp(activity, barHeightDp), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
                );
                slot.addView(stack, stackParams);
            }

            String xLabel = isCurrent ? (monthly ? "本月" : "本周") : bucket.optString("label");
            TextView label = Ui.text(activity, xLabel, 9, Ui.MUTED);
            label.setGravity(Gravity.CENTER);
            label.setSingleLine(true);
            label.setEllipsize(android.text.TextUtils.TruncateAt.END);
            col.addView(label, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 14)
            ));
            chart.addView(col);
        }
        card.addView(chart);
        return card;
    }

    private View buildReviewGoalDistribution(JSONObject rangeData, int rangeIdx, String trackFilter) {
        LinearLayout card = Ui.panel(activity);
        String rangeLabel = REVIEW_RANGE_LABELS[rangeIdx];
        card.addView(Ui.heading(activity, "目标精力分布", 15));
        TextView sub = Ui.text(activity, rangeLabel + " · 主线一级子目标与各顶层支线", 11, Ui.MUTED);
        sub.setPadding(0, Ui.dp(activity, 4), 0, Ui.dp(activity, 8));
        card.addView(sub);

        if ("daily".equals(trackFilter)) {
            card.addView(Ui.text(activity,
                "日常事项直接记录在每日清单中，不挂载目标。\n" + rangeLabel + "日常累计获得 +" + rangeData.optInt("dailyPoints", 0) + " 分。",
                13, Ui.MUTED));
            return card;
        }
        JSONArray goals = ScreenTools.array(rangeData, "goals");
        List<JSONObject> filtered = new ArrayList<>();
        int totalPoints = 0;
        for (int i = 0; i < goals.length(); i++) {
            JSONObject g = goals.optJSONObject(i);
            if (g == null) continue;
            if (!"all".equals(trackFilter) && !trackFilter.equals(g.optString("track"))) continue;
            filtered.add(g);
            totalPoints += g.optInt("points", 0);
        }
        if (filtered.isEmpty()) {
            card.addView(Ui.text(activity, rangeLabel + "暂无主线或支线目标入账记录。", 13, Ui.MUTED));
            return card;
        }
        if (totalPoints > 0) {
            card.addView(Ui.badge(activity, "目标共 +" + totalPoints + " 分", Ui.GOLD, Ui.SOFT_GOLD));
        }
        for (JSONObject item : filtered) {
            LinearLayout row = Ui.column(activity);
            row.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 4));
            LinearLayout top = Ui.row(activity);
            LinearLayout titleRow = Ui.row(activity);
            TextView title = Ui.text(activity, item.optString("title"), 13, Ui.TEXT);
            title.setMaxLines(1);
            title.setEllipsize(android.text.TextUtils.TruncateAt.END);
            titleRow.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            if (item.optBoolean("isOngoing", false)) {
                titleRow.addView(Ui.text(activity, " ∞", 13, Ui.GOLD));
            }
            top.addView(titleRow, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            int pct = totalPoints > 0 ? Math.round(item.optInt("points", 0) * 100f / totalPoints) : 0;
            TextView figs = Ui.text(activity, "+" + item.optInt("points", 0) + " 分  " + pct + "%", 12, trackColor(item.optString("track")));
            top.addView(figs);
            row.addView(top);
            View bar = Ui.progressTrack(activity, Math.max(4, pct), trackColor(item.optString("track")));
            LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 5)
            );
            bp.topMargin = Ui.dp(activity, 6);
            row.addView(bar, bp);
            final String itemId = item.optString("id");
            if (!item.optBoolean("isDeleted", false) && !itemId.isEmpty()) {
                row.setOnClickListener(view -> {
                    if (nodeById(itemId) != null) openGoal(itemId);
                    else Ui.toast(activity, "该目标已不存在");
                });
                row.setClickable(true);
                row.setFocusable(true);
            }
            card.addView(row);
        }
        if ("all".equals(trackFilter) && rangeData.optInt("dailyPoints", 0) > 0) {
            TextView foot = Ui.text(activity, "同期日常事项另获得 +" + rangeData.optInt("dailyPoints", 0) + " 分（未计入目标占比）", 11, Ui.MUTED);
            foot.setPadding(0, Ui.dp(activity, 6), 0, 0);
            card.addView(foot);
        }
        return card;
    }

    private View buildReviewMilestones(String trackFilter) {
        LinearLayout card = Ui.panel(activity);
        card.addView(Ui.heading(activity, "人生里程碑", 15));
        TextView sub = Ui.text(activity, "真实达成的阶段目标，按完成时间倒序沉淀", 11, Ui.MUTED);
        sub.setPadding(0, Ui.dp(activity, 4), 0, Ui.dp(activity, 8));
        card.addView(sub);
        if ("daily".equals(trackFilter)) {
            card.addView(Ui.text(activity, "日常轨道没有阶段目标，切回「全部」「主线」或「支线」即可查看人生里程碑。", 13, Ui.MUTED));
            return card;
        }
        JSONArray milestones = ScreenTools.array(review, "milestones");
        int shown = 0;
        for (int i = 0; i < milestones.length(); i++) {
            JSONObject item = milestones.optJSONObject(i);
            if (item == null) continue;
            if (!"all".equals(trackFilter) && !trackFilter.equals(item.optString("track"))) continue;
            shown++;
            LinearLayout row = Ui.column(activity);
            row.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
            row.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, trackColor(item.optString("track")), activity));
            LinearLayout.LayoutParams rp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            rp.topMargin = Ui.dp(activity, 6);
            row.setLayoutParams(rp);

            LinearLayout meta = Ui.row(activity);
            TextView dateView = Ui.text(activity, item.optString("completedDate", "历史记录"), 11, Ui.MUTED);
            meta.addView(dateView);
            addGap(meta, 6);
            meta.addView(Ui.badge(activity, trackLabel(item.optString("track")),
                trackColor(item.optString("track")), trackSoft(item.optString("track"))));
            JSONArray path = ScreenTools.array(item, "path");
            if (path.length() > 0) {
                List<String> parts = new ArrayList<>();
                for (int k = 0; k < path.length(); k++) parts.add(path.optString(k));
                TextView pathView = Ui.text(activity, "  " + String.join(" › ", parts), 10, Ui.MUTED);
                pathView.setMaxLines(1);
                pathView.setEllipsize(android.text.TextUtils.TruncateAt.END);
                meta.addView(pathView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            }
            row.addView(meta);

            LinearLayout titleRow = Ui.row(activity);
            titleRow.setPadding(0, Ui.dp(activity, 5), 0, 0);
            TextView title = Ui.heading(activity, item.optString("title"), 14);
            titleRow.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            TextView score = Ui.text(activity, "累计 +" + item.optInt("earnedPoints", 0) + " 分", 12, Ui.GOLD);
            titleRow.addView(score);
            row.addView(titleRow);

            final String id = item.optString("id");
            row.setOnClickListener(view -> {
                if (nodeById(id) != null) openGoal(id);
                else Ui.toast(activity, "该目标已不存在");
            });
            row.setClickable(true);
            row.setFocusable(true);
            card.addView(row);
        }
        if (shown == 0) {
            card.addView(Ui.text(activity, "完成的阶段目标会按时间沉淀在这里，成为你的人生里程碑。", 13, Ui.MUTED));
        }
        return card;
    }

    private void openDayFromReview(String dateKey) {
        activeTab = TAB_DAY;
        if (!dateKey.equals(date) || day == null || !dateKey.equals(day.optString("date"))) {
            date = boundedDate(dateKey);
            day = null;
            dayError = null;
            loadDayOnly();
        }
        render();
    }

    // ---------- 节点详细编辑 / 新建弹窗 ----------

    private void showNodeDialog(
        String mode,
        JSONObject existingNode,
        JSONObject anchor,
        String initialTrack,
        String initialKind,
        String place,
        boolean fromPicker
    ) {
        boolean isEdit = "edit".equals(mode) && existingNode != null;
        boolean isWrap = "wrap".equals(mode) && existingNode != null;
        if (("edit".equals(mode) || "wrap".equals(mode)) && existingNode == null) return;
        String track;
        if (isEdit || isWrap) track = existingNode.optString("track");
        else if (anchor != null) track = anchor.optString("track");
        else track = initialTrack == null || initialTrack.isEmpty() ? "side" : initialTrack;
        boolean isDaily = "daily".equals(track);
        boolean rootCreate = !isEdit && !isWrap && anchor == null && !fromPicker && !isDaily;
        if (rootCreate && "main".equals(track) && !rootsOf("main").isEmpty()) {
            Ui.toast(activity, "人生主线只能有一条，可在主线里新建子目标或支线");
            return;
        }

        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 18);
        form.setPadding(pad, Ui.dp(activity, 6), pad, Ui.dp(activity, 8));

        // 仅“从今日清单挑选 → 新建事情”时提供轨道/上级选择
        final Spinner[] trackSpinnerRef = new Spinner[1];
        final Spinner[] parentSpinnerRef = new Spinner[1];
        final List<String> parentIds = new ArrayList<>();
        final List<String> availableTracks = new ArrayList<>();
        if (fromPicker) {
            form.addView(Ui.label(activity, "所属轨道"));
            List<String> tLabels = new ArrayList<>();
            for (JSONObject root : rootsOf("main")) {
                if (canParentTask(root, "main")) {
                    availableTracks.add("main");
                    tLabels.add("主线");
                    break;
                }
            }
            availableTracks.add("side");
            tLabels.add("支线");
            Spinner tSpinner = Ui.darkSpinner(activity, tLabels);
            int initialTrackIdx = Math.max(0, availableTracks.indexOf("side"));
            tSpinner.setSelection(initialTrackIdx);
            form.addView(tSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            trackSpinnerRef[0] = tSpinner;

            form.addView(Ui.label(activity, "上级目标"));
            Spinner pSpinner = Ui.darkSpinner(activity, new ArrayList<>());
            form.addView(pSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            parentSpinnerRef[0] = pSpinner;

            Runnable refreshParents = () -> {
                String selTrack = availableTracks.get(tSpinner.getSelectedItemPosition());
                parentIds.clear();
                List<String> labels = new ArrayList<>();
                if ("side".equals(selTrack)) {
                    parentIds.add("");
                    labels.add("（作为顶层未归类事情）");
                }
                collectGoalOptions(selTrack, "", 0, parentIds, labels);
                pSpinner.setAdapter(Ui.darkSpinner(activity, labels).getAdapter());
            };
            refreshParents.run();
            tSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> parent, View view, int pos, long id) {
                    refreshParents.run();
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> parent) {
                }
            });
        }

        form.addView(Ui.label(activity, "名称"));
        EditText titleInput = Ui.input(activity, isDaily ? "日常事项名称" : "目标或具体事情名称", false);
        if (isEdit) titleInput.setText(existingNode.optString("title"));
        form.addView(titleInput);

        // 类型选项
        final List<String> kindValues = new ArrayList<>();
        final List<String> kindLabels = new ArrayList<>();
        String defaultKind;
        if (isDaily || fromPicker) {
            kindValues.add("task");
            kindLabels.add("具体事情");
            defaultKind = "task";
        } else if (isEdit) {
            kindValues.add("ongoing");
            kindValues.add("goal");
            kindValues.add("task");
            kindLabels.add("长期目标（持续累计积分）");
            kindLabels.add("阶段目标（完成领分）");
            kindLabels.add("具体事情");
            defaultKind = kindKeyOf(existingNode);
        } else if (isWrap) {
            JSONObject wrapParent = ScreenTools.string(existingNode, "parentId").isEmpty()
                ? null : nodeById(ScreenTools.string(existingNode, "parentId"));
            boolean wrappingOngoing = isOngoingGoal(existingNode);
            boolean parentAllowsOngoing = wrapParent == null || isOngoingGoal(wrapParent);
            if (wrappingOngoing) {
                kindValues.add("ongoing");
                kindLabels.add("长期目标（持续累计积分）");
                defaultKind = "ongoing";
            } else if (!parentAllowsOngoing) {
                kindValues.add("goal");
                kindLabels.add("阶段目标（完成领分）");
                defaultKind = "goal";
            } else {
                kindValues.add("ongoing");
                kindValues.add("goal");
                kindLabels.add("长期目标（持续累计积分）");
                kindLabels.add("阶段目标（完成领分）");
                defaultKind = "ongoing";
            }
        } else if (rootCreate) {
            kindValues.add("ongoing");
            kindValues.add("goal");
            kindLabels.add("长期目标（持续累计积分）");
            kindLabels.add("阶段目标（完成领分）");
            defaultKind = "goal".equals(initialKind) ? "goal" : "ongoing";
        } else if (anchor != null) {
            boolean anchorGoal = "goal".equals(anchor.optString("kind"));
            boolean anchorOngoing = isOngoingGoal(anchor);
            if (!anchorGoal) {
                kindValues.add("task");
                kindLabels.add("具体事情");
                defaultKind = "task";
            } else {
                if ("task".equals(initialKind)) {
                    kindValues.add("task");
                    kindLabels.add("具体事情");
                    kindValues.add("goal");
                    kindLabels.add("阶段目标（完成领分）");
                } else {
                    kindValues.add("goal");
                    kindLabels.add("阶段目标（完成领分）");
                    if (anchorOngoing) {
                        kindValues.add("ongoing");
                        kindLabels.add("长期目标（持续累计积分）");
                    }
                    kindValues.add("task");
                    kindLabels.add("具体事情");
                }
                defaultKind = initialKind != null && kindValues.contains(initialKind) ? initialKind : "goal";
            }
        } else {
            kindValues.add("task");
            kindLabels.add("具体事情");
            defaultKind = "task";
        }

        final Spinner[] kindSpinnerRef = new Spinner[1];
        final LinearLayout kindBox = Ui.column(activity);
        boolean hideKind = isDaily || fromPicker || (kindValues.size() <= 1 && !"edit".equals(mode));
        if (!hideKind) {
            kindBox.addView(Ui.label(activity, "类型"));
            Spinner ks = Ui.darkSpinner(activity, kindLabels);
            int defaultIdx = Math.max(0, kindValues.indexOf(defaultKind));
            ks.setSelection(defaultIdx);
            boolean kindLocked = isEdit && ("completed".equals(existingNode.optString("status"))
                || ("task".equals(existingNode.optString("kind")) && !ScreenTools.string(existingNode, "doneAt").isEmpty()));
            if (kindValues.size() <= 1 || kindLocked) ks.setEnabled(false);
            ks.setAlpha(ks.isEnabled() ? 1f : 0.6f);
            kindBox.addView(ks, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            kindSpinnerRef[0] = ks;
            form.addView(kindBox);
        }

        // 完成积分
        final LinearLayout pointsBox = Ui.column(activity);
        pointsBox.addView(Ui.label(activity, "完成积分"));
        EditText pointsInput = Ui.numberInput(activity, "积分（0-100000）");
        String initialPts;
        if (isEdit) {
            initialPts = isOngoingGoal(existingNode) ? "10" : String.valueOf(existingNode.optInt("points", 10));
        } else if (isWrap) {
            JSONObject wrapParent = ScreenTools.string(existingNode, "parentId").isEmpty()
                ? null : nodeById(ScreenTools.string(existingNode, "parentId"));
            boolean parentPhase = wrapParent != null && !isOngoingGoal(wrapParent) && wrapParent.optInt("points") > 0;
            initialPts = String.valueOf(parentPhase ? wrapParent.optInt("points") : 10);
        } else if (anchor != null && !isOngoingGoal(anchor) && anchor.optInt("points") > 0) {
            initialPts = String.valueOf(anchor.optInt("points"));
        } else {
            initialPts = "10";
        }
        pointsInput.setText(initialPts);
        pointsBox.addView(pointsInput);
        form.addView(pointsBox);

        // 重复与每日固定
        final LinearLayout repeatBox = Ui.column(activity);
        repeatBox.addView(Ui.label(activity, "重复方式"));
        List<String> repeatLabels = new ArrayList<>();
        repeatLabels.add("仅一次");
        repeatLabels.add(isDaily ? "每天重复" : "可重复执行（按次计分）");
        Spinner repeatSpinner = Ui.darkSpinner(activity, repeatLabels);
        repeatSpinner.setSelection(isEdit && "daily".equals(existingNode.optString("repeat")) ? 1 : 0);
        repeatBox.addView(repeatSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));

        CheckBox routineCheck = new CheckBox(activity);
        routineCheck.setText("每天自动加入清单");
        routineCheck.setTextColor(Ui.TEXT);
        routineCheck.setChecked(isEdit && existingNode.optBoolean("isRoutine"));
        if (!isDaily) {
            LinearLayout.LayoutParams rcp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            rcp.topMargin = Ui.dp(activity, 6);
            repeatBox.addView(routineCheck, rcp);
        }
        form.addView(repeatBox);

        form.addView(Ui.label(activity, "备注（选填）"));
        EditText descInput = Ui.input(activity, "完成标准或备注", true);
        if (isEdit) descInput.setText(existingNode.optString("description"));
        form.addView(descInput);

        final Runnable[] syncForm = new Runnable[1];
        syncForm[0] = () -> {
            String rawKind;
            if (kindSpinnerRef[0] != null) {
                int pos = Math.max(0, Math.min(kindValues.size() - 1, kindSpinnerRef[0].getSelectedItemPosition()));
                rawKind = kindValues.get(pos);
            } else {
                rawKind = kindValues.get(0);
            }
            boolean ongoing = "ongoing".equals(rawKind);
            boolean task = "task".equals(rawKind);
            pointsBox.setVisibility(ongoing ? View.GONE : View.VISIBLE);
            repeatBox.setVisibility(task ? View.VISIBLE : View.GONE);
            routineCheck.setVisibility(
                task && !isDaily && repeatSpinner.getSelectedItemPosition() == 1 ? View.VISIBLE : View.GONE
            );
        };
        syncForm[0].run();
        if (kindSpinnerRef[0] != null) {
            kindSpinnerRef[0].setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long id) {
                    syncForm[0].run();
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> p) {
                }
            });
        }
        repeatSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long id) {
                syncForm[0].run();
            }

            @Override
            public void onNothingSelected(android.widget.AdapterView<?> p) {
            }
        });

        String dialogTitle;
        if (isEdit) dialogTitle = isDaily ? "编辑日常" : "编辑" + ("task".equals(kindKeyOf(existingNode)) ? "事情" : (isOngoingGoal(existingNode) ? "长期目标" : "阶段目标"));
        else if (isWrap) dialogTitle = "套上层目标";
        else if (isDaily) dialogTitle = "新建日常";
        else if (fromPicker) dialogTitle = "新建事情并排入清单";
        else if (rootCreate) dialogTitle = "main".equals(track) ? "设定人生主线" : "新建支线";
        else dialogTitle = "添加" + ("goal".equals(defaultKind) || "ongoing".equals(defaultKind) ? "子目标" : "具体事情");

        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(dialogTitle)
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton(isEdit ? "保存" : (isWrap ? "确认套入" : "创建"), null);
        if (isEdit) builder.setNeutralButton("删除", null);
        AlertDialog dialog = builder.create();

        dialog.setOnShowListener(ignored -> {
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            if (isEdit) {
                Button del = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
                del.setTextColor(Ui.RED);
                del.setOnClickListener(v -> {
                    dialog.dismiss();
                    confirmDeleteNode(existingNode);
                });
            }
            save.setOnClickListener(v -> {
                if ((fromPicker || isDaily) && !showingDay(date)) {
                    Ui.toast(activity, "请在当前清单重新打开");
                    dialog.dismiss();
                    return;
                }
                String title = titleInput.getText().toString().trim();
                if (title.isEmpty()) {
                    Ui.toast(activity, "请填写名称");
                    return;
                }
                String rawKind;
                if (kindSpinnerRef[0] != null) {
                    int pos = Math.max(0, Math.min(kindValues.size() - 1, kindSpinnerRef[0].getSelectedItemPosition()));
                    rawKind = kindValues.get(pos);
                } else {
                    rawKind = kindValues.get(0);
                }
                boolean isOngoing = "ongoing".equals(rawKind);
                final String kind = "task".equals(rawKind) ? "task" : "goal";
                String desc = descInput.getText().toString().trim();
                String ptsRaw = pointsInput.getText().toString().trim();
                String points = isOngoing ? "0" : (ptsRaw.isEmpty() ? "10" : ptsRaw);
                String repeat = repeatSpinner.getSelectedItemPosition() == 1 ? "daily" : "once";
                boolean isRoutine = !isDaily && kind.equals("task") && repeat.equals("daily") && routineCheck.isChecked();

                String label = isEdit ? "保存" : (isWrap ? "确认套入" : "创建");
                Ui.setBusy(save, true, label);
                if (isEdit) {
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", desc,
                        "kind", kind,
                        "isOngoing", isOngoing,
                        "points", points,
                        "repeat", repeat
                    );
                    try {
                        if (isDaily) body.put("planDate", date);
                        else body.put("isRoutine", isRoutine);
                    } catch (Exception ignored2) {
                    }
                    activity.api().post("/life/nodes/" + ScreenTools.encode(existingNode.optString("id")), body, new WriteCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, "已保存");
                            afterTreeWrite(data, request);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, label);
                            Ui.toast(activity, message);
                        }
                    });
                } else if (isWrap) {
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", desc,
                        "isOngoing", isOngoing,
                        "points", points
                    );
                    activity.api().post("/life/nodes/" + ScreenTools.encode(existingNode.optString("id")) + "/wrap", body, new WriteCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            String newId = data.optString("id");
                            if (!newId.isEmpty()) {
                                selectedGoalId = newId;
                                goalPaneDetail = true;
                                activeTab = TAB_GOALS;
                                goalMoreOpen = false;
                                subgoalComposerOpen = false;
                            }
                            Ui.toast(activity, "已为「" + existingNode.optString("title") + "」套上层" + (isOngoing ? "长期目标" : "阶段目标"));
                            afterTreeWrite(data, request);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, label);
                            Ui.toast(activity, message);
                        }
                    });
                } else if (isDaily) {
                    activity.api().post(
                        "/life/day/" + ScreenTools.encode(date) + "/daily",
                        ScreenTools.json("title", title, "description", desc, "points", points, "repeat", repeat),
                        new WriteCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                dialog.dismiss();
                                Ui.toast(activity, "已加入 " + shortDate(date) + " 日常");
                                afterDayWrite(data, date, request);
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(save, false, label);
                                Ui.toast(activity, message);
                            }
                        }
                    );
                } else {
                    String chosenTrack = track;
                    if (fromPicker && trackSpinnerRef[0] != null) {
                        int tpos = Math.max(0, Math.min(availableTracks.size() - 1, trackSpinnerRef[0].getSelectedItemPosition()));
                        chosenTrack = availableTracks.get(tpos);
                    }
                    final String finalTrack = chosenTrack;
                    String finalParentId = "";
                    if (anchor != null) {
                        finalParentId = anchor.optString("id");
                    } else if (fromPicker && parentSpinnerRef[0] != null && !parentIds.isEmpty()) {
                        int idx = Math.max(0, Math.min(parentSpinnerRef[0].getSelectedItemPosition(), parentIds.size() - 1));
                        finalParentId = parentIds.get(idx);
                    }
                    if (fromPicker) {
                        JSONObject parent = nodeById(finalParentId);
                        boolean valid = finalParentId.isEmpty() ? "side".equals(finalTrack) : canParentTask(parent, finalTrack);
                        if (!valid) {
                            Ui.setBusy(save, false, label);
                            Ui.toast(activity, "请选择可用的上级目标");
                            return;
                        }
                    }
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", desc,
                        "kind", kind,
                        "isOngoing", isOngoing,
                        "points", points,
                        "repeat", repeat,
                        "isRoutine", isRoutine,
                        "track", finalTrack
                    );
                    try {
                        if (!finalParentId.isEmpty()) body.put("parentId", finalParentId);
                        if (fromPicker) body.put("planDate", date);
                    } catch (Exception ignored2) {
                    }
                    activity.api().post("/life/nodes", body, new WriteCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            lastTrack = finalTrack;
                            dialog.dismiss();
                            String newId = data.optString("id");
                            if ("goal".equals(kind)) {
                                if (!newId.isEmpty()) {
                                    selectedGoalId = newId;
                                    goalPaneDetail = true;
                                    activeTab = TAB_GOALS;
                                    goalMoreOpen = false;
                                }
                                Ui.toast(activity, isOngoing ? "长期目标已创建" : "阶段目标已创建");
                            } else if (fromPicker) {
                                Ui.toast(activity, data.optBoolean("scheduled") ? "已创建并排入" + relativeDateLabel(date) : "事情已创建");
                            } else {
                                Ui.toast(activity, isRoutine ? "已创建，每日自动加入清单" : "事情已保存到目标，需要时可排入今日");
                            }
                            afterTreeWrite(data, request);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, label);
                            Ui.toast(activity, message);
                        }
                    });
                }
            });
        });
        dialog.show();
    }

    private boolean canParentTask(JSONObject node, String track) {
        return node != null && track.equals(node.optString("track")) && "goal".equals(node.optString("kind"))
            && "active".equals(node.optString("status")) && node.optInt("depth") + 1 < MAX_NODE_DEPTH;
    }

    private void collectGoalOptions(String track, String parentId, int depth, List<String> ids, List<String> labels) {
        if (depth + 1 >= MAX_NODE_DEPTH) return;
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (!canParentTask(n, track)) continue;
            if (!parentId.equals(ScreenTools.string(n, "parentId"))) continue;
            StringBuilder prefix = new StringBuilder();
            for (int d = 0; d < depth; d++) prefix.append("　");
            if (depth > 0) prefix.append("└ ");
            ids.add(n.optString("id"));
            labels.add(prefix + n.optString("title"));
            collectGoalOptions(track, n.optString("id"), depth + 1, ids, labels);
        }
    }

    private void confirmDeleteNode(JSONObject node) {
        String msg = node.optInt("childCount") > 0
            ? "确定删除「" + node.optString("title") + "」？其下所有子项与排期也会删除，已获积分保留。"
            : "确定删除「" + node.optString("title") + "」？排期也会删除，已获积分保留。";
        Ui.confirm(activity, "删除节点", msg, "删除", () ->
            activity.api().delete("/life/nodes/" + ScreenTools.encode(node.optString("id")), new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "已删除");
                    afterTreeWrite(data, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            })
        );
    }

    // ---------- 清单选择弹窗 ----------

    private void showPickerDialog(String targetDate) {
        if (!showingDay(targetDate)) return;
        LinearLayout body = Ui.column(activity);
        int pad = Ui.dp(activity, 16);
        body.setPadding(pad, Ui.dp(activity, 8), pad, Ui.dp(activity, 8));

        EditText search = Ui.input(activity, "搜索事情或目标名称", false);
        body.addView(search);

        LinearLayout listHost = Ui.column(activity);
        listHost.setPadding(0, Ui.dp(activity, 10), 0, 0);
        body.addView(listHost);

        final AlertDialog[] dialogRef = new AlertDialog[1];
        Runnable renderList = () -> {
            listHost.removeAllViews();
            String query = search.getText().toString().trim().toLowerCase(Locale.ROOT);
            Set<String> scheduled = scheduledNodeIds();
            int shown = 0;
            for (String track : TREE_TRACKS) {
                List<JSONObject> rows = new ArrayList<>();
                for (int i = 0; i < nodes.length(); i++) {
                    JSONObject n = nodes.optJSONObject(i);
                    if (n == null || !track.equals(n.optString("track"))) continue;
                    if (!"task".equals(n.optString("kind")) || !"active".equals(n.optString("status"))) continue;
                    if (!query.isEmpty()) {
                        String hay = (n.optString("title") + " " + String.join(" ", pathOf(n))).toLowerCase(Locale.ROOT);
                        if (!hay.contains(query)) continue;
                    }
                    rows.add(n);
                }
                if (rows.isEmpty()) continue;
                TextView gh = Ui.heading(activity, trackLabel(track), 14);
                gh.setTextColor(trackColor(track));
                gh.setPadding(0, Ui.dp(activity, shown > 0 ? 10 : 2), 0, Ui.dp(activity, 6));
                listHost.addView(gh);
                for (JSONObject n : rows) {
                    shown++;
                    LinearLayout row = Ui.row(activity);
                    row.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
                    row.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
                    LinearLayout copy = Ui.column(activity);
                    copy.addView(Ui.heading(activity, n.optString("title"), 14));
                    List<String> p = pathOf(n);
                    if (!p.isEmpty()) {
                        copy.addView(Ui.text(activity, String.join(" › ", p), 11, Ui.MUTED));
                    }
                    row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                    row.addView(Ui.badge(activity, n.optInt("points") + "分", trackColor(track), trackSoft(track)));
                    addGap(row, 6);
                    if (scheduled.contains(n.optString("id"))) {
                        row.addView(Ui.badge(activity, "已加入", Ui.OK, Ui.SOFT_OK));
                    } else {
                        Button addBtn = Ui.smallButton(activity, "加入", true);
                        addBtn.setOnClickListener(v -> {
                            scheduleNode(n, targetDate);
                            if (dialogRef[0] != null) dialogRef[0].dismiss();
                        });
                        row.addView(addBtn);
                    }
                    listHost.addView(row);
                    listHost.addView(Ui.space(activity, 6));
                }
            }
            if (shown == 0) {
                listHost.addView(Ui.empty(activity, "暂无可排入事情", "可点左下角「新建事情」直接创建"));
            }
        };
        renderList.run();
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                renderList.run();
            }
        });

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("添加到 " + shortDate(targetDate) + " 清单")
            .setView(Ui.scroll(activity, body))
            .setNeutralButton("新建事情", (d, w) -> {
                if (showingDay(targetDate)) showNodeDialog("create", null, null, lastTrack, "task", "", true);
            })
            .setPositiveButton("完成", null)
            .create();
        dialogRef[0] = dialog;
        dialog.show();
    }

    // ---------- Tab 3：生命商店 ----------

    private void renderShopTab(LinearLayout page) {
        if (shopRead != 0 || shopError != null || shop == null) {
            showLoadState(page, "正在读取商店...", shopError, this::loadShopOnly);
            return;
        }
        JSONArray rewards = ScreenTools.array(shop, "rewards");

        for (String track : TRACKS) {
            int accent = trackColor(track);
            int balance = wallet.optInt(track);

            LinearLayout shelf = Ui.column(activity);
            shelf.setPadding(Ui.dp(activity, 13), Ui.dp(activity, 12), Ui.dp(activity, 13), Ui.dp(activity, 12));
            shelf.setBackground(Ui.topAccentCard(Ui.PANEL, Ui.BORDER, accent, activity));

            LinearLayout sh = Ui.row(activity);
            TextView title = Ui.heading(activity, trackLabel(track) + "奖励", 16);
            title.setTextColor(accent);
            sh.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            sh.addView(Ui.text(activity, "可用 " + balance + " 分", 12, Ui.TEXT));
            shelf.addView(sh);
            shelf.addView(Ui.space(activity, 10));

            int count = 0;
            for (int i = 0; i < rewards.length(); i++) {
                JSONObject r = rewards.optJSONObject(i);
                if (r == null || !track.equals(r.optString("track"))) continue;
                count++;
                shelf.addView(buildRewardCard(r, balance));
                shelf.addView(Ui.space(activity, 8));
            }
            if (count == 0) {
                TextView empty = Ui.text(activity, "暂无奖励", 12, Ui.MUTED);
                empty.setGravity(Gravity.CENTER);
                empty.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 12));
                shelf.addView(empty);
            }

            Button addReward = Ui.smallSoftButton(activity, "＋新增" + trackLabel(track) + "奖励");
            addReward.setOnClickListener(view -> showRewardDialog(null, track));
            shelf.addView(addReward, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 38)
            ));

            page.addView(shelf);
            page.addView(Ui.space(activity, 12));
        }

        // 兑换记录
        page.addView(Ui.sectionTitle(activity, "兑换记录"));
        JSONArray redemptions = ScreenTools.array(shop, "redemptions");
        LinearLayout redPanel = Ui.panel(activity);
        if (redemptions.length() == 0) {
            redPanel.addView(Ui.text(activity, "暂无兑换记录", 13, Ui.MUTED));
        } else {
            int limit = Math.min(20, redemptions.length());
            for (int i = 0; i < limit; i++) {
                JSONObject r = redemptions.optJSONObject(i);
                if (r == null) continue;
                if (i > 0) redPanel.addView(Ui.divider(activity));
                LinearLayout row = Ui.row(activity);
                row.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                LinearLayout info = Ui.column(activity);
                info.addView(Ui.heading(activity, r.optString("rewardTitle"), 14));
                boolean fulfilled = !ScreenTools.string(r, "fulfilledAt").isEmpty();
                info.addView(Ui.text(
                    activity,
                    trackLabel(r.optString("track")) + " · " + r.optInt("cost") + " 分 · " +
                        ScreenTools.shortDate(r.optString("redeemedAt")) + (fulfilled ? " · 已兑现" : ""),
                    11,
                    Ui.MUTED
                ));
                row.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                Button fulfillBtn = Ui.smallButton(activity, fulfilled ? "撤销兑现" : "已兑现", false);
                fulfillBtn.setOnClickListener(v -> toggleFulfill(r.optString("id"), !fulfilled));
                row.addView(fulfillBtn);
                redPanel.addView(row);
            }
        }
        page.addView(redPanel);

        // 积分明细
        page.addView(Ui.sectionTitle(activity, "积分明细"));
        JSONArray ledger = ScreenTools.array(shop, "ledger");
        LinearLayout ledPanel = Ui.panel(activity);
        if (ledger.length() == 0) {
            ledPanel.addView(Ui.text(activity, "暂无积分记录", 13, Ui.MUTED));
        } else {
            int limit = Math.min(25, ledger.length());
            for (int i = 0; i < limit; i++) {
                JSONObject entry = ledger.optJSONObject(i);
                if (entry == null) continue;
                if (i > 0) ledPanel.addView(Ui.divider(activity));
                LinearLayout row = Ui.row(activity);
                row.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                LinearLayout info = Ui.column(activity);
                String t = entry.optString("title");
                info.addView(Ui.heading(activity, t.isEmpty() ? "（已删除）" : t, 14));
                String pDate = ScreenTools.string(entry, "planDate");
                info.addView(Ui.text(
                    activity,
                    trackLabel(entry.optString("track")) + " · " + reasonLabel(entry.optString("reason")) +
                        (pDate.isEmpty() ? "" : " · " + pDate),
                    11,
                    Ui.MUTED
                ));
                row.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                int delta = entry.optInt("delta");
                TextView deltaView = Ui.heading(activity, (delta > 0 ? "+" : "") + delta, 15);
                deltaView.setTextColor(delta >= 0 ? Ui.OK : Ui.RED);
                row.addView(deltaView);
                ledPanel.addView(row);
            }
        }
        page.addView(ledPanel);
    }

    private boolean canRedeem(JSONObject reward) {
        return reward.optBoolean("isActive", true) && (reward.isNull("stock") || reward.optInt("stock") > 0)
            && wallet.optInt(reward.optString("track")) >= reward.optInt("cost", 1);
    }

    private View buildRewardCard(JSONObject reward, int balance) {
        String track = reward.optString("track", "main");
        int cost = reward.optInt("cost", 1);
        boolean active = reward.optBoolean("isActive", true);
        boolean soldOut = !reward.isNull("stock") && reward.optInt("stock") <= 0;
        boolean isShort = balance < cost;
        boolean canRedeem = canRedeem(reward);
        int accent = trackColor(track);

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 11), Ui.dp(activity, 10), Ui.dp(activity, 11), Ui.dp(activity, 10));
        card.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
        if (!active) card.setAlpha(0.6f);

        LinearLayout top = Ui.row(activity);
        top.addView(Ui.heading(activity, reward.optString("title"), 15),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView costView = Ui.heading(activity, cost + " 分", 16);
        costView.setTextColor(accent);
        top.addView(costView);
        card.addView(top);

        String desc = reward.optString("description").trim();
        if (!desc.isEmpty()) {
            TextView dv = Ui.text(activity, desc, 12, Ui.MUTED);
            dv.setPadding(0, Ui.dp(activity, 5), 0, 0);
            card.addView(dv);
        }

        if (isShort && active && !soldOut) {
            int pct = Math.max(0, Math.min(100, Math.round((balance * 100f) / cost)));
            View bar = Ui.progressTrack(activity, pct, accent);
            ((LinearLayout.LayoutParams) bar.getLayoutParams()).topMargin = Ui.dp(activity, 7);
            card.addView(bar);
        }

        String stockText = reward.isNull("stock") ? "不限" : ("剩 " + reward.optInt("stock") + " 次");
        TextView meta = Ui.text(activity, stockText + " · 已兑 " + reward.optInt("redeemedCount") + " 次", 11, Ui.MUTED);
        meta.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 8));
        card.addView(meta);

        LinearLayout actions = Ui.row(activity);
        String btnText = !active ? "已下架" : (soldOut ? "已兑完" : (isShort ? "还差 " + (cost - balance) + " 分" : "兑换"));
        Button redeem = Ui.smallButton(activity, btnText, canRedeem);
        redeem.setEnabled(canRedeem);
        if (!canRedeem) {
            redeem.setTextColor(Ui.MUTED);
            redeem.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
        }
        redeem.setOnClickListener(view -> Ui.confirm(
            activity,
            "兑换奖励",
            "消耗 " + cost + " " + trackLabel(track) + "积分兑换「" + reward.optString("title") + "」？",
            "确认兑换",
            () -> redeemReward(reward)
        ));
        actions.addView(redeem, new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1));

        addGap(actions, 6);
        Button edit = Ui.smallButton(activity, "编辑", false);
        edit.setOnClickListener(view -> showRewardDialog(reward, track));
        actions.addView(edit);
        card.addView(actions);
        return card;
    }

    private void redeemReward(JSONObject reward) {
        String rewardId = reward.optString("id");
        String key = pendingRedeemKeys.get(rewardId);
        if (key == null || key.isEmpty()) {
            key = ScreenTools.newRequestId();
            pendingRedeemKeys.put(rewardId, key);
        }
        JSONObject body = new JSONObject();
        try {
            body.put("requestKey", key);
            String version = reward.optString("version", "");
            if (!version.isEmpty()) body.put("ifVersion", version);
        } catch (Exception ignored) {
        }
        final String requestKey = key;
        activity.api().post("/life/rewards/" + ScreenTools.encode(rewardId) + "/redeem", body, new WriteCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                pendingRedeemKeys.remove(rewardId);
                Ui.toast(activity, "已兑换：" + reward.optString("title"));
                afterShopWrite(data, request);
            }

            @Override
            public void onError(String message, int status) {
                if (status != 0) pendingRedeemKeys.remove(rewardId);
                if (status == 409) loadShopOnly();
                Ui.toast(activity, message);
            }

            @Override
            public void onError(String message, int status, JSONObject data) {
                if (status != 0 && requestKey.equals(pendingRedeemKeys.get(rewardId))) {
                    pendingRedeemKeys.remove(rewardId);
                }
                if (status == 409) loadShopOnly();
                Ui.toast(activity, message);
            }
        });
    }

    private void toggleFulfill(String redemptionId, boolean fulfilled) {
        activity.api().post(
            "/life/redemptions/" + ScreenTools.encode(redemptionId) + "/fulfill",
            ScreenTools.json("fulfilled", fulfilled),
            new WriteCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, fulfilled ? "已标记兑现" : "已撤销兑现");
                    afterShopWrite(data, request);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void showRewardDialog(JSONObject reward, String initialTrack) {
        boolean isEdit = reward != null;
        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 18);
        form.setPadding(pad, Ui.dp(activity, 6), pad, Ui.dp(activity, 8));

        final Spinner[] trackSpinnerRef = new Spinner[1];
        if (!isEdit) {
            form.addView(Ui.label(activity, "所属轨道"));
            List<String> labels = new ArrayList<>();
            labels.add("主线奖励");
            labels.add("支线奖励");
            labels.add("日常奖励");
            Spinner sp = Ui.darkSpinner(activity, labels);
            sp.setSelection("side".equals(initialTrack) ? 1 : ("daily".equals(initialTrack) ? 2 : 0));
            form.addView(sp, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            trackSpinnerRef[0] = sp;
        }

        form.addView(Ui.label(activity, "奖励名称"));
        EditText titleInput = Ui.input(activity, "例如：看一场电影", false);
        if (isEdit) titleInput.setText(reward.optString("title"));
        form.addView(titleInput);

        form.addView(Ui.label(activity, "兑换积分"));
        EditText costInput = Ui.numberInput(activity, "至少 1 分");
        if (isEdit) costInput.setText(String.valueOf(reward.optInt("cost")));
        form.addView(costInput);

        form.addView(Ui.label(activity, "库存（留空不限）"));
        EditText stockInput = Ui.numberInput(activity, "不限");
        if (isEdit && !reward.isNull("stock")) stockInput.setText(String.valueOf(reward.optInt("stock")));
        form.addView(stockInput);

        CheckBox activeBox = new CheckBox(activity);
        activeBox.setText("上架中");
        activeBox.setTextColor(Ui.TEXT);
        activeBox.setChecked(!isEdit || reward.optBoolean("isActive", true));
        if (isEdit) {
            LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            ap.topMargin = Ui.dp(activity, 8);
            form.addView(activeBox, ap);
        }

        form.addView(Ui.label(activity, "备注（选填）"));
        EditText descInput = Ui.input(activity, "兑现方式或备注", true);
        if (isEdit) descInput.setText(reward.optString("description"));
        form.addView(descInput);

        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(isEdit ? "编辑奖励" : "新增奖励")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton(isEdit ? "保存" : "创建", null);
        if (isEdit) builder.setNeutralButton("删除", null);
        AlertDialog dialog = builder.create();

        dialog.setOnShowListener(ignored -> {
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            if (isEdit) {
                Button del = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
                del.setTextColor(Ui.RED);
                del.setOnClickListener(v -> {
                    dialog.dismiss();
                    JSONObject deleteBody = new JSONObject();
                    String version = reward.optString("version", "");
                    if (!version.isEmpty()) {
                        try {
                            deleteBody.put("ifVersion", version);
                        } catch (Exception ignoredDelete) {
                        }
                    }
                    Ui.confirm(activity, "删除奖励", "确定删除「" + reward.optString("title") + "」？已有兑换记录保留。", "删除", () ->
                        activity.api().delete("/life/rewards/" + ScreenTools.encode(reward.optString("id")), deleteBody, new WriteCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                Ui.toast(activity, "已删除");
                                afterShopWrite(data, request);
                            }

                            @Override
                            public void onError(String message, int status) {
                                if (status == 409) loadShopOnly();
                                Ui.toast(activity, message);
                            }
                        })
                    );
                });
            }
            save.setOnClickListener(v -> {
                String title = titleInput.getText().toString().trim();
                String cost = costInput.getText().toString().trim();
                if (title.isEmpty() || cost.isEmpty()) {
                    Ui.toast(activity, "请填写奖励名称和兑换积分");
                    return;
                }
                String stockStr = stockInput.getText().toString().trim();
                JSONObject body = new JSONObject();
                try {
                    body.put("title", title);
                    body.put("description", descInput.getText().toString().trim());
                    body.put("cost", cost);
                    body.put("stock", stockStr.isEmpty() ? JSONObject.NULL : stockStr);
                    if (isEdit) {
                        body.put("isActive", activeBox.isChecked());
                        if (!reward.optString("version", "").isEmpty()) {
                            body.put("ifVersion", reward.optString("version"));
                        }
                    } else if (trackSpinnerRef[0] != null) {
                        body.put("track", TRACKS[trackSpinnerRef[0].getSelectedItemPosition()]);
                    }
                } catch (Exception ignored2) {
                }
                Ui.setBusy(save, true, isEdit ? "保存" : "创建");
                String path = isEdit ? "/life/rewards/" + ScreenTools.encode(reward.optString("id")) : "/life/rewards";
                activity.api().post(path, body, new WriteCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, isEdit ? "已更新" : "奖励已创建");
                        afterShopWrite(data, request);
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, isEdit ? "保存" : "创建");
                        if (status == 409) loadShopOnly();
                        Ui.toast(activity, message);
                    }
                });
            });
        });
        dialog.show();
    }

    // ---------- 日期辅助 ----------

    private static String boundedDate(String value) {
        if (value.compareTo(MIN_DATE) < 0) return MIN_DATE;
        return value.compareTo(MAX_DATE) > 0 ? MAX_DATE : value;
    }

    private void selectDate(String value) {
        String next = boundedDate(value);
        if (next.equals(date) && dayError == null) return;
        date = next;
        day = null;
        loadDayOnly();
        render();
    }

    private void shiftDate(int deltaDays) {
        Calendar cal = calendarFor(date);
        cal.add(Calendar.DAY_OF_MONTH, deltaDays);
        selectDate(ScreenTools.formatDate(cal.getTime(), "yyyy-MM-dd"));
    }

    private void chooseDate() {
        Calendar cal = calendarFor(date);
        DatePickerDialog dialog = new DatePickerDialog(
            activity,
            (view, year, month, dayOfMonth) -> selectDate(String.format(Locale.US, "%04d-%02d-%02d", year, month + 1, dayOfMonth)),
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        );
        // DatePicker 的毫秒边界按设备时区解释，清单键仍按上海日期计算。
        Calendar bound = Calendar.getInstance();
        bound.clear();
        bound.set(2000, Calendar.JANUARY, 1);
        dialog.getDatePicker().setMinDate(bound.getTimeInMillis());
        bound.set(2100, Calendar.DECEMBER, 31);
        dialog.getDatePicker().setMaxDate(bound.getTimeInMillis());
        dialog.show();
    }

    private Calendar calendarFor(String value) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"), Locale.CHINA);
        try {
            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            fmt.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
            Date parsed = fmt.parse(value);
            if (parsed != null) cal.setTime(parsed);
        } catch (Exception ignored) {
        }
        return cal;
    }

    private String prettyDate(String value) {
        return ScreenTools.formatDate(calendarFor(value).getTime(), "M月d日 E");
    }

    private String shortDate(String value) {
        if (value == null || value.length() < 10) return value == null ? "" : value;
        String[] parts = value.split("-");
        if (parts.length < 3) return value;
        try {
            return Integer.parseInt(parts[1]) + "月" + Integer.parseInt(parts[2]) + "日";
        } catch (Exception ignored) {
            return value;
        }
    }

    private void addGap(LinearLayout row, int widthDp) {
        View gap = new View(activity);
        row.addView(gap, new LinearLayout.LayoutParams(Ui.dp(activity, widthDp), 1));
    }
}
