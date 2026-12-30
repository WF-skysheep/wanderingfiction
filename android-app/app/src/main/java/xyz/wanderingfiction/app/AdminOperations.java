package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.UUID;

final class AdminOperations extends AdminPage {
    private final int[] ranges = {7, 30};
    private final String[] series = {"joined", "active", "views"};
    private final String[] labels = {"新增账号", "活跃账号", "浏览量"};
    private int period;
    private int metric;
    private int selected;
    private JSONObject dashboard;
    private LinearLayout chart;
    private String announcementId;

    AdminOperations(NovelAdminScreen center, Route route, LinearLayout body) {
        super(center, route, body);
    }

    @Override void load() {
        switch (route.section) {
            case HOME -> fetch("/admin/dashboard", this::overview);
            case NOTICES -> fetch("/admin/broadcasts", this::notices);
            case AUDIT -> fetch("/admin/audit-logs", data -> new AdminAudit(this).draw(array(data, "logs")));
            default -> throw new IllegalStateException();
        }
    }

    private void overview(JSONObject data) {
        dashboard = data;
        JSONArray days = array(data, "days");
        selected = days.length() - 1;
        JSONObject today = days.optJSONObject(selected);
        JSONObject previous = days.optJSONObject(selected - 1);
        LinearLayout head = card();
        title(head, string(a.user(), "username") + "  ·  管理员");
        note(head, (center.canManageRoles ? "站点授权" : "站内任命") + "   /   " + num(data, "admins")
            + " 位管理员   ·   " + num(data, "projects") + " 部接力   ·   " + num(data, "lines") + " 段");
        int pending = data.optInt("pending");
        Button queue = primary("反馈与申诉    " + (pending > 0 ? pending + " 项待处理" : "暂无待处理"),
            () -> center.jump(Section.SUPPORT));
        actions(head, queue);

        LinearLayout menu = card();
        actions(menu, link(Section.USERS), link(Section.PROJECTS), link(Section.COMMENTS),
            link(Section.PICKS), link(Section.NOTICES), link(Section.AUDIT));
        note(menu, data.isNull("banner") ? "当前未发布全站公告" : "全站公告展示中");

        LinearLayout summary = card();
        title(summary, "今日概况");
        View[] counters = new View[4];
        counters[0] = counter("累计账号", num(data, "users"), "查看账号  ›", () -> center.jump(Section.USERS));
        String[] captions = {"今日新增", "今日活跃", "今日浏览"};
        for (int i = 0; i < series.length; i++) {
            int index = i;
            String key = series[i];
            counters[i + 1] = counter(captions[i], num(today, key), "昨日 " + num(previous, key), () -> {
                metric = index;
                drawChart();
                center.moveTo(chart);
            });
        }
        if (a.getResources().getConfiguration().screenWidthDp >= 620) split(summary, counters);
        else {
            split(summary, counters[0], counters[1]);
            split(summary, counters[2], counters[3]);
        }
        chart = card();
        drawChart();
    }

    private Button link(Section section) {
        return button(section.label, () -> center.jump(section));
    }

    private LinearLayout counter(String name, String value, String comparison, Runnable run) {
        LinearLayout tile = Ui.column(a);
        tile.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 6, a));
        tile.setPadding(dp(12), dp(6), dp(12), dp(10));
        note(tile, name);
        TextView count = Ui.heading(a, value, value.length() > 7 ? 18 : 24);
        count.setTextColor(Ui.PRIMARY_INK);
        tile.addView(count);
        note(tile, comparison);
        tile.setFocusable(true);
        tile.setOnClickListener(v -> run.run());
        tile.setContentDescription(name + " " + value + "，" + comparison);
        return tile;
    }

    private void drawChart() {
        chart.removeAllViews();
        title(chart, "访问与增长");
        JSONArray days = array(dashboard, "days");
        int n = days.length();
        if (n == 0) {
            note(chart, "暂无统计数据");
            return;
        }
        int start = Math.max(0, n - ranges[period]);
        String key = series[metric];
        Button[] periods = new Button[2];
        for (int i = 0; i < periods.length; i++) {
            int index = i;
            Runnable pick = () -> {
                period = index;
                selected = n - 1;
                drawChart();
            };
            String label = "近 " + ranges[i] + " 天";
            periods[i] = period == i ? primary(label, pick) : button(label, pick);
        }
        split(chart, periods);
        Button[] tabs = new Button[3];
        for (int i = 0; i < tabs.length; i++) {
            int index = i;
            Runnable pick = () -> { metric = index; drawChart(); };
            tabs[i] = metric == i ? primary(labels[i], pick) : button(labels[i], pick);
        }
        split(chart, tabs);
        LinearLayout bars = Ui.row(a);
        bars.setGravity(Gravity.BOTTOM);
        chart.addView(Ui.space(a, 16));
        chart.addView(bars, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(100)));
        double peak = 1;
        for (int i = start; i < n; i++) peak = Math.max(peak, days.optJSONObject(i).optDouble(key, 0));
        for (int i = start; i < n; i++) {
            JSONObject day = days.optJSONObject(i);
            int index = i;
            LinearLayout column = Ui.column(a);
            column.setGravity(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            View mark = new View(a);
            int color = day.isNull(key) ? Ui.BORDER_STRONG : i == selected ? Ui.PRIMARY_INK : Ui.GOLD;
            mark.setBackground(Ui.background(color, color, 2, a));
            double height = day.optDouble(key, 0) / peak;
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(height <= 0 ? 2 : 5 + (int) (90 * height)));
            int inset = dp(period == 0 ? 4 : 1);
            p.setMargins(inset, 0, inset, dp(3));
            column.addView(mark, p);
            column.setFocusable(true);
            column.setSelected(i == selected);
            if (i == selected) column.setBackgroundColor(Ui.PRIMARY_SOFT);
            column.setContentDescription(string(day, "day") + " " + labels[metric] + " " + num(day, key));
            column.setOnClickListener(v -> { selected = index; drawChart(); });
            bars.addView(column, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        }
        JSONObject entry = days.optJSONObject(selected);
        TextView readout = line(chart, string(entry, "day") + "    " + labels[metric] + "  " + num(entry, key), 15, Ui.TEXT);
        readout.setGravity(Gravity.CENTER);
        readout.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        Button prev = button("前一天", () -> { selected--; drawChart(); });
        Button next = button("后一天", () -> { selected++; drawChart(); });
        prev.setEnabled(selected > start);
        next.setEnabled(selected < n - 1);
        if (!prev.isEnabled()) prev.setAlpha(0.45f);
        if (!next.isEnabled()) next.setAlpha(0.45f);
        split(chart, prev, next);
        actions(chart, button("每日明细", () -> {
            LinearLayout list = form();
            dayRow(list, "日期", "新增", "活跃", "浏览");
            for (int i = n - 1; i >= start; i--) {
                JSONObject d = days.optJSONObject(i);
                String date = string(d, "day");
                dayRow(list, date.substring(Math.max(0, date.length() - 5)), num(d, "joined"), num(d, "active"), num(d, "views"));
            }
            modal("每日明细 · 北京时间", list, null, null);
        }), button("统计口径", () -> {
            LinearLayout box = form();
            line(box, "按北京时间统计。新增按现存账号注册日计算。活跃为当天载入网页的已登录账号数，浏览量含访客。自 "
                + string(dashboard, "start") + " 起记录，首日仅含上线后数据。“—”表示当日尚未开始统计。", 15, Ui.TEXT);
            modal("统计口径", box, null, null);
        }));
    }

    private void dayRow(LinearLayout list, String... values) {
        TextView[] cells = new TextView[values.length];
        for (int i = 0; i < values.length; i++) {
            cells[i] = Ui.text(a, values[i], 13, i == 0 ? Ui.MUTED : Ui.TEXT);
            cells[i].setGravity(Gravity.CENTER);
        }
        split(list, cells);
    }

    private CheckBox channel(LinearLayout box, String text, boolean checked) {
        CheckBox option = new CheckBox(a);
        option.setText(text);
        option.setTextColor(Ui.TEXT);
        option.setChecked(checked);
        option.setMinHeight(dp(44));
        box.addView(option);
        return option;
    }

    private void notices(JSONObject data) {
        JSONObject current = data.optJSONObject("banner");
        LinearLayout compose = card();
        title(compose, "发布通知");
        EditText title = field(compose, "标题", 60, false);
        EditText content = field(compose, "正文", 1200, true);
        TextView count = note(compose, "");
        CheckBox banner = channel(compose, "全站公告 · 访客可见", true);
        CheckBox inbox = channel(compose, "站内群发 · " + num(data, "users") + " 个账号", false);
        LinearLayout panel = card();
        note(panel, "内容预览 · 未发布");
        TextView heading = title(panel, "");
        TextView copy = line(panel, "", 15, Ui.TEXT);
        TextView scope = note(panel, "");
        Button publish = primary("预览并确认", () -> {
            if (!filled(title, content) || (!banner.isChecked() && !inbox.isChecked())) return;
            JSONObject payload = json("id", announcementId, "title", value(title), "body", value(content),
                "banner", banner.isChecked(), "inbox", inbox.isChecked(), "expectedUsers", data.optInt("users"),
                "expectedBanner", current == null ? JSONObject.NULL : string(current, "id"));
            post("发布", scope.getText() + "\n\n" + value(title) + "\n\n" + value(content), "/admin/broadcasts", payload);
        });
        actions(panel, publish);
        Runnable preview = () -> {
            announcementId = UUID.randomUUID().toString();
            count.setText(a.getString(R.string.admin_notice_count, title.length(), content.length()));
            heading.setText(value(title).isEmpty() ? "通知标题" : value(title));
            copy.setText(value(content).isEmpty() ? "输入正文后在这里预览。" : value(content));
            String announce = current == null ? "将在全站展示，访客可见。" : "将替换全站公告「" + string(current, "title") + "」。";
            String direct = "将发给 " + num(data, "users") + " 个账号，送达后无法撤回。";
            String message = (banner.isChecked() ? announce : "") + (inbox.isChecked() ? direct : "");
            scope.setText(message.isEmpty() ? "请至少选择一种发布范围。" : message);
            scope.setTextColor(inbox.isChecked() || message.isEmpty() ? Ui.RED : Ui.MUTED);
            publish.setEnabled(!message.isEmpty());
            publish.setAlpha(message.isEmpty() ? 0.5f : 1f);
        };
        watch(title, preview);
        watch(content, preview);
        banner.setOnCheckedChangeListener((v, check) -> preview.run());
        inbox.setOnCheckedChangeListener((v, check) -> preview.run());
        preview.run();
        if (current != null) {
            LinearLayout live = card();
            note(live, "当前公告 · 展示中");
            title(live, string(current, "title"));
            excerpt(live, string(current, "body"));
            actions(live, danger("撤下公告", () -> remove("撤下公告", "「" + string(current, "title")
                + "」将不再展示，已送达的站内消息会保留。", "/admin/broadcasts/" + encode(string(current, "id")), center::reload)));
        }
        body.addView(Ui.sectionTitle(a, "最近发布"));
        JSONArray items = array(data, "items");
        if (items.length() == 0) note(body, "还没有发布记录");
        for (int i = 0; i < items.length(); i++) {
            JSONObject row = items.optJSONObject(i);
            LinearLayout record = card();
            title(record, string(row, "title"));
            String state = row.optInt("banner") == 1 || row.optBoolean("banner")
                ? (row.isNull("removed_at") ? "展示中" : "已撤下") : "";
            if (row.optInt("sent") > 0) state += "  已送达 " + num(row, "sent") + " 个账号";
            String user = string(row, "username");
            note(record, date(row.opt("created_at")) + " · " + (user.isEmpty() ? "已删除账号" : user) + "  " + state);
            excerpt(record, string(row, "body"));
        }
    }
}
