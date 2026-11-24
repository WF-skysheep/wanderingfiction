package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public final class PacaScreen implements AppScreen {
    private final MainActivity activity;
    private final Handler timerHandler = new Handler(Looper.getMainLooper());
    private String date = ScreenTools.today();
    private int section;
    private FrameLayout host;
    private JSONObject day;

    public PacaScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "PACA";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_PACA;
    }

    @Override
    public String assistantPath() {
        return "/paca.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        load();
        return host;
    }

    private void load() {
        activity.api().get("/paca/days/" + date, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                day = data.optJSONObject("day");
                render();
            }

            @Override
            public void onError(String message, int status) {
                host.removeAllViews();
                host.addView(Ui.empty(activity, "PACA 档案读取失败", message));
            }
        });
    }

    private void render() {
        if (day == null || host == null) return;
        timerHandler.removeCallbacksAndMessages(null);
        host.removeAllViews();
        LinearLayout root = Ui.column(activity);
        root.addView(dateBar());
        root.addView(tabBar());

        LinearLayout page = Ui.page(activity, 14, 30);
        if (section == 0) renderPlan(page);
        else if (section == 1) renderAction(page);
        else if (section == 2) renderCheck(page);
        else renderAward(page);
        root.addView(Ui.scroll(activity, page), new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        host.addView(root);
    }

    private View dateBar() {
        boolean compact = Ui.isCompact(activity);
        LinearLayout bar = Ui.row(activity);
        bar.setPadding(
            Ui.dp(activity, compact ? 8 : 12),
            Ui.dp(activity, compact ? 6 : 8),
            Ui.dp(activity, compact ? 8 : 12),
            Ui.dp(activity, compact ? 6 : 8)
        );
        bar.setBackgroundColor(Ui.SURFACE);
        Button previous = Ui.button(activity, "‹", false);
        previous.setContentDescription("前一天");
        previous.setOnClickListener(view -> shiftDate(-1));
        int arrowWidth = Ui.dp(activity, compact ? 34 : 44);
        bar.addView(previous, new LinearLayout.LayoutParams(arrowWidth, Ui.dp(activity, 40)));
        Button current = Ui.button(activity, compact ? compactDate(date) : prettyDate(date), false);
        current.setOnClickListener(view -> chooseDate());
        LinearLayout.LayoutParams currentParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
        currentParams.leftMargin = Ui.dp(activity, 6);
        currentParams.rightMargin = Ui.dp(activity, 6);
        bar.addView(current, currentParams);
        Button next = Ui.button(activity, "›", false);
        next.setContentDescription("后一天");
        next.setOnClickListener(view -> shiftDate(1));
        bar.addView(next, new LinearLayout.LayoutParams(arrowWidth, Ui.dp(activity, 40)));
        Button archive = Ui.button(activity, "档案", false);
        LinearLayout.LayoutParams archiveParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
        );
        archiveParams.leftMargin = Ui.dp(activity, compact ? 4 : 6);
        bar.addView(archive, archiveParams);
        archive.setOnClickListener(view -> showArchive());
        return bar;
    }

    private View tabBar() {
        LinearLayout tabs = Ui.row(activity);
        tabs.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 7), Ui.dp(activity, 10), Ui.dp(activity, 7));
        tabs.setBackgroundColor(Ui.SURFACE);
        String[] labels = Ui.isCompact(activity)
            ? new String[] {"计划", "行动", "复盘", "奖励"}
            : new String[] {"Plan", "Action", "Check", "Award"};
        for (int i = 0; i < labels.length; i++) {
            Button tab = Ui.button(activity, labels[i], i == section);
            int value = i;
            tab.setOnClickListener(view -> {
                section = value;
                render();
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 5);
            tabs.addView(tab, params);
        }
        return tabs;
    }

    private void renderPlan(LinearLayout page) {
        JSONObject totals = day.optJSONObject("totals");
        JSONArray tasks = ScreenTools.array(day, "tasks");
        int planned = totals == null ? 0 : totals.optInt("plannedScore");

        LinearLayout summary = Ui.panel(activity);
        LinearLayout scoreRow = Ui.row(activity);
        TextView score = Ui.heading(activity, planned + " / 100", 28);
        score.setTextColor(planned == 100 ? Ui.PRIMARY : Ui.TEXT);
        scoreRow.addView(score, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        scoreRow.addView(Ui.badge(
            activity,
            planned == 100 ? "计划完成" : "还差 " + (100 - planned) + " 分",
            planned == 100 ? Ui.PRIMARY_DARK : Ui.GOLD,
            planned == 100 ? Ui.SOFT_GREEN : Ui.SOFT_GOLD
        ));
        summary.addView(scoreRow);
        TextView hint = Ui.text(
            activity,
            "每项任务分配计划分值，当天总分必须正好为 100。",
            13,
            Ui.MUTED
        );
        hint.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 13));
        summary.addView(hint);
        Button add = Ui.button(activity, "添加任务", true);
        add.setEnabled(planned < 100);
        add.setAlpha(planned < 100 ? 1f : 0.5f);
        add.setOnClickListener(view -> showTaskForm(null));
        summary.addView(add, fullButton());
        page.addView(summary);

        page.addView(Ui.sectionTitle(activity, tasks.length() + " 项任务"));
        if (tasks.length() == 0) {
            page.addView(Ui.empty(activity, "今天还没有任务", "从最重要的一件事开始分配分数"));
            return;
        }
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            LinearLayout panel = Ui.panel(activity);
            LinearLayout top = Ui.row(activity);
            TextView name = Ui.heading(activity, task.optString("title"), 16);
            top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            top.addView(Ui.badge(
                activity,
                task.optInt("plannedScore") + " 分",
                Ui.PRIMARY_DARK,
                Ui.SOFT_GREEN
            ));
            panel.addView(top);
            addProjectTaskSource(panel, task);
            String description = task.optString("description");
            if (!description.isEmpty()) {
                TextView desc = Ui.text(activity, description, 13, Ui.MUTED);
                desc.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(desc);
            }
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 10), 0, 0);
            Button edit = Ui.button(activity, "编辑", false);
            edit.setOnClickListener(view -> showTaskForm(task));
            actions.addView(edit);
            Button delete = Ui.dangerButton(activity, "删除");
            LinearLayout.LayoutParams deleteParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            deleteParams.leftMargin = Ui.dp(activity, 7);
            actions.addView(delete, deleteParams);
            delete.setOnClickListener(view -> Ui.confirm(
                activity,
                "删除任务",
                "任务的计时、评分和复盘也会一并删除。",
                "删除",
                () -> request(
                    "DELETE",
                    "/paca/days/" + date + "/tasks/" + task.optString("id"),
                    null,
                    "任务已删除"
                )
            ));
            panel.addView(actions);
            page.addView(panel);
            page.addView(Ui.space(activity, 9));
        }
    }

    private void renderAction(LinearLayout page) {
        JSONObject totals = day.optJSONObject("totals");
        JSONArray tasks = ScreenTools.array(day, "tasks");
        int actual = totals == null ? 0 : totals.optInt("actualScore");
        long elapsed = totals == null ? 0 : totals.optLong("elapsedSeconds");

        LinearLayout summary = Ui.panel(activity);
        summary.addView(Ui.heading(activity, actual + " 分 · " + formatDuration(elapsed), 24));
        TextView detail = Ui.text(
            activity,
            day.optBoolean("isFuture")
                ? "未来日期只能进行计划和奖励设置。"
                : "选定任务开始计时，结束后根据实际完成情况评分。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 8), 0, 0);
        summary.addView(detail);
        page.addView(summary);

        page.addView(Ui.sectionTitle(activity, "执行任务"));
        if (tasks.length() == 0) {
            page.addView(Ui.empty(activity, "还没有可执行任务", "先在 Plan 中建立当天计划"));
            return;
        }
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            page.addView(actionCard(task));
            page.addView(Ui.space(activity, 9));
        }
    }

    private View actionCard(JSONObject task) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        top.addView(Ui.heading(activity, task.optString("title"), 16), new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        String scoreLabel = task.isNull("actualScore")
            ? "未评分"
            : task.optInt("actualScore") + " / " + task.optInt("plannedScore");
        top.addView(Ui.badge(
            activity,
            scoreLabel,
            task.isNull("actualScore") ? Ui.MUTED : Ui.PRIMARY_DARK,
            task.isNull("actualScore") ? Color.rgb(239, 241, 240) : Ui.SOFT_GREEN
        ));
        panel.addView(top);
        addProjectTaskSource(panel, task);

        boolean active = !task.optString("activeSessionId").isEmpty();
        TextView timer = Ui.heading(activity, formatDuration(currentElapsed(task)), 26);
        timer.setTextColor(active ? Ui.RED : Ui.TEXT);
        timer.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 10));
        panel.addView(timer);
        if (active) scheduleTimer(task, timer);

        LinearLayout actions = Ui.row(activity);
        Button timerButton = Ui.button(activity, active ? "结束计时" : "开始计时", !active);
        timerButton.setEnabled(!day.optBoolean("isFuture") && (date.equals(ScreenTools.today()) || active));
        timerButton.setAlpha(timerButton.isEnabled() ? 1f : 0.5f);
        timerButton.setOnClickListener(view -> request(
            "POST",
            "/paca/days/" + date + "/tasks/" + task.optString("id") + "/timer/" + (active ? "stop" : "start"),
            new JSONObject(),
            active ? "计时已结束" : "已开始计时"
        ));
        actions.addView(timerButton);
        Button scoreButton = Ui.button(activity, "评分", false);
        scoreButton.setEnabled(!active && !day.optBoolean("isFuture"));
        scoreButton.setAlpha(scoreButton.isEnabled() ? 1f : 0.5f);
        LinearLayout.LayoutParams scoreParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 44)
        );
        scoreParams.leftMargin = Ui.dp(activity, 8);
        actions.addView(scoreButton, scoreParams);
        scoreButton.setOnClickListener(view -> showScoreDialog(task));
        panel.addView(actions);
        return panel;
    }

    private void renderCheck(LinearLayout page) {
        JSONArray tasks = ScreenTools.array(day, "tasks");
        JSONObject totals = day.optJSONObject("totals");
        int checked = totals == null ? 0 : totals.optInt("checkedTaskCount");
        LinearLayout summary = Ui.panel(activity);
        summary.addView(Ui.heading(activity, checked + " / " + tasks.length() + " 已完成复盘", 21));
        TextView detail = Ui.text(
            activity,
            "分别记录完成评估、出现的问题和下一次的改进方式。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 7), 0, 0);
        summary.addView(detail);
        page.addView(summary);
        if (tasks.length() == 0) {
            page.addView(Ui.empty(activity, "暂无任务", "先在 Plan 中建立当天计划"));
            return;
        }
        page.addView(Ui.sectionTitle(activity, "逐项复盘"));
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task == null) continue;
            LinearLayout panel = Ui.panel(activity);
            LinearLayout header = Ui.row(activity);
            header.addView(Ui.heading(activity, task.optString("title"), 16), new LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
            ));
            boolean complete = !task.optString("evaluation").isEmpty()
                && !task.optString("reflection").isEmpty()
                && !task.optString("improvement").isEmpty();
            header.addView(Ui.badge(
                activity,
                complete ? "已复盘" : "待复盘",
                complete ? Ui.PRIMARY_DARK : Ui.GOLD,
                complete ? Ui.SOFT_GREEN : Ui.SOFT_GOLD
            ));
            panel.addView(header);
            addProjectTaskSource(panel, task);
            if (complete) {
                addCheckText(panel, "完成评估", task.optString("evaluation"));
                addCheckText(panel, "问题反思", task.optString("reflection"));
                addCheckText(panel, "改进计划", task.optString("improvement"));
            }
            Button edit = Ui.button(activity, complete ? "修改复盘" : "填写复盘", false);
            LinearLayout.LayoutParams editParams = fullButton();
            editParams.topMargin = Ui.dp(activity, 11);
            panel.addView(edit, editParams);
            edit.setEnabled(!day.optBoolean("isFuture"));
            edit.setAlpha(edit.isEnabled() ? 1f : 0.5f);
            edit.setOnClickListener(view -> showCheckDialog(task));
            page.addView(panel);
            page.addView(Ui.space(activity, 9));
        }
    }

    private void addProjectTaskSource(LinearLayout panel, JSONObject task) {
        JSONObject source = task.optJSONObject("sourceProjectTask");
        if (source == null) return;
        Button open = Ui.button(
            activity,
            "来自《" + source.optString("projectName") + "》 · " +
                source.optString("statusLabel"),
            false
        );
        open.setOnClickListener(view -> activity.navigate(
            new NovelScreen.CollaborationScreen(
                activity,
                source.optString("projectId"),
                source.optString("projectName"),
                NovelScreen.CollaborationScreen.TAB_TASKS
            )
        ));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Ui.dp(activity, 42)
        );
        params.topMargin = Ui.dp(activity, 8);
        panel.addView(open, params);
    }

    private void addCheckText(LinearLayout panel, String label, String value) {
        TextView heading = Ui.heading(activity, label, 12);
        heading.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 3));
        panel.addView(heading);
        panel.addView(Ui.text(activity, value, 13, Ui.MUTED));
    }

    private void renderAward(LinearLayout page) {
        JSONObject totals = day.optJSONObject("totals");
        int actual = totals == null ? 0 : totals.optInt("actualScore");
        JSONArray awards = ScreenTools.array(day, "awards");

        LinearLayout summary = Ui.panel(activity);
        summary.addView(Ui.heading(activity, "当日得分 " + actual, 25));
        TextView detail = Ui.text(activity, "提前写好 60、80、100 分三个档位的奖励。", 13, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 7), 0, 0);
        summary.addView(detail);
        page.addView(summary);

        EditText reward60 = Ui.input(activity, "达到 60 分的奖励", false);
        EditText reward80 = Ui.input(activity, "达到 80 分的奖励", false);
        EditText reward100 = Ui.input(activity, "达到 100 分的奖励", false);
        for (int i = 0; i < awards.length(); i++) {
            JSONObject award = awards.optJSONObject(i);
            if (award == null) continue;
            if (award.optInt("threshold") == 60) reward60.setText(award.optString("description"));
            else if (award.optInt("threshold") == 80) reward80.setText(award.optString("description"));
            else if (award.optInt("threshold") == 100) reward100.setText(award.optString("description"));
        }
        page.addView(Ui.sectionTitle(activity, "奖励设置"));
        LinearLayout form = Ui.panel(activity);
        form.addView(Ui.label(activity, "60 分"));
        form.addView(reward60);
        form.addView(Ui.label(activity, "80 分"));
        form.addView(reward80);
        form.addView(Ui.label(activity, "100 分"));
        form.addView(reward100);
        Button save = Ui.button(activity, "保存奖励", true);
        LinearLayout.LayoutParams saveParams = fullButton();
        saveParams.topMargin = Ui.dp(activity, 12);
        form.addView(save, saveParams);
        save.setOnClickListener(view -> {
            Ui.setBusy(save, true, "保存奖励");
            activity.api().post(
                "/paca/days/" + date + "/awards",
                ScreenTools.json(
                    "reward60", reward60.getText().toString().trim(),
                    "reward80", reward80.getText().toString().trim(),
                    "reward100", reward100.getText().toString().trim()
                ),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.setBusy(save, false, "保存奖励");
                        day = data.optJSONObject("day");
                        Ui.toast(activity, "奖励已保存");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存奖励");
                        Ui.toast(activity, message);
                    }
                }
            );
        });
        page.addView(form);

        page.addView(Ui.sectionTitle(activity, "奖励解锁"));
        for (int i = 0; i < awards.length(); i++) {
            JSONObject award = awards.optJSONObject(i);
            if (award == null) continue;
            LinearLayout panel = Ui.panel(activity);
            LinearLayout row = Ui.row(activity);
            int threshold = award.optInt("threshold");
            String description = award.optString("description");
            LinearLayout text = Ui.column(activity);
            text.addView(Ui.heading(activity, threshold + " 分档", 16));
            TextView desc = Ui.text(
                activity,
                description.isEmpty() ? "尚未设置奖励" : description,
                13,
                description.isEmpty() ? Ui.MUTED : Ui.TEXT
            );
            desc.setPadding(0, Ui.dp(activity, 5), 0, 0);
            text.addView(desc);
            row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            boolean claimed = !award.optString("claimedAt").isEmpty();
            Button claim = Ui.button(
                activity,
                claimed ? "已领取" : (award.optBoolean("unlocked") ? "领取" : "未解锁"),
                award.optBoolean("unlocked") && !claimed
            );
            claim.setEnabled(award.optBoolean("unlocked") && !claimed && !description.isEmpty());
            claim.setAlpha(claim.isEnabled() ? 1f : 0.55f);
            claim.setOnClickListener(view -> request(
                "POST",
                "/paca/days/" + date + "/awards/" + threshold + "/claim",
                new JSONObject(),
                "奖励已领取"
            ));
            row.addView(claim);
            panel.addView(row);
            page.addView(panel);
            page.addView(Ui.space(activity, 9));
        }

        page.addView(Ui.sectionTitle(activity, "每日报告"));
        LinearLayout reportPanel = Ui.panel(activity);
        String report = day.optString("report");
        if (!report.isEmpty()) {
            TextView reportText = Ui.text(activity, report, 14, Ui.TEXT);
            reportText.setLineSpacing(Ui.dp(activity, 5), 1f);
            reportPanel.addView(reportText);
            TextView generated = Ui.text(
                activity,
                "生成于 " + ScreenTools.shortDate(day.optString("reportGeneratedAt")),
                11,
                Ui.MUTED
            );
            generated.setPadding(0, Ui.dp(activity, 10), 0, 0);
            reportPanel.addView(generated);
        } else {
            reportPanel.addView(Ui.text(
                activity,
                "完成 Plan、Action、Check 和 Award 后，可以由 DeepSeek 生成当日总结。",
                13,
                Ui.MUTED
            ));
        }
        Button generate = Ui.button(activity, report.isEmpty() ? "生成报告" : "重新生成", true);
        generate.setEnabled(day.optBoolean("canGenerateReport"));
        generate.setAlpha(generate.isEnabled() ? 1f : 0.5f);
        LinearLayout.LayoutParams generateParams = fullButton();
        generateParams.topMargin = Ui.dp(activity, 12);
        reportPanel.addView(generate, generateParams);
        generate.setOnClickListener(view -> {
            String normal = report.isEmpty() ? "生成报告" : "重新生成";
            Ui.setBusy(generate, true, normal);
            activity.api().post("/paca/days/" + date + "/report", new JSONObject(), new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.setBusy(generate, false, normal);
                    Ui.toast(activity, "每日报告已生成");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(generate, false, normal);
                    Ui.toast(activity, message);
                }
            });
        });
        page.addView(reportPanel);
    }

    private void showTaskForm(JSONObject task) {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText title = WorldbookScreen.addInput(form, "任务名称", "明确、可执行的任务", false);
        EditText description = WorldbookScreen.addInput(form, "任务说明", "完成标准或补充信息", true);
        if (Ui.isCompact(activity)) {
            description.setMinLines(1);
            description.setMaxLines(2);
        }
        EditText score = Ui.numberInput(activity, "1 到 100");
        form.addView(Ui.label(activity, "计划分值"));
        form.addView(score);
        if (task != null) {
            title.setText(task.optString("title"));
            description.setText(task.optString("description"));
            score.setText(String.valueOf(task.optInt("plannedScore")));
        }
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(task == null ? "添加任务" : "编辑任务")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String name = title.getText().toString().trim();
            int points;
            try {
                points = Integer.parseInt(score.getText().toString());
            } catch (Exception error) {
                points = 0;
            }
            if (name.isEmpty() || points < 1 || points > 100) {
                Ui.toast(activity, "请填写任务名称和 1 到 100 的分值");
                return;
            }
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(save, true, "保存");
            JSONObject body = ScreenTools.json(
                "title", name,
                "description", description.getText().toString().trim(),
                "plannedScore", points
            );
            if (task != null) {
                try {
                    body.put("sortOrder", task.optInt("sortOrder"));
                } catch (Exception ignoredPut) {
                }
            }
            String path = "/paca/days/" + date + "/tasks" + (
                task == null ? "" : "/" + task.optString("id")
            );
            activity.api().post(path, body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    dialog.dismiss();
                    day = data.optJSONObject("day");
                    Ui.toast(activity, "任务已保存");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(save, false, "保存");
                    Ui.toast(activity, message);
                }
            });
        }));
        dialog.show();
    }


    private void showScoreDialog(JSONObject task) {
        EditText score = Ui.numberInput(activity, "0 到 " + task.optInt("plannedScore"));
        if (!task.isNull("actualScore")) score.setText(String.valueOf(task.optInt("actualScore")));
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        form.addView(Ui.text(
            activity,
            "计划分值 " + task.optInt("plannedScore") + "，请根据实际完成情况自主评分。",
            13,
            Ui.MUTED
        ));
        form.addView(Ui.space(activity, 10));
        form.addView(score);
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("为“" + task.optString("title") + "”评分")
            .setView(form)
            .setNegativeButton("取消", null)
            .setNeutralButton("清除评分", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                int value;
                try {
                    value = Integer.parseInt(score.getText().toString());
                } catch (Exception error) {
                    value = -1;
                }
                if (value < 0 || value > task.optInt("plannedScore")) {
                    Ui.toast(activity, "得分应在 0 到计划分值之间");
                    return;
                }
                saveScore(dialog, task, value);
            });
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> saveScore(dialog, task, null));
        });
        dialog.show();
    }

    private void saveScore(AlertDialog dialog, JSONObject task, Integer score) {
        JSONObject body = new JSONObject();
        try {
            body.put("actualScore", score == null ? JSONObject.NULL : score);
        } catch (Exception ignored) {
        }
        activity.api().post(
            "/paca/days/" + date + "/tasks/" + task.optString("id") + "/score",
            body,
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    dialog.dismiss();
                    day = data.optJSONObject("day");
                    Ui.toast(activity, score == null ? "评分已清除" : "评分已保存");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            }
        );
    }

    private void showCheckDialog(JSONObject task) {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText evaluation = WorldbookScreen.addInput(form, "完成评估", "完成了什么，效果如何", true);
        EditText reflection = WorldbookScreen.addInput(form, "问题反思", "哪里偏离了计划，原因是什么", true);
        EditText improvement = WorldbookScreen.addInput(form, "改进计划", "下一次准备如何调整", true);
        evaluation.setText(task.optString("evaluation"));
        reflection.setText(task.optString("reflection"));
        improvement.setText(task.optString("improvement"));
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("复盘“" + task.optString("title") + "”")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("保存", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            if (evaluation.getText().toString().trim().isEmpty()
                || reflection.getText().toString().trim().isEmpty()
                || improvement.getText().toString().trim().isEmpty()) {
                Ui.toast(activity, "请完整填写三个复盘部分");
                return;
            }
            Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(save, true, "保存");
            activity.api().post(
                "/paca/days/" + date + "/tasks/" + task.optString("id") + "/check",
                ScreenTools.json(
                    "evaluation", evaluation.getText().toString().trim(),
                    "reflection", reflection.getText().toString().trim(),
                    "improvement", improvement.getText().toString().trim()
                ),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        day = data.optJSONObject("day");
                        Ui.toast(activity, "复盘已保存");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(save, false, "保存");
                        Ui.toast(activity, message);
                    }
                }
            );
        }));
        dialog.show();
    }

    private void request(String method, String path, JSONObject body, String success) {
        ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject updated = data.optJSONObject("day");
                if (updated != null) day = updated;
                Ui.toast(activity, success);
                if (updated == null) load();
                else render();
            }

            @Override
            public void onError(String message, int status) {
                Ui.toast(activity, message);
            }
        };
        if ("DELETE".equals(method)) activity.api().delete(path, callback);
        else activity.api().post(path, body == null ? new JSONObject() : body, callback);
    }

    private void showArchive() {
        final String[] month = {date.substring(0, 7)};
        LinearLayout content = Ui.column(activity);
        content.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        TextView status = Ui.text(activity, "正在读取 " + month[0] + " 档案...", 14, Ui.MUTED);
        content.addView(status);
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("PACA 日期档案")
            .setView(content)
            .setNegativeButton("关闭", null)
            .create();
        dialog.show();
        activity.api().get("/paca/archive?month=" + month[0], new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                content.removeAllViews();
                JSONArray days = ScreenTools.array(data, "days");
                if (days.length() == 0) {
                    content.addView(Ui.empty(activity, month[0] + " 暂无档案", "可通过日期选择器提前规划或回顾"));
                    return;
                }
                for (int i = 0; i < days.length(); i++) {
                    JSONObject item = days.optJSONObject(i);
                    if (item == null) continue;
                    JSONObject totals = item.optJSONObject("totals");
                    Button dayButton = Ui.button(
                        activity,
                        item.optString("date") + "   "
                            + (totals == null ? 0 : totals.optInt("actualScore")) + " 分",
                        false
                    );
                    String selectedDate = item.optString("date");
                    dayButton.setOnClickListener(view -> {
                        dialog.dismiss();
                        date = selectedDate;
                        showLoadingAndLoad();
                    });
                    content.addView(dayButton, fullButton());
                    content.addView(Ui.space(activity, 7));
                }
            }

            @Override
            public void onError(String message, int statusCode) {
                status.setText(message);
            }
        });
    }

    private void chooseDate() {
        Calendar calendar = parseDate(date);
        DatePickerDialog dialog = new DatePickerDialog(
            activity,
            (view, year, month, dayOfMonth) -> {
                Calendar selected = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));
                selected.set(year, month, dayOfMonth);
                date = formatDate(selected);
                showLoadingAndLoad();
            },
            calendar.get(Calendar.YEAR),
            calendar.get(Calendar.MONTH),
            calendar.get(Calendar.DAY_OF_MONTH)
        );
        dialog.show();
    }

    private void shiftDate(int amount) {
        Calendar calendar = parseDate(date);
        calendar.add(Calendar.DAY_OF_MONTH, amount);
        date = formatDate(calendar);
        showLoadingAndLoad();
    }

    private void showLoadingAndLoad() {
        timerHandler.removeCallbacksAndMessages(null);
        host.removeAllViews();
        host.addView(Ui.loading(activity));
        load();
    }

    private Calendar parseDate(String value) {
        Calendar calendar = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));
        try {
            SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA);
            format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
            Date parsed = format.parse(value);
            if (parsed != null) calendar.setTime(parsed);
        } catch (Exception ignored) {
        }
        return calendar;
    }

    private String formatDate(Calendar calendar) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return format.format(calendar.getTime());
    }

    private String prettyDate(String value) {
        return value + (value.equals(ScreenTools.today()) ? " · 今天" : "");
    }

    private String compactDate(String value) {
        if (value.equals(ScreenTools.today())) return "今天";
        Calendar calendar = parseDate(value);
        return (calendar.get(Calendar.MONTH) + 1) + "月" +
            calendar.get(Calendar.DAY_OF_MONTH) + "日";
    }

    private LinearLayout.LayoutParams fullButton() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44));
    }

    private long currentElapsed(JSONObject task) {
        long elapsed = task.optLong("elapsedSeconds");
        String started = task.optString("activeStartedAt");
        if (!started.isEmpty()) {
            long startedAt = parseIso(started);
            if (startedAt > 0) elapsed += Math.max(0, (System.currentTimeMillis() - startedAt) / 1000);
        }
        return elapsed;
    }

    private void scheduleTimer(JSONObject task, TextView text) {
        Runnable ticker = new Runnable() {
            @Override
            public void run() {
                if (host == null || !host.isAttachedToWindow() || text.getParent() == null) return;
                text.setText(formatDuration(currentElapsed(task)));
                timerHandler.postDelayed(this, 1000);
            }
        };
        timerHandler.postDelayed(ticker, 1000);
    }

    private long parseIso(String value) {
        String[] patterns = {
            "yyyy-MM-dd'T'HH:mm:ss.SSSX",
            "yyyy-MM-dd'T'HH:mm:ssX",
            "yyyy-MM-dd HH:mm:ss"
        };
        for (String pattern : patterns) {
            try {
                SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.US);
                format.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date parsed = format.parse(value);
                if (parsed != null) return parsed.getTime();
            } catch (Exception ignored) {
            }
        }
        return 0;
    }

    private String formatDuration(long seconds) {
        long hours = seconds / 3600;
        long minutes = (seconds % 3600) / 60;
        long remainder = seconds % 60;
        return hours > 0
            ? String.format(Locale.CHINA, "%02d:%02d:%02d", hours, minutes, remainder)
            : String.format(Locale.CHINA, "%02d:%02d", minutes, remainder);
    }
}
