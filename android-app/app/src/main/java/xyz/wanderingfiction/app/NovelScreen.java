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
    private static final long LOCAL_DRAFT_DELAY_MS = 350L;
    private static final long CLOUD_DRAFT_DELAY_MS = 1200L;

    private final MainActivity activity;
    private final boolean openComposerOnLoad;
    private FrameLayout host;
    private JSONArray projects = new JSONArray();
    private JSONObject awardsSummary;
    private int pendingLoads;
    private String projectsError = "";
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
        return AppScreen.NAV_FEATURES;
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
        pendingLoads = 2;
        projectsError = "";
        activity.api().get("/projects?summary=1", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                projects = ScreenTools.array(data, "projects");
                finishLoad();
            }

            @Override
            public void onError(String message, int status) {
                projectsError = message;
                finishLoad();
            }
        });
        activity.api().get("/writing-awards/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                awardsSummary = data.optJSONObject("summary");
                finishLoad();
            }

            @Override
            public void onError(String message, int status) {
                finishLoad();
            }
        });
    }

    private void finishLoad() {
        pendingLoads--;
        if (pendingLoads > 0) return;
        if (!projectsError.isEmpty() && projects.length() == 0) {
            showFailure(projectsError);
            return;
        }
        render("");
    }

    private void render(String query) {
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
        if (activity.isAdmin()) {
            Button admin = Ui.button(activity, "管理", false);
            LinearLayout.LayoutParams adminParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
            adminParams.leftMargin = Ui.dp(activity, 8);
            accountActions.addView(admin, adminParams);
            admin.setOnClickListener(view -> activity.navigate(new NovelAdminScreen(activity)));
        }
        page.addView(actions);

        if (awardsSummary != null) {
            page.addView(Ui.space(activity, 12));
            page.addView(WritingAwards.buildStrip(activity, awardsSummary));
        }

        EditText search = Ui.input(activity, "搜索项目名、世界观或创建者", false);
        search.setText(query);
        LinearLayout.LayoutParams searchParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 48)
        );
        searchParams.topMargin = Ui.dp(activity, 14);
        page.addView(search, searchParams);
        search.setOnEditorActionListener((view, actionId, event) -> {
            render(search.getText().toString().trim());
            return true;
        });

        TextView heading = Ui.sectionTitle(activity, "项目大厅");
        page.addView(heading);
        int visible = 0;
        String normalized = query.toLowerCase(Locale.ROOT);
        for (int i = 0; i < projects.length(); i++) {
            JSONObject project = projects.optJSONObject(i);
            if (project == null) continue;
            String haystack = (
                project.optString("name") + " " +
                    project.optString("creatorName")
            ).toLowerCase(Locale.ROOT);
            if (!normalized.isEmpty() && !haystack.contains(normalized)) continue;
            if (visible > 0) page.addView(Ui.space(activity, 10));
            page.addView(projectCard(project));
            visible++;
        }
        if (visible == 0) {
            page.addView(Ui.empty(
                activity,
                query.isEmpty() ? "还没有流浪小说" : "没有匹配的项目",
                query.isEmpty() ? "创建一个开头，等待下一位作者接力" : "换个关键词再试"
            ));
        }
        host.addView(Ui.scroll(activity, page));
        if (openComposerOnLoad && !composerOpened) {
            composerOpened = true;
            host.post(this::showCreateDialog);
        }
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
        if (project.optBoolean("isPinned")) {
            TextView pinned = Ui.badge(activity, "置顶", Ui.GOLD, Ui.SOFT_GOLD);
            stats.addView(pinned);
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
        TextView draftStatus = Ui.text(activity, "账号草稿会自动同步，离线时保存在本机。", 12, Ui.MUTED);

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
            Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(action, true, "创建");
            JSONObject body = ScreenTools.json(
                "name", name,
                "openingMode", draftSession.isAiMode() ? "ai" : "manual",
                "openingText", first,
                "aiRequirement", draftSession.isAiMode() ? requirement.getText().toString().trim() : ""
            );
            draftSession.prepareSubmit(() -> {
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
                        draftSession.resumeAfterSubmit();
                        Ui.setBusy(action, false, "创建");
                        Ui.toast(activity, message);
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

    private static String draftUserId(MainActivity activity) {
        JSONObject user = activity.user();
        return user == null ? "guest" : user.optString("id", "guest");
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

    private static final class OpeningDraftSession {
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
            localKey = "opening_" + draftUserId(activity);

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
            JSONObject local = readLocalDraft(activity, localKey);
            if (hasContent(local)) {
                apply(local);
                setStatus("已恢复本机草稿");
            }
            restoring = false;
            activity.api().get("/writing-drafts/opening", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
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
            handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        void clearLocal() {
            writeLocalDraft(activity, localKey, null);
        }

        void close() {
            if (dismissed) return;
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            if (!submitted) {
                saveLocal();
                syncCloud();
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
            handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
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
            if (submitted) return;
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
            setStatus("正在同步…");
            activity.api().post("/writing-drafts/opening", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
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
            if (action != null) action.run();
        }

        private void setStatus(String text) {
            if (!dismissed) status.setText(text);
        }
    }

    private static final class ContinuationDraftSession {
        private final MainActivity activity;
        private final String projectId;
        private final EditText contentInput;
        private final TextView status;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private final String localKey;
        private final Runnable localSave = this::saveLocal;
        private final Runnable cloudSave = this::syncCloud;
        private boolean restoring = true;
        private boolean edited;
        private boolean submitted;
        private boolean dismissed;
        private boolean postInFlight;
        private boolean postQueued;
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
            localKey = "continuation_" + draftUserId(activity) + "_" + projectId;
            contentInput.addTextChangedListener(draftWatcher(this::changed));
        }

        void start() {
            JSONObject local = readLocalDraft(activity, localKey);
            if (hasContent(local)) {
                apply(local);
                setStatus("已恢复本机草稿");
            }
            restoring = false;
            activity.api().get("/projects/" + projectId + "/draft", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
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
            handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
        }

        void clearLocal() {
            writeLocalDraft(activity, localKey, null);
        }

        void close() {
            if (dismissed) return;
            handler.removeCallbacks(localSave);
            handler.removeCallbacks(cloudSave);
            if (!submitted) {
                saveLocal();
                syncCloud();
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
            handler.postDelayed(cloudSave, CLOUD_DRAFT_DELAY_MS);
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
            if (submitted) return;
            saveLocal();
            if (postInFlight) {
                postQueued = true;
                return;
            }
            postInFlight = true;
            JSONObject draft = snapshot();
            activity.api().post(
                "/projects/" + projectId + "/draft",
                ScreenTools.json("content", draft.optString("content")),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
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
            if (action != null) action.run();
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
        private String focusContinuationId = "";
        private boolean focusLastContinuation;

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
            return AppScreen.NAV_FEATURES;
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
                    host.removeAllViews();
                    host.addView(Ui.empty(activity, "小说读取失败", message));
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
            View focusTarget = null;
            View lastParagraph = null;
            for (int i = 0; i < lines.length(); i++) {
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
                if (authorAward != null && !authorAward.optString("title").isEmpty()) {
                    TextView pill = WritingAwards.awardBadge(activity, authorAward);
                    LinearLayout.LayoutParams pillParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    pillParams.topMargin = Ui.dp(activity, 4);
                    authorGroup.addView(pill, pillParams);
                }
                byline.addView(authorGroup, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                boolean own = userId.equals(line.optString("authorId"));
                if (own || activity.isAdmin()) {
                    Button delete = Ui.dangerButton(activity, "删除");
                    delete.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "删除这一段",
                        "普通用户只能删除自己最后一次续写，删除后无法恢复。",
                        "删除",
                        () -> deleteContinuation(line.optString("id"))
                    ));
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
                    activity, "删除项目", "整部小说及所有段落都会永久删除。", "删除",
                    () -> action("DELETE", "/projects/" + projectId, null, "项目已删除")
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
                draftSession.prepareSubmit(() -> {
                    activity.api().post(
                        "/projects/" + projectId + "/continue",
                        ScreenTools.json("content", content),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                draftSession.clearLocal();
                                dialog.dismiss();
                                WritingAwards.announceUnlocked(activity, data, "续写已提交");
                                load();
                            }

                            @Override
                            public void onError(String message, int status) {
                                draftSession.resumeAfterSubmit();
                                Ui.setBusy(submit, false, "提交");
                                Ui.toast(activity, message);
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

        private void deleteContinuation(String id) {
            activity.api().delete("/continuations/" + id, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, "段落已删除");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.toast(activity, message);
                }
            });
        }

        private void action(String method, String path, JSONObject body, String success) {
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
                }
            };
            if ("DELETE".equals(method)) activity.api().delete(path, callback);
            else activity.api().post(path, body == null ? new JSONObject() : body, callback);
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
            return AppScreen.NAV_FEATURES;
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

        CollaborationScreen(MainActivity activity, String projectId, String projectName) {
            this.activity = activity;
            this.projectId = projectId;
            this.projectName = projectName;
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
            return AppScreen.NAV_FEATURES;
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
            activity.api().get(
                "/projects/" + projectId + "/collaboration",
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
            for (int i = 0; i < requests.length(); i++) {
                JSONObject request = requests.optJSONObject(i);
                if (request == null) continue;
                if (i > 0) page.addView(Ui.space(activity, 8));
                CollaborationUi.addRequest(activity, page, request, this::load);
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
        private LinearLayout paragraphs;
        private int textSize = 18;
        private boolean showAuthors = true;

        ReaderScreen(MainActivity activity, JSONObject project) {
            this.activity = activity;
            this.project = project;
        }

        @Override
        public String title() {
            return project.optString("name", "沉浸阅读");
        }

        @Override
        public String navSection() {
            return AppScreen.NAV_FEATURES;
        }

        @Override
        public String assistantPath() {
            return "/wf.html#reader";
        }

        @Override
        public View createView() {
            LinearLayout root = Ui.column(activity);
            root.setBackgroundColor(Ui.READER_BG);

            LinearLayout toolbar = Ui.row(activity);
            toolbar.setPadding(Ui.dp(activity, 14), Ui.dp(activity, 8), Ui.dp(activity, 14), Ui.dp(activity, 8));
            toolbar.setBackgroundColor(Ui.PANEL);
            Button smaller = Ui.button(activity, "A−", false);
            Button larger = Ui.button(activity, "A+", false);
            Button authors = Ui.button(activity, "作者标记", false);
            Button copy = Ui.button(activity, "复制", false);
            toolbar.addView(smaller);
            addTool(toolbar, larger);
            addTool(toolbar, authors);
            addTool(toolbar, copy);
            root.addView(toolbar);
            root.addView(Ui.divider(activity));

            paragraphs = Ui.column(activity);
            paragraphs.setPadding(Ui.dp(activity, 24), Ui.dp(activity, 22), Ui.dp(activity, 24), Ui.dp(activity, 38));
            renderText();
            root.addView(Ui.scroll(activity, paragraphs), new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
            ));

            smaller.setOnClickListener(view -> {
                textSize = Math.max(15, textSize - 1);
                renderText();
            });
            larger.setOnClickListener(view -> {
                textSize = Math.min(25, textSize + 1);
                renderText();
            });
            authors.setOnClickListener(view -> {
                showAuthors = !showAuthors;
                authors.setText(showAuthors ? "隐藏作者" : "显示作者");
                renderText();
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
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            params.leftMargin = Ui.dp(activity, 7);
            toolbar.addView(button, params);
        }

        private void renderText() {
            paragraphs.removeAllViews();
            TextView title = Ui.heading(activity, project.optString("name"), textSize + 6);
            title.setGravity(Gravity.CENTER);
            title.setPadding(0, 0, 0, Ui.dp(activity, 28));
            paragraphs.addView(title);
            JSONArray lines = ScreenTools.array(project, "continuations");
            for (int i = 0; i < lines.length(); i++) {
                JSONObject line = lines.optJSONObject(i);
                if (line == null) continue;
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
            }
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
