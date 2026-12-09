package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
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
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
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
    private static final int TAB_DAY = 0;
    private static final int TAB_MAIN = 1;
    private static final int TAB_SIDE = 2;
    private static final int TAB_SHOP = 3;

    private final MainActivity activity;
    private final Set<String> collapsed = new HashSet<>();
    private FrameLayout host;
    private int activeTab = TAB_DAY;
    private String date = ScreenTools.today();
    private String lastTrack = "main";

    private JSONArray nodes = new JSONArray();
    private JSONObject wallet = new JSONObject();
    private JSONObject day;
    private JSONObject shop;
    private int pendingLoads;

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
        refreshAll(false);
        return host;
    }

    // ---------- 数据加载 ----------

    private void refreshAll(boolean includeShop) {
        boolean needShop = includeShop || activeTab == TAB_SHOP;
        pendingLoads = needShop ? 3 : 2;
        activity.api().get("/life/tree", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                applyTree(data);
                finishLoad();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
                finishLoad();
            }
        });
        activity.api().get("/life/day/" + ScreenTools.encode(date), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                finishLoad();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
                finishLoad();
            }
        });
        if (needShop) {
            activity.api().get("/life/shop", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    shop = data;
                    if (data.optJSONObject("wallet") != null) wallet = data.optJSONObject("wallet");
                    finishLoad();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                    finishLoad();
                }
            });
        }
    }

    private void loadDayOnly() {
        activity.api().get("/life/day/" + ScreenTools.encode(date), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                render();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void loadShopOnly() {
        activity.api().get("/life/shop", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                shop = data;
                if (data.optJSONObject("wallet") != null) wallet = data.optJSONObject("wallet");
                render();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void finishLoad() {
        pendingLoads--;
        if (pendingLoads <= 0) render();
    }

    private void applyTree(JSONObject data) {
        if (data == null) return;
        JSONObject tree = data.optJSONObject("tree");
        if (tree != null) {
            nodes = ScreenTools.array(tree, "nodes");
            if (tree.optJSONObject("wallet") != null) wallet = tree.optJSONObject("wallet");
        } else if (data.optJSONArray("nodes") != null) {
            nodes = ScreenTools.array(data, "nodes");
        }
        if (data.optJSONObject("wallet") != null) wallet = data.optJSONObject("wallet");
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
        host.removeAllViews();

        LinearLayout root = Ui.column(activity);
        root.setBackgroundColor(Ui.BG);
        root.addView(buildWalletHeader());
        root.addView(buildTabBar());

        LinearLayout page = Ui.page(activity, 12, 30);
        if (activeTab == TAB_DAY) renderDayTab(page);
        else if (activeTab == TAB_MAIN) renderTreeTab(page, "main");
        else if (activeTab == TAB_SIDE) renderTreeTab(page, "side");
        else renderShopTab(page);

        root.addView(Ui.scroll(activity, page), new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        host.addView(root);
    }

    private View buildWalletHeader() {
        LinearLayout wrap = Ui.column(activity);
        wrap.setBackgroundColor(Ui.PANEL);
        wrap.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 8));

        // 3轨积分紧凑并排
        LinearLayout trackRow = Ui.row(activity);
        JSONObject earnedToday = day == null ? null : day.optJSONObject("earned");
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
            int balance = wallet == null ? 0 : wallet.optInt(track);
            TextView val = Ui.heading(activity, String.valueOf(balance), 20);
            numRow.addView(val, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            int gained = earnedToday == null ? 0 : earnedToday.optInt(track);
            if (gained > 0) {
                numRow.addView(Ui.text(activity, "+" + gained, 11, accent));
            }
            card.addView(numRow);

            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 6);
            trackRow.addView(card, params);
        }
        wrap.addView(trackRow);

        // 人生主线汇总单行卡片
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
            mainBar.setOnClickListener(view -> switchTab(TAB_MAIN));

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
            setMain.setOnClickListener(view -> showNodeDialog("create", null, null, "main", "goal", "", false));
            mainBar.addView(setMain);
        }
        wrap.addView(mainBar, mainBarParams);
        return wrap;
    }

    private View buildTabBar() {
        LinearLayout bar = Ui.row(activity);
        bar.setBackgroundColor(Ui.PANEL);
        bar.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 4), Ui.dp(activity, 10), Ui.dp(activity, 8));

        String[] labels = {"今日清单", "主线", "支线", "生命商店"};
        for (int i = 0; i < labels.length; i++) {
            int tabIndex = i;
            boolean active = activeTab == i;
            String count = tabBadgeCount(i);
            String label = count.isEmpty() ? labels[i] : labels[i] + " " + count;
            Button btn = Ui.smallButton(activity, label, active);
            btn.setTextSize(Ui.isCompact(activity) ? 11 : 12);
            btn.setPadding(Ui.dp(activity, 4), 0, Ui.dp(activity, 4), 0);
            if (!active) {
                btn.setTextColor(Ui.MUTED);
                btn.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
            }
            btn.setOnClickListener(view -> switchTab(tabIndex));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 5);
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
        if (tab == TAB_SIDE) {
            int count = rootsOf("side").size();
            return count > 0 ? String.valueOf(count) : "";
        }
        if (tab == TAB_SHOP && shop != null) {
            JSONArray rewards = ScreenTools.array(shop, "rewards");
            JSONObject w = shop.optJSONObject("wallet");
            int ready = 0;
            for (int i = 0; i < rewards.length(); i++) {
                JSONObject r = rewards.optJSONObject(i);
                if (r == null || !r.optBoolean("isActive")) continue;
                boolean inStock = r.isNull("stock") || r.optInt("stock") > 0;
                int bal = w == null ? 0 : w.optInt(r.optString("track"));
                if (inStock && bal >= r.optInt("cost")) ready++;
            }
            return ready > 0 ? String.valueOf(ready) : "";
        }
        return "";
    }

    private void switchTab(int nextTab) {
        activeTab = nextTab;
        if (activeTab == TAB_SHOP && shop == null) {
            render();
            loadShopOnly();
            return;
        }
        render();
    }

    // ---------- Tab 0：今日清单 ----------

    private void renderDayTab(LinearLayout page) {
        boolean isToday = date.equals(ScreenTools.today());
        boolean isFuture = day != null && day.optBoolean("isFuture");

        // 紧凑日期控制条 + 添加事情
        LinearLayout dateBar = Ui.row(activity);
        Button prev = Ui.smallButton(activity, "‹", false);
        prev.setContentDescription("前一天");
        prev.setTextSize(18);
        prev.setOnClickListener(view -> shiftDate(-1));
        dateBar.addView(prev, new LinearLayout.LayoutParams(Ui.dp(activity, 40), Ui.dp(activity, 40)));

        String badgeTag = isToday ? "今天" : (date.compareTo(ScreenTools.today()) > 0 ? "未来" : "历史");
        Button datePick = Ui.smallButton(activity, prettyDate(date) + " · " + badgeTag, false);
        datePick.setTextColor(Ui.TEXT);
        datePick.setOnClickListener(view -> chooseDate());
        LinearLayout.LayoutParams dateParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
        dateParams.leftMargin = Ui.dp(activity, 6);
        dateParams.rightMargin = Ui.dp(activity, 6);
        dateBar.addView(datePick, dateParams);

        Button next = Ui.smallButton(activity, "›", false);
        next.setContentDescription("后一天");
        next.setTextSize(18);
        next.setOnClickListener(view -> shiftDate(1));
        dateBar.addView(next, new LinearLayout.LayoutParams(Ui.dp(activity, 40), Ui.dp(activity, 40)));

        if (!isToday) {
            Button todayBtn = Ui.smallSoftButton(activity, "今天");
            todayBtn.setOnClickListener(view -> {
                date = ScreenTools.today();
                loadDayOnly();
            });
            LinearLayout.LayoutParams todayParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            todayParams.leftMargin = Ui.dp(activity, 6);
            dateBar.addView(todayBtn, todayParams);
        }
        page.addView(dateBar);

        Button pickerBtn = Ui.button(activity, "＋ 添加事情到清单", true);
        pickerBtn.setOnClickListener(view -> showPickerDialog());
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

        if (day == null) {
            page.addView(Ui.empty(activity, "正在读取清单...", ""));
            return;
        }

        // 三轨单行进度条摘要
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
            ((LinearLayout.LayoutParams) bar.getLayoutParams()).topMargin = Ui.dp(activity, 5);
            box.addView(bar);

            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (i > 0) p.leftMargin = Ui.dp(activity, 6);
            statsRow.addView(box, p);
        }
        page.addView(statsRow, statsRowParams);

        JSONArray items = ScreenTools.array(day, "items");
        int carriedCount = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it != null && !ScreenTools.string(it, "carriedFrom").isEmpty() && ScreenTools.string(it, "doneAt").isEmpty()) {
                carriedCount++;
            }
        }
        if (carriedCount > 0) {
            TextView carried = Ui.text(activity, "含 " + carriedCount + " 项往日顺延事项", 12, Ui.GOLD);
            carried.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 7), Ui.dp(activity, 10), Ui.dp(activity, 7));
            carried.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 3, activity));
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            cp.topMargin = Ui.dp(activity, 8);
            page.addView(carried, cp);
        }

        // 各轨分组
        for (String track : TRACKS) {
            List<JSONObject> groupItems = new ArrayList<>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && track.equals(it.optString("track"))) groupItems.add(it);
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
                newDaily.setOnClickListener(view -> showNodeDialog("create", null, null, "daily", "task", "", false));
                groupHead.addView(newDaily);
            }
            page.addView(groupHead);

            if ("daily".equals(track)) {
                page.addView(buildDailyQuickAdd());
                page.addView(Ui.space(activity, 8));
            }

            if (groupItems.isEmpty()) {
                TextView emptyDaily = Ui.text(activity, "暂无日常", 12, Ui.MUTED);
                emptyDaily.setPadding(Ui.dp(activity, 2), Ui.dp(activity, 4), 0, Ui.dp(activity, 4));
                page.addView(emptyDaily);
            } else {
                for (JSONObject item : groupItems) {
                    page.addView(buildDayItemCard(item, isFuture));
                    page.addView(Ui.space(activity, 7));
                }
            }
        }
    }

    private View buildDailyQuickAdd() {
        LinearLayout box = Ui.column(activity);
        box.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 9), Ui.dp(activity, 10), Ui.dp(activity, 9));
        box.setBackground(Ui.background(Ui.BG_ELEVATED, Ui.BLUE_LINE, 4, activity));

        EditText titleInput = Ui.input(activity, "快速添加日常事项", false);
        box.addView(titleInput);

        LinearLayout bottom = Ui.row(activity);
        bottom.setPadding(0, Ui.dp(activity, 7), 0, 0);

        EditText ptsInput = Ui.numberInput(activity, "积分");
        ptsInput.setText("10");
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
            String title = titleInput.getText().toString().trim();
            if (title.isEmpty()) {
                Ui.toast(activity, "请输入日常事项");
                return;
            }
            String pts = ptsInput.getText().toString().trim();
            String repeat = repeatBox.isChecked() ? "daily" : "once";
            Ui.setBusy(add, true, "添加");
            activity.api().post(
                "/life/day/" + ScreenTools.encode(date) + "/daily",
                ScreenTools.json(
                    "title", title,
                    "description", "",
                    "points", pts.isEmpty() ? "10" : pts,
                    "repeat", repeat
                ),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                        applyTree(data);
                        Ui.toast(activity, "daily".equals(repeat) ? "已添加每日重复日常" : "已加入日常");
                        render();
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

    private View buildDayItemCard(JSONObject item, boolean isFuture) {
        String track = item.optString("track", "main");
        boolean done = !ScreenTools.string(item, "doneAt").isEmpty();
        boolean isDaily = "daily".equals(track);
        int accent = trackColor(track);

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 11), Ui.dp(activity, 10), Ui.dp(activity, 11), Ui.dp(activity, 10));
        card.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
        if (done) card.setAlpha(0.68f);

        LinearLayout top = Ui.row(activity);
        top.setGravity(Gravity.TOP);

        // 大触控勾选框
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
        check.setOnClickListener(view -> toggleDayItemDone(item, !done));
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

        // 状态芯片 + 快捷操作
        LinearLayout meta = Ui.row(activity);
        meta.setPadding(Ui.dp(activity, 46), Ui.dp(activity, 7), 0, 0);

        String carriedFrom = ScreenTools.string(item, "carriedFrom");
        if (!carriedFrom.isEmpty()) {
            meta.addView(Ui.badge(activity, "顺延自 " + shortDate(carriedFrom), Ui.GOLD, Ui.SOFT_GOLD));
            addGap(meta, 5);
        }
        int pts = done ? item.optInt("earnedPoints", item.optInt("points")) : item.optInt("points");
        meta.addView(Ui.badge(activity, (done ? "+" : "") + pts + " 分", accent, trackSoft(track)));
        if ("daily".equals(item.optString("repeat"))) {
            addGap(meta, 5);
            meta.addView(Ui.badge(activity, "每天", Ui.MUTED, Ui.SURFACE_2));
        }

        View spacer = new View(activity);
        meta.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1));

        if (!done && !(isDaily && !"daily".equals(item.optString("repeat")))) {
            Button remove = Ui.smallButton(activity, "移出", false);
            remove.setTextColor(Ui.MUTED);
            remove.setOnClickListener(view -> removeDayItem(item));
            meta.addView(remove);
        }
        if (isDaily) {
            if (meta.getChildCount() > 0) addGap(meta, 5);
            Button edit = Ui.smallButton(activity, "编辑", false);
            edit.setOnClickListener(view -> showNodeDialog("edit", dailyNodeFromItem(item), null, "daily", "task", "", false));
            meta.addView(edit);
        }
        card.addView(meta);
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

    private void toggleDayItemDone(JSONObject item, boolean nextDone) {
        activity.api().post(
            "/life/day/" + ScreenTools.encode(date) + "/items/" + ScreenTools.encode(item.optString("id")) + "/done",
            ScreenTools.json("done", nextDone),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                    applyTree(data);
                    if (nextDone) {
                        JSONObject awarded = data.optJSONObject("awarded");
                        Ui.toast(activity, awarded != null
                            ? "完成「" + item.optString("title") + "」，+" + awarded.optInt("points") + " " + trackLabel(awarded.optString("track")) + "积分"
                            : "已完成「" + item.optString("title") + "」");
                    } else {
                        Ui.toast(activity, "已撤销「" + item.optString("title") + "」");
                    }
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void removeDayItem(JSONObject item) {
        activity.api().delete(
            "/life/day/" + ScreenTools.encode(date) + "/items/" + ScreenTools.encode(item.optString("id")),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                    applyTree(data);
                    Ui.toast(activity, !ScreenTools.string(item, "carriedFrom").isEmpty()
                        ? "已移出清单，不再顺延" : "已移出清单");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    // ---------- Tab 1 & 2：主线 / 支线任务树 ----------

    private void renderTreeTab(LinearLayout page, String track) {
        List<JSONObject> roots = rootsOf(track);
        List<String> collapsibleIds = collapsibleIdsOf(track);

        LinearLayout head = Ui.row(activity);
        head.setPadding(0, 0, 0, Ui.dp(activity, 10));
        head.addView(Ui.heading(activity, trackLabel(track), 20),
            new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        if (!collapsibleIds.isEmpty()) {
            boolean anyExpanded = false;
            for (String cid : collapsibleIds) {
                if (!collapsed.contains(cid)) {
                    anyExpanded = true;
                    break;
                }
            }
            boolean collapseAll = anyExpanded;
            Button toggleAll = Ui.smallButton(activity, collapseAll ? "全部收起" : "全部展开", false);
            toggleAll.setOnClickListener(view -> {
                for (String cid : collapsibleIds) {
                    if (collapseAll) collapsed.add(cid);
                    else collapsed.remove(cid);
                }
                render();
            });
            head.addView(toggleAll);
        }
        if ("side".equals(track)) {
            if (head.getChildCount() > 1) addGap(head, 6);
            Button addSide = Ui.smallButton(activity, "＋新建支线", true);
            addSide.setOnClickListener(view -> showNodeDialog("create", null, null, "side", "goal", "", false));
            head.addView(addSide);
        }
        page.addView(head);

        if (roots.isEmpty()) {
            LinearLayout emptyBox = Ui.panel(activity);
            emptyBox.setGravity(Gravity.CENTER);
            TextView msg = Ui.text(activity, "main".equals(track) ? "尚未设定人生主线" : "暂无支线", 14, Ui.MUTED);
            msg.setGravity(Gravity.CENTER);
            msg.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 14));
            emptyBox.addView(msg);
            Button create = Ui.button(activity, "main".equals(track) ? "设定主线" : "新建支线", true);
            create.setOnClickListener(view -> showNodeDialog("create", null, null, track, "goal", "", false));
            emptyBox.addView(create);
            page.addView(emptyBox);
            return;
        }

        Set<String> scheduled = scheduledNodeIds();
        for (JSONObject root : roots) {
            addNodeBranch(page, root, scheduled);
        }
    }

    private List<String> collapsibleIdsOf(String track) {
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n != null && track.equals(n.optString("track")) && !childrenOf(n.optString("id")).isEmpty()) {
                ids.add(n.optString("id"));
            }
        }
        return ids;
    }

    private void addNodeBranch(LinearLayout container, JSONObject node, Set<String> scheduled) {
        String id = node.optString("id");
        String track = node.optString("track", "main");
        String kind = node.optString("kind", "goal");
        int depth = node.optInt("depth", 0);
        boolean done = "completed".equals(node.optString("status"));
        List<JSONObject> kids = childrenOf(id);
        boolean isCollapsed = collapsed.contains(id);
        int accent = trackColor(track);

        LinearLayout card = Ui.column(activity);
        card.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 10), Ui.dp(activity, 10), Ui.dp(activity, 10));
        card.setBackground(depth == 0
            ? Ui.topAccentCard(Ui.SURFACE, Ui.BORDER_STRONG, accent, activity)
            : Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
        if (done) card.setAlpha(0.68f);

        // 标题行
        LinearLayout top = Ui.row(activity);
        top.setGravity(Gravity.TOP);

        Button toggle = new Button(activity);
        toggle.setText(kids.isEmpty() ? "·" : (isCollapsed ? "▸" : "▾"));
        toggle.setTextSize(13);
        toggle.setMinWidth(0);
        toggle.setMinimumWidth(0);
        toggle.setMinHeight(0);
        toggle.setMinimumHeight(0);
        toggle.setPadding(0, 0, 0, 0);
        toggle.setStateListAnimator(null);
        toggle.setTextColor(kids.isEmpty() ? Ui.FAINT : Ui.TEXT);
        toggle.setBackground(Ui.background(Color.TRANSPARENT, kids.isEmpty() ? Color.TRANSPARENT : Ui.BORDER, 3, activity));
        toggle.setEnabled(!kids.isEmpty());
        toggle.setOnClickListener(view -> {
            if (collapsed.contains(id)) collapsed.remove(id);
            else collapsed.add(id);
            render();
        });
        top.addView(toggle, new LinearLayout.LayoutParams(Ui.dp(activity, 30), Ui.dp(activity, 30)));

        LinearLayout info = Ui.column(activity);
        info.setPadding(Ui.dp(activity, 8), 0, 0, 0);

        LinearLayout titleRow = Ui.row(activity);
        titleRow.addView(Ui.badge(activity, "goal".equals(kind) ? "目标" : "事情", accent, trackSoft(track)));
        addGap(titleRow, 6);
        TextView titleView = Ui.heading(activity, node.optString("title"), depth == 0 ? 17 : 15);
        if (done) {
            titleView.setTextColor(Ui.MUTED);
            titleView.setPaintFlags(titleView.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        }
        titleRow.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        info.addView(titleRow);

        // 芯片行
        LinearLayout chips = Ui.row(activity);
        chips.setPadding(0, Ui.dp(activity, 6), 0, 0);
        chips.addView(Ui.badge(activity, node.optInt("points") + " 分", accent, trackSoft(track)));
        if ("daily".equals(node.optString("repeat"))) {
            addGap(chips, 5);
            chips.addView(Ui.badge(activity, "每天重复", Ui.MUTED, Ui.SURFACE_2));
        }
        if (node.optBoolean("isRoutine")) {
            addGap(chips, 5);
            chips.addView(Ui.badge(activity, "每日固定", Ui.MUTED, Ui.SURFACE_2));
        }
        if (done) {
            addGap(chips, 5);
            chips.addView(Ui.badge(activity, "已完成", Ui.OK, Ui.SOFT_OK));
        } else if ("goal".equals(kind) && node.optInt("childCount") > 0 && node.optInt("pendingCount") == 0) {
            addGap(chips, 5);
            chips.addView(Ui.badge(activity, "可领取", Ui.OK, Ui.SOFT_OK));
        }
        info.addView(chips);

        String desc = node.optString("description").trim();
        if (!desc.isEmpty()) {
            TextView descView = Ui.text(activity, desc, 12, Ui.MUTED);
            descView.setPadding(0, Ui.dp(activity, 5), 0, 0);
            info.addView(descView);
        }

        // 有下级的目标显示这棵子树已获得的积分总和
        if ("goal".equals(kind) && node.optInt("childCount") > 0) {
            LinearLayout earnedRow = Ui.row(activity);
            earnedRow.setPadding(0, Ui.dp(activity, 6), 0, 0);
            earnedRow.addView(Ui.text(activity, "已获得 ", 11, Ui.MUTED));
            TextView earnedNum = Ui.heading(activity, String.valueOf(node.optInt("earnedPoints")), depth == 0 ? 18 : 15);
            earnedNum.setTextColor(accent);
            earnedRow.addView(earnedNum);
            earnedRow.addView(Ui.text(activity, " 分", 11, Ui.MUTED));
            info.addView(earnedRow);
        }

        top.addView(info, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        card.addView(top);

        // 操作栏（横向滚动兜底防止窄屏裁切）
        HorizontalScrollView actionScroll = new HorizontalScrollView(activity);
        actionScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout actions = Ui.row(activity);
        actions.setPadding(0, Ui.dp(activity, 9), 0, 0);

        Button insertBtn = Ui.smallSoftButton(activity, "＋插入");
        insertBtn.setOnClickListener(view -> showInsertDialog(node));
        actions.addView(insertBtn);

        if ("goal".equals(kind) && "active".equals(node.optString("status"))) {
            addGap(actions, 6);
            if (node.optBoolean("canComplete")) {
                boolean ready = node.optBoolean("readyToClaim");
                Button claim = Ui.smallButton(activity, ready ? "领取 " + node.optInt("points") + " 分" : "完成目标", ready);
                claim.setOnClickListener(view -> completeNode(node));
                actions.addView(claim);
            } else {
                Button waiting = Ui.smallButton(activity, "待完成 " + node.optInt("pendingCount"), false);
                waiting.setEnabled(false);
                waiting.setAlpha(0.55f);
                actions.addView(waiting);
            }
        }
        if ("task".equals(kind) && "active".equals(node.optString("status"))) {
            addGap(actions, 6);
            if (scheduled.contains(id)) {
                actions.addView(Ui.badge(activity, "已在清单", Ui.OK, Ui.SOFT_OK));
            } else {
                Button sched = Ui.smallSoftButton(activity, date.equals(ScreenTools.today()) ? "排入今日" : "排入" + shortDate(date));
                sched.setOnClickListener(view -> scheduleNode(node));
                actions.addView(sched);
            }
            if ("once".equals(node.optString("repeat"))) {
                addGap(actions, 6);
                Button finish = Ui.smallButton(activity, "完成", false);
                finish.setOnClickListener(view -> completeNode(node));
                actions.addView(finish);
            }
        }
        if (done) {
            addGap(actions, 6);
            Button reopen = Ui.smallButton(activity, "撤销", false);
            reopen.setOnClickListener(view -> reopenNode(node));
            actions.addView(reopen);
        }

        addGap(actions, 6);
        Button edit = Ui.smallButton(activity, "编辑", false);
        edit.setOnClickListener(view -> showNodeDialog("edit", node, null, track, kind, "", false));
        actions.addView(edit);

        actionScroll.addView(actions);
        card.addView(actionScroll);

        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        int indentDp = Math.min(depth, 4) * 12;
        cardParams.setMargins(Ui.dp(activity, indentDp), 0, 0, Ui.dp(activity, 8));
        container.addView(card, cardParams);

        if (!isCollapsed && !kids.isEmpty()) {
            for (JSONObject kid : kids) addNodeBranch(container, kid, scheduled);
        }
    }

    private void completeNode(JSONObject node) {
        activity.api().post("/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/complete", new JSONObject(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                applyTree(data);
                JSONObject awarded = data.optJSONObject("awarded");
                Ui.toast(activity, awarded != null
                    ? "完成「" + node.optString("title") + "」，+" + awarded.optInt("points") + " " + trackLabel(awarded.optString("track")) + "积分"
                    : "已完成「" + node.optString("title") + "」");
                refreshAll(false);
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void reopenNode(JSONObject node) {
        activity.api().post("/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/reopen", new JSONObject(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                applyTree(data);
                Ui.toast(activity, "已撤销完成，对应积分已收回");
                refreshAll(false);
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void scheduleNode(JSONObject node) {
        activity.api().post(
            "/life/day/" + ScreenTools.encode(date) + "/items",
            ScreenTools.json("nodeId", node.optString("id")),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                    applyTree(data);
                    Ui.toast(activity, "「" + node.optString("title") + "」已排入 " + shortDate(date));
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    // ---------- 任务树快速插入与排序弹窗 ----------

    private record InsertOption(String place, String kind, String label) {
    }

    private List<InsertOption> buildInsertOptions(JSONObject node) {
        boolean isMainRoot = "main".equals(node.optString("track")) && ScreenTools.string(node, "parentId").isEmpty();
        JSONObject parent = nodeById(ScreenTools.string(node, "parentId"));
        boolean canAddSibling = !isMainRoot && (parent == null || "active".equals(parent.optString("status")));
        List<InsertOption> list = new ArrayList<>();
        if ("goal".equals(node.optString("kind")) && "active".equals(node.optString("status"))) {
            list.add(new InsertOption("inside", "task", "＋子事情"));
            list.add(new InsertOption("inside", "goal", "＋子目标"));
        }
        if (canAddSibling) {
            list.add(new InsertOption("before", "goal", "↑上方目标"));
            list.add(new InsertOption("after", "goal", "↓下方目标"));
        }
        if (canAddSibling && "task".equals(node.optString("kind")) && "active".equals(node.optString("status"))) {
            list.add(new InsertOption("before", "task", "↑上方事情"));
            list.add(new InsertOption("after", "task", "↓下方事情"));
        }
        list.add(new InsertOption("wrap", "goal", "⤴套上层目标"));
        return list;
    }

    private void showInsertDialog(JSONObject anchor) {
        List<InsertOption> options = buildInsertOptions(anchor);
        if (options.isEmpty()) return;

        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 18);
        form.setPadding(pad, Ui.dp(activity, 8), pad, Ui.dp(activity, 8));

        // 同级上移 / 下移
        List<JSONObject> siblings = siblingsOf(anchor);
        int siblingIndex = -1;
        for (int i = 0; i < siblings.size(); i++) {
            if (anchor.optString("id").equals(siblings.get(i).optString("id"))) {
                siblingIndex = i;
                break;
            }
        }
        boolean canMove = !("main".equals(anchor.optString("track")) && ScreenTools.string(anchor, "parentId").isEmpty())
            && siblings.size() > 1;

        final AlertDialog[] dialogRef = new AlertDialog[1];
        if (canMove) {
            LinearLayout moveRow = Ui.row(activity);
            moveRow.addView(Ui.text(activity, "同级顺序", 12, Ui.MUTED),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            Button up = Ui.smallButton(activity, "↑上移", false);
            up.setEnabled(siblingIndex > 0);
            up.setAlpha(siblingIndex > 0 ? 1f : 0.45f);
            up.setOnClickListener(v -> moveNode(anchor, "up", dialogRef[0]));
            moveRow.addView(up);
            addGap(moveRow, 6);
            Button down = Ui.smallButton(activity, "↓下移", false);
            down.setEnabled(siblingIndex >= 0 && siblingIndex < siblings.size() - 1);
            down.setAlpha(down.isEnabled() ? 1f : 0.45f);
            down.setOnClickListener(v -> moveNode(anchor, "down", dialogRef[0]));
            moveRow.addView(down);
            form.addView(moveRow);
            form.addView(Ui.space(activity, 8));
        }

        form.addView(Ui.label(activity, "插入位置"));
        List<String> optionLabels = new ArrayList<>();
        for (InsertOption opt : options) optionLabels.add(opt.label());
        Spinner placeSpinner = Ui.darkSpinner(activity, optionLabels);
        form.addView(placeSpinner, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        ));

        form.addView(Ui.label(activity, "名称"));
        EditText titleInput = Ui.input(activity, "目标或具体事情名称", false);
        form.addView(titleInput);

        form.addView(Ui.label(activity, "完成积分"));
        EditText pointsInput = Ui.numberInput(activity, "积分");
        pointsInput.setText(String.valueOf(anchor.optInt("points", 10)));
        form.addView(pointsInput);

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("在「" + anchor.optString("title") + "」处添加")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setNeutralButton("详细设置", null)
            .setPositiveButton("创建", null)
            .create();
        dialogRef[0] = dialog;

        dialog.setOnShowListener(ignored -> {
            Button create = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Button detail = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
            detail.setOnClickListener(v -> {
                InsertOption chosen = options.get(placeSpinner.getSelectedItemPosition());
                dialog.dismiss();
                showNodeDialog(
                    "wrap".equals(chosen.place()) ? "wrap" : "create",
                    "wrap".equals(chosen.place()) ? anchor : null,
                    anchor,
                    anchor.optString("track"),
                    chosen.kind(),
                    chosen.place(),
                    false
                );
            });
            create.setOnClickListener(v -> {
                String title = titleInput.getText().toString().trim();
                if (title.isEmpty()) {
                    Ui.toast(activity, "请填写名称");
                    return;
                }
                InsertOption chosen = options.get(placeSpinner.getSelectedItemPosition());
                String pts = pointsInput.getText().toString().trim();
                Ui.setBusy(create, true, "创建");
                if ("wrap".equals(chosen.place())) {
                    activity.api().post(
                        "/life/nodes/" + ScreenTools.encode(anchor.optString("id")) + "/wrap",
                        ScreenTools.json("title", title, "description", "", "points", pts.isEmpty() ? anchor.optInt("points", 10) : pts),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                applyTree(data);
                                dialog.dismiss();
                                Ui.toast(activity, "已为「" + anchor.optString("title") + "」套上层目标");
                                refreshAll(false);
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(create, false, "创建");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                } else {
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", "",
                        "kind", chosen.kind(),
                        "repeat", "once"
                    );
                    try {
                        if (!pts.isEmpty()) body.put("points", pts);
                        if ("before".equals(chosen.place())) body.put("beforeId", anchor.optString("id"));
                        else if ("after".equals(chosen.place())) body.put("afterId", anchor.optString("id"));
                        else body.put("parentId", anchor.optString("id"));
                    } catch (Exception ignored2) {
                    }
                    activity.api().post("/life/nodes", body, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            applyTree(data);
                            if ("inside".equals(chosen.place())) collapsed.remove(anchor.optString("id"));
                            dialog.dismiss();
                            if ("task".equals(chosen.kind()) && data.optBoolean("scheduled")) {
                                Ui.toast(activity, "已创建并加入今日清单");
                            } else {
                                Ui.toast(activity, "goal".equals(chosen.kind()) ? "目标已创建" : "事情已创建");
                            }
                            refreshAll(false);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(create, false, "创建");
                            Ui.toast(activity, message);
                        }
                    });
                }
            });
        });
        dialog.show();
    }

    private void moveNode(JSONObject node, String direction, AlertDialog dialog) {
        activity.api().post(
            "/life/nodes/" + ScreenTools.encode(node.optString("id")) + "/move",
            ScreenTools.json("direction", direction),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    applyTree(data);
                    if (dialog != null) dialog.dismiss();
                    if (!data.optBoolean("moved")) {
                        Ui.toast(activity, "up".equals(direction) ? "已在最上方" : "已在最下方");
                    }
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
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
        String track = isEdit ? existingNode.optString("track")
            : (anchor != null ? anchor.optString("track") : initialTrack);
        boolean isDaily = "daily".equals(track);
        boolean lockPlacement = isEdit || isWrap || anchor != null || isDaily;

        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 18);
        form.setPadding(pad, Ui.dp(activity, 6), pad, Ui.dp(activity, 8));

        // 仅在自由新建（如从清单新建事情）时显示轨道/上级选择
        final Spinner[] trackSpinnerRef = new Spinner[1];
        final Spinner[] parentSpinnerRef = new Spinner[1];
        final List<String> parentIds = new ArrayList<>();
        if (!lockPlacement && fromPicker) {
            form.addView(Ui.label(activity, "所属轨道"));
            List<String> tLabels = new ArrayList<>();
            tLabels.add("主线");
            tLabels.add("支线");
            Spinner tSpinner = Ui.darkSpinner(activity, tLabels);
            tSpinner.setSelection("side".equals(track) ? 1 : 0);
            form.addView(tSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            trackSpinnerRef[0] = tSpinner;

            form.addView(Ui.label(activity, "上级目标"));
            Spinner pSpinner = Ui.darkSpinner(activity, new ArrayList<>());
            form.addView(pSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            parentSpinnerRef[0] = pSpinner;

            Runnable refreshParents = () -> {
                String selTrack = TREE_TRACKS[tSpinner.getSelectedItemPosition()];
                parentIds.clear();
                List<String> labels = new ArrayList<>();
                if ("side".equals(selTrack) || rootsOf("main").isEmpty()) {
                    parentIds.add("");
                    labels.add("main".equals(selTrack) ? "（设为人生主线）" : "（作为顶层）");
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
        EditText titleInput = Ui.input(activity, "目标或具体事情名称", false);
        if (isEdit) titleInput.setText(existingNode.optString("title"));
        form.addView(titleInput);

        final Spinner[] kindSpinnerRef = new Spinner[1];
        boolean hideKind = isDaily || isWrap || fromPicker || (!isEdit && "main".equals(track) && anchor == null && rootsOf("main").isEmpty());
        if (!hideKind) {
            form.addView(Ui.label(activity, "类型"));
            List<String> kindLabels = new ArrayList<>();
            kindLabels.add("长期目标");
            kindLabels.add("具体事情");
            Spinner kSpinner = Ui.darkSpinner(activity, kindLabels);
            String kVal = isEdit ? existingNode.optString("kind") : initialKind;
            kSpinner.setSelection("task".equals(kVal) ? 1 : 0);
            boolean kindLocked = (isEdit && (existingNode.optInt("childCount") > 0 || "completed".equals(existingNode.optString("status"))))
                || (!place.isEmpty() && !initialKind.isEmpty());
            kSpinner.setEnabled(!kindLocked);
            form.addView(kSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));
            kindSpinnerRef[0] = kSpinner;
        }

        form.addView(Ui.label(activity, "完成积分（" + trackLabel(track) + "）"));
        EditText pointsInput = Ui.numberInput(activity, "积分");
        pointsInput.setText(String.valueOf(isEdit ? existingNode.optInt("points", 10) : (anchor != null ? anchor.optInt("points", 10) : 10)));
        form.addView(pointsInput);

        // 重复与每日固定
        LinearLayout repeatBox = Ui.column(activity);
        repeatBox.addView(Ui.label(activity, "重复方式"));
        List<String> repeatLabels = new ArrayList<>();
        repeatLabels.add("仅一次");
        repeatLabels.add("每天重复");
        Spinner repeatSpinner = Ui.darkSpinner(activity, repeatLabels);
        repeatSpinner.setSelection(isEdit && "daily".equals(existingNode.optString("repeat")) ? 1 : 0);
        boolean statusLocked = isEdit && "completed".equals(existingNode.optString("status"));
        repeatSpinner.setEnabled(!statusLocked);
        repeatBox.addView(repeatSpinner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)));

        CheckBox routineCheck = new CheckBox(activity);
        routineCheck.setText("每天自动加入清单");
        routineCheck.setTextColor(Ui.TEXT);
        routineCheck.setChecked(isEdit && existingNode.optBoolean("isRoutine"));
        routineCheck.setEnabled(!statusLocked);
        LinearLayout.LayoutParams rcp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rcp.topMargin = Ui.dp(activity, 8);
        repeatBox.addView(routineCheck, rcp);
        form.addView(repeatBox);

        Runnable syncRepeatVisibility = () -> {
            String curKind = isDaily ? "task"
                : isWrap ? "goal"
                : fromPicker ? "task"
                : kindSpinnerRef[0] != null ? (kindSpinnerRef[0].getSelectedItemPosition() == 1 ? "task" : "goal")
                : initialKind;
            boolean task = "task".equals(curKind);
            repeatBox.setVisibility(task ? View.VISIBLE : View.GONE);
            routineCheck.setVisibility(task && !isDaily && repeatSpinner.getSelectedItemPosition() == 1 ? View.VISIBLE : View.GONE);
        };
        syncRepeatVisibility.run();
        repeatSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long id) {
                syncRepeatVisibility.run();
            }

            @Override
            public void onNothingSelected(android.widget.AdapterView<?> p) {
            }
        });
        if (kindSpinnerRef[0] != null) {
            kindSpinnerRef[0].setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long id) {
                    syncRepeatVisibility.run();
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> p) {
                }
            });
        }

        form.addView(Ui.label(activity, "备注（选填）"));
        EditText descInput = Ui.input(activity, "完成标准或备注", true);
        if (isEdit) descInput.setText(existingNode.optString("description"));
        form.addView(descInput);

        String dialogTitle = isEdit ? (isDaily ? "编辑日常" : "编辑节点")
            : isWrap ? "套上层目标"
            : isDaily ? "新建日常"
            : fromPicker ? "新建事情"
            : ("main".equals(track) && rootsOf("main").isEmpty() ? "设定人生主线" : "新建" + trackLabel(track));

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
                String title = titleInput.getText().toString().trim();
                if (title.isEmpty()) {
                    Ui.toast(activity, "请填写名称");
                    return;
                }
                String desc = descInput.getText().toString().trim();
                String pts = pointsInput.getText().toString().trim();
                String curKind = isDaily ? "task"
                    : isWrap ? "goal"
                    : fromPicker ? "task"
                    : kindSpinnerRef[0] != null ? (kindSpinnerRef[0].getSelectedItemPosition() == 1 ? "task" : "goal")
                    : initialKind;
                String repeat = repeatSpinner.getSelectedItemPosition() == 1 ? "daily" : "once";
                boolean isRoutine = routineCheck.isChecked();

                Ui.setBusy(save, true, "保存");
                if (isEdit) {
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", desc,
                        "kind", curKind,
                        "points", pts.isEmpty() ? 0 : pts,
                        "repeat", repeat
                    );
                    if (!isDaily) {
                        try { body.put("isRoutine", isRoutine); } catch (Exception ignored2) {}
                    }
                    activity.api().post("/life/nodes/" + ScreenTools.encode(existingNode.optString("id")), body, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            applyTree(data);
                            dialog.dismiss();
                            Ui.toast(activity, "已保存");
                            refreshAll(false);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, "保存");
                            Ui.toast(activity, message);
                        }
                    });
                } else if (isDaily) {
                    activity.api().post(
                        "/life/day/" + ScreenTools.encode(date) + "/daily",
                        ScreenTools.json("title", title, "description", desc, "points", pts.isEmpty() ? 10 : pts, "repeat", repeat),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                if (data.optJSONObject("day") != null) day = data.optJSONObject("day");
                                applyTree(data);
                                dialog.dismiss();
                                Ui.toast(activity, "已加入 " + shortDate(date) + " 日常");
                                render();
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(save, false, "创建");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                } else if (isWrap) {
                    activity.api().post(
                        "/life/nodes/" + ScreenTools.encode(existingNode.optString("id")) + "/wrap",
                        ScreenTools.json("title", title, "description", desc, "points", pts.isEmpty() ? 10 : pts),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                applyTree(data);
                                dialog.dismiss();
                                Ui.toast(activity, "已套上层目标");
                                refreshAll(false);
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(save, false, "确认套入");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                } else {
                    String finalTrack = trackSpinnerRef[0] != null ? TREE_TRACKS[trackSpinnerRef[0].getSelectedItemPosition()] : track;
                    String finalParentId = "";
                    if (anchor != null && "inside".equals(place)) {
                        finalParentId = anchor.optString("id");
                    } else if (parentSpinnerRef[0] != null && !parentIds.isEmpty()) {
                        int idx = Math.max(0, Math.min(parentSpinnerRef[0].getSelectedItemPosition(), parentIds.size() - 1));
                        finalParentId = parentIds.get(idx);
                    }
                    JSONObject body = ScreenTools.json(
                        "title", title,
                        "description", desc,
                        "kind", curKind,
                        "points", pts.isEmpty() ? 10 : pts,
                        "repeat", repeat,
                        "isRoutine", isRoutine,
                        "track", finalTrack
                    );
                    try {
                        if (anchor != null && "before".equals(place)) body.put("beforeId", anchor.optString("id"));
                        else if (anchor != null && "after".equals(place)) body.put("afterId", anchor.optString("id"));
                        else if (!finalParentId.isEmpty()) body.put("parentId", finalParentId);
                        if (fromPicker) body.put("planDate", date);
                    } catch (Exception ignored2) {
                    }
                    activity.api().post("/life/nodes", body, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            applyTree(data);
                            lastTrack = finalTrack;
                            if (anchor != null && "inside".equals(place)) collapsed.remove(anchor.optString("id"));
                            dialog.dismiss();
                            Ui.toast(activity, "task".equals(curKind) && data.optBoolean("scheduled")
                                ? "已创建并加入清单" : "已创建");
                            refreshAll(false);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, "创建");
                            Ui.toast(activity, message);
                        }
                    });
                }
            });
        });
        dialog.show();
    }

    private void collectGoalOptions(String track, String parentId, int depth, List<String> ids, List<String> labels) {
        for (int i = 0; i < nodes.length(); i++) {
            JSONObject n = nodes.optJSONObject(i);
            if (n == null) continue;
            if (!track.equals(n.optString("track")) || !"goal".equals(n.optString("kind"))) continue;
            if (!parentId.equals(ScreenTools.string(n, "parentId"))) continue;
            if (!"active".equals(n.optString("status"))) continue;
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
            activity.api().delete("/life/nodes/" + ScreenTools.encode(node.optString("id")), new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    applyTree(data);
                    Ui.toast(activity, "已删除");
                    refreshAll(false);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            })
        );
    }

    // ---------- 清单选择弹窗 ----------

    private void showPickerDialog() {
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
                            scheduleNode(n);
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
            .setTitle("添加到 " + shortDate(date) + " 清单")
            .setView(Ui.scroll(activity, body))
            .setNeutralButton("新建事情", (d, w) -> showNodeDialog("create", null, null, lastTrack, "task", "", true))
            .setPositiveButton("完成", null)
            .create();
        dialogRef[0] = dialog;
        dialog.show();
    }

    // ---------- Tab 3：生命商店 ----------

    private void renderShopTab(LinearLayout page) {
        if (shop == null) {
            page.addView(Ui.empty(activity, "正在读取商店...", ""));
            return;
        }
        JSONArray rewards = ScreenTools.array(shop, "rewards");
        JSONObject shopWallet = shop.optJSONObject("wallet");

        for (String track : TRACKS) {
            int accent = trackColor(track);
            int balance = shopWallet == null ? 0 : shopWallet.optInt(track);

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

    private View buildRewardCard(JSONObject reward, int balance) {
        String track = reward.optString("track", "main");
        int cost = reward.optInt("cost", 1);
        boolean active = reward.optBoolean("isActive", true);
        boolean soldOut = !reward.isNull("stock") && reward.optInt("stock") <= 0;
        boolean isShort = balance < cost;
        boolean canRedeem = active && !soldOut && !isShort;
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
        activity.api().post("/life/rewards/" + ScreenTools.encode(reward.optString("id")) + "/redeem", new JSONObject(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (data.optJSONObject("wallet") != null) wallet = data.optJSONObject("wallet");
                Ui.toast(activity, "已兑换：" + reward.optString("title"));
                loadShopOnly();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        });
    }

    private void toggleFulfill(String redemptionId, boolean fulfilled) {
        activity.api().post(
            "/life/redemptions/" + ScreenTools.encode(redemptionId) + "/fulfill",
            ScreenTools.json("fulfilled", fulfilled),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, fulfilled ? "已标记兑现" : "已撤销兑现");
                    loadShopOnly();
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
                    Ui.confirm(activity, "删除奖励", "确定删除「" + reward.optString("title") + "」？已有兑换记录保留。", "删除", () ->
                        activity.api().delete("/life/rewards/" + ScreenTools.encode(reward.optString("id")), new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                Ui.toast(activity, "已删除");
                                loadShopOnly();
                            }

                            @Override
                            public void onError(String message, int status) {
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
                    } else if (trackSpinnerRef[0] != null) {
                        body.put("track", TRACKS[trackSpinnerRef[0].getSelectedItemPosition()]);
                    }
                } catch (Exception ignored2) {
                }
                Ui.setBusy(save, true, isEdit ? "保存" : "创建");
                String path = isEdit ? "/life/rewards/" + ScreenTools.encode(reward.optString("id")) : "/life/rewards";
                activity.api().post(path, body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, isEdit ? "已更新" : "奖励已创建");
                        loadShopOnly();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, isEdit ? "保存" : "创建");
                        Ui.toast(activity, message);
                    }
                });
            });
        });
        dialog.show();
    }

    // ---------- 日期辅助 ----------

    private void shiftDate(int deltaDays) {
        Calendar cal = calendarFor(date);
        cal.add(Calendar.DAY_OF_MONTH, deltaDays);
        date = ScreenTools.formatDate(cal.getTime(), "yyyy-MM-dd");
        loadDayOnly();
    }

    private void chooseDate() {
        Calendar cal = calendarFor(date);
        new DatePickerDialog(
            activity,
            (view, year, month, dayOfMonth) -> {
                date = String.format(Locale.US, "%04d-%02d-%02d", year, month + 1, dayOfMonth);
                loadDayOnly();
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show();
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
