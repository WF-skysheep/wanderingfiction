package xyz.wanderingfiction.app;

import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 写作勋章与称号的共用展示件：称号徽标、小说页顶部字数进度条、解锁提示。
 * 独立入口已收敛到「接力广场 -> 我的」标签的完整勋章墙。
 */
public final class WritingAwards {
    private WritingAwards() {
    }

    public static TextView awardBadge(MainActivity activity, JSONObject award) {
        if (award == null) return Ui.badge(activity, "", Ui.GOLD, Ui.SOFT_GOLD);
        String tier = award.optString("tier", "gold");
        int fg;
        int bg;
        if ("bronze".equals(tier)) {
            fg = Color.rgb(218, 160, 114);
            bg = Color.argb(42, 200, 128, 72);
        } else if ("silver".equals(tier)) {
            fg = Color.rgb(192, 206, 224);
            bg = Color.argb(38, 160, 180, 204);
        } else if ("vermilion".equals(tier)) {
            fg = Ui.PRIMARY_INK;
            bg = Ui.PRIMARY_SOFT;
        } else if ("obsidian".equals(tier)) {
            fg = Color.rgb(248, 218, 146);
            bg = Color.rgb(16, 14, 12);
        } else {
            fg = Ui.GOLD;
            bg = Ui.SOFT_GOLD;
        }
        return Ui.badge(activity, award.optString("title"), fg, bg);
    }

    /** 小说页顶部写作字数进度条：整条可点击，直达接力广场「我的」标签的写作勋章墙。 */
    public static View buildStrip(MainActivity activity, JSONObject summary) {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));

        LinearLayout top = Ui.row(activity);
        LinearLayout copy = Ui.column(activity);
        copy.addView(Ui.heading(
            activity,
            Ui.formatNumber(summary.optInt("totalWords")) + " 有效字 · 连更 " + summary.optInt("currentStreak") + " 天",
            15
        ));
        String meta = "今日 " + Ui.formatNumber(summary.optInt("todayWords")) + " 字 · 勋章 " +
            summary.optInt("unlockedCount") + "/" + summary.optInt("totalCount", 16) + " · 点此查看勋章墙";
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

        panel.setClickable(true);
        panel.setFocusable(true);
        panel.setOnClickListener(view -> activity.navigate(
            new CreatorCommunityScreen(activity, CreatorCommunityScreen.TAB_PROFILE, true)
        ));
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
                Ui.toast(activity, "恭喜解锁写作称号" + names + "！可在接力广场「我的」中佩戴");
                return;
            }
        }
        if (fallbackToast != null && !fallbackToast.isEmpty()) {
            Ui.toast(activity, fallbackToast);
        }
    }

    /** 供勋章墙复用的统计小卡。 */
    static View statTile(MainActivity activity, String label, String value) {
        LinearLayout panel = Ui.panel(activity);
        panel.addView(Ui.text(activity, label, 12, Ui.MUTED));
        TextView val = Ui.heading(activity, value, 17);
        val.setPadding(0, Ui.dp(activity, 5), 0, 0);
        panel.addView(val);
        return panel;
    }
}
