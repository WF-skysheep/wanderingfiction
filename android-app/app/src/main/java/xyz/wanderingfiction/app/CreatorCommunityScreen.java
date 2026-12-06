package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.Color;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public final class CreatorCommunityScreen implements AppScreen {
    static final int TAB_DISCOVER = 0;
    static final int TAB_ACTIVITY = 1;
    static final int TAB_PROFILE = 2;
    static final int TAB_RECRUITMENTS = TAB_DISCOVER;
    static final int TAB_FEED = TAB_ACTIVITY;
    static final int TAB_SUBSCRIPTIONS = TAB_ACTIVITY;
    static final int TAB_COLLABORATION = TAB_ACTIVITY;

    private static final String[] STATUS_VALUES = {"open", "selective", "unavailable"};
    private static final String[] STATUS_LABELS = {"欢迎合作", "看项目而定", "暂不合作"};

    private final MainActivity activity;
    private FrameLayout host;
    private int activeTab;
    private String query = "";
    private String recruitmentQuery = "";
    private JSONArray creators = new JSONArray();
    private JSONArray recruitments = new JSONArray();
    private JSONArray activities = new JSONArray();
    private JSONArray subscriptions = new JSONArray();
    private JSONObject profile;
    private JSONObject collaborationCenter;

    public CreatorCommunityScreen(MainActivity activity) {
        this(activity, 0);
    }

    CreatorCommunityScreen(MainActivity activity, int activeTab) {
        this.activity = activity;
        this.activeTab = Math.max(TAB_DISCOVER, Math.min(TAB_PROFILE, activeTab));
    }

    @Override
    public String title() {
        return "创作者社区";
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
        loadActiveTab();
        return host;
    }

    private void loadActiveTab() {
        showLoading();
        if (activeTab == TAB_ACTIVITY) {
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
            return;
        }
        if (activeTab == TAB_PROFILE) {
            activity.api().get("/community/profile", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    profile = data.optJSONObject("profile");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    showFailure(message);
                }
            });
            return;
        }
        activity.api().get(
            "/community/creators?query=" + ScreenTools.encode(query),
            new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    creators = ScreenTools.array(data, "creators");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    showFailure(message);
                }
            }
        );
    }

    private void showLoading() {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.loading(activity));
    }

    private void showFailure(String message) {
        if (host == null) return;
        host.removeAllViews();
        host.addView(Ui.empty(activity, "创作者社区读取失败", message));
    }

    private void selectTab(int tab) {
        if (activeTab == tab) return;
        activeTab = tab;
        loadActiveTab();
    }

    private void render() {
        if (host == null) return;
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 16, 30);

        page.addView(Ui.heading(activity, "一起写出更好的故事", 23));
        TextView detail = Ui.text(
            activity,
            activeTab == TAB_DISCOVER
                ? "寻找志同道合的创作者与作品。"
                : activeTab == TAB_ACTIVITY
                    ? "集中查看追更作品及已关注创作者的近期动态。"
                    : "编辑你在流浪地的公开创作者名片。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
        page.addView(detail);
        page.addView(buildTabs());
        page.addView(Ui.space(activity, 14));

        if (activeTab == TAB_DISCOVER) renderDiscover(page);
        else if (activeTab == TAB_ACTIVITY) renderActivity(page);
        else renderProfile(page);
        host.addView(Ui.scroll(activity, page));
    }

    private void renderActivity(LinearLayout page) {
        page.addView(Ui.sectionTitle(activity, "正在追更"));
        renderSubscriptions(page);
        page.addView(Ui.space(activity, 16));
        page.addView(Ui.sectionTitle(activity, "关注动态"));
        renderFeed(page);
    }

    private View buildTabs() {
        LinearLayout tabs = Ui.row(activity);
        String[] labels = {"发现创作者", "追更与动态", "我的主页"};
        for (int i = 0; i < labels.length; i++) {
            int tab = i;
            Button button = Ui.button(activity, labels[i], activeTab == i);
            button.setOnClickListener(view -> selectTab(tab));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 44), 1
            );
            if (i > 0) params.leftMargin = Ui.dp(activity, 7);
            tabs.addView(button, params);
        }
        return tabs;
    }

    private void renderDiscover(LinearLayout page) {
        LinearLayout searchRow = Ui.row(activity);
        EditText search = Ui.input(activity, "搜索创作者、简介或擅长方向", false);
        search.setText(query);
        searchRow.addView(search, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 48), 1
        ));
        Button submit = Ui.button(activity, "搜索", true);
        LinearLayout.LayoutParams submitParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        submitParams.leftMargin = Ui.dp(activity, 8);
        searchRow.addView(submit, submitParams);
        page.addView(searchRow);
        Runnable runSearch = () -> {
            query = search.getText().toString().trim();
            loadActiveTab();
        };
        submit.setOnClickListener(view -> runSearch.run());
        search.setOnEditorActionListener((view, actionId, event) -> {
            runSearch.run();
            return true;
        });

        if (creators.length() == 0) {
            page.addView(Ui.empty(activity, "没有找到创作者", "换个关键词再试"));
            return;
        }
        for (int i = 0; i < creators.length(); i++) {
            JSONObject creator = creators.optJSONObject(i);
            if (creator == null) continue;
            page.addView(Ui.space(activity, 10));
            page.addView(creatorCard(creator));
        }
    }

    private void renderRecruitments(LinearLayout page) {
        LinearLayout searchRow = Ui.row(activity);
        EditText search = Ui.input(activity, "搜索小说、创作者、招募说明或角色", false);
        search.setText(recruitmentQuery);
        searchRow.addView(search, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 48), 1
        ));
        Button submit = Ui.button(activity, "搜索", true);
        LinearLayout.LayoutParams submitParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        submitParams.leftMargin = Ui.dp(activity, 8);
        searchRow.addView(submit, submitParams);
        page.addView(searchRow);
        Runnable runSearch = () -> {
            recruitmentQuery = search.getText().toString().trim();
            loadActiveTab();
        };
        submit.setOnClickListener(view -> runSearch.run());
        search.setOnEditorActionListener((view, actionId, event) -> {
            runSearch.run();
            return true;
        });

        if (recruitments.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "当前没有匹配的共创招募",
                "项目发起人开放招募后会显示在这里"
            ));
            return;
        }
        for (int i = 0; i < recruitments.length(); i++) {
            JSONObject recruitment = recruitments.optJSONObject(i);
            if (recruitment == null) continue;
            page.addView(Ui.space(activity, 10));
            page.addView(recruitmentCard(recruitment));
        }
    }

    private View recruitmentCard(JSONObject recruitment) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        TextView title = Ui.heading(
            activity,
            "《" + recruitment.optString("projectName") + "》",
            17
        );
        title.setMaxLines(2);
        top.addView(title, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        ));
        top.addView(Ui.badge(activity, "招募中", Ui.PRIMARY_DARK, Ui.SOFT_GREEN));
        panel.addView(top);

        TextView creator = Ui.text(
            activity,
            "发起人：" + recruitment.optString("creatorName") +
                " · " + ScreenTools.shortDate(recruitment.optString("updatedAt")),
            12,
            Ui.PRIMARY
        );
        creator.setPadding(0, Ui.dp(activity, 6), 0, 0);
        creator.setClickable(true);
        creator.setFocusable(true);
        creator.setOnClickListener(view -> activity.navigate(
            new CreatorDetailScreen(activity, recruitment.optString("creatorId"))
        ));
        panel.addView(creator);

        String pitch = recruitment.optString("pitch").trim();
        TextView pitchText = Ui.text(
            activity,
            pitch.isEmpty() ? "项目正在寻找新的共创伙伴。" : pitch,
            14,
            pitch.isEmpty() ? Ui.MUTED : Ui.TEXT
        );
        pitchText.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 8));
        panel.addView(pitchText);

        JSONArray roleItems = ScreenTools.array(recruitment, "roles");
        String roles = joinJson(roleItems, " · ");
        panel.addView(Ui.text(
            activity,
            roles.isEmpty() ? "需要：协作者" : "需要：" + roles,
            12,
            Ui.PRIMARY_DARK
        ));
        String state = "";
        if (recruitment.optBoolean("canManage")) {
            state = recruitment.optBoolean("isOwner")
                ? " · 我发起的招募"
                : " · 可管理招募";
        }
        else if (recruitment.optBoolean("isTeamMember")) state = " · 你已在团队";
        else if (recruitment.optBoolean("hasPendingApplication")) state = " · 申请待处理";
        TextView stats = Ui.text(
            activity,
            recruitment.optInt("teamCount") + " / " +
                recruitment.optInt("teamCapacity", 20) + " 位团队成员 · " +
                recruitment.optInt("continuationCount") + " 段正文" + state,
            12,
            Ui.MUTED
        );
        stats.setPadding(0, Ui.dp(activity, 9), 0, Ui.dp(activity, 12));
        panel.addView(stats);

        LinearLayout actions = Ui.row(activity);
        Button project = Ui.button(activity, "查看小说", false);
        project.setOnClickListener(view -> activity.navigate(
            new NovelScreen.NovelDetailScreen(activity, recruitment.optString("projectId"))
        ));
        actions.addView(project, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        ));

        Button action;
        if (recruitment.optBoolean("canApply")) {
            action = Ui.button(activity, "申请加入", true);
            action.setOnClickListener(view -> showApplicationDialog(recruitment));
        } else {
            action = Ui.button(activity, "打开协作室", false);
            action.setOnClickListener(view -> activity.navigate(
                new NovelScreen.CollaborationScreen(
                    activity,
                    recruitment.optString("projectId"),
                    recruitment.optString("projectName"),
                    NovelScreen.CollaborationScreen.TAB_TEAM
                )
            ));
        }
        LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        );
        actionParams.leftMargin = Ui.dp(activity, 8);
        actions.addView(action, actionParams);
        panel.addView(actions);
        return panel;
    }

    private void showApplicationDialog(JSONObject recruitment) {
        JSONArray roleItems = ScreenTools.array(recruitment, "roles");
        List<String> roles = new ArrayList<>();
        for (int i = 0; i < roleItems.length(); i++) {
            String role = roleItems.optString(i).trim();
            if (!role.isEmpty()) roles.add(role);
        }
        if (roles.isEmpty()) roles.add("协作者");

        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 8));
        form.addView(Ui.label(activity, "希望承担的角色"));
        Spinner role = WorldbookScreen.spinner(activity, roles);
        form.addView(role, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Ui.dp(activity, 48)
        ));
        form.addView(Ui.label(activity, "申请说明"));
        EditText message = Ui.input(activity, "介绍你能怎样参与这次创作", true);
        message.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
        form.addView(message);

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("申请加入《" + recruitment.optString("projectName") + "》")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("提交申请", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(
            AlertDialog.BUTTON_POSITIVE
        ).setOnClickListener(view -> {
            Button send = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(send, true, "提交申请");
            activity.api().post(
                "/projects/" + recruitment.optString("projectId") +
                    "/collaboration/applications",
                ScreenTools.json(
                    "role", roles.get(Math.max(
                        0,
                        Math.min(roles.size() - 1, role.getSelectedItemPosition())
                    )),
                    "message", message.getText().toString().trim()
                ),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "加入申请已提交，项目方会收到创作通知");
                        loadActiveTab();
                    }

                    @Override
                    public void onError(String error, int status) {
                        Ui.setBusy(send, false, "提交申请");
                        Ui.toast(activity, error);
                    }
                }
            );
        }));
        dialog.show();
    }

    private View creatorCard(JSONObject creator) {
        LinearLayout panel = creatorSummaryPanel(activity, creator);
        LinearLayout actions = Ui.row(activity);
        actions.setPadding(0, Ui.dp(activity, 12), 0, 0);

        Button viewProfile = Ui.button(activity, "查看主页", false);
        viewProfile.setOnClickListener(view -> activity.navigate(
            new CreatorDetailScreen(activity, creator.optString("id"))
        ));
        actions.addView(viewProfile, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 42), 1
        ));

        Button secondary;
        if (creator.optBoolean("isSelf")) {
            secondary = Ui.button(activity, "编辑名片", true);
            secondary.setOnClickListener(view -> selectTab(TAB_PROFILE));
        } else {
            boolean following = creator.optBoolean("isFollowing");
            secondary = Ui.button(activity, following ? "已关注" : "关注", !following);
            secondary.setOnClickListener(view -> toggleFollow(
                creator.optString("id"),
                following,
                secondary
            ));
        }
        LinearLayout.LayoutParams secondaryParams = new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 42), 1
        );
        secondaryParams.leftMargin = Ui.dp(activity, 8);
        actions.addView(secondary, secondaryParams);
        panel.addView(actions);
        return panel;
    }

    private void toggleFollow(String creatorId, boolean following, Button button) {
        Ui.setBusy(button, true, following ? "已关注" : "关注");
        ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, following ? "已取消关注" : "已关注");
                loadActiveTab();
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

    private void renderFeed(LinearLayout page) {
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
            addActivityCard(activity, page, item, true);
        }
    }

    private void renderSubscriptions(LinearLayout page) {
        if (subscriptions.length() == 0) {
            page.addView(Ui.empty(
                activity,
                "还没有追更作品",
                "打开感兴趣的流浪小说即可开始追更"
            ));
            return;
        }
        for (int i = 0; i < subscriptions.length(); i++) {
            JSONObject item = subscriptions.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) page.addView(Ui.space(activity, 10));
            page.addView(subscriptionCard(item));
        }
    }

    private View subscriptionCard(JSONObject item) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);
        TextView title = Ui.heading(
            activity,
            "《" + item.optString("projectName") + "》",
            17
        );
        title.setMaxLines(2);
        top.addView(title, new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1
        ));
        boolean complete = "completed".equals(item.optString("status"));
        top.addView(Ui.badge(
            activity,
            complete ? "已完结" : "连载中",
            complete ? Ui.MUTED : Ui.PRIMARY_DARK,
            complete ? Color.rgb(240, 242, 241) : Ui.SOFT_GREEN
        ));
        panel.addView(top);

        TextView creator = Ui.text(
            activity,
            item.optString("creatorName") + " · " +
                ScreenTools.shortDate(item.optString("updatedAt")),
            12,
            Ui.MUTED
        );
        creator.setPadding(0, Ui.dp(activity, 6), 0, 0);
        panel.addView(creator);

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
        actions.addView(open, new LinearLayout.LayoutParams(
            0,
            Ui.dp(activity, 44),
            1
        ));
        Button unsubscribe = Ui.button(activity, "取消追更", false);
        LinearLayout.LayoutParams unsubscribeParams = new LinearLayout.LayoutParams(
            0,
            Ui.dp(activity, 44),
            1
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

    private void renderProfile(LinearLayout page) {
        if (profile == null) {
            page.addView(Ui.empty(activity, "名片暂不可用", "请稍后重试"));
            return;
        }
        JSONObject pStats = profile.optJSONObject("stats");
        if (pStats == null) pStats = new JSONObject();
        JSONArray myAwards = ScreenTools.array(profile, "awards");
        JSONObject myEquipped = profile.optJSONObject("equippedAward");
        LinearLayout awardsCard = Ui.panel(activity);
        awardsCard.setBackground(Ui.background(Color.rgb(252, 249, 242), Color.rgb(230, 214, 184), 8, activity));
        LinearLayout awardsTop = Ui.row(activity);
        LinearLayout awardsCopy = Ui.column(activity);
        awardsCopy.addView(Ui.heading(activity, "写作里程碑与称号", 16));
        TextView awardsMeta = Ui.text(
            activity,
            "累计 " + Ui.formatNumber(pStats.optInt("words")) + " 有效字 · 连更 " +
                pStats.optInt("currentStreak") + " 天 · 已解锁 " + myAwards.length() + " 枚",
            12,
            Ui.MUTED
        );
        awardsMeta.setPadding(0, Ui.dp(activity, 4), 0, 0);
        awardsCopy.addView(awardsMeta);
        if (myEquipped != null && !myEquipped.optString("title").isEmpty()) {
            TextView pill = WritingAwardsScreen.awardBadge(activity, myEquipped);
            LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            pillParams.topMargin = Ui.dp(activity, 6);
            awardsCopy.addView(pill, pillParams);
        }
        awardsTop.addView(awardsCopy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button manageAwards = Ui.button(activity, "管理勋章", false);
        manageAwards.setOnClickListener(view -> activity.navigate(new WritingAwardsScreen(activity)));
        awardsTop.addView(manageAwards);
        awardsCard.addView(awardsTop);
        page.addView(awardsCard);
        page.addView(Ui.space(activity, 12));

        LinearLayout form = Ui.panel(activity);
        EditText displayName = addInput(form, "显示名", "未填写时使用登录用户名", false, 40);
        EditText bio = addInput(form, "个人简介", "介绍你的创作兴趣与合作方式", true, 500);
        EditText specialties = addInput(
            form,
            "擅长方向",
            "用逗号分隔，最多 8 项",
            false,
            175
        );
        displayName.setText(
            profile.optString("displayName").equals(profile.optString("username"))
                ? ""
                : profile.optString("displayName")
        );
        bio.setText(profile.optString("bio"));
        specialties.setText(joinJson(ScreenTools.array(profile, "specialties"), "，"));

        form.addView(Ui.label(activity, "合作状态"));
        List<String> labels = new ArrayList<>();
        for (String label : STATUS_LABELS) labels.add(label);
        Spinner status = WorldbookScreen.spinner(activity, labels);
        status.setSelection(statusIndex(profile.optString("collaborationStatus")));
        form.addView(status, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        ));

        Button save = Ui.button(activity, "保存名片", true);
        LinearLayout.LayoutParams saveParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        );
        saveParams.topMargin = Ui.dp(activity, 14);
        form.addView(save, saveParams);
        save.setOnClickListener(view -> {
            Ui.setBusy(save, true, "保存名片");
            JSONObject body = ScreenTools.json(
                "displayName", displayName.getText().toString().trim(),
                "bio", bio.getText().toString().trim(),
                "specialties", specialties.getText().toString().trim(),
                "collaborationStatus", STATUS_VALUES[status.getSelectedItemPosition()]
            );
            activity.api().post("/community/profile", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    profile = data.optJSONObject("profile");
                    Ui.toast(activity, "创作者名片已保存");
                    render();
                }

                @Override
                public void onError(String message, int statusCode) {
                    Ui.setBusy(save, false, "保存名片");
                    Ui.toast(activity, message);
                }
            });
        });
        page.addView(form);
    }

    private void renderCollaborationCenter(LinearLayout page) {
        if (collaborationCenter == null) {
            page.addView(Ui.empty(activity, "协作中心暂不可用", "请稍后重试"));
            return;
        }
        JSONArray assignedTasks = ScreenTools.array(collaborationCenter, "assignedTasks");
        page.addView(Ui.sectionTitle(activity, "我的创作任务 " + assignedTasks.length()));
        if (assignedTasks.length() == 0) {
            page.addView(Ui.empty(activity, "当前没有待办任务", "团队分配给你的创作任务会显示在这里"));
        } else {
            for (int i = 0; i < assignedTasks.length(); i++) {
                JSONObject task = assignedTasks.optJSONObject(i);
                if (task == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                LinearLayout top = Ui.row(activity);
                top.addView(Ui.heading(activity, task.optString("title"), 15),
                    new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                top.addView(Ui.badge(
                    activity,
                    task.optString("statusLabel"),
                    "in_progress".equals(task.optString("status")) ? Ui.BLUE : Ui.GOLD,
                    "in_progress".equals(task.optString("status")) ? Ui.SOFT_BLUE : Ui.SOFT_GOLD
                ));
                panel.addView(top);
                String dueDate = task.optString("dueDate").trim();
                TextView meta = Ui.text(
                    activity,
                    "《" + task.optString("projectName") + "》" +
                        (dueDate.isEmpty() ? "" : " · 截止 " + dueDate),
                    12,
                    Ui.MUTED
                );
                meta.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 10));
                panel.addView(meta);
                Button openTask = Ui.button(activity, "打开任务", false);
                openTask.setOnClickListener(view -> activity.navigate(
                    new NovelScreen.CollaborationScreen(
                        activity,
                        task.optString("projectId"),
                        task.optString("projectName"),
                        NovelScreen.CollaborationScreen.TAB_TASKS
                    )
                ));
                panel.addView(openTask, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 42)
                ));
                page.addView(panel);
            }
        }

        JSONArray memberships = ScreenTools.array(collaborationCenter, "memberships");
        page.addView(Ui.sectionTitle(activity, "我的创作团队"));
        if (memberships.length() == 0) {
            page.addView(Ui.empty(activity, "还没有加入团队", "接受邀请或申请通过后会显示在这里"));
        } else {
            for (int i = 0; i < memberships.length(); i++) {
                JSONObject membership = memberships.optJSONObject(i);
                if (membership == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.heading(
                    activity,
                    "《" + membership.optString("projectName") + "》",
                    16
                ));
                TextView meta = Ui.text(
                    activity,
                    membership.optString("role", "协作者") + " · " +
                        ("completed".equals(membership.optString("projectStatus")) ? "已完成" : "连载中"),
                    12,
                    Ui.MUTED
                );
                meta.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 10));
                panel.addView(meta);
                Button open = Ui.button(activity, "打开项目", false);
                open.setOnClickListener(view -> activity.navigate(
                    new NovelScreen.NovelDetailScreen(
                        activity,
                        membership.optString("projectId")
                    )
                ));
                panel.addView(open, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 42)
                ));
                page.addView(panel);
            }
        }

        addRequestGroup(
            page,
            "待我处理",
            ScreenTools.array(collaborationCenter, "incomingRequests"),
            false,
            "当前没有待处理的邀请或申请"
        );
        addRequestGroup(
            page,
            "我发出的",
            ScreenTools.array(collaborationCenter, "outgoingRequests"),
            true,
            "当前没有待处理的合作请求"
        );
        addRequestGroup(
            page,
            "处理记录",
            ScreenTools.array(collaborationCenter, "history"),
            false,
            "合作请求处理后会保留在这里"
        );
    }

    private void addRequestGroup(
        LinearLayout page,
        String title,
        JSONArray requests,
        boolean pendingOnly,
        String emptyDetail
    ) {
        page.addView(Ui.sectionTitle(activity, title));
        int rendered = 0;
        for (int i = 0; i < requests.length(); i++) {
            JSONObject request = requests.optJSONObject(i);
            if (request == null) continue;
            if (pendingOnly && !"pending".equals(request.optString("status"))) continue;
            if (rendered > 0) page.addView(Ui.space(activity, 8));
            CollaborationUi.addRequest(activity, page, request, this::loadActiveTab);
            rendered += 1;
        }
        if (rendered == 0) {
            page.addView(Ui.empty(activity, title + "为空", emptyDetail));
        }
    }

    private EditText addInput(
        LinearLayout form,
        String label,
        String hint,
        boolean multiline,
        int maxLength
    ) {
        form.addView(Ui.label(activity, label));
        EditText input = Ui.input(activity, hint, multiline);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(maxLength)});
        form.addView(input);
        return input;
    }

    private int statusIndex(String value) {
        for (int i = 0; i < STATUS_VALUES.length; i++) {
            if (STATUS_VALUES[i].equals(value)) return i;
        }
        return 0;
    }

    static LinearLayout creatorSummaryPanel(MainActivity activity, JSONObject creator) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout top = Ui.row(activity);

        TextView avatar = Ui.heading(activity, initial(creator), 18);
        avatar.setGravity(Gravity.CENTER);
        avatar.setTextColor(Ui.PRIMARY);
        avatar.setBackground(Ui.background(Ui.SOFT_GREEN, Color.TRANSPARENT, 40, activity));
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
        JSONObject equipped = creator.optJSONObject("equippedAward");
        if (equipped != null && !equipped.optString("title").isEmpty()) {
            TextView pill = WritingAwardsScreen.awardBadge(activity, equipped);
            LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            pillParams.topMargin = Ui.dp(activity, 4);
            identity.addView(pill, pillParams);
        }
        identity.addView(Ui.text(activity, "@" + creator.optString("username"), 12, Ui.MUTED));
        LinearLayout.LayoutParams identityParams = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
        );
        identityParams.leftMargin = Ui.dp(activity, 10);
        top.addView(identity, identityParams);

        top.addView(statusBadge(activity, creator));
        panel.addView(top);

        String bio = creator.optString("bio").trim();
        TextView bioText = Ui.text(
            activity,
            bio.isEmpty() ? "还没有填写个人简介。" : bio,
            14,
            bio.isEmpty() ? Ui.MUTED : Ui.TEXT
        );
        bioText.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 8));
        panel.addView(bioText);

        String specialties = joinJson(ScreenTools.array(creator, "specialties"), " · ");
        panel.addView(Ui.text(
            activity,
            specialties.isEmpty() ? "尚未填写擅长方向" : "擅长：" + specialties,
            12,
            specialties.isEmpty() ? Ui.MUTED : Ui.PRIMARY_DARK
        ));
        JSONObject stats = creator.optJSONObject("stats");
        if (stats == null) stats = new JSONObject();
        int streak = stats.optInt("currentStreak");
        TextView statsText = Ui.text(
            activity,
            Ui.formatNumber(stats.optInt("words")) + " 字  ·  " +
                stats.optInt("projects") + " 作品  ·  " +
                stats.optInt("contributions") + " 段落" +
                (streak > 0 ? "  ·  " + streak + " 天连更" : "") +
                "  ·  " + stats.optInt("followers") + " 关注者",
            12,
            Ui.MUTED
        );
        statsText.setPadding(0, Ui.dp(activity, 10), 0, 0);
        panel.addView(statsText);
        return panel;
    }

    private static TextView statusBadge(MainActivity activity, JSONObject creator) {
        String status = creator.optString("collaborationStatus", "open");
        if ("selective".equals(status)) {
            return Ui.badge(activity, "看项目而定", Ui.GOLD, Ui.SOFT_GOLD);
        }
        if ("unavailable".equals(status)) {
            return Ui.badge(activity, "暂不合作", Ui.MUTED, Color.rgb(240, 242, 241));
        }
        return Ui.badge(activity, "欢迎合作", Ui.PRIMARY_DARK, Ui.SOFT_GREEN);
    }

    private static String initial(JSONObject creator) {
        String name = creator.optString("displayName", creator.optString("username", "创")).trim();
        if (name.isEmpty()) return "创";
        return name.substring(0, name.offsetByCodePoints(0, 1));
    }

    private static String joinJson(JSONArray values, String separator) {
        StringBuilder result = new StringBuilder();
        for (int i = 0; i < values.length(); i++) {
            String value = values.optString(i).trim();
            if (value.isEmpty()) continue;
            if (result.length() > 0) result.append(separator);
            result.append(value);
        }
        return result.toString();
    }

    static void addActivityCard(
        MainActivity activity,
        LinearLayout page,
        JSONObject item,
        boolean includeActor
    ) {
        LinearLayout panel = Ui.panel(activity);
        if (includeActor) {
            TextView actor = Ui.heading(activity, item.optString("actorName"), 14);
            actor.setTextColor(Ui.PRIMARY);
            actor.setClickable(true);
            actor.setFocusable(true);
            actor.setOnClickListener(view -> activity.navigate(
                new CreatorDetailScreen(activity, item.optString("actorId"))
            ));
            panel.addView(actor);
        }
        TextView time = Ui.text(
            activity,
            ScreenTools.shortDate(item.optString("createdAt")),
            12,
            Ui.MUTED
        );
        time.setPadding(0, includeActor ? Ui.dp(activity, 3) : 0, 0, Ui.dp(activity, 8));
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
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        projectParams.topMargin = Ui.dp(activity, 10);
        projectParams.height = Ui.dp(activity, 44);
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
        page.addView(panel);
    }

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
                ? "创作者主页"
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
                        host.addView(Ui.empty(activity, "创作者主页读取失败", message));
                    }
                }
            );
        }

        private void render() {
            JSONObject creator = data == null ? null : data.optJSONObject("profile");
            if (creator == null || host == null) return;
            host.removeAllViews();
            LinearLayout page = Ui.page(activity, 16, 30);
            LinearLayout summary = creatorSummaryPanel(activity, creator);
            Button action;
            if (creator.optBoolean("isSelf")) {
                action = Ui.button(activity, "编辑我的名片", true);
                action.setOnClickListener(view -> activity.navigate(
                    new CreatorCommunityScreen(activity, TAB_PROFILE)
                ));
            } else {
                boolean following = creator.optBoolean("isFollowing");
                action = Ui.button(activity, following ? "取消关注" : "关注", !following);
                action.setOnClickListener(view -> toggleFollow(creator, action));
            }
            LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
            );
            actionParams.topMargin = Ui.dp(activity, 12);
            summary.addView(action, actionParams);
            if (
                !creator.optBoolean("isSelf") &&
                !"unavailable".equals(creator.optString("collaborationStatus"))
            ) {
                Button invite = Ui.button(activity, "邀请加入创作团队", false);
                LinearLayout.LayoutParams inviteParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 44)
                );
                inviteParams.topMargin = Ui.dp(activity, 8);
                summary.addView(invite, inviteParams);
                invite.setOnClickListener(view -> loadProjectsForInvite(creator, invite));
            }
            page.addView(summary);

            JSONArray awards = ScreenTools.array(creator, "awards");
            page.addView(Ui.sectionTitle(activity, "写作勋章墙（" + awards.length() + "）"));
            if (awards.length() == 0) {
                page.addView(Ui.empty(activity, "还没有解锁写作勋章", "发布小说正文即可累积有效字数与连更记录"));
            } else {
                LinearLayout wallPanel = Ui.panel(activity);
                for (int i = 0; i < awards.length(); i++) {
                    JSONObject award = awards.optJSONObject(i);
                    if (award == null) continue;
                    if (i > 0) wallPanel.addView(Ui.divider(activity));
                    LinearLayout row = Ui.row(activity);
                    row.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 8));
                    row.addView(WritingAwardsScreen.awardBadge(activity, award));
                    String detail = "  " + Ui.formatNumber(award.optInt("threshold")) + " " + award.optString("unit");
                    String unlockedAt = ScreenTools.shortDate(award.optString("unlockedAt"));
                    if (!unlockedAt.isEmpty()) detail += " · " + unlockedAt;
                    row.addView(Ui.text(activity, detail, 12, Ui.MUTED), new LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                    ));
                    wallPanel.addView(row);
                }
                page.addView(wallPanel);
            }

            page.addView(Ui.sectionTitle(activity, "最近作品"));
            JSONArray projects = ScreenTools.array(data, "projects");
            if (projects.length() == 0) {
                page.addView(Ui.empty(activity, "还没有创建小说", "之后的作品会显示在这里"));
            } else {
                for (int i = 0; i < projects.length(); i++) {
                    JSONObject project = projects.optJSONObject(i);
                    if (project == null) continue;
                    if (i > 0) page.addView(Ui.space(activity, 8));
                    Button projectButton = Ui.button(
                        activity,
                        "《" + project.optString("name") + "》  ·  " +
                            project.optInt("continuationCount") + " 段",
                        false
                    );
                    projectButton.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
                    projectButton.setMaxLines(2);
                    projectButton.setOnClickListener(view -> activity.navigate(
                        new NovelScreen.NovelDetailScreen(activity, project.optString("id"))
                    ));
                    page.addView(projectButton, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
                    ));
                }
            }

            page.addView(Ui.sectionTitle(activity, "创作动态"));
            JSONArray creatorActivities = ScreenTools.array(data, "activities");
            if (creatorActivities.length() == 0) {
                page.addView(Ui.empty(activity, "还没有创作动态", "新小说、续写和讨论会自动汇总"));
            } else {
                for (int i = 0; i < creatorActivities.length(); i++) {
                    JSONObject item = creatorActivities.optJSONObject(i);
                    if (item == null) continue;
                    if (i > 0) page.addView(Ui.space(activity, 10));
                    addActivityCard(activity, page, item, false);
                }
            }
            host.addView(Ui.scroll(activity, page));
        }

        private void loadProjectsForInvite(JSONObject creator, Button trigger) {
            Ui.setBusy(trigger, true, "邀请加入创作团队");
            activity.api().get("/community/collaboration", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject center) {
                    Ui.setBusy(trigger, false, "邀请加入创作团队");
                    showInviteDialog(creator, center);
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(trigger, false, "邀请加入创作团队");
                    Ui.toast(activity, message);
                }
            });
        }

        private void showInviteDialog(JSONObject creator, JSONObject center) {
            JSONArray owned = ScreenTools.array(center, "ownedProjects");
            List<JSONObject> projects = new ArrayList<>();
            List<String> projectLabels = new ArrayList<>();
            for (int i = 0; i < owned.length(); i++) {
                JSONObject project = owned.optJSONObject(i);
                if (project == null || !"in_progress".equals(project.optString("status"))) continue;
                projects.add(project);
                projectLabels.add("《" + project.optString("name") + "》");
            }
            if (projects.isEmpty()) {
                Ui.toast(activity, "请先创建一部连载中的流浪小说");
                return;
            }

            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 8));
            form.addView(Ui.label(activity, "项目"));
            Spinner project = WorldbookScreen.spinner(activity, projectLabels);
            form.addView(project, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));
            form.addView(Ui.label(activity, "合作角色"));
            EditText role = Ui.input(activity, "例如：续写伙伴、世界观顾问", false);
            role.setFilters(new InputFilter[]{new InputFilter.LengthFilter(30)});
            form.addView(role);
            form.addView(Ui.label(activity, "邀请说明"));
            EditText message = Ui.input(activity, "说明你希望怎样一起创作", true);
            message.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
            form.addView(message);

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("邀请 " + creator.optString("displayName", creator.optString("username")))
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("发送邀请", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(
                AlertDialog.BUTTON_POSITIVE
            ).setOnClickListener(view -> {
                String roleText = role.getText().toString().trim();
                if (roleText.isEmpty()) {
                    Ui.toast(activity, "请填写合作角色");
                    return;
                }
                int position = Math.max(0, Math.min(
                    projects.size() - 1,
                    project.getSelectedItemPosition()
                ));
                JSONObject selected = projects.get(position);
                Button send = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(send, true, "发送邀请");
                activity.api().post(
                    "/projects/" + selected.optString("id") + "/collaboration/invitations",
                    ScreenTools.json(
                        "targetUserId", creatorId,
                        "role", roleText,
                        "message", message.getText().toString().trim()
                    ),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, "合作邀请已发送");
                        }

                        @Override
                        public void onError(String error, int status) {
                            Ui.setBusy(send, false, "发送邀请");
                            Ui.toast(activity, error);
                        }
                    }
                );
            }));
            dialog.show();
        }

        private void toggleFollow(JSONObject creator, Button button) {
            boolean following = creator.optBoolean("isFollowing");
            Ui.setBusy(button, true, following ? "取消关注" : "关注");
            ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject response) {
                    Ui.toast(activity, following ? "已取消关注" : "已关注");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, following ? "取消关注" : "关注");
                    Ui.toast(activity, message);
                }
            };
            String path = "/community/creators/" + creatorId + "/follow";
            if (following) activity.api().delete(path, callback);
            else activity.api().post(path, new JSONObject(), callback);
        }
    }
}
