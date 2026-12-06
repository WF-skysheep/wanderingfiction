package xyz.wanderingfiction.app;

import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

public final class WritingAwardsScreen implements AppScreen {
    private final MainActivity activity;
    private FrameLayout host;
    private JSONObject payload;

    public WritingAwardsScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "写作勋章与称号";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/wf.html#awards";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        load();
        return host;
    }

    private void load() {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.loading(activity));
        activity.api().get("/writing-awards/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                payload = data;
                render();
            }

            @Override
            public void onError(String message, int status) {
                if (host == null) return;
                host.removeAllViews();
                host.addView(Ui.empty(activity, "写作勋章读取失败", message));
            }
        });
    }

    private void render() {
        if (host == null || payload == null) return;
        JSONObject summary = payload.optJSONObject("summary");
        if (summary == null) summary = new JSONObject();
        JSONArray awards = ScreenTools.array(payload, "awards");

        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 16, 30);

        page.addView(Ui.heading(activity, "写作字数与称号", 22));
        TextView hint = Ui.text(
            activity,
            "按已发布小说正文的不含空白有效字数（最高 50 万字）与连续创作天数（最高 365 天）解锁，历史正文自动追溯，每档永久解锁一次。",
            12,
            Ui.MUTED
        );
        hint.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
        page.addView(hint);

        // 2x2 summary grid
        LinearLayout row1 = Ui.row(activity);
        row1.addView(statTile("累计有效字数", Ui.formatNumber(summary.optInt("totalWords")) + " 字"), halfParams(false));
        row1.addView(statTile("今日有效字数", Ui.formatNumber(summary.optInt("todayWords")) + " 字"), halfParams(true));
        page.addView(row1);
        page.addView(Ui.space(activity, 8));
        LinearLayout row2 = Ui.row(activity);
        row2.addView(statTile("当前连续创作", summary.optInt("currentStreak") + " 天"), halfParams(false));
        row2.addView(statTile("历史最长连更", summary.optInt("longestStreak") + " 天"), halfParams(true));
        page.addView(row2);

        // Equipped title bar
        page.addView(Ui.space(activity, 12));
        LinearLayout equippedPanel = Ui.panel(activity);
        LinearLayout equippedRow = Ui.row(activity);
        LinearLayout equippedInfo = Ui.column(activity);
        equippedInfo.addView(Ui.text(activity, "当前佩戴称号", 12, Ui.MUTED));
        JSONObject equipped = summary.optJSONObject("equippedAward");
        if (equipped != null && !equipped.optString("title").isEmpty()) {
            TextView pill = awardBadge(activity, equipped);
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
        equippedRow.addView(equippedInfo, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (equipped != null && !equipped.optString("key").isEmpty()) {
            Button unequip = Ui.button(activity, "卸下", false);
            unequip.setOnClickListener(view -> equip("", unequip));
            equippedRow.addView(unequip);
        }
        equippedPanel.addView(equippedRow);
        page.addView(equippedPanel);

        // Word milestones
        addTrackSection(page, awards, "words", "字数里程碑（500 字 → 50 万字）");
        // Streak milestones
        addTrackSection(page, awards, "streak", "连续创作里程碑（3 天 → 365 天）");

        host.addView(Ui.scroll(activity, page));
    }

    private void addTrackSection(LinearLayout page, JSONArray awards, String track, String sectionHeading) {
        int unlocked = 0;
        int total = 0;
        for (int i = 0; i < awards.length(); i++) {
            JSONObject item = awards.optJSONObject(i);
            if (item == null || !track.equals(item.optString("track"))) continue;
            total++;
            if (item.optBoolean("unlocked")) unlocked++;
        }
        page.addView(Ui.sectionTitle(activity, sectionHeading + "  " + unlocked + "/" + total));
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
            panel.setBackground(Ui.background(Color.rgb(253, 249, 242), Ui.GOLD, 8, activity));
        } else if (!unlocked) {
            panel.setAlpha(0.76f);
        }

        LinearLayout top = Ui.row(activity);
        top.addView(awardBadge(activity, item));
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
                    payload = data;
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

    private View statTile(String label, String value) {
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, label, 12, Ui.MUTED));
        TextView val = Ui.heading(activity, value, 17);
        val.setPadding(0, Ui.dp(activity, 5), 0, 0);
        panel.addView(val);
        return panel;
    }

    private LinearLayout.LayoutParams halfParams(boolean right) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        );
        if (right) params.leftMargin = Ui.dp(activity, 8);
        return params;
    }

    public static TextView awardBadge(MainActivity activity, JSONObject award) {
        if (award == null) return Ui.badge(activity, "", Ui.GOLD, Ui.SOFT_GOLD);
        String tier = award.optString("tier", "gold");
        int fg;
        int bg;
        if ("bronze".equals(tier)) {
            fg = Color.rgb(138, 86, 42);
            bg = Color.rgb(248, 238, 228);
        } else if ("silver".equals(tier)) {
            fg = Color.rgb(74, 88, 110);
            bg = Color.rgb(235, 240, 246);
        } else if ("vermilion".equals(tier)) {
            fg = Color.rgb(176, 54, 34);
            bg = Color.rgb(252, 235, 230);
        } else if ("obsidian".equals(tier)) {
            fg = Color.rgb(248, 218, 146);
            bg = Color.rgb(34, 31, 26);
        } else {
            fg = Ui.GOLD;
            bg = Ui.SOFT_GOLD;
        }
        return Ui.badge(activity, award.optString("title"), fg, bg);
    }

    public static View buildStrip(MainActivity activity, JSONObject summary) {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.background(Color.rgb(252, 249, 242), Color.rgb(230, 214, 184), 8, activity));

        LinearLayout top = Ui.row(activity);
        LinearLayout copy = Ui.column(activity);
        copy.addView(Ui.heading(
            activity,
            Ui.formatNumber(summary.optInt("totalWords")) + " 有效字 · 连更 " + summary.optInt("currentStreak") + " 天",
            15
        ));
        String meta = "今日 " + Ui.formatNumber(summary.optInt("todayWords")) + " 字 · 勋章 " +
            summary.optInt("unlockedCount") + "/" + summary.optInt("totalCount", 16);
        TextView metaText = Ui.text(activity, meta, 12, Ui.MUTED);
        metaText.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(metaText);
        JSONObject equipped = summary.optJSONObject("equippedAward");
        if (equipped != null && !equipped.optString("title").isEmpty()) {
            TextView pill = awardBadge(activity, equipped);
            LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            pillParams.topMargin = Ui.dp(activity, 6);
            copy.addView(pill, pillParams);
        }
        top.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button open = Ui.button(activity, "写作勋章", false);
        open.setOnClickListener(view -> activity.navigate(new WritingAwardsScreen(activity)));
        LinearLayout.LayoutParams openParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
        );
        openParams.leftMargin = Ui.dp(activity, 8);
        top.addView(open, openParams);
        panel.addView(top);

        JSONObject next = summary.optJSONObject("nextWordAward");
        int pct = next == null ? 100 : next.optInt("progressPct", 0);
        View bar = Ui.progressTrack(activity, pct, Ui.GOLD);
        LinearLayout.LayoutParams barParams = (LinearLayout.LayoutParams) bar.getLayoutParams();
        barParams.topMargin = Ui.dp(activity, 10);
        panel.addView(bar, barParams);

        String nextText = next == null
            ? "已达成最高字数荣誉「半百传世」"
            : "距离「" + next.optString("title") + "」(" + Ui.formatNumber(next.optInt("threshold")) +
                " 字) 还差 " + Ui.formatNumber(next.optInt("remaining")) + " 字";
        TextView nextLabel = Ui.text(activity, nextText, 12, Ui.MUTED);
        nextLabel.setPadding(0, Ui.dp(activity, 6), 0, 0);
        panel.addView(nextLabel);
        return panel;
    }

    public static void announceUnlocked(MainActivity activity, JSONObject response, String fallbackToast) {
        JSONArray unlocked = response == null ? null : response.optJSONArray("newlyUnlockedAwards");
        if (unlocked != null && unlocked.length() > 0) {
            StringBuilder names = new StringBuilder();
            for (int i = 0; i < unlocked.length(); i++) {
                JSONObject item = unlocked.optJSONObject(i);
                if (item == null) continue;
                String title = item.optString("title").trim();
                if (title.isEmpty()) continue;
                if (names.length() > 0) names.append("、");
                names.append("「").append(title).append("」");
            }
            if (names.length() > 0) {
                Ui.toast(activity, "恭喜解锁写作称号" + names + "！可在写作勋章中佩戴");
                return;
            }
        }
        if (fallbackToast != null && !fallbackToast.isEmpty()) {
            Ui.toast(activity, fallbackToast);
        }
    }
}
