package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputFilter;
import android.text.TextUtils;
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
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class NovelScreen implements AppScreen {
    private static final String DRAFT_PREFERENCES = "wf_writing_drafts";
    private static final String READER_PREFERENCES = "wf_reader_progress";
    private static final long LOCAL_DRAFT_DELAY_MS = 350L;
    private static final long CLOUD_DRAFT_DELAY_MS = 1200L;
    private static final int LOBBY_PAGE_SIZE = 20;
    private static final String[] LOBBY_SCOPES = {"all", "open", "subscribed", "mine"};
    private static final String[] LOBBY_SCOPE_LABELS = {"全部", "可接力", "我追更", "我参与"};

    private final MainActivity activity;
    private final boolean openComposerOnLoad;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private FrameLayout host;
    private JSONArray projects = new JSONArray();
    private JSONObject awardsSummary;
    private boolean awardsRequested;
    private boolean projectsLoaded;
    private boolean projectsLoading;
    private boolean projectsHasMore;
    private int projectsPage;
    private int projectsRequest;
    private String projectsQuery = "";
    private String projectsScope = "all";
    private String projectsError = "";
    private Runnable searchDebounce;
    private boolean composerOpened;

    public NovelScreen(MainActivity activity) {
        this(activity, false);
    }

    NovelScreen(MainActivity activity, boolean openComposerOnLoad) {
        this.activity = activity;
        this.openComposerOnLoad = openComposerOnLoad;
    }

    @Override
    public String title() {
        return "流浪小说";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_NOVEL;
    }

    @Override
    public String assistantPath() {
        return "/wf.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        loadProjects();
        return host;
    }

    private void loadProjects() {
        projects = new JSONArray();
        projectsLoaded = false;
        projectsError = "";
        projectsHasMore = false;
        projectsPage = 0;
        projectsQuery = "";
        projectsScope = "all";
        loadAwardsOnce();
        loadProjectsPage(true);
    }

    private void loadAwardsOnce() {
        if (awardsRequested && awardsSummary != null) return;
        awardsRequested = true;
        activity.api().get("/writing-awards/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                awardsSummary = data.optJSONObject("summary");
                if (host != null) render();
            }

            @Override
            public void onError(String message, int status) {
            }
        });
    }

    private void loadProjectsPage(boolean reset) {
        final int request = ++projectsRequest;
        final int page = reset ? 1 : projectsPage + 1;
        projectsLoading = true;
        projectsError = "";
        if (reset) projectsLoaded = false;
        if (host != null) render();
        StringBuilder url = new StringBuilder("/projects?summary=1&limit=")
            .append(LOBBY_PAGE_SIZE)
            .append("&page=").append(page)
            .append("&scope=").append(ScreenTools.encode(projectsScope));
        if (!projectsQuery.isEmpty()) url.append("&q=").append(ScreenTools.encode(projectsQuery));
        activity.api().get(url.toString(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (request != projectsRequest) return;
                projectsLoading = false;
                JSONArray rows = ScreenTools.array(data, "projects");
                if (reset) {
                    projects = rows;
                } else {
                    for (int i = 0; i < rows.length(); i++) {
                        JSONObject row = rows.optJSONObject(i);
                        if (row == null) continue;
                        String id = row.optString("id");
                        boolean exists = false;
                        for (int j = 0; j < projects.length(); j++) {
                            JSONObject old = projects.optJSONObject(j);
                            if (old != null && id.equals(old.optString("id"))) {
                                exists = true;
                                break;
                            }
                        }
                        if (!exists) projects.put(row);
                    }
                }
                projectsPage = data.optInt("page", page);
                projectsHasMore = data.optBoolean("hasMore");
                projectsLoaded = true;
                projectsError = "";
                render();
            }

            @Override
            public void onError(String message, int status) {
                if (request != projectsRequest) return;
                projectsLoading = false;
                projectsError = message;
                if (projects.length() > 0) {
                    Ui.toast(activity, message);
                }
                render();
            }
        });
    }

    private void render() {
        if (host == null) return;
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 16, 28);

        LinearLayout actions = Ui.column(activity);
        LinearLayout primaryActions = Ui.row(activity);
        Button create = Ui.button(activity, "新建小说", true);
        create.setOnClickListener(view -> showCreateDialog());
        primaryActions.addView(create, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        ));
        if (activity.isAdmin()) {
            Button admin = Ui.button(activity, "管理中心", false);
            LinearLayout.LayoutParams adminParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
            adminParams.leftMargin = Ui.dp(activity, 8);
            primaryActions.addView(admin, adminParams);
            admin.setOnClickListener(view -> activity.navigate(new NovelAdminScreen(activity)));
        }
        actions.addView(primaryActions);

        LinearLayout accountActions = Ui.row(activity);
        LinearLayout.LayoutParams accountActionsParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        accountActionsParams.topMargin = Ui.dp(activity, 8);
        actions.addView(accountActions, accountActionsParams);
        Button community = Ui.button(activity, "接力广场", false);
        community.setOnClickListener(view -> activity.navigate(
            new CreatorCommunityScreen(activity)
        ));
        accountActions.addView(community, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        ));
        Button messages = Ui.button(activity, "消息" + (
            activity.unreadCount() > 0 ? " " + activity.unreadCount() : ""
        ), false);
        LinearLayout.LayoutParams msgParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
        msgParams.leftMargin = Ui.dp(activity, 8);
        accountActions.addView(messages, msgParams);
        messages.setOnClickListener(view -> activity.showRoot(new ProfileScreen(activity)));
        page.addView(actions);

        if (awardsSummary != null) {
            page.addView(Ui.space(activity, 12));
            page.addView(WritingAwards.buildStrip(activity, awardsSummary));
        }

        // 本机最近阅读（与网页大厅的「继续阅读」入口对应）
        JSONObject lastRead = readLastRead(activity);
        if (lastRead != null && !lastRead.optString("projectId").isEmpty()) {
            page.addView(Ui.space(activity, 12));
            page.addView(buildResumeCard(lastRead));
        }

        EditText search = Ui.input(activity, "搜索书名或创建者", false);
        search.setText(projectsQuery);
        if (!projectsQuery.isEmpty()) search.setSelection(search.length());
        LinearLayout.LayoutParams searchParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        );
        searchParams.topMargin = Ui.dp(activity, 14);
        page.addView(search, searchParams);
        search.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence value, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence value, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable value) {
                if (searchDebounce != null) uiHandler.removeCallbacks(searchDebounce);
                final String next = value.toString().trim();
                if (next.equals(projectsQuery)) return;
                projectsQuery = next;
                searchDebounce = () -> {
                    if (host != null) loadProjectsPage(true);
                };
                uiHandler.postDelayed(searchDebounce, 320L);
            }
        });
        search.setOnEditorActionListener((view, actionId, event) -> {
            if (searchDebounce != null) uiHandler.removeCallbacks(searchDebounce);
            String next = search.getText().toString().trim();
            if (!next.equals(projectsQuery)) {
                projectsQuery = next;
            }
            loadProjectsPage(true);
            return true;
        });

        LinearLayout scopeRow = Ui.row(activity);
        LinearLayout.LayoutParams scopeRowParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 36)
        );
        scopeRowParams.topMargin = Ui.dp(activity, 8);
        for (int i = 0; i < LOBBY_SCOPES.length; i++) {
            final String scopeId = LOBBY_SCOPES[i];
            boolean active = scopeId.equals(projectsScope);
            Button chip = Ui.smallButton(activity, LOBBY_SCOPE_LABELS[i], active);
            chip.setTextSize(Ui.isCompact(activity) ? 11 : 12);
            chip.setPadding(Ui.dp(activity, 2), 0, Ui.dp(activity, 2), 0);
            if (!active) {
                chip.setTextColor(Ui.MUTED);
                chip.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 3, activity));
            }
            chip.setOnClickListener(view -> {
                if (scopeId.equals(projectsScope)) return;
                if (searchDebounce != null) uiHandler.removeCallbacks(searchDebounce);
                projectsScope = scopeId;
                loadProjectsPage(true);
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, Ui.dp(activity, 36), 1);
            if (i > 0) params.leftMargin = Ui.dp(activity, 5);
            scopeRow.addView(chip, params);
        }
        page.addView(scopeRow, scopeRowParams);

        page.addView(Ui.sectionTitle(activity, "项目大厅"));

        if (!projectsLoaded && projectsLoading) {
            TextView loading = Ui.text(activity, "正在读取项目大厅...", 13, Ui.MUTED);
            loading.setPadding(Ui.dp(activity, 4), Ui.dp(activity, 14), Ui.dp(activity, 4), Ui.dp(activity, 14));
            page.addView(loading);
        } else if (projects.length() == 0) {
            String title = projectsError.isEmpty()
                ? (projectsQuery.isEmpty() && "all".equals(projectsScope) ? "还没有流浪小说" : "没有匹配的作品")
                : "项目大厅加载失败";
            String detail = projectsError.isEmpty()
                ? (projectsQuery.isEmpty() && "all".equals(projectsScope)
                    ? "创建一个开头，等待下一位作者接力"
                    : "换个关键词或筛选条件再试")
                : projectsError;
            page.addView(Ui.empty(activity, title, detail));
            if (!projectsError.isEmpty()) {
                Button retry = Ui.button(activity, "重新加载", false);
                LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                retryParams.topMargin = Ui.dp(activity, 10);
                page.addView(retry, retryParams);
                retry.setOnClickListener(view -> loadProjectsPage(true));
            } else if (!projectsQuery.isEmpty() || !"all".equals(projectsScope)) {
                Button reset = Ui.button(activity, "查看全部作品", true);
                LinearLayout.LayoutParams resetParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                resetParams.topMargin = Ui.dp(activity, 10);
                page.addView(reset, resetParams);
                reset.setOnClickListener(view -> {
                    projectsQuery = "";
                    projectsScope = "all";
                    loadProjectsPage(true);
                });
            }
        } else {
            for (int i = 0; i < projects.length(); i++) {
                JSONObject project = projects.optJSONObject(i);
                if (project == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 10));
                page.addView(projectCard(project));
            }
            if (projectsHasMore || projectsLoading) {
                Button more = Ui.button(
                    activity,
                    projectsLoading ? "正在加载..." : "加载更多",
                    false
                );
                more.setEnabled(!projectsLoading);
                LinearLayout.LayoutParams moreParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                moreParams.topMargin = Ui.dp(activity, 12);
                page.addView(more, moreParams);
                more.setOnClickListener(view -> {
                    if (!projectsLoading) loadProjectsPage(false);
                });
            }
        }
        host.addView(Ui.scroll(activity, page));
        if (openComposerOnLoad && !composerOpened) {
            composerOpened = true;
            host.post(this::showCreateDialog);
        }
    }

    private View buildResumeCard(JSONObject lastRead) {
        LinearLayout panel = Ui.panel(activity);
        panel.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        LinearLayout row = Ui.row(activity);
        LinearLayout copy = Ui.column(activity);
        copy.addView(Ui.eyebrow(activity, "继续上次阅读"));
        TextView title = Ui.heading(
            activity,
            "《" + lastRead.optString("projectName", lastRead.optString("name", "流浪小说")) + "》",
            16
        );
        title.setMaxLines(2);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(title);
        int paragraph = lastRead.optInt("paragraph", -1);
        TextView meta = Ui.text(
            activity,
            paragraph >= 0 ? "上次读到第 " + (paragraph + 1) + " 段" : "回到上次读到的作品",
            12,
            Ui.MUTED
        );
        meta.setPadding(0, Ui.dp(activity, 4), 0, 0);
        copy.addView(meta);
        row.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        LinearLayout buttons = Ui.column(activity);
        Button open = Ui.smallButton(activity, "继续阅读", true);
        open.setOnClickListener(view -> {
            String projectId = lastRead.optString("projectId");
            String continuationId = lastRead.optString("continuationId");
            if (!continuationId.isEmpty()) {
                activity.navigate(NovelDetailScreen.focusContinuation(activity, projectId, continuationId));
            } else {
                activity.navigate(new NovelDetailScreen(activity, projectId));
            }
        });
        buttons.addView(open);
        Button clear = Ui.smallSoftButton(activity, "清除");
        LinearLayout.LayoutParams clearParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 32)
        );
        clearParams.topMargin = Ui.dp(activity, 4);
        buttons.addView(clear, clearParams);
        clear.setOnClickListener(view -> {
            clearLastRead(activity);
            render();
        });
        LinearLayout.LayoutParams buttonParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        buttonParams.leftMargin = Ui.dp(activity, 8);
        row.addView(buttons, buttonParams);
        panel.addView(row);
        return panel;
    }

    private View projectCard(JSONObject project) {
        LinearLayout panel = Ui.panel(activity);
        panel.setOnClickListener(view -> activity.navigate(
            new NovelDetailScreen(activity, project.optString("id"))
        ));
        panel.setClickable(true);
        panel.setFocusable(true);

        LinearLayout top = Ui.row(activity);
        TextView name = Ui.heading(activity, project.optString("name", "未命名小说"), 17);
        name.setMaxLines(2);
        top.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        boolean complete = "completed".equals(project.optString("status"));
        TextView state = Ui.badge(
            activity,
            complete ? "已完成" : (ScreenTools.string(project, "currentWriterId").isEmpty() ? "可续写" : "续写中"),
            complete ? Ui.BLUE : Ui.PRIMARY_DARK,
            complete ? Ui.SOFT_BLUE : Ui.SOFT_GREEN
        );
        top.addView(state);
        panel.addView(top);

        String creator = project.optString("creatorName", "已删除用户");
        TextView meta = Ui.text(activity, "创建者 " + creator + "  ·  " + ScreenTools.shortDate(
            project.optString("updatedAt")
        ), 12, Ui.MUTED);
        meta.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 12));
        panel.addView(meta);

        LinearLayout stats = Ui.row(activity);
        addStat(stats, String.valueOf(project.optInt("continuationCount")), "段落");
        addStat(stats, String.valueOf(project.optInt("authorCount")), "作者");
        addStat(stats, compactCount(project.optInt("characterCount")), "字数");
        boolean pinnedProject = project.optBoolean("isPinned");
        if (pinnedProject) {
            TextView pinned = Ui.badge(activity, "置顶", Ui.GOLD, Ui.SOFT_GOLD);
            stats.addView(pinned);
        }
        if (project.optJSONObject("activeBoost") != null) {
            TextView boosted = Ui.badge(activity, "限时置顶", Ui.PRIMARY_INK, Ui.PRIMARY_SOFT);
            LinearLayout.LayoutParams boostParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            if (pinnedProject) boostParams.leftMargin = Ui.dp(activity, 6);
            stats.addView(boosted, boostParams);
        }
        panel.addView(stats);
        return panel;
    }

    private void addStat(LinearLayout row, String value, String label) {
        TextView stat = Ui.text(activity, value + " " + label, 12, Ui.MUTED);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.rightMargin = Ui.dp(activity, 16);
        row.addView(stat, params);
    }

    private String compactCount(int value) {
        return value >= 10000 ? String.format(java.util.Locale.CHINA, "%.1f万", value / 10000f) : String.valueOf(value);
    }

    private static String readerUserId(MainActivity activity) {
        JSONObject user = activity.user();
        String id = user == null ? "" : user.optString("id");
        return id.isEmpty() ? "guest" : id;
    }

    static JSONObject readLastRead(MainActivity activity) {
        String raw = activity.getSharedPreferences(READER_PREFERENCES, Context.MODE_PRIVATE)
            .getString("last_" + readerUserId(activity), "");
        if (raw.isEmpty()) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    static void clearLastRead(MainActivity activity) {
        activity.getSharedPreferences(READER_PREFERENCES, Context.MODE_PRIVATE)
            .edit().remove("last_" + readerUserId(activity)).apply();
    }

    static JSONObject readReaderPosition(MainActivity activity, String projectId) {
        String raw = activity.getSharedPreferences(READER_PREFERENCES, Context.MODE_PRIVATE)
            .getString("pos_" + readerUserId(activity) + "_" + projectId, "");
        if (raw.isEmpty()) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    static void saveReaderPosition(
        MainActivity activity,
        String projectId,
        String projectName,
        String continuationId,
        int paragraph,
        int offset
    ) {
        try {
            JSONObject value = new JSONObject();
            value.put("projectId", projectId);
            value.put("projectName", projectName == null ? "" : projectName);
            value.put("continuationId", continuationId == null ? "" : continuationId);
            value.put("paragraph", Math.max(0, paragraph));
            value.put("offset", Math.max(0, offset));
            activity.getSharedPreferences(READER_PREFERENCES, Context.MODE_PRIVATE)
                .edit()
                .putString("pos_" + readerUserId(activity) + "_" + projectId, value.toString())
                .putString("last_" + readerUserId(activity), value.toString())
                .apply();
        } catch (Exception ignored) {
        }
    }

    private static void failOpeningSubmit(OpeningDraftSession draftSession, Button action, String message) {
        draftSession.resumeAfterSubmit();
        Ui.setBusy(action, false, "创建");
        Ui.toast(draftSession.activity, message);
    }

    private static void failContinuationSubmit(ContinuationDraftSession draftSession, Button submit, String message) {
        draftSession.resumeAfterSubmit();
        Ui.setBusy(submit, false, "提交");
        Ui.toast(draftSession.activity, message);
    }

    private void showCreateDialog() {
        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 20);
        form.setPadding(pad, 0, pad, 0);

        LinearLayout modes = Ui.row(activity);
        Button manual = Ui.button(activity, "手写", true);
        Button ai = Ui.button(activity, "AI 生成", false);
        modes.addView(manual, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
        LinearLayout.LayoutParams aiParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
        aiParams.leftMargin = Ui.dp(activity, 8);
        modes.addView(ai, aiParams);
        form.addView(modes);

        EditText title = Ui.input(activity, "小说标题", false);
        EditText opening = Ui.input(activity, "写下故事开头", true);
        opening.setFilters(new InputFilter[]{new InputFilter.LengthFilter(Ui.MAX_CONTINUATION_RAW_CHARS)});
        EditText requirement = Ui.input(activity, "描述题材、人物、气质和希望的开场", true);
        Button generate = Ui.button(activity, "生成标题与开头", false);
        TextView aiHint = Ui.text(activity, "AI 生成后仍可修改标题和开头，再正式创建。", 12, Ui.MUTED);
        TextView draftStatus = Ui.text(
            activity,
            openComposerOnLoad
                ? "正在读取带入的开篇草稿，账号草稿会自动同步，离线时保存在本机。"
                : "账号草稿会自动同步，离线时保存在本机。",
            12,
            Ui.MUTED
        );

        form.addView(Ui.label(activity, "标题"));
        form.addView(title);
        form.addView(Ui.label(activity, "开头"));
        form.addView(opening);
        form.addView(Ui.attachEffectiveWordCounter(activity, opening));
        form.addView(requirement);
        LinearLayout.LayoutParams generateParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        generateParams.topMargin = Ui.dp(activity, 10);
        form.addView(generate, generateParams);
        aiHint.setPadding(0, Ui.dp(activity, 8), 0, 0);
        form.addView(aiHint);
        draftStatus.setPadding(0, Ui.dp(activity, 10), 0, 0);
        form.addView(draftStatus);
        requirement.setVisibility(View.GONE);
        generate.setVisibility(View.GONE);
        aiHint.setVisibility(View.GONE);

        OpeningDraftSession draftSession = new OpeningDraftSession(
            activity,
            title,
            opening,
            requirement,
            draftStatus,
            manual,
            ai,
            generate,
            aiHint
        );

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("新建流浪小说")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("创建", null)
            .create();

        generate.setOnClickListener(view -> {
            String prompt = requirement.getText().toString().trim();
            if (prompt.isEmpty()) {
                Ui.toast(activity, "请先填写创作要求");
                return;
            }
            Ui.setBusy(generate, true, "生成标题与开头");
            activity.api().post("/ai/project-draft", ScreenTools.json("requirement", prompt), new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    title.setText(data.optString("title"));
                    opening.setText(data.optString("opening"));
                    Ui.setBusy(generate, false, "重新生成");
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(generate, false, "生成标题与开头");
                    Ui.toast(activity, message);
                }
            });
        });

        final String[] pendingRequestId = {""};
        final String[] pendingSignature = {""};
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String name = title.getText().toString().trim();
            String first = opening.getText().toString().trim();
            if (name.isEmpty() || first.isEmpty()) {
                Ui.toast(activity, "标题和开头不能为空");
                return;
            }
            if (Ui.countEffectiveChars(first) > Ui.MAX_CONTINUATION_EFFECTIVE_WORDS) {
                Ui.toast(activity, "开头正文有效字数（不含空白）不能超过 " + Ui.MAX_CONTINUATION_EFFECTIVE_WORDS + " 字");
                return;
            }
            String mode = draftSession.isAiMode() ? "ai" : "manual";
            String aiRequirement = draftSession.isAiMode() ? requirement.getText().toString().trim() : "";
            String signature = name + "\u0000" + mode + "\u0000" + first + "\u0000" + aiRequirement;
            if (pendingRequestId[0].isEmpty() || !signature.equals(pendingSignature[0])) {
                pendingSignature[0] = signature;
                pendingRequestId[0] = ScreenTools.newRequestId();
            }
            final String requestId = pendingRequestId[0];
            Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(action, true, "创建");
            JSONObject body = ScreenTools.json(
                "name", name,
                "openingMode", mode,
                "openingText", first,
                "aiRequirement", aiRequirement,
                "requestId", requestId
            );
            draftSession.prepareSubmit(() -> {
                if (!draftSession.version().isEmpty()) {
                    try {
                        body.put("ifVersion", draftSession.version());
                    } catch (Exception ignored2) {
                    }
                }
                activity.api().post("/projects", body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        draftSession.clearLocal();
                        dialog.dismiss();
                        WritingAwards.announceUnlocked(activity, data, "小说已创建");
                        loadProjects();
                        String id = data.optString("projectId");
                        if (!id.isEmpty()) activity.navigate(new NovelDetailScreen(activity, id));
                    }

                    @Override
                    public void onError(String message, int status) {
                        failOpeningSubmit(draftSession, action, message);
                    }

                    @Override
                    public void onError(String message, int status, JSONObject data) {
                        if (status == 0 || status >= 500) {
                            activity.api().get(
                                "/writing-drafts/opening?requestId=" + ScreenTools.encode(requestId),
                                new ApiClient.JsonCallback() {
                                    @Override
                                    public void onSuccess(JSONObject receipt) {
                                        String createdId = receipt.optString("publishedProjectId", "");
                                        if (!createdId.isEmpty()) {
                                            draftSession.clearLocal();
                                            dialog.dismiss();
                                            WritingAwards.announceUnlocked(activity, receipt, "小说已创建");
                                            loadProjects();
                                            activity.navigate(new NovelDetailScreen(activity, createdId));
                                        } else {
                                            failOpeningSubmit(draftSession, action, message);
                                        }
                                    }

                                    @Override
                                    public void onError(String receiptError, int receiptStatus) {
                                        failOpeningSubmit(draftSession, action, message);
                                    }
                                }
                            );
                        } else {
                            failOpeningSubmit(draftSession, action, message);
                        }
                    }
                });
            });
        }));
        dialog.setOnDismissListener(ignored -> draftSession.close());
        dialog.show();
        draftSession.start();
    }

    private void showFailure(String message) {
        if (host == null) return;
        host.removeAllViews();
        LinearLayout error = Ui.column(activity);
        error.setGravity(Gravity.CENTER);
        error.setPadding(Ui.dp(activity, 24), Ui.dp(activity, 24), Ui.dp(activity, 24), Ui.dp(activity, 24));
        error.addView(Ui.empty(activity, "项目大厅加载失败", message));
        Button retry = Ui.button(activity, "重新加载", true);
        retry.setOnClickListener(view -> {
            host.removeAllViews();
            host.addView(Ui.loading(activity));
            loadProjects();
        });
        error.addView(retry);
        host.addView(error);
    }

    private static JSONObject readLocalDraft(MainActivity activity, String key) {
        String raw = activity.getSharedPreferences(DRAFT_PREFERENCES, Context.MODE_PRIVATE)
            .getString(key, "");
        if (raw == null || raw.isBlank()) return null;
        try {
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static void writeLocalDraft(MainActivity activity, String key, JSONObject draft) {
        SharedPreferences.Editor editor = activity
            .getSharedPreferences(DRAFT_PREFERENCES, Context.MODE_PRIVATE)
            .edit();
        if (draft == null) editor.remove(key);
        else editor.putString(key, draft.toString());
        editor.apply();
    }

    private static long draftEpoch(JSONObject draft) {
        return draft == null ? 0L : draft.optLong("updatedAtEpochMs", 0L);
    }

    private static void put(JSONObject target, String key, Object value) {
        try {
            target.put(key, value);
        } catch (Exception ignored) {
        }
    }

    private static TextWatcher draftWatcher(Runnable changed) {
        return new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence value, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence value, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable value) {
                changed.run();
            }
        };
    }

    static final class OpeningDraftSession {
        private final MainActivity activity;
        private final EditText title;
        private final EditText opening;
        private final EditText requirement;
        private final TextView status;
        private final Button manual;
        private final Button ai;
        private final Button generate;
        private final TextView aiHint;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private final String ownerId;
        private final String localKey;
        private final Runnable localSave = this::saveLocal;
        private final Runnable cloudSave = this::syncCloud;
        private boolean aiMode;
        private boolean restoring = true;
        private boolean edited;
        private boolean submitted;
        private boolean dismissed;
        private boolean postInFlight;
        private boolean postQueued;
        private boolean conflictPaused;
        private String cloudVersion = "";
        private Runnable afterDrain;

        OpeningDraftSession(
            MainActivity activity,
            EditText title,
            EditText opening,
            EditText requirement,
            TextView status,
            Button manual,
            Button ai,
            Button generate,
            TextView aiHint
        ) {
            this.activity = activity;
            this.title = title;
            this.opening = opening;
            this.requirement = requirement;
            this.status = status;
            this.manual = manual;
            this.ai = ai;
            this.generate = generate;
            this.aiHint = aiHint;
            ownerId = activity.session().id;
            localKey = "opening_" + ownerId;

            TextWatcher watcher = draftWatcher(this::changed);
            title.addTextChangedListener(watcher);
            opening.addTextChangedListener(watcher);
            requirement.addTextChangedListener(watcher);
            manual.setOnClickListener(view -> setMode(false, true));
            ai.setOnClickListener(view -> setMode(true, true));
        }

        boolean isAiMode() {
            return aiMode;
        }

        void start() {
            if (!activity.session().ownsWorkspace(ownerId)) return;
            JSONObject local = readLocalDraft(activity, localKey);
            if (hasContent(local)) {
                apply(local);
                setStatus("已恢复本机草稿");
            }
            restoring = false;
            activity.api().get("/writing-drafts/opening", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    cloudVersion = data.optString("version", "");
                    if (dismissed || submitted || edited) return;
                    JSONObject cloud = data.optJSONObject("draft");
                    if (hasContent(cloud) && (
                        !hasContent(local) || draftEpoch(cloud) > draftEpoch(local)
                    )) {
                        apply(cloud);
                        JSONObject restored = snapshot();
                        put(restored, "updatedAtEpochMs", draftEpoch(cloud));
                        writeLocalDraft(activity, localKey, restored);
                        setStatus("已从账号恢复草稿");
                    } else if (hasContent(local) && (
                        !hasContent(cloud) || draftEpoch(local) > draftEpoch(cloud)
                    )) {
                        setStatus("本机草稿待同步");
                        syncCloud();
                    } else if (hasContent(local) || hasContent(cloud)) {
                        setStatus("草稿已同步");
                    }
                }

                @Override
                public void onError(String message, int statusCode) {
                    if (dismissed) return;
                    setStatus(hasContent(local) ? "已恢复本机草稿" : "离线时草稿将保存在本机");
                }
            });
        }

        void prepareSubmit(Runnable action) {
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            saveLocal();
            submitted = true;
            postQueued = false;
            afterDrain = action;
            if (!postInFlight) runAfterDrain();
        }

        void resumeAfterSubmit() {
            submitted = false;
            afterDrain = null;
            setStatus("创建失败，草稿仍已保存");
            if (!conflictPaused) handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        void clearLocal() {
            writeLocalDraft(activity, localKey, null);
        }

        String version() {
            return cloudVersion;
        }

        void close() {
            if (dismissed) return;
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            if (!submitted) {
                saveLocal();
                if (!conflictPaused) syncCloud();
            }
            dismissed = true;
        }

        private void setMode(boolean value, boolean recordChange) {
            aiMode = value;
            if (value) {
                ai.setTextColor(Ui.ON_PRIMARY);
                ai.setBackground(Ui.background(Ui.PRIMARY, Ui.PRIMARY, 3, activity));
                manual.setTextColor(Ui.TEXT);
                manual.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER_STRONG, 3, activity));
            } else {
                manual.setTextColor(Ui.ON_PRIMARY);
                manual.setBackground(Ui.background(Ui.PRIMARY, Ui.PRIMARY, 3, activity));
                ai.setTextColor(Ui.TEXT);
                ai.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER_STRONG, 3, activity));
            }
            int visibility = value ? View.VISIBLE : View.GONE;
            requirement.setVisibility(visibility);
            generate.setVisibility(visibility);
            aiHint.setVisibility(visibility);
            if (recordChange) changed();
        }

        private void changed() {
            if (restoring || submitted) return;
            edited = true;
            setStatus("已保存在本机");
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            handler.postDelayed(localSave, LOCAL_DRAFT_DELAY_MS);
            if (!conflictPaused) handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        private JSONObject snapshot() {
            JSONObject draft = new JSONObject();
            put(draft, "openingMode", aiMode ? "ai" : "manual");
            put(draft, "title", title.getText().toString());
            put(draft, "content", opening.getText().toString());
            put(draft, "aiRequirement", requirement.getText().toString());
            put(draft, "updatedAtEpochMs", System.currentTimeMillis());
            return draft;
        }

        private boolean hasContent(JSONObject draft) {
            return draft != null && (
                !draft.optString("title").isEmpty() ||
                !draft.optString("content").isEmpty() ||
                !draft.optString("aiRequirement").isEmpty()
            );
        }

        private void apply(JSONObject draft) {
            boolean previous = restoring;
            restoring = true;
            setMode("ai".equals(draft.optString("openingMode")), false);
            title.setText(draft.optString("title"));
            opening.setText(draft.optString("content"));
            requirement.setText(draft.optString("aiRequirement"));
            restoring = previous;
        }

        private void saveLocal() {
            JSONObject draft = snapshot();
            writeLocalDraft(activity, localKey, hasContent(draft) ? draft : null);
        }

        private void syncCloud() {
            handler.removeCallbacks(cloudSave);
            if (submitted || conflictPaused || !activity.session().ownsWorkspace(ownerId)) return;
            saveLocal();
            if (postInFlight) {
                postQueued = true;
                return;
            }
            postInFlight = true;
            JSONObject draft = snapshot();
            JSONObject body = ScreenTools.json(
                "openingMode", draft.optString("openingMode"),
                "title", draft.optString("title"),
                "content", draft.optString("content"),
                "aiRequirement", draft.optString("aiRequirement")
            );
            if (!cloudVersion.isEmpty()) {
                try {
                    body.put("ifVersion", cloudVersion);
                } catch (Exception ignored) {
                }
            }
            setStatus("正在同步…");
            activity.api().post("/writing-drafts/opening", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    cloudVersion = data.optString("version", cloudVersion);
                    if (!submitted && sameActiveDraft(draft, snapshot())) {
                        JSONObject cloud = data.optJSONObject("draft");
                        if (cloud != null) {
                            JSONObject stored = snapshot();
                            put(stored, "updatedAtEpochMs", draftEpoch(cloud));
                            writeLocalDraft(activity, localKey, stored);
                            setStatus("已同步到账号");
                        } else {
                            setStatus("账号草稿已清除");
                        }
                    }
                    finishPost();
                }

                @Override
                public void onError(String message, int statusCode) {
                    if (!submitted) setStatus("已保存在本机，联网后再同步");
                    finishPost();
                }

                @Override
                public void onError(String message, int statusCode, JSONObject data) {
                    if (statusCode == 409 && "OPENING_DRAFT_CHANGED".equals(data.optString("code"))) {
                        conflictPaused = true;
                        if (!submitted) {
                            setStatus("账号草稿已在其他设备更新，本机修改仅保存在本机");
                            Ui.toast(activity, "账号草稿已在其他设备更新，已保留本机内容");
                        }
                    } else if (!submitted) {
                        setStatus("已保存在本机，联网后再同步");
                    }
                    finishPost();
                }
            });
        }

        private boolean sameActiveDraft(JSONObject first, JSONObject second) {
            return first.optString("openingMode").equals(second.optString("openingMode")) &&
                first.optString("title").equals(second.optString("title")) &&
                first.optString("content").equals(second.optString("content")) &&
                first.optString("aiRequirement").equals(second.optString("aiRequirement"));
        }

        private void finishPost() {
            postInFlight = false;
            if (submitted) {
                postQueued = false;
                runAfterDrain();
            } else if (postQueued) {
                postQueued = false;
                syncCloud();
            }
        }

        private void runAfterDrain() {
            Runnable action = afterDrain;
            afterDrain = null;
            if (action != null && activity.session().ownsWorkspace(ownerId)) action.run();
        }

        private void setStatus(String text) {
            if (!dismissed) status.setText(text);
        }
    }

    static final class ContinuationDraftSession {
        private final MainActivity activity;
        private final String projectId;
        private final EditText contentInput;
        private final TextView status;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private final String ownerId;
        private final String localKey;
        private final Runnable localSave = this::saveLocal;
        private final Runnable cloudSave = this::syncCloud;
        private boolean restoring = true;
        private boolean edited;
        private boolean submitted;
        private boolean dismissed;
        private boolean postInFlight;
        private boolean postQueued;
        private boolean conflictPaused;
        private String cloudVersion = "";
        private Runnable afterDrain;

        ContinuationDraftSession(
            MainActivity activity,
            String projectId,
            EditText contentInput,
            TextView status
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.contentInput = contentInput;
            this.status = status;
            ownerId = activity.session().id;
            localKey = "continuation_" + ownerId + "_" + projectId;
            contentInput.addTextChangedListener(draftWatcher(this::changed));
        }

        void start() {
            if (!activity.session().ownsWorkspace(ownerId)) return;
            JSONObject local = readLocalDraft(activity, localKey);
            if (hasContent(local)) {
                apply(local);
                setStatus("已恢复本机草稿");
            }
            restoring = false;
            activity.api().get("/projects/" + projectId + "/draft", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    cloudVersion = data.optString("version", "");
                    if (dismissed || submitted || edited) return;
                    JSONObject cloud = data.optJSONObject("draft");
                    if (hasContent(cloud) && (
                        !hasContent(local) || draftEpoch(cloud) > draftEpoch(local)
                    )) {
                        apply(cloud);
                        JSONObject restored = snapshot();
                        put(restored, "updatedAtEpochMs", draftEpoch(cloud));
                        writeLocalDraft(activity, localKey, restored);
                        setStatus("已从账号恢复草稿");
                    } else if (hasContent(local) && (
                        !hasContent(cloud) || draftEpoch(local) > draftEpoch(cloud)
                    )) {
                        setStatus("本机草稿待同步");
                        syncCloud();
                    } else if (hasContent(local) || hasContent(cloud)) {
                        setStatus("草稿已同步");
                    }
                }

                @Override
                public void onError(String message, int statusCode) {
                    if (dismissed) return;
                    setStatus(hasContent(local) ? "已恢复本机草稿" : "离线时草稿将保存在本机");
                }
            });
        }

        void prepareSubmit(Runnable action) {
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            saveLocal();
            submitted = true;
            postQueued = false;
            afterDrain = action;
            if (!postInFlight) runAfterDrain();
        }

        void resumeAfterSubmit() {
            submitted = false;
            afterDrain = null;
            setStatus("提交失败，草稿仍已保存");
            if (!conflictPaused) handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        void clearLocal() {
            writeLocalDraft(activity, localKey, null);
        }

        String version() {
            return cloudVersion;
        }

        void noteConflict() {
            conflictPaused = true;
            setStatus("账号草稿已在其他设备更新，本次内容保留在本机");
        }

        void close() {
            if (dismissed) return;
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            if (!submitted) {
                saveLocal();
                if (!conflictPaused) syncCloud();
            }
            dismissed = true;
        }

        private void changed() {
            if (restoring || submitted) return;
            edited = true;
            setStatus("已保存在本机");
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            handler.postDelayed(localSave, LOCAL_DRAFT_DELAY_MS);
            if (!conflictPaused) handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        private JSONObject snapshot() {
            JSONObject draft = new JSONObject();
            put(draft, "content", contentInput.getText().toString());
            put(draft, "updatedAtEpochMs", System.currentTimeMillis());
            return draft;
        }

        private boolean hasContent(JSONObject draft) {
            return draft != null && !draft.optString("content").isEmpty();
        }

        private String fingerprint(JSONObject draft) {
            return draft == null ? "" : draft.optString("content");
        }

        private void apply(JSONObject draft) {
            boolean previous = restoring;
            restoring = true;
            contentInput.setText(draft.optString("content"));
            contentInput.setSelection(contentInput.length());
            restoring = previous;
        }

        private void saveLocal() {
            JSONObject draft = snapshot();
            writeLocalDraft(activity, localKey, hasContent(draft) ? draft : null);
        }

        private void syncCloud() {
            handler.removeCallbacks(cloudSave);
            if (submitted || conflictPaused || !activity.session().ownsWorkspace(ownerId)) return;
            saveLocal();
            if (postInFlight) {
                postQueued = true;
                return;
            }
            postInFlight = true;
            JSONObject draft = snapshot();
            JSONObject body = ScreenTools.json("content", draft.optString("content"));
            if (!cloudVersion.isEmpty()) {
                try {
                    body.put("ifVersion", cloudVersion);
                } catch (Exception ignored) {
                }
            }
            activity.api().post(
                "/projects/" + projectId + "/draft",
                body,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        cloudVersion = data.optString("version", cloudVersion);
                        if (!submitted && fingerprint(draft).equals(fingerprint(snapshot()))) {
                            JSONObject cloud = data.optJSONObject("draft");
                            if (cloud != null) {
                                JSONObject stored = snapshot();
                                put(stored, "updatedAtEpochMs", draftEpoch(cloud));
                                writeLocalDraft(activity, localKey, stored);
                                setStatus("已同步到账号");
                            } else {
                                setStatus("账号草稿已清除");
                            }
                        }
                        finishPost();
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        if (!submitted) setStatus("已保存在本机，联网后再同步");
                        finishPost();
                    }

                    @Override
                    public void onError(String message, int statusCode, JSONObject data) {
                        if (statusCode == 409 && "CONTINUATION_DRAFT_CHANGED".equals(data.optString("code"))) {
                            conflictPaused = true;
                            if (!submitted) {
                                setStatus("账号草稿已在其他设备更新，本机修改仅保存在本机");
                                Ui.toast(activity, "账号草稿已在其他设备更新，已保留本机内容");
                            }
                        } else if (!submitted) {
                            setStatus("已保存在本机，联网后再同步");
                        }
                        finishPost();
                    }
                }
            );
            setStatus("正在同步…");
        }

        private void finishPost() {
            postInFlight = false;
            if (submitted) {
                postQueued = false;
                runAfterDrain();
            } else if (postQueued) {
                postQueued = false;
                syncCloud();
            }
        }

        private void runAfterDrain() {
            Runnable action = afterDrain;
            afterDrain = null;
            if (action != null && activity.session().ownsWorkspace(ownerId)) action.run();
        }

        private void setStatus(String text) {
            if (!dismissed) status.setText(text);
        }
    }

    static final class NovelDetailScreen implements AppScreen {
        private final MainActivity activity;
        private final String projectId;
        private final boolean openWriterOnLoad;
        private FrameLayout host;
        private JSONObject project;
        private boolean writerOpened;
        private boolean legacyNoteOpen;
        private static final int DETAIL_GROUP_SIZE = 10;
        private String focusContinuationId = "";
        private boolean focusLastContinuation;
        private boolean detailPreferLatest;
        private boolean detailGroupInitialized;
        private int detailGroupIndex;
        private boolean detailScrollToLatest;

        NovelDetailScreen(MainActivity activity, String projectId) {
            this(activity, projectId, false);
        }

        NovelDetailScreen(
            MainActivity activity,
            String projectId,
            boolean openWriterOnLoad
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.openWriterOnLoad = openWriterOnLoad;
        }

        /** 接力广场「去接力」：打开作品详情并定位到最后一段，绝不自动调用 /claim 锁笔。 */
        static NovelDetailScreen focusLast(MainActivity activity, String projectId) {
            NovelDetailScreen screen = new NovelDetailScreen(activity, projectId);
            screen.focusLastContinuation = true;
            return screen;
        }

        /** 接力广场「读这一段」：打开作品详情并定位高亮指定段落。 */
        static NovelDetailScreen focusContinuation(
            MainActivity activity,
            String projectId,
            String continuationId
        ) {
            NovelDetailScreen screen = new NovelDetailScreen(activity, projectId);
            screen.focusContinuationId = continuationId == null ? "" : continuationId;
            return screen;
        }

        @Override
        public String title() {
            return project == null ? "小说详情" : project.optString("name", "小说详情");
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_NOVEL;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#project-" + projectId;
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            host.addView(Ui.loading(activity));
            load();
            return host;
        }

        private void load() {
            activity.api().get("/projects/" + projectId, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    project = data.optJSONObject("project");
                    render();
                }

                @Override
                public void onError(String message, int status) {
                    if (status == 404) {
                        JSONObject last = readLastRead(activity);
                        if (last != null && projectId.equals(last.optString("projectId"))) {
                            clearLastRead(activity);
                        }
                    }
                    host.removeAllViews();
                    LinearLayout failure = Ui.column(activity);
                    failure.setPadding(Ui.dp(activity, 20), Ui.dp(activity, 34), Ui.dp(activity, 20), Ui.dp(activity, 20));
                    failure.addView(Ui.empty(activity, "小说读取失败", message));
                    Button retry = Ui.button(activity, "重新加载", true);
                    retry.setOnClickListener(view -> {
                        host.removeAllViews();
                        host.addView(Ui.loading(activity));
                        load();
                    });
                    failure.addView(retry, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                    ));
                    host.addView(failure);
                }
            });
        }

        private void render() {
            if (project == null || host == null) return;
            host.removeAllViews();
            LinearLayout page = Ui.page(activity, 16, 30);

            LinearLayout header = Ui.panel(activity);
            header.addView(Ui.heading(activity, project.optString("name"), 23));
            boolean complete = "completed".equals(project.optString("status"));
            String writer = ScreenTools.string(project, "currentWriterName");
            String lockExpiresAt = ScreenTools.string(project, "lockExpiresAt");
            String lockShort = lockExpiresAt.length() >= 16 ? lockExpiresAt.substring(5, 16) : lockExpiresAt;
            TextView meta = Ui.text(
                activity,
                "创建者 " + project.optString("creatorName") + "  ·  "
                    + (complete ? "已完成" : (writer.isEmpty() ? "等待续写" : writer + " 正在续写" + (lockShort.isEmpty() ? "" : "（至 " + lockShort + "）"))),
                13,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 8), 0, Ui.dp(activity, 14));
            header.addView(meta);

            String creatorId = ScreenTools.string(project, "creatorId");
            TextView subscriptionMeta = Ui.text(
                activity,
                project.optInt("subscriberCount") + " 人追更",
                12,
                Ui.MUTED
            );
            subscriptionMeta.setPadding(0, 0, 0, Ui.dp(activity, 10));
            header.addView(subscriptionMeta);
            addBoostSection(header);
            if (!creatorId.isEmpty()) {
                Button creatorProfile = Ui.button(activity, "查看创建者主页", false);
                LinearLayout.LayoutParams creatorParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 42)
                );
                creatorParams.bottomMargin = Ui.dp(activity, 8);
                header.addView(creatorProfile, creatorParams);
                creatorProfile.setOnClickListener(view -> activity.navigate(
                    new CreatorCommunityScreen.CreatorDetailScreen(activity, creatorId)
                ));
            }

            LinearLayout tools = Ui.row(activity);
            Button read = Ui.button(activity, "沉浸阅读", true);
            read.setOnClickListener(view -> activity.navigate(new ReaderScreen(activity, project)));
            tools.addView(read);
            Button export = Ui.button(activity, "导出", false);
            LinearLayout.LayoutParams toolParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 44)
            );
            toolParams.leftMargin = Ui.dp(activity, 8);
            tools.addView(export, toolParams);
            export.setOnClickListener(view -> exportProject());
            Button collaborate = Ui.button(activity, "协作室", false);
            LinearLayout.LayoutParams collaborationParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 44)
            );
            collaborationParams.leftMargin = Ui.dp(activity, 8);
            tools.addView(collaborate, collaborationParams);
            collaborate.setOnClickListener(view -> activity.navigate(
                new CollaborationScreen(activity, projectId, project.optString("name"))
            ));
            header.addView(tools);
            String viewerId = activity.user() == null
                ? ""
                : activity.user().optString("id");
            if (!viewerId.equals(creatorId)) {
                boolean subscribed = project.optBoolean("isSubscribed");
                Button subscription = Ui.button(
                    activity,
                    subscribed ? "已追更 · 取消" : "追更这部小说",
                    !subscribed
                );
                LinearLayout.LayoutParams subscriptionParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 44)
                );
                subscriptionParams.topMargin = Ui.dp(activity, 8);
                header.addView(subscription, subscriptionParams);
                subscription.setOnClickListener(view ->
                    toggleSubscription(subscription, subscribed)
                );
            }
            page.addView(header);

            String legacyWbTitle = project.optString("legacyWorldbookTitle", "").trim();
            String legacyWbNote = project.optString("legacyWorldbookNote", "").trim();
            if (!legacyWbNote.isEmpty()) {
                page.addView(Ui.space(activity, 12));
                page.addView(buildLegacyWorldbookNote(legacyWbTitle, legacyWbNote));
            }

            page.addView(Ui.sectionTitle(activity, "接力操作"));
            LinearLayout actions = Ui.panel(activity);
            buildActions(actions, complete);
            page.addView(actions);

            page.addView(Ui.sectionTitle(activity, "正文"));
            JSONArray lines = ScreenTools.array(project, "continuations");
            String userId = activity.user() == null ? "" : activity.user().optString("id");
            int groupCount = Math.max(1, (lines.length() + DETAIL_GROUP_SIZE - 1) / DETAIL_GROUP_SIZE);
            if (!detailGroupInitialized) {
                int targetIndex = 0;
                if (!focusContinuationId.isEmpty()) {
                    for (int idx = 0; idx < lines.length(); idx++) {
                        JSONObject item = lines.optJSONObject(idx);
                        if (item != null && focusContinuationId.equals(item.optString("id"))) {
                            targetIndex = idx;
                            break;
                        }
                    }
                    detailGroupIndex = targetIndex / DETAIL_GROUP_SIZE;
                } else if (focusLastContinuation || detailPreferLatest) {
                    detailGroupIndex = groupCount - 1;
                } else {
                    detailGroupIndex = 0;
                }
                detailGroupInitialized = true;
                detailPreferLatest = false;
            }
            detailGroupIndex = Math.max(0, Math.min(groupCount - 1, detailGroupIndex));
            int groupStart = detailGroupIndex * DETAIL_GROUP_SIZE;
            int groupEnd = Math.min(lines.length(), groupStart + DETAIL_GROUP_SIZE);
            boolean grouped = lines.length() > DETAIL_GROUP_SIZE;
            if (grouped) {
                page.addView(buildDetailGroupNavigator(groupIndexChoice -> {
                    detailGroupIndex = groupIndexChoice;
                    render();
                }, true));
            }
            View focusTarget = null;
            View lastParagraph = null;
            for (int i = groupStart; i < groupEnd; i++) {
                JSONObject line = lines.optJSONObject(i);
                if (line == null) continue;
                LinearLayout paragraph = Ui.panel(activity);
                LinearLayout byline = Ui.row(activity);
                LinearLayout authorGroup = Ui.column(activity);
                int revisionCount = line.optInt("revisionCount");
                TextView author = Ui.heading(
                    activity,
                    "第 " + (i + 1) + " 段 · " + line.optString("authorName") +
                        (revisionCount > 0 ? " · 修订 " + revisionCount : ""),
                    13
                );
                String authorId = ScreenTools.string(line, "authorId");
                if (!authorId.isEmpty()) {
                    author.setTextColor(Ui.PRIMARY);
                    author.setClickable(true);
                    author.setFocusable(true);
                    author.setOnClickListener(view -> activity.navigate(
                        new CreatorCommunityScreen.CreatorDetailScreen(activity, authorId)
                    ));
                }
                authorGroup.addView(author);
                JSONObject authorAward = line.optJSONObject("authorAward");
                JSONObject authorPracticeTitle = line.optJSONObject("authorPracticeTitle");
                boolean hasAward = authorAward != null && !authorAward.optString("title").isEmpty();
                boolean hasPracticeTitle = authorPracticeTitle != null
                    && !authorPracticeTitle.optString("title").trim().isEmpty();
                if (hasAward || hasPracticeTitle) {
                    LinearLayout pillRow = Ui.row(activity);
                    if (hasAward) {
                        pillRow.addView(WritingAwards.awardBadge(activity, authorAward));
                    }
                    if (hasPracticeTitle) {
                        TextView practicePill = Ui.practiceTitleBadge(activity, authorPracticeTitle);
                        LinearLayout.LayoutParams practiceParams = new LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                        );
                        if (hasAward) practiceParams.leftMargin = Ui.dp(activity, 6);
                        pillRow.addView(practicePill, practiceParams);
                    }
                    HorizontalScrollView pillScroll = new HorizontalScrollView(activity);
                    pillScroll.setHorizontalScrollBarEnabled(false);
                    pillScroll.setFillViewport(true);
                    pillScroll.addView(pillRow, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    ));
                    LinearLayout.LayoutParams pillScrollParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    pillScrollParams.topMargin = Ui.dp(activity, 4);
                    authorGroup.addView(pillScroll, pillScrollParams);
                }
                byline.addView(authorGroup, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                boolean own = userId.equals(line.optString("authorId"));
                boolean lastLine = i == lines.length() - 1;
                // 与后端一致：管理员可删任意段；普通作者只能删除自己最后一段（首段不可删）。
                boolean canDelete = activity.isAdmin()
                    || (own && lastLine && i > 0 && !complete);
                if (canDelete) {
                    Button delete = Ui.dangerButton(activity, "删除");
                    final int segmentSeq = i + 1;
                    delete.setOnClickListener(view -> {
                        String raw = line.optString("content").replace('\n', ' ').trim();
                        String excerpt = raw.length() > 46 ? raw.substring(0, 46) + "…" : raw;
                        String message = "《" + project.optString("name") + "》第 " + segmentSeq + " 段\n"
                            + "作者：" + line.optString("authorName", "已删除用户") + "\n"
                            + "节选：" + excerpt + "\n\n删除后无法恢复，确定删除这一段？";
                        Ui.confirm(
                            activity,
                            "删除第 " + segmentSeq + " 段",
                            message,
                            "删除",
                            () -> deleteContinuation(line.optString("id"), delete)
                        );
                    });
                    byline.addView(delete, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 38)
                    ));
                }
                paragraph.addView(byline);

                String lineContent = line.optString("content");
                TextView content = Ui.text(activity, lineContent, 16, Ui.TEXT);
                content.setLineSpacing(Ui.dp(activity, 7), 1f);
                content.setPadding(0, Ui.dp(activity, 12), 0, 0);
                paragraph.addView(content);

                JSONObject giftSummary = line.optJSONObject("giftSummary");
                int giftTotalCount = giftSummary == null ? 0 : giftSummary.optInt("totalCount");
                if (giftSummary != null && giftTotalCount > 0) {
                    final String giftContinuationId = line.optString("id");
                    LinearLayout giftBar = Ui.row(activity);
                    giftBar.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
                    int giftPad = Ui.dp(activity, 10);
                    giftBar.setPadding(giftPad, Ui.dp(activity, 8), giftPad, Ui.dp(activity, 8));
                    giftBar.setClickable(true);
                    giftBar.setFocusable(true);
                    giftBar.addView(Ui.badge(activity, "文房赞赏", Ui.GOLD, Ui.SOFT_GOLD));
                    TextView giftSummaryText = Ui.text(
                        activity,
                        giftSummaryLine(giftSummary, giftTotalCount),
                        12,
                        Ui.TEXT
                    );
                    LinearLayout.LayoutParams giftSummaryParams = new LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                    );
                    giftSummaryParams.leftMargin = Ui.dp(activity, 8);
                    giftBar.addView(giftSummaryText, giftSummaryParams);
                    TextView giftMore = Ui.text(activity, "明细 ▸", 12, Ui.GOLD);
                    giftMore.setPadding(Ui.dp(activity, 8), 0, 0, 0);
                    giftBar.addView(giftMore);
                    LinearLayout.LayoutParams giftBarParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    giftBarParams.topMargin = Ui.dp(activity, 12);
                    giftBar.setOnClickListener(view -> showGiftDetailDialog(giftContinuationId));
                    paragraph.addView(giftBar, giftBarParams);
                }

                LinearLayout lineActions = Ui.row(activity);
                LinearLayout.LayoutParams lineActionsParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                lineActionsParams.topMargin = Ui.dp(activity, 12);
                int commentCount = line.optInt("commentCount");
                Button comments = Ui.button(
                    activity,
                    commentCount > 0 ? "评论 " + commentCount : "写评论",
                    false
                );
                comments.setOnClickListener(view -> activity.navigate(
                    new ParagraphCommentsScreen(
                        activity,
                        projectId,
                        line.optString("id"),
                        project.optString("name")
                    )
                ));
                boolean showRevise = own || activity.isAdmin() || revisionCount > 0;
                lineActions.addView(comments, new LinearLayout.LayoutParams(
                    0, Ui.dp(activity, 40), 1
                ));
                if (showRevise) {
                    Button revise = Ui.button(
                        activity,
                        own || activity.isAdmin()
                            ? (revisionCount > 0 ? "修订 · " + revisionCount : "修订本段")
                            : "版本记录 " + revisionCount,
                        false
                    );
                    LinearLayout.LayoutParams reviseParams = new LinearLayout.LayoutParams(
                        0, Ui.dp(activity, 40), 1
                    );
                    reviseParams.leftMargin = Ui.dp(activity, 8);
                    lineActions.addView(revise, reviseParams);
                    revise.setOnClickListener(view -> activity.navigate(
                        new ContinuationRevisionScreen(
                            activity,
                            projectId,
                            line.optString("id"),
                            project.optString("name")
                        )
                    ));
                }
                if (!own && activity.isLoggedIn()) {
                    final String giftTargetId = line.optString("id");
                    Button gift = Ui.button(activity, "赠礼", false);
                    LinearLayout.LayoutParams giftParams = new LinearLayout.LayoutParams(
                        0, Ui.dp(activity, 40), 1
                    );
                    giftParams.leftMargin = Ui.dp(activity, 8);
                    lineActions.addView(gift, giftParams);
                    gift.setOnClickListener(view -> activity.requireLogin(
                        () -> showGiftSendDialog(giftTargetId)
                    ));
                }
                paragraph.addView(lineActions, lineActionsParams);
                page.addView(paragraph);
                page.addView(Ui.space(activity, 10));
                lastParagraph = paragraph;
                if (
                    !focusContinuationId.isEmpty() &&
                    focusContinuationId.equals(line.optString("id"))
                ) {
                    focusTarget = paragraph;
                }
            }
            if (grouped) {
                page.addView(buildDetailGroupNavigator(groupIndexChoice -> {
                    detailGroupIndex = groupIndexChoice;
                    render();
                }, false));
            }
            ScrollView scroll = Ui.scroll(activity, page);
            host.addView(scroll);
            View focusView = focusTarget != null
                ? focusTarget
                : (focusLastContinuation ? lastParagraph : null);
            if (focusView != null) {
                final View focus = focusView;
                scroll.post(() -> {
                    scroll.smoothScrollTo(0, Math.max(0, focus.getTop() - Ui.dp(activity, 24)));
                    android.graphics.drawable.Drawable original = focus.getBackground();
                    focus.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 4, activity));
                    focus.postDelayed(() -> focus.setBackground(original), 2600L);
                });
            }
            if (detailScrollToLatest && grouped) {
                detailScrollToLatest = false;
                scroll.post(() -> scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN)));
            } else if (detailScrollToLatest) {
                detailScrollToLatest = false;
            }
            // 只定位一次：评论 / 续写后刷新详情不再重复跳回并闪烁旧段落。
            focusContinuationId = "";
            focusLastContinuation = false;
            String currentWriterId = ScreenTools.string(project, "currentWriterId");
            String activeUserId = activity.user() == null ? "" : activity.user().optString("id");
            if (
                openWriterOnLoad &&
                !writerOpened &&
                "in_progress".equals(project.optString("status")) &&
                !activeUserId.isEmpty() &&
                activeUserId.equals(currentWriterId)
            ) {
                writerOpened = true;
                host.post(this::showContinueDialog);
            }
        }

        private void addBoostSection(LinearLayout header) {
            if (project == null) return;
            JSONObject activeBoost = project.optJSONObject("activeBoost");
            String cooldownUntil = ScreenTools.string(project, "boostCooldownUntil");
            if (activeBoost != null) {
                String boosterName = activeBoost.optString("boosterName", "").trim();
                if (boosterName.isEmpty()) boosterName = "书友";
                String expiresAt = ScreenTools.shortDate(activeBoost.optString("expiresAt"));
                LinearLayout info = Ui.column(activity);
                info.setBackground(Ui.leftAccentCard(Ui.SURFACE, Ui.PRIMARY_LINE, Ui.PRIMARY, activity));
                info.setPadding(Ui.dp(activity, 10), Ui.dp(activity, 8), Ui.dp(activity, 10), Ui.dp(activity, 8));
                LinearLayout infoRow = Ui.row(activity);
                infoRow.addView(Ui.badge(activity, "限时置顶中", Ui.PRIMARY_INK, Ui.PRIMARY_SOFT));
                TextView boostText = Ui.text(
                    activity,
                    "由 " + boosterName + " 助力" + (expiresAt.isEmpty() ? "" : " · 至 " + expiresAt),
                    12,
                    Ui.TEXT
                );
                LinearLayout.LayoutParams boostTextParams = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                );
                boostTextParams.leftMargin = Ui.dp(activity, 8);
                infoRow.addView(boostText, boostTextParams);
                info.addView(infoRow);
                LinearLayout.LayoutParams infoParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                infoParams.bottomMargin = Ui.dp(activity, 8);
                header.addView(info, infoParams);
            } else if (!cooldownUntil.isEmpty()) {
                TextView cooldown = Ui.text(
                    activity,
                    "上次限时置顶刚结束，冷却至 " + ScreenTools.shortDate(cooldownUntil) + "，暂不可再次置顶",
                    12,
                    Ui.MUTED
                );
                cooldown.setPadding(0, 0, 0, Ui.dp(activity, 8));
                header.addView(cooldown);
            }
            if ("in_progress".equals(project.optString("status")) && activeBoost == null) {
                Button boost = Ui.button(activity, "墨滴置顶", false);
                LinearLayout.LayoutParams boostParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                boostParams.bottomMargin = Ui.dp(activity, 8);
                header.addView(boost, boostParams);
                boost.setOnClickListener(view -> activity.requireLogin(this::showBoostDialog));
            }
        }

        private void showBoostDialog() {
            LinearLayout holder = Ui.column(activity);
            int pad = Ui.dp(activity, 20);
            holder.setPadding(pad, Ui.dp(activity, 12), pad, 0);
            holder.addView(Ui.text(activity, "当前墨滴：" + activity.inkBalance(), 14, Ui.TEXT));

            JSONObject activeBoost = project == null ? null : project.optJSONObject("activeBoost");
            String cooldownUntil = ScreenTools.string(project, "boostCooldownUntil");
            String blockedReason = "";
            if (activeBoost != null) {
                blockedReason = "该作品当前正在限时置顶中，暂不可叠加续期。";
            } else if (!cooldownUntil.isEmpty()) {
                blockedReason = "该作品刚结束限时置顶，冷却至 "
                    + ScreenTools.shortDate(cooldownUntil) + "，暂不可再次置顶。";
            }
            if (!blockedReason.isEmpty()) {
                TextView reason = Ui.text(activity, blockedReason, 12, Ui.MUTED);
                reason.setPadding(0, Ui.dp(activity, 8), 0, 0);
                holder.addView(reason);
            }
            TextView hint = Ui.text(
                activity,
                "置顶期间作品会优先展示在项目大厅，消耗的墨滴不会退还。",
                12,
                Ui.MUTED
            );
            hint.setPadding(0, Ui.dp(activity, 8), 0, 0);
            holder.addView(hint);

            final String[] tierKeys = {"boost_24h", "boost_72h"};
            final String[] tierLabels = {
                "限时置顶 · 24 小时（80 墨滴）",
                "限时置顶 · 72 小时（200 墨滴）"
            };
            final boolean canBoost = blockedReason.isEmpty();
            final Button[] tierButtons = new Button[tierKeys.length];

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("墨滴置顶")
                .setView(Ui.scroll(activity, holder))
                .setNegativeButton("关闭", null)
                .create();

            for (int i = 0; i < tierKeys.length; i++) {
                final String tierKey = tierKeys[i];
                final String label = tierLabels[i];
                Button tier = Ui.button(activity, label, i == 0);
                tier.setEnabled(canBoost);
                tier.setAlpha(canBoost ? 1f : 0.56f);
                LinearLayout.LayoutParams tierParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                );
                tierParams.topMargin = Ui.dp(activity, 10);
                tier.setOnClickListener(view -> {
                    Ui.setBusy(tier, true, label);
                    for (int j = 0; j < tierButtons.length; j++) {
                        Button other = tierButtons[j];
                        if (other != null && other != tier) {
                            other.setEnabled(false);
                            other.setAlpha(0.56f);
                        }
                    }
                    activity.api().boostProject(projectId, tierKey, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, "限时置顶已开启");
                            load();
                            activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                        }

                        @Override
                        public void onError(String message, int status) {
                            restoreBoostButtons(tierButtons, tier, label, canBoost);
                            Ui.toast(activity, message);
                        }

                        @Override
                        public void onError(String message, int status, JSONObject data) {
                            restoreBoostButtons(tierButtons, tier, label, canBoost);
                            String text = message == null ? "" : message;
                            if (status == 409 && data != null) {
                                String until = ScreenTools.shortDate(ScreenTools.string(data, "cooldownUntil"));
                                if (!until.isEmpty()) text = text + "（冷却至 " + until + "）";
                            }
                            Ui.toast(activity, text);
                        }
                    });
                });
                tierButtons[i] = tier;
                holder.addView(tier, tierParams);
            }
            dialog.show();
        }

        private static void restoreBoostButtons(Button[] buttons, Button clicked, String label, boolean enabled) {
            Ui.setBusy(clicked, false, label);
            for (int i = 0; i < buttons.length; i++) {
                Button button = buttons[i];
                if (button == null) continue;
                button.setEnabled(enabled);
                button.setAlpha(enabled ? 1f : 0.56f);
            }
        }

        private void showGiftSendDialog(String continuationId) {
            final int balance = activity.inkBalance();
            LinearLayout holder = Ui.column(activity);
            int pad = Ui.dp(activity, 20);
            holder.setPadding(pad, Ui.dp(activity, 12), pad, 0);
            holder.addView(Ui.text(activity, "当前墨滴：" + balance, 14, Ui.TEXT));

            final String[] giftKeys = {
                "gift_ink_drop", "gift_green_lamp", "gift_vermilion_seal", "gift_pine_inkstone"
            };
            final String[] giftLabels = {"一滴墨", "青灯伴读", "朱砂嘉印", "松烟古砚"};
            final String[] giftBadges = {"墨", "灯", "印", "砚"};
            final int[] giftCosts = {10, 30, 60, 120};
            final int[] giftReturns = {5, 15, 30, 60};
            final int[] selected = {balance >= giftCosts[0] ? 0 : -1};
            final LinearLayout[] cardViews = new LinearLayout[giftKeys.length];
            Runnable renderSelection = () -> {
                for (int i = 0; i < cardViews.length; i++) {
                    LinearLayout card = cardViews[i];
                    if (card == null) continue;
                    boolean active = selected[0] == i;
                    card.setBackground(Ui.background(
                        active ? Ui.PRIMARY_SOFT : Ui.FIELD,
                        active ? Ui.PRIMARY_LINE : Ui.BORDER,
                        3,
                        activity
                    ));
                }
            };

            LinearLayout cards = Ui.column(activity);
            for (int i = 0; i < giftKeys.length; i++) {
                final int index = i;
                boolean affordable = balance >= giftCosts[i];
                LinearLayout card = Ui.column(activity);
                int cardPad = Ui.dp(activity, 10);
                card.setPadding(cardPad, Ui.dp(activity, 8), cardPad, Ui.dp(activity, 8));
                LinearLayout top = Ui.row(activity);
                top.addView(Ui.badge(activity, giftBadges[i], Ui.GOLD, Ui.SOFT_GOLD));
                TextView name = Ui.heading(activity, giftLabels[i], 14);
                LinearLayout.LayoutParams nameParams = new LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1
                );
                nameParams.leftMargin = Ui.dp(activity, 8);
                top.addView(name, nameParams);
                top.addView(Ui.text(
                    activity,
                    affordable ? "选择" : "墨滴不足",
                    12,
                    affordable ? Ui.PRIMARY_INK : Ui.RED
                ));
                card.addView(top);
                TextView cost = Ui.text(
                    activity,
                    "消耗 " + giftCosts[i] + " 墨滴 · 作者获赠 " + giftReturns[i] + " 墨滴（50% 回馈）",
                    12,
                    Ui.MUTED
                );
                cost.setPadding(0, Ui.dp(activity, 6), 0, 0);
                card.addView(cost);
                card.setClickable(true);
                card.setFocusable(true);
                card.setEnabled(affordable);
                card.setAlpha(affordable ? 1f : 0.56f);
                if (affordable) {
                    card.setOnClickListener(view -> {
                        selected[0] = index;
                        renderSelection.run();
                    });
                }
                LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                cardParams.topMargin = Ui.dp(activity, 8);
                cards.addView(card, cardParams);
                cardViews[i] = card;
            }
            renderSelection.run();
            holder.addView(cards);

            holder.addView(Ui.label(activity, "赠言（可选）"));
            EditText messageInput = Ui.input(activity, "写一句想对作者说的话（120 字内）", true);
            messageInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
            messageInput.setMinLines(2);
            holder.addView(messageInput);

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("赠予文房礼物")
                .setView(Ui.scroll(activity, holder))
                .setNegativeButton("取消", null)
                .setPositiveButton("赠送", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                Button submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                if (selected[0] < 0) {
                    Ui.toast(activity, "墨滴不足，暂无可赠送的礼物");
                    return;
                }
                final String giftKey = giftKeys[selected[0]];
                final String giftLabel = giftLabels[selected[0]];
                final String giftMessage = messageInput.getText().toString().trim();
                Ui.setBusy(submit, true, "赠送");
                activity.api().sendContinuationGift(
                    continuationId,
                    giftKey,
                    giftMessage,
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, "已赠予「" + giftLabel + "」");
                            load();
                            activity.setInkBalance(data.optInt("inkBalance", activity.inkBalance()));
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(submit, false, "赠送");
                            Ui.toast(activity, message);
                        }
                    }
                );
            }));
            dialog.show();
        }

        private void showGiftDetailDialog(String continuationId) {
            LinearLayout holder = Ui.column(activity);
            int pad = Ui.dp(activity, 20);
            holder.setPadding(pad, Ui.dp(activity, 12), pad, 0);
            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("文房赞赏明细")
                .setView(Ui.scroll(activity, holder))
                .setNegativeButton("关闭", null)
                .create();
            loadGiftDetail(holder, continuationId, dialog);
            dialog.show();
        }

        private void loadGiftDetail(LinearLayout holder, String continuationId, AlertDialog dialog) {
            holder.removeAllViews();
            View loading = Ui.loading(activity);
            holder.addView(loading, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 120)
            ));
            activity.api().getContinuationGifts(continuationId, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (dialog != null && !dialog.isShowing()) return;
                    renderGiftDetail(holder, ScreenTools.array(data, "items"));
                }

                @Override
                public void onError(String message, int status) {
                    if (dialog != null && !dialog.isShowing()) return;
                    holder.removeAllViews();
                    holder.addView(Ui.empty(activity, "赞赏明细读取失败", message));
                    Button retry = Ui.button(activity, "重试", true);
                    LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
                    );
                    retryParams.bottomMargin = Ui.dp(activity, 12);
                    holder.addView(retry, retryParams);
                    retry.setOnClickListener(view -> loadGiftDetail(holder, continuationId, dialog));
                }
            });
        }

        private void renderGiftDetail(LinearLayout holder, JSONArray items) {
            holder.removeAllViews();
            if (items.length() == 0) {
                holder.addView(Ui.empty(activity, "暂无赞赏记录", ""));
                return;
            }
            int count = Math.min(30, items.length());
            boolean any = false;
            for (int i = 0; i < count; i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                LinearLayout card = Ui.column(activity);
                card.setBackground(Ui.background(Ui.SURFACE_2, Ui.BORDER, 3, activity));
                int cardPad = Ui.dp(activity, 10);
                card.setPadding(cardPad, Ui.dp(activity, 8), cardPad, Ui.dp(activity, 8));

                LinearLayout top = Ui.row(activity);
                TextView sender = Ui.heading(activity, item.optString("senderName", "已删除用户"), 13);
                top.addView(sender, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                String label = item.optString("label", "");
                if (!label.isEmpty()) {
                    top.addView(Ui.badge(activity, label, Ui.GOLD, Ui.SOFT_GOLD));
                }
                card.addView(top);

                String meta = "消耗 " + item.optInt("costInk") + " 墨滴 · "
                    + ScreenTools.shortDate(item.optString("createdAt"));
                TextView metaText = Ui.text(activity, meta, 11, Ui.MUTED);
                metaText.setPadding(0, Ui.dp(activity, 4), 0, 0);
                card.addView(metaText);

                String message = item.optString("message", "").trim();
                if (!message.isEmpty()) {
                    TextView messageText = Ui.text(activity, "「" + message + "」", 13, Ui.TEXT);
                    messageText.setPadding(0, Ui.dp(activity, 6), 0, 0);
                    card.addView(messageText);
                }

                LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                );
                if (any) cardParams.topMargin = Ui.dp(activity, 8);
                holder.addView(card, cardParams);
                any = true;
            }
            if (!any) {
                holder.addView(Ui.empty(activity, "暂无赞赏记录", ""));
                return;
            }
            holder.addView(Ui.space(activity, 12));
        }

        private static String giftSummaryLine(JSONObject giftSummary, int totalCount) {
            JSONArray items = giftSummary == null ? null : giftSummary.optJSONArray("items");
            if (items != null && items.length() > 0) {
                java.util.LinkedHashMap<String, Integer> counts = new java.util.LinkedHashMap<>();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    String badge = item.optString("badge", "").trim();
                    if (badge.isEmpty()) badge = item.optString("label", "").trim();
                    if (badge.isEmpty()) badge = item.optString("giftKey", "").trim();
                    if (badge.isEmpty()) continue;
                    int count = item.has("count") ? item.optInt("count", 0) : 1;
                    if (count <= 0) count = 1;
                    Integer previous = counts.get(badge);
                    counts.put(badge, (previous == null ? 0 : previous) + count);
                }
                if (!counts.isEmpty()) {
                    List<String> badges = new ArrayList<>(counts.keySet());
                    java.util.Collections.sort(
                        badges,
                        (left, right) -> Integer.compare(counts.get(right), counts.get(left))
                    );
                    StringBuilder builder = new StringBuilder();
                    for (int i = 0; i < badges.size(); i++) {
                        if (i > 0) builder.append(" · ");
                        String badge = badges.get(i);
                        builder.append(badge).append("×").append(counts.get(badge));
                    }
                    return builder.toString();
                }
            }
            return "共 " + totalCount + " 份文房赞赏";
        }

        private void toggleSubscription(Button button, boolean subscribed) {
            Ui.setBusy(button, true, subscribed ? "取消追更" : "追更中");
            ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, subscribed
                        ? "已取消追更"
                        : "已追更，更新会进入动态和创作通知");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(
                        button,
                        false,
                        subscribed ? "已追更 · 取消" : "追更这部小说"
                    );
                    Ui.toast(activity, message);
                }
            };
            String path = "/projects/" + projectId + "/subscription";
            if (subscribed) activity.api().delete(path, callback);
            else activity.api().post(path, new JSONObject(), callback);
        }

        private void buildActions(LinearLayout actions, boolean complete) {
            String currentWriter = ScreenTools.string(project, "currentWriterId");
            String userId = activity.user() == null ? "" : activity.user().optString("id");
            boolean ownsLock = !userId.isEmpty() && userId.equals(currentWriter);
            boolean creator = !userId.isEmpty() && userId.equals(project.optString("creatorId"));

            if (!complete && currentWriter.isEmpty()) {
                Button claim = Ui.button(activity, "领取续写权", true);
                claim.setOnClickListener(view -> action(
                    "POST", "/projects/" + projectId + "/claim", new JSONObject(), "已领取续写权"
                ));
                actions.addView(claim, fullButton());
            } else if (!complete && ownsLock) {
                String lockExpiresAt = ScreenTools.string(project, "lockExpiresAt");
                String lockShort = lockExpiresAt.length() >= 16 ? lockExpiresAt.substring(5, 16) : lockExpiresAt;
                int timeoutHours = project.optInt("writerLockTimeoutHours", 24);
                TextView hint = Ui.text(
                    activity,
                    lockShort.isEmpty()
                        ? "续写权由你持有。若连续 " + timeoutHours + " 小时无编辑将自动释放，草稿仍保存在账号中。"
                        : "续写权由你持有（当前保留至 " + lockShort + "）。若连续 " + timeoutHours + " 小时无编辑将自动释放，草稿自动保留。",
                    13,
                    Ui.MUTED
                );
                hint.setPadding(0, 0, 0, Ui.dp(activity, 12));
                actions.addView(hint);
                Button write = Ui.button(activity, "写下一段", true);
                write.setOnClickListener(view -> showContinueDialog());
                actions.addView(write, fullButton());
                Button release = Ui.button(activity, "暂不续写并释放", false);
                LinearLayout.LayoutParams releaseParams = fullButton();
                releaseParams.topMargin = Ui.dp(activity, 8);
                actions.addView(release, releaseParams);
                release.setOnClickListener(view -> action(
                    "POST",
                    "/projects/" + projectId + "/continue",
                    ScreenTools.json("content", ""),
                    "续写权已释放"
                ));
            } else {
                String lockExpiresAt = ScreenTools.string(project, "lockExpiresAt");
                String lockShort = lockExpiresAt.length() >= 16 ? lockExpiresAt.substring(5, 16) : lockExpiresAt;
                actions.addView(Ui.text(
                    activity,
                    complete
                        ? "故事已完成，可以继续阅读与导出。"
                        : ScreenTools.string(project, "currentWriterName") + " 正在续写" + (lockShort.isEmpty() ? "，超时未编辑将自动释放。" : "（预计最晚 " + lockShort + " 自动释放）。"),
                    14,
                    Ui.MUTED
                ));
            }

            if (!complete && (creator || activity.isAdmin())) {
                Button completeButton = Ui.button(activity, "完成整部小说", false);
                LinearLayout.LayoutParams params = fullButton();
                params.topMargin = Ui.dp(activity, 8);
                actions.addView(completeButton, params);
                completeButton.setOnClickListener(view -> Ui.confirm(
                    activity, "完成小说", "完成后普通用户不能继续接力。", "完成",
                    () -> action("POST", "/projects/" + projectId + "/complete", new JSONObject(), "小说已完成")
                ));
            }
            if (complete && activity.isAdmin()) {
                Button reopen = Ui.button(activity, "重新开放续写", false);
                LinearLayout.LayoutParams params = fullButton();
                params.topMargin = Ui.dp(activity, 8);
                actions.addView(reopen, params);
                reopen.setOnClickListener(view -> action(
                    "POST", "/projects/" + projectId + "/reopen", new JSONObject(), "小说已重新开放"
                ));
            }
            if (creator || activity.isAdmin()) {
                Button delete = Ui.dangerButton(activity, "删除项目");
                LinearLayout.LayoutParams params = fullButton();
                params.topMargin = Ui.dp(activity, 8);
                actions.addView(delete, params);
                delete.setOnClickListener(view -> Ui.confirm(
                    activity, "删除项目",
                    "将永久删除《" + project.optString("name") + "》及其中所有段落，且无法恢复。", "删除",
                    () -> action("DELETE", "/projects/" + projectId, new JSONObject(), "项目已删除")
                ));
            }
        }

        private LinearLayout.LayoutParams fullButton() {
            return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44));
        }

        /** 历史关联作品的世界书已下线，仅保留只读折叠备注（默认收起，与网站 details.legacy-wb-note 一致）。 */
        private View buildLegacyWorldbookNote(String title, String note) {
            LinearLayout panel = Ui.column(activity);
            panel.setPadding(Ui.dp(activity, 12), Ui.dp(activity, 10), Ui.dp(activity, 12), Ui.dp(activity, 10));
            panel.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 4, activity));

            LinearLayout head = Ui.row(activity);
            head.addView(Ui.badge(activity, "历史备注", Ui.GOLD, Ui.SOFT_GOLD));
            View legacyGap = new View(activity);
            head.addView(legacyGap, new LinearLayout.LayoutParams(Ui.dp(activity, 8), 1));
            String headingText = title.isEmpty() ? "原世界书备注（只读）" : "原世界书备注 · 《" + title + "》";
            TextView heading = Ui.heading(activity, headingText, 14);
            heading.setMaxLines(2);
            head.addView(heading, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            TextView arrow = Ui.text(activity, legacyNoteOpen ? "▾" : "▸", 14, Ui.MUTED);
            arrow.setPadding(Ui.dp(activity, 8), 0, 0, 0);
            head.addView(arrow);
            head.setOnClickListener(view -> {
                legacyNoteOpen = !legacyNoteOpen;
                render();
            });
            head.setClickable(true);
            head.setFocusable(true);
            panel.addView(head);

            if (legacyNoteOpen) {
                TextView hint = Ui.text(activity, "流浪世界书已下线，此处仅保留历史关联作品的只读备注。", 11, Ui.MUTED);
                hint.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(hint);
                TextView body = Ui.text(activity, note, 13, Ui.TEXT);
                body.setLineSpacing(Ui.dp(activity, 4), 1f);
                body.setTextIsSelectable(true);
                body.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(body);
            }
            return panel;
        }

        private void showContinueDialog() {
            JSONArray lines = ScreenTools.array(project, "continuations");
            String lastParagraph = lines.length() > 0 && lines.optJSONObject(lines.length() - 1) != null
                ? lines.optJSONObject(lines.length() - 1).optString("content")
                : "";

            EditText input = Ui.input(activity, "写下你的续篇", true);
            input.setMinLines(9);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(Ui.MAX_CONTINUATION_RAW_CHARS)});

            LinearLayout holder = Ui.column(activity);
            holder.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);

            LinearLayout refRow = Ui.row(activity);
            Button storyRefBtn = Ui.button(activity, "查看上文", false);
            storyRefBtn.setOnClickListener(view -> showStoryReferenceDialog(lines));
            refRow.addView(storyRefBtn, new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1));
            LinearLayout.LayoutParams refRowParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            refRowParams.bottomMargin = Ui.dp(activity, 6);
            holder.addView(refRow, refRowParams);

            holder.addView(Ui.label(activity, "续写正文"));
            holder.addView(input);
            holder.addView(Ui.attachEffectiveWordCounter(activity, input));

            TextView draftStatus = Ui.text(
                activity,
                "草稿会自动同步，离线时保存在本机。",
                12,
                Ui.MUTED
            );
            draftStatus.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 8));
            holder.addView(draftStatus);

            ContinuationDraftSession draftSession = new ContinuationDraftSession(
                activity,
                projectId,
                input,
                draftStatus
            );
            final String[] pendingReceipt = {""};
            final String[] pendingReceiptContent = {""};
            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("续写下一段")
                .setView(Ui.scroll(activity, holder))
                .setNegativeButton("取消", null)
                .setPositiveButton("提交", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                String content = input.getText().toString().trim();
                if (content.isEmpty()) {
                    Ui.toast(activity, "续写内容不能为空");
                    return;
                }
                if (Ui.countEffectiveChars(content) > Ui.MAX_CONTINUATION_EFFECTIVE_WORDS) {
                    Ui.toast(activity, "续写有效字数（不含空白）不能超过 " + Ui.MAX_CONTINUATION_EFFECTIVE_WORDS + " 字");
                    return;
                }
                Button submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(submit, true, "提交");
                if (pendingReceipt[0].isEmpty() || !content.equals(pendingReceiptContent[0])) {
                    pendingReceiptContent[0] = content;
                    pendingReceipt[0] = ScreenTools.newRequestId();
                }
                final String receiptId = pendingReceipt[0];
                draftSession.prepareSubmit(() -> {
                    JSONObject body = ScreenTools.json("content", content, "requestId", receiptId);
                    if (!draftSession.version().isEmpty()) {
                        try {
                            body.put("ifVersion", draftSession.version());
                        } catch (Exception ignored2) {
                        }
                    }
                    activity.api().post(
                        "/projects/" + projectId + "/continue",
                        body,
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                draftSession.clearLocal();
                                dialog.dismiss();
                                WritingAwards.announceUnlocked(activity, data, "续写已提交");
                                detailPreferLatest = true;
                                detailGroupInitialized = false;
                                detailScrollToLatest = true;
                                load();
                            }

                            @Override
                            public void onError(String message, int status) {
                                failContinuationSubmit(draftSession, submit, message);
                            }

                            @Override
                            public void onError(String message, int status, JSONObject data) {
                                if (status == 409 && "CONTINUATION_DRAFT_CHANGED".equals(data.optString("code"))) {
                                    draftSession.noteConflict();
                                }
                                failContinuationSubmit(draftSession, submit, message);
                            }
                        }
                    );
                });
            }));
            dialog.setOnDismissListener(ignored -> draftSession.close());
            dialog.show();
            draftSession.start();
        }

        private void showStoryReferenceDialog(JSONArray lines) {
            if (lines.length() == 0) {
                Ui.toast(activity, "暂无上文段落");
                return;
            }
            LinearLayout body = Ui.column(activity);
            body.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 12));
            List<String> labels = new ArrayList<>();
            for (int i = 0; i < lines.length(); i++) {
                JSONObject l = lines.optJSONObject(i);
                String authorName = l == null ? "已删除用户" : l.optString("authorName", "已删除用户");
                labels.add("第 " + (i + 1) + " 段 · " + authorName);
            }
            Spinner picker = WorldbookScreen.spinner(activity, labels);
            int lastIdx = lines.length() - 1;
            picker.setSelection(lastIdx);
            body.addView(picker, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
            ));
            TextView text = Ui.text(
                activity,
                lines.optJSONObject(lastIdx) == null ? "" : lines.optJSONObject(lastIdx).optString("content"),
                15,
                Ui.TEXT
            );
            text.setLineSpacing(Ui.dp(activity, 6), 1f);
            text.setPadding(0, Ui.dp(activity, 12), 0, 0);
            text.setTextIsSelectable(true);
            body.addView(text);
            picker.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(android.widget.AdapterView<?> parent, View view, int pos, long id) {
                    JSONObject item = lines.optJSONObject(pos);
                    text.setText(item == null ? "" : item.optString("content"));
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> parent) {
                }
            });
            new AlertDialog.Builder(activity)
                .setTitle("上文参考")
                .setView(Ui.scroll(activity, body))
                .setPositiveButton("关闭", null)
                .show();
        }

        private interface GroupChoice {
            void choose(int groupIndex);
        }

        private View buildDetailGroupNavigator(GroupChoice onChoose, boolean top) {
            JSONArray lines = ScreenTools.array(project, "continuations");
            int groupCount = Math.max(1, (lines.length() + DETAIL_GROUP_SIZE - 1) / DETAIL_GROUP_SIZE);
            int start = detailGroupIndex * DETAIL_GROUP_SIZE + 1;
            int end = Math.min(lines.length(), (detailGroupIndex + 1) * DETAIL_GROUP_SIZE);
            HorizontalScrollView hsv = new HorizontalScrollView(activity);
            hsv.setHorizontalScrollBarEnabled(false);
            LinearLayout row = Ui.row(activity);
            row.setPadding(0, top ? Ui.dp(activity, 2) : Ui.dp(activity, 10), 0, top ? Ui.dp(activity, 8) : Ui.dp(activity, 6));
            Button prev = Ui.smallButton(activity, "↑ 上十段", false);
            prev.setEnabled(detailGroupIndex > 0);
            prev.setAlpha(detailGroupIndex > 0 ? 1f : 0.45f);
            prev.setOnClickListener(view -> {
                if (detailGroupIndex > 0) onChoose.choose(detailGroupIndex - 1);
            });
            row.addView(prev, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            ));
            TextView counter = Ui.text(
                activity,
                "第 " + start + "–" + end + " 段 / 共 " + lines.length() + " 段",
                12,
                Ui.MUTED
            );
            counter.setPadding(Ui.dp(activity, 10), 0, Ui.dp(activity, 10), 0);
            counter.setGravity(Gravity.CENTER_VERTICAL);
            row.addView(counter, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            ));
            Button next = Ui.smallButton(activity, "下十段 ↓", false);
            next.setEnabled(detailGroupIndex < groupCount - 1);
            next.setAlpha(detailGroupIndex < groupCount - 1 ? 1f : 0.45f);
            next.setOnClickListener(view -> {
                if (detailGroupIndex < groupCount - 1) onChoose.choose(detailGroupIndex + 1);
            });
            row.addView(next, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            ));
            Button pick = Ui.smallSoftButton(activity, "选段");
            pick.setOnClickListener(view -> showGroupPickerDialog(onChoose));
            LinearLayout.LayoutParams pickParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            );
            pickParams.leftMargin = Ui.dp(activity, 6);
            row.addView(pick, pickParams);
            Button latest = Ui.smallSoftButton(activity, "直达最新");
            latest.setOnClickListener(view -> {
                detailScrollToLatest = true;
                onChoose.choose(groupCount - 1);
            });
            LinearLayout.LayoutParams latestParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            );
            latestParams.leftMargin = Ui.dp(activity, 6);
            row.addView(latest, latestParams);
            hsv.addView(row);
            return hsv;
        }

        private void showGroupPickerDialog(GroupChoice onChoose) {
            JSONArray lines = ScreenTools.array(project, "continuations");
            int groupCount = Math.max(1, (lines.length() + DETAIL_GROUP_SIZE - 1) / DETAIL_GROUP_SIZE);
            String[] labels = new String[groupCount];
            for (int g = 0; g < groupCount; g++) {
                int start = g * DETAIL_GROUP_SIZE + 1;
                int end = Math.min(lines.length(), (g + 1) * DETAIL_GROUP_SIZE);
                labels[g] = "第 " + start + "–" + end + " 段";
            }
            new AlertDialog.Builder(activity)
                .setTitle("选择段落范围")
                .setItems(labels, (dialog, which) -> onChoose.choose(which))
                .setNegativeButton("取消", null)
                .show();
        }

        private void deleteContinuation(String id, Button button) {
            Ui.setBusy(button, true, "删除");
            activity.api().delete("/continuations/" + id, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "段落已删除");
                    if (button != null) Ui.setBusy(button, false, "删除");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    if (button != null) Ui.setBusy(button, false, "删除");
                    Ui.toast(activity, message);
                }
            });
        }

        private JSONObject withLockVersion(JSONObject body) {
            JSONObject payload = body == null ? new JSONObject() : body;
            String lockVersion = ScreenTools.string(project, "lockVersion");
            if (!lockVersion.isEmpty()) {
                try {
                    payload.put("ifLockVersion", lockVersion);
                } catch (Exception ignored) {
                }
            }
            return payload;
        }

        private void action(String method, String path, JSONObject body, String success) {
            JSONObject payload = withLockVersion(body);
            ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, success);
                    if ("DELETE".equals(method)) {
                        activity.showRoot(new NovelScreen(activity));
                    } else {
                        load();
                    }
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                    if (status == 409) load();
                }
            };
            if ("DELETE".equals(method)) {
                if (body == null) activity.api().delete(path, callback);
                else activity.api().delete(path, payload, callback);
            } else {
                activity.api().post(path, payload, callback);
            }
        }

        private void exportProject() {
            String text = composeProject(project, true);
            String fileName = ScreenTools.safeFileName(project.optString("name"), "流浪小说") + ".txt";
            activity.saveDownload(fileName, "text/plain; charset=utf-8", text.getBytes(StandardCharsets.UTF_8));
        }
    }

    static final class ContinuationRevisionScreen implements AppScreen {
        private final MainActivity activity;
        private final String projectId;
        private final String continuationId;
        private final String projectName;
        private FrameLayout host;
        private JSONObject revisionContext;

        ContinuationRevisionScreen(
            MainActivity activity,
            String projectId,
            String continuationId,
            String projectName
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.continuationId = continuationId;
            this.projectName = projectName;
        }

        @Override
        public String title() {
            return "段落修订";
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_NOVEL;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#revisions";
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            host.addView(Ui.loading(activity));
            load();
            return host;
        }

        private void load() {
            activity.api().get(
                "/projects/" + projectId + "/continuations/" + continuationId + "/revisions",
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        revisionContext = data.optJSONObject("revisionContext");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        host.removeAllViews();
                        host.addView(Ui.empty(activity, "修订记录读取失败", message));
                    }
                }
            );
        }

        private void render() {
            if (host == null || revisionContext == null) return;
            host.removeAllViews();
            LinearLayout page = Ui.page(activity, 16, 30);

            page.addView(Ui.heading(
                activity,
                "《" + revisionContext.optString("projectName", projectName) + "》第 " +
                    revisionContext.optInt("continuationSeq") + " 段",
                22
            ));
            TextView meta = Ui.text(
                activity,
                revisionContext.optString("authorName") + " · " +
                    revisionContext.optInt("revisionCount") + " 次修订",
                13,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
            page.addView(meta);

            LinearLayout current = Ui.panel(activity);
            current.addView(Ui.heading(activity, "当前正文", 16));
            TextView currentContent = Ui.text(
                activity,
                revisionContext.optString("currentContent"),
                15,
                Ui.TEXT
            );
            currentContent.setLineSpacing(Ui.dp(activity, 6), 1f);
            currentContent.setPadding(0, Ui.dp(activity, 10), 0, 0);
            current.addView(currentContent);
            if (revisionContext.optBoolean("canEdit")) {
                Button revise = Ui.button(activity, "修订正文", true);
                LinearLayout.LayoutParams reviseParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 44)
                );
                reviseParams.topMargin = Ui.dp(activity, 12);
                current.addView(revise, reviseParams);
                revise.setOnClickListener(view -> showRevisionForm());
            }
            page.addView(current);

            JSONArray revisions = ScreenTools.array(revisionContext, "revisions");
            page.addView(Ui.sectionTitle(activity, "版本记录 " + revisions.length()));
            if (revisions.length() == 0) {
                page.addView(Ui.empty(activity, "还没有修订记录", "保存第一次修订后会显示在这里"));
            }
            for (int index = 0; index < revisions.length(); index++) {
                JSONObject revision = revisions.optJSONObject(index);
                if (revision == null) continue;
                if (index > 0) page.addView(Ui.space(activity, 9));
                LinearLayout panel = Ui.panel(activity);
                panel.addView(Ui.heading(
                    activity,
                    "版本 " + (revisions.length() - index) + " · " +
                        revision.optString("editorName"),
                    15
                ));
                TextView revisionMeta = Ui.text(
                    activity,
                    ScreenTools.shortDate(revision.optString("createdAt")) + " · " +
                        revision.optInt("beforeLength") + " → " +
                        revision.optInt("afterLength") + " 字",
                    12,
                    Ui.MUTED
                );
                revisionMeta.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 8));
                panel.addView(revisionMeta);
                TextView note = Ui.text(activity, revision.optString("note"), 14, Ui.TEXT);
                note.setLineSpacing(Ui.dp(activity, 4), 1f);
                panel.addView(note);
                String preview = revision.optString("afterPreview").trim();
                if (!preview.isEmpty()) {
                    TextView previewText = Ui.text(
                        activity,
                        "修改后：" + preview,
                        12,
                        Ui.MUTED
                    );
                    previewText.setMaxLines(3);
                    previewText.setPadding(0, Ui.dp(activity, 8), 0, 0);
                    panel.addView(previewText);
                }
                JSONArray linkedReviews = ScreenTools.array(revision, "linkedReviews");
                if (linkedReviews.length() > 0) {
                    List<String> labels = new ArrayList<>();
                    for (int reviewIndex = 0; reviewIndex < linkedReviews.length(); reviewIndex++) {
                        JSONObject review = linkedReviews.optJSONObject(reviewIndex);
                        if (review == null) continue;
                        labels.add(
                            review.optString("categoryLabel") + " · " +
                                review.optString("authorName")
                        );
                    }
                    TextView linked = Ui.text(
                        activity,
                        "关联评审：" + TextUtils.join("、", labels),
                        12,
                        Ui.PRIMARY_DARK
                    );
                    linked.setPadding(0, Ui.dp(activity, 8), 0, 0);
                    panel.addView(linked);
                }
                Button compare = Ui.button(activity, "查看前后版本", false);
                compare.setOnClickListener(view -> loadRevisionDetail(
                    revision.optString("id"),
                    compare
                ));
                LinearLayout.LayoutParams compareParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 42)
                );
                compareParams.topMargin = Ui.dp(activity, 10);
                panel.addView(compare, compareParams);
                page.addView(panel);
            }
            host.addView(Ui.scroll(activity, page));
        }

        private void showRevisionForm() {
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 8));
            form.addView(Ui.label(activity, "修订正文"));
            EditText content = Ui.input(activity, "修改当前正文", true);
            content.setMinLines(9);
            content.setFilters(new InputFilter[]{new InputFilter.LengthFilter(Ui.MAX_CONTINUATION_RAW_CHARS)});
            content.setText(revisionContext.optString("currentContent"));
            form.addView(content);
            form.addView(Ui.attachEffectiveWordCounter(activity, content));
            form.addView(Ui.label(activity, "修改说明"));
            EditText note = Ui.input(activity, "概括本次修改及原因", true);
            note.setMinLines(3);
            note.setFilters(new InputFilter[]{new InputFilter.LengthFilter(500)});
            form.addView(note);

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("修订第 " + revisionContext.optInt("continuationSeq") + " 段")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存修订", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> {
                    String nextContent = content.getText().toString().trim();
                    String revisionNote = note.getText().toString().trim();
                    if (nextContent.isEmpty()) {
                        Ui.toast(activity, "修订后的正文不能为空");
                        return;
                    }
                    if (Ui.countEffectiveChars(nextContent) > Ui.MAX_CONTINUATION_EFFECTIVE_WORDS) {
                        Ui.toast(activity, "修订正文有效字数（不含空白）不能超过 " + Ui.MAX_CONTINUATION_EFFECTIVE_WORDS + " 字");
                        return;
                    }
                    if (revisionNote.isEmpty()) {
                        Ui.toast(activity, "请填写本次修改说明");
                        return;
                    }
                    Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(save, true, "保存修订");
                    activity.api().post(
                        "/projects/" + projectId + "/continuations/" +
                            continuationId + "/revisions",
                        ScreenTools.json(
                            "content", nextContent,
                            "note", revisionNote,
                            "baseRevisionCount", revisionContext.optInt("revisionCount")
                        ),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                dialog.dismiss();
                                WritingAwards.announceUnlocked(activity, data, "修订已保存");
                                load();
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(save, false, "保存修订");
                                Ui.toast(activity, message);
                                if (status == 409) load();
                            }
                        }
                    );
                }));
            dialog.show();
        }

        private void loadRevisionDetail(String revisionId, Button button) {
            Ui.setBusy(button, true, "读取版本");
            activity.api().get(
                "/projects/" + projectId + "/continuations/" + continuationId +
                    "/revisions/" + revisionId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.setBusy(button, false, "查看前后版本");
                        showRevisionDetail(data.optJSONObject("revision"));
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(button, false, "查看前后版本");
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void showRevisionDetail(JSONObject revision) {
            if (revision == null) return;
            LinearLayout content = Ui.column(activity);
            content.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 16));
            content.addView(Ui.heading(activity, "修改说明", 14));
            TextView note = Ui.text(activity, revision.optString("note"), 14, Ui.TEXT);
            note.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
            content.addView(note);
            content.addView(Ui.heading(activity, "修改前", 14));
            TextView before = Ui.text(activity, revision.optString("beforeContent"), 14, Ui.MUTED);
            before.setLineSpacing(Ui.dp(activity, 5), 1f);
            before.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 16));
            content.addView(before);
            content.addView(Ui.heading(activity, "修改后", 14));
            TextView after = Ui.text(activity, revision.optString("afterContent"), 14, Ui.TEXT);
            after.setLineSpacing(Ui.dp(activity, 5), 1f);
            after.setPadding(0, Ui.dp(activity, 6), 0, 0);
            content.addView(after);
            new AlertDialog.Builder(activity)
                .setTitle("版本对照")
                .setView(Ui.scroll(activity, content))
                .setPositiveButton("关闭", null)
                .show();
        }
    }

    static final class CollaborationScreen implements AppScreen {
        static final int TAB_TEAM = 6;

        private final MainActivity activity;
        private final String projectId;
        private final String projectName;
        private FrameLayout host;
        private JSONObject collaboration;
        private final String requestedRequestId;
        private boolean targetNoticeShown;

        CollaborationScreen(MainActivity activity, String projectId, String projectName) {
            this(activity, projectId, projectName, "");
        }

        CollaborationScreen(
            MainActivity activity,
            String projectId,
            String projectName,
            String requestedRequestId
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.projectName = projectName;
            this.requestedRequestId = requestedRequestId == null ? "" : requestedRequestId;
        }

        /** 保留历史入口参数以兼容既有调用，协作室现已收拢为创作团队。 */
        @SuppressWarnings("unused")
        CollaborationScreen(
            MainActivity activity,
            String projectId,
            String projectName,
            int initialTab
        ) {
            this(activity, projectId, projectName);
        }

        @Override
        public String title() {
            return "协作室";
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_NOVEL;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#collaboration";
        }

        @Override
        public View createView() {
            host = new FrameLayout(activity);
            host.addView(Ui.loading(activity));
            load();
            return host;
        }

        private void load() {
            String path = "/projects/" + projectId + "/collaboration";
            if (!requestedRequestId.isEmpty()) {
                path += "?requestId=" + ScreenTools.encode(requestedRequestId);
            }
            activity.api().get(
                path,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        collaboration = data.optJSONObject("collaboration");
                        render();
                    }

                    @Override
                    public void onError(String message, int status) {
                        host.removeAllViews();
                        host.addView(Ui.empty(activity, "协作室读取失败", message));
                    }
                }
            );
        }

        private void render() {
            if (host == null || collaboration == null) return;
            host.removeAllViews();
            LinearLayout page = Ui.page(activity, 16, 30);

            page.addView(Ui.heading(
                activity,
                "《" + collaboration.optString("projectName", projectName) + "》协作室",
                22
            ));
            TextView meta = Ui.text(
                activity,
                ScreenTools.array(collaboration, "team").length() + " 位团队成员  ·  共享世界书已下线",
                13,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
            page.addView(meta);

            page.addView(Ui.space(activity, 14));
            renderTeam(page);
            host.addView(Ui.scroll(activity, page));
        }

        private void renderTeam(LinearLayout page) {
            JSONObject recruitment = collaboration.optJSONObject("recruitment");
            if (recruitment == null) recruitment = new JSONObject();
            JSONArray roles = ScreenTools.array(recruitment, "roles");
            boolean canManage = collaboration.optBoolean("canManageTeam");

            page.addView(Ui.sectionTitle(activity, "团队招募"));
            LinearLayout recruitmentPanel = Ui.panel(activity);
            if (canManage) {
                CheckBox open = new CheckBox(activity);
                open.setText("开放团队招募");
                open.setTextSize(14);
                open.setTextColor(Ui.TEXT);
                open.setChecked(recruitment.optBoolean("isOpen"));
                recruitmentPanel.addView(open);

                recruitmentPanel.addView(Ui.label(activity, "招募说明"));
                EditText pitch = Ui.input(
                    activity,
                    "说明故事方向、合作方式和当前需要",
                    true
                );
                pitch.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1200)});
                pitch.setText(recruitment.optString("pitch"));
                recruitmentPanel.addView(pitch);

                recruitmentPanel.addView(Ui.label(activity, "招募角色"));
                EditText roleInput = Ui.input(activity, "用逗号分隔，最多 8 项", false);
                roleInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(247)});
                roleInput.setText(joinArray(roles, "，"));
                recruitmentPanel.addView(roleInput);

                Button save = Ui.button(activity, "保存招募设置", true);
                LinearLayout.LayoutParams saveParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 44)
                );
                saveParams.topMargin = Ui.dp(activity, 11);
                recruitmentPanel.addView(save, saveParams);
                save.setOnClickListener(view -> {
                    Ui.setBusy(save, true, "保存招募设置");
                    activity.api().post(
                        "/projects/" + projectId + "/collaboration/recruitment",
                        ScreenTools.json(
                            "isOpen", open.isChecked(),
                            "pitch", pitch.getText().toString().trim(),
                            "roles", roleInput.getText().toString().trim()
                        ),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                Ui.toast(activity, "招募设置已保存");
                                load();
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(save, false, "保存招募设置");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                });
            } else {
                recruitmentPanel.addView(
                    recruitment.optBoolean("isOpen")
                        ? Ui.badge(activity, "招募中", Ui.PRIMARY_DARK, Ui.SOFT_GREEN)
                        : Ui.badge(activity, "未开放", Ui.MUTED, Ui.SURFACE_2)
                );
                String pitchText = recruitment.optString("pitch").trim();
                TextView pitch = Ui.text(
                    activity,
                    pitchText.isEmpty()
                        ? (recruitment.optBoolean("isOpen")
                            ? "项目正在招募创作伙伴。"
                            : "项目暂未开放团队招募。")
                        : pitchText,
                    14,
                    pitchText.isEmpty() ? Ui.MUTED : Ui.TEXT
                );
                pitch.setPadding(0, Ui.dp(activity, 10), 0, 0);
                recruitmentPanel.addView(pitch);
                if (roles.length() > 0) {
                    TextView roleText = Ui.text(
                        activity,
                        "需要：" + joinArray(roles, " · "),
                        13,
                        Ui.PRIMARY_DARK
                    );
                    roleText.setPadding(0, Ui.dp(activity, 8), 0, 0);
                    recruitmentPanel.addView(roleText);
                }
                if (collaboration.optBoolean("canApply")) {
                    addApplicationForm(recruitmentPanel, roles);
                } else if (collaboration.optJSONObject("pendingApplication") != null) {
                    TextView pending = Ui.text(activity, "申请已提交，等待项目方处理。", 13, Ui.MUTED);
                    pending.setPadding(0, Ui.dp(activity, 10), 0, 0);
                    recruitmentPanel.addView(pending);
                }
            }
            page.addView(recruitmentPanel);

            JSONArray team = ScreenTools.array(collaboration, "team");
            page.addView(Ui.sectionTitle(activity, "团队成员 " + team.length() + " / 20"));
            for (int i = 0; i < team.length(); i++) {
                JSONObject member = team.optJSONObject(i);
                if (member == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                LinearLayout memberPanel = Ui.panel(activity);
                LinearLayout row = Ui.row(activity);
                LinearLayout identity = Ui.column(activity);
                TextView name = Ui.heading(activity, member.optString("displayName"), 15);
                name.setTextColor(Ui.PRIMARY);
                name.setClickable(true);
                name.setFocusable(true);
                name.setOnClickListener(view -> activity.navigate(
                    new CreatorCommunityScreen.CreatorDetailScreen(
                        activity,
                        member.optString("userId")
                    )
                ));
                identity.addView(name);
                identity.addView(Ui.text(
                    activity,
                    member.optString("role", "协作者"),
                    12,
                    Ui.MUTED
                ));
                row.addView(identity, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                if (canManage && !member.optBoolean("isOwner")) {
                    Button remove = Ui.dangerButton(activity, "移除");
                    remove.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "移出创作团队",
                        "公开接力与已有署名不会受影响。",
                        "移除",
                        () -> removeTeamMember(member.optString("userId"))
                    ));
                    row.addView(remove, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Ui.dp(activity, 38)
                    ));
                }
                memberPanel.addView(row);
                page.addView(memberPanel);
            }

            JSONArray requests = ScreenTools.array(collaboration, "requests");
            page.addView(Ui.sectionTitle(activity, "合作请求"));
            if (requests.length() == 0) {
                page.addView(Ui.empty(activity, "还没有合作请求", "申请与邀请会显示在这里"));
                return;
            }
            boolean targetFound = false;
            for (int i = 0; i < requests.length(); i++) {
                JSONObject request = requests.optJSONObject(i);
                if (request == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                boolean highlighted = !requestedRequestId.isEmpty()
                    && requestedRequestId.equals(request.optString("id"));
                if (highlighted) targetFound = true;
                CollaborationUi.addRequest(activity, page, request, this::load, highlighted);
            }
            if (!requestedRequestId.isEmpty() && !targetFound && !targetNoticeShown) {
                targetNoticeShown = true;
                Ui.toast(activity, "该合作请求已处理或当前不可见");
            }
        }

        private void addApplicationForm(LinearLayout panel, JSONArray roles) {
            panel.addView(Ui.label(activity, "希望承担的角色"));
            List<String> labels = new ArrayList<>();
            for (int i = 0; i < roles.length(); i++) {
                String role = roles.optString(i).trim();
                if (!role.isEmpty()) labels.add(role);
            }
            if (labels.isEmpty()) labels.add("协作者");
            Spinner role = WorldbookScreen.spinner(activity, labels);
            panel.addView(role, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));
            panel.addView(Ui.label(activity, "申请说明"));
            EditText message = Ui.input(activity, "介绍你能怎样参与这次创作", true);
            message.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
            panel.addView(message);

            Button apply = Ui.button(activity, "申请加入", true);
            LinearLayout.LayoutParams applyParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 44)
            );
            applyParams.topMargin = Ui.dp(activity, 11);
            panel.addView(apply, applyParams);
            apply.setOnClickListener(view -> {
                Ui.setBusy(apply, true, "申请加入");
                activity.api().post(
                    "/projects/" + projectId + "/collaboration/applications",
                    ScreenTools.json(
                        "role", String.valueOf(role.getSelectedItem()),
                        "message", message.getText().toString().trim()
                    ),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.toast(activity, "加入申请已提交");
                            load();
                        }

                        @Override
                        public void onError(String error, int status) {
                            Ui.setBusy(apply, false, "申请加入");
                            Ui.toast(activity, error);
                        }
                    }
                );
            });
        }

        private void removeTeamMember(String userId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/team/" + userId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "团队成员已移除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private String joinArray(JSONArray values, String separator) {
            StringBuilder result = new StringBuilder();
            for (int i = 0; i < values.length(); i++) {
                String value = values.optString(i).trim();
                if (value.isEmpty()) continue;
                if (result.length() > 0) result.append(separator);
                result.append(value);
            }
            return result.toString();
        }

    }

    static final class ReaderScreen implements AppScreen {
        private final MainActivity activity;
        private final JSONObject project;
        private final String projectId;
        private LinearLayout paragraphs;
        private ScrollView scroll;
        private final List<TextView> paragraphViews = new ArrayList<>();
        private JSONArray lines = new JSONArray();
        private int textSize = 18;
        private boolean showAuthors = true;
        private boolean restoringPosition = true;
        private int savedParagraph = 0;
        private int savedOffset = 0;
        private Runnable saveTask;

        ReaderScreen(MainActivity activity, JSONObject project) {
            this.activity = activity;
            this.project = project;
            this.projectId = project.optString("id");
        }

        @Override
        public String title() {
            return project.optString("name", "沉浸阅读");
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_NOVEL;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#reader";
        }

        @Override
        public View createView() {
            LinearLayout root = Ui.column(activity);
            root.setBackgroundColor(Ui.READER_BG);

            HorizontalScrollView toolbarScroll = new HorizontalScrollView(activity);
            toolbarScroll.setHorizontalScrollBarEnabled(false);
            toolbarScroll.setBackgroundColor(Ui.PANEL);
            LinearLayout toolbar = Ui.row(activity);
            toolbar.setPadding(Ui.dp(activity, 14), Ui.dp(activity, 8), Ui.dp(activity, 14), Ui.dp(activity, 8));
            Button toc = Ui.button(activity, "目录", false);
            Button smaller = Ui.button(activity, "A−", false);
            Button larger = Ui.button(activity, "A+", false);
            Button authors = Ui.button(activity, "作者标记", false);
            Button copy = Ui.button(activity, "复制", false);
            toolbar.addView(toc);
            addTool(toolbar, smaller);
            addTool(toolbar, larger);
            addTool(toolbar, authors);
            addTool(toolbar, copy);
            toolbarScroll.addView(toolbar);
            root.addView(toolbarScroll);
            root.addView(Ui.divider(activity));

            JSONObject position = readReaderPosition(activity, projectId);
            if (position != null) {
                savedParagraph = Math.max(0, position.optInt("paragraph", 0));
                savedOffset = Math.max(0, position.optInt("offset", 0));
            }

            paragraphs = Ui.column(activity);
            paragraphs.setPadding(Ui.dp(activity, 24), Ui.dp(activity, 22), Ui.dp(activity, 24), Ui.dp(activity, 38));
            renderText();
            scroll = Ui.scroll(activity, paragraphs);
            root.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
            ));
            scroll.post(() -> scroll.post(this::restorePosition));
            scroll.setOnScrollChangeListener((view, scrollX, scrollY, oldX, oldY) -> {
                if (restoringPosition || paragraphViews.isEmpty()) return;
                if (saveTask != null) scroll.removeCallbacks(saveTask);
                saveTask = this::persistCurrentPosition;
                scroll.postDelayed(saveTask, 180L);
            });

            toc.setOnClickListener(view -> showDirectoryDialog());
            smaller.setOnClickListener(view -> {
                if (textSize <= 15) return;
                captureCurrentPosition();
                textSize -= 1;
                renderText();
                scroll.post(this::restorePosition);
            });
            larger.setOnClickListener(view -> {
                if (textSize >= 25) return;
                captureCurrentPosition();
                textSize += 1;
                renderText();
                scroll.post(this::restorePosition);
            });
            authors.setOnClickListener(view -> {
                captureCurrentPosition();
                showAuthors = !showAuthors;
                authors.setText(showAuthors ? "隐藏作者" : "显示作者");
                renderText();
                scroll.post(this::restorePosition);
            });
            copy.setOnClickListener(view -> {
                ClipboardManager clipboard = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                clipboard.setPrimaryClip(ClipData.newPlainText(
                    project.optString("name"), composeProject(project, showAuthors)
                ));
                Ui.toast(activity, "全文已复制");
            });
            return root;
        }

        private void addTool(LinearLayout toolbar, Button button) {
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 36)
            );
            params.leftMargin = Ui.dp(activity, 7);
            toolbar.addView(button, params);
        }

        private void renderText() {
            paragraphs.removeAllViews();
            paragraphViews.clear();
            TextView title = Ui.heading(activity, project.optString("name"), textSize + 6);
            title.setGravity(Gravity.CENTER);
            title.setPadding(0, 0, 0, Ui.dp(activity, 28));
            paragraphs.addView(title);
            lines = ScreenTools.array(project, "continuations");
            for (int i = 0; i < lines.length(); i++) {
                JSONObject line = lines.optJSONObject(i);
                if (line == null) line = new JSONObject();
                if (showAuthors) {
                    TextView author = Ui.text(activity, "·  " + line.optString("authorName") + " · " + (i + 1) + "  ·", 12, Ui.GOLD);
                    author.setGravity(Gravity.CENTER);
                    author.setPadding(0, i == 0 ? 0 : Ui.dp(activity, 22), 0, Ui.dp(activity, 8));
                    paragraphs.addView(author);
                }
                TextView content = Ui.text(activity, line.optString("content"), textSize, Ui.READER_TEXT);
                content.setTypeface(android.graphics.Typeface.SERIF);
                content.setLineSpacing(Ui.dp(activity, 10), 1f);
                paragraphs.addView(content);
                paragraphViews.add(content);
            }
        }

        private void captureCurrentPosition() {
            if (scroll == null) return;
            int index = 0;
            int top = 0;
            int scrollY = scroll.getScrollY();
            for (int i = 0; i < paragraphViews.size(); i++) {
                View view = paragraphViews.get(i);
                if (view.getTop() <= scrollY + Ui.dp(activity, 8)) {
                    index = i;
                    top = view.getTop();
                } else {
                    break;
                }
            }
            savedParagraph = index;
            savedOffset = Math.max(0, scrollY - top);
        }

        private void persistCurrentPosition() {
            captureCurrentPosition();
            JSONObject line = lines.optJSONObject(savedParagraph);
            saveReaderPosition(
                activity,
                projectId,
                project.optString("name"),
                line == null ? "" : line.optString("id"),
                savedParagraph,
                savedOffset
            );
        }

        private void restorePosition() {
            if (scroll == null || paragraphViews.isEmpty()) {
                restoringPosition = false;
                return;
            }
            restoringPosition = true;
            int index = Math.max(0, Math.min(paragraphViews.size() - 1, savedParagraph));
            View anchor = paragraphViews.get(index);
            int maxScroll = Math.max(0, paragraphs.getHeight() - scroll.getHeight());
            int target = Math.max(0, Math.min(maxScroll, anchor.getTop() + savedOffset));
            scroll.scrollTo(0, target);
            persistCurrentPosition();
            scroll.postDelayed(() -> restoringPosition = false, 60L);
        }

        private void jumpToParagraph(int index, int offset) {
            if (paragraphViews.isEmpty()) return;
            savedParagraph = Math.max(0, Math.min(paragraphViews.size() - 1, index));
            savedOffset = Math.max(0, offset);
            restorePosition();
            persistCurrentPosition();
        }

        private void showDirectoryDialog() {
            if (lines.length() == 0) {
                Ui.toast(activity, "暂无正文目录");
                return;
            }
            String[] labels = new String[lines.length()];
            for (int i = 0; i < lines.length(); i++) {
                JSONObject line = lines.optJSONObject(i);
                String content = line == null ? "" : line.optString("content").replace('\n', ' ').trim();
                if (content.length() > 26) content = content.substring(0, 26) + "…";
                String author = line == null ? "已删除用户" : line.optString("authorName", "已删除用户");
                labels[i] = "第 " + (i + 1) + " 段 · " + author + " · " + content;
            }
            new AlertDialog.Builder(activity)
                .setTitle("段落目录（" + lines.length() + " 段）")
                .setItems(labels, (dialog, which) -> jumpToParagraph(which, 0))
                .setNegativeButton("从头读", (dialog, which) -> jumpToParagraph(0, 0))
                .setPositiveButton("关闭", null)
                .show();
        }
    }

    static String composeProject(JSONObject project, boolean authors) {
        StringBuilder text = new StringBuilder();
        text.append(project.optString("name")).append("\n\n");
        JSONArray lines = ScreenTools.array(project, "continuations");
        for (int i = 0; i < lines.length(); i++) {
            JSONObject line = lines.optJSONObject(i);
            if (line == null) continue;
            if (authors) text.append("[").append(line.optString("authorName")).append("]\n");
            text.append(line.optString("content")).append("\n\n");
        }
        return text.toString().trim() + "\n";
    }
}
