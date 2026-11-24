package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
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
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public final class NovelScreen implements AppScreen {
    private static final String DRAFT_PREFERENCES = "wf_writing_drafts";
    private static final long LOCAL_DRAFT_DELAY_MS = 350L;
    private static final long CLOUD_DRAFT_DELAY_MS = 1200L;

    private final MainActivity activity;
    private final boolean openComposerOnLoad;
    private FrameLayout host;
    private JSONArray projects = new JSONArray();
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
        activity.api().get("/projects?summary=1", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                projects = ScreenTools.array(data, "projects");
                render("");
            }

            @Override
            public void onError(String message, int status) {
                showFailure(message);
            }
        });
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
        Button community = Ui.button(activity, "创作者社区", false);
        community.setOnClickListener(view -> activity.navigate(
            new CreatorCommunityScreen(activity)
        ));
        LinearLayout.LayoutParams communityParams = new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        );
        communityParams.leftMargin = Ui.dp(activity, 8);
        primaryActions.addView(community, communityParams);
        actions.addView(primaryActions);

        LinearLayout accountActions = Ui.row(activity);
        LinearLayout.LayoutParams accountActionsParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        accountActionsParams.topMargin = Ui.dp(activity, 8);
        actions.addView(accountActions, accountActionsParams);
        Button messages = Ui.button(activity, "消息" + (
            activity.unreadCount() > 0 ? " " + activity.unreadCount() : ""
        ), false);
        accountActions.addView(messages, new LinearLayout.LayoutParams(
            0, Ui.dp(activity, 44), 1
        ));
        messages.setOnClickListener(view -> activity.showRoot(new ProfileScreen(activity)));
        if (activity.isAdmin()) {
            Button admin = Ui.button(activity, "管理", false);
            LinearLayout.LayoutParams adminParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
            adminParams.leftMargin = Ui.dp(activity, 8);
            accountActions.addView(admin, adminParams);
            admin.setOnClickListener(view -> activity.navigate(new NovelAdminScreen(activity)));
        }
        page.addView(actions);

        EditText search = Ui.input(activity, "搜索项目名或创建者", false);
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
                project.optString("name") + " " + project.optString("creatorName")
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
        EditText requirement = Ui.input(activity, "描述题材、人物、气质和希望的开场", true);
        Button generate = Ui.button(activity, "生成标题与开头", false);
        TextView aiHint = Ui.text(activity, "AI 生成后仍可修改标题和开头，再正式创建。", 12, Ui.MUTED);
        TextView draftStatus = Ui.text(activity, "账号草稿会自动同步，离线时保存在本机。", 12, Ui.MUTED);

        form.addView(Ui.label(activity, "标题"));
        form.addView(title);
        form.addView(Ui.label(activity, "开头"));
        form.addView(opening);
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
                        Ui.toast(activity, "小说已创建");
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
                ai.setTextColor(Color.WHITE);
                ai.setBackground(Ui.background(Ui.PRIMARY, Ui.PRIMARY, 6, activity));
                manual.setTextColor(Ui.TEXT);
                manual.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 6, activity));
            } else {
                manual.setTextColor(Color.WHITE);
                manual.setBackground(Ui.background(Ui.PRIMARY, Ui.PRIMARY, 6, activity));
                ai.setTextColor(Ui.TEXT);
                ai.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 6, activity));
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
        private final EditText progressInput;
        private final EditText threadsInput;
        private final EditText suggestionInput;
        private final Spinner outlineInput;
        private final CheckBox completeOutlineInput;
        private final TextView status;
        private final List<String> outlineNodeIds = new ArrayList<>();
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
        private String pendingOutlineNodeId = "";
        private boolean pendingCompleteOutline;

        ContinuationDraftSession(
            MainActivity activity,
            String projectId,
            EditText contentInput,
            EditText progressInput,
            EditText threadsInput,
            EditText suggestionInput,
            Spinner outlineInput,
            CheckBox completeOutlineInput,
            TextView status
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.contentInput = contentInput;
            this.progressInput = progressInput;
            this.threadsInput = threadsInput;
            this.suggestionInput = suggestionInput;
            this.outlineInput = outlineInput;
            this.completeOutlineInput = completeOutlineInput;
            this.status = status;
            outlineNodeIds.add("");
            localKey = "continuation_" + draftUserId(activity) + "_" + projectId;
            contentInput.addTextChangedListener(draftWatcher(this::changed));
            progressInput.addTextChangedListener(draftWatcher(this::changed));
            threadsInput.addTextChangedListener(draftWatcher(this::changed));
            suggestionInput.addTextChangedListener(draftWatcher(this::changed));
            outlineInput.setOnItemSelectedListener(
                new android.widget.AdapterView.OnItemSelectedListener() {
                    @Override
                    public void onItemSelected(
                        android.widget.AdapterView<?> parent,
                        View view,
                        int position,
                        long id
                    ) {
                        boolean selected = position > 0 && position < outlineNodeIds.size();
                        completeOutlineInput.setEnabled(selected);
                        if (!selected) completeOutlineInput.setChecked(false);
                        changed();
                    }

                    @Override
                    public void onNothingSelected(android.widget.AdapterView<?> parent) {
                    }
                }
            );
            completeOutlineInput.setOnCheckedChangeListener(
                (button, checked) -> changed()
            );
        }

        void setOutlineNodes(JSONArray nodes) {
            String selectedId = selectedOutlineNodeId();
            String preferredId = pendingOutlineNodeId.isEmpty()
                ? selectedId
                : pendingOutlineNodeId;
            boolean preferredComplete = pendingOutlineNodeId.isEmpty()
                ? completeOutlineInput.isChecked()
                : pendingCompleteOutline;
            List<String> labels = new ArrayList<>();
            outlineNodeIds.clear();
            outlineNodeIds.add("");
            labels.add("不关联大纲节点");
            for (int i = 0; i < nodes.length(); i++) {
                JSONObject node = nodes.optJSONObject(i);
                if (node == null || "drafted".equals(node.optString("status"))) continue;
                outlineNodeIds.add(node.optString("id"));
                labels.add(
                    node.optString("statusLabel", "待写") + " · " +
                        node.optString("title", "剧情节点")
                );
            }
            boolean previous = restoring;
            restoring = true;
            android.widget.ArrayAdapter<String> adapter = new android.widget.ArrayAdapter<>(
                activity,
                android.R.layout.simple_spinner_dropdown_item,
                labels
            );
            outlineInput.setAdapter(adapter);
            restoring = previous;
            applyOutlineSelection(preferredId, preferredComplete);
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
            put(draft, "handoff", ScreenTools.json(
                "progress", progressInput.getText().toString(),
                "openThreads", threadsInput.getText().toString(),
                "nextSuggestion", suggestionInput.getText().toString()
            ));
            put(draft, "outlineNodeId", selectedOutlineNodeId());
            put(
                draft,
                "completeOutlineNode",
                !selectedOutlineNodeId().isEmpty() && completeOutlineInput.isChecked()
            );
            put(draft, "updatedAtEpochMs", System.currentTimeMillis());
            return draft;
        }

        private boolean hasContent(JSONObject draft) {
            if (draft == null) return false;
            JSONObject handoff = draft.optJSONObject("handoff");
            return !draft.optString("content").isEmpty() ||
                (handoff != null && (
                    !handoff.optString("progress").isEmpty() ||
                    !handoff.optString("openThreads").isEmpty() ||
                    !handoff.optString("nextSuggestion").isEmpty()
                )) ||
                !draft.optString("outlineNodeId").isEmpty();
        }

        private String fingerprint(JSONObject draft) {
            if (draft == null) return "";
            JSONObject handoff = draft.optJSONObject("handoff");
            return draft.optString("content") + "\u0000" +
                (handoff == null ? "" : handoff.optString("progress")) + "\u0000" +
                (handoff == null ? "" : handoff.optString("openThreads")) + "\u0000" +
                (handoff == null ? "" : handoff.optString("nextSuggestion")) + "\u0000" +
                draft.optString("outlineNodeId") + "\u0000" +
                draft.optBoolean("completeOutlineNode");
        }

        private void apply(JSONObject draft) {
            boolean previous = restoring;
            restoring = true;
            JSONObject handoff = draft.optJSONObject("handoff");
            contentInput.setText(draft.optString("content"));
            progressInput.setText(handoff == null ? "" : handoff.optString("progress"));
            threadsInput.setText(handoff == null ? "" : handoff.optString("openThreads"));
            suggestionInput.setText(
                handoff == null ? "" : handoff.optString("nextSuggestion")
            );
            applyOutlineSelection(
                draft.optString("outlineNodeId"),
                draft.optBoolean("completeOutlineNode")
            );
            contentInput.setSelection(contentInput.length());
            restoring = previous;
        }

        private String selectedOutlineNodeId() {
            int position = outlineInput.getSelectedItemPosition();
            if (position <= 0 || position >= outlineNodeIds.size()) {
                return pendingOutlineNodeId;
            }
            return outlineNodeIds.get(position);
        }

        private void applyOutlineSelection(String outlineNodeId, boolean complete) {
            String id = outlineNodeId == null ? "" : outlineNodeId;
            int position = outlineNodeIds.indexOf(id);
            boolean previous = restoring;
            restoring = true;
            if (!id.isEmpty() && position < 0) {
                pendingOutlineNodeId = id;
                pendingCompleteOutline = complete;
                outlineInput.setSelection(0);
                completeOutlineInput.setChecked(false);
                completeOutlineInput.setEnabled(false);
            } else {
                pendingOutlineNodeId = "";
                pendingCompleteOutline = false;
                outlineInput.setSelection(Math.max(0, position));
                completeOutlineInput.setEnabled(position > 0);
                completeOutlineInput.setChecked(position > 0 && complete);
            }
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
                ScreenTools.json(
                    "content", draft.optString("content"),
                    "handoff", draft.optJSONObject("handoff"),
                    "outlineNodeId", draft.optString("outlineNodeId"),
                    "completeOutlineNode", draft.optBoolean("completeOutlineNode")
                ),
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
            TextView meta = Ui.text(
                activity,
                "创建者 " + project.optString("creatorName") + "  ·  "
                    + (complete ? "已完成" : (writer.isEmpty() ? "等待续写" : writer + " 正在续写")),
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
            Button feedback = Ui.button(activity, "读者反馈", false);
            feedback.setOnClickListener(view -> activity.navigate(new ReaderFeedbackScreen(
                activity, projectId, project.optString("name"), complete
            )));
            header.addView(feedback);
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

            page.addView(Ui.sectionTitle(activity, "接力操作"));
            LinearLayout actions = Ui.panel(activity);
            buildActions(actions, complete);
            page.addView(actions);

            page.addView(Ui.sectionTitle(activity, "正文"));
            JSONArray lines = ScreenTools.array(project, "continuations");
            String userId = activity.user() == null ? "" : activity.user().optString("id");
            for (int i = 0; i < lines.length(); i++) {
                JSONObject line = lines.optJSONObject(i);
                if (line == null) continue;
                LinearLayout paragraph = Ui.panel(activity);
                LinearLayout byline = Ui.row(activity);
                int revisionCount = line.optInt("revisionCount");
                TextView author = Ui.heading(
                    activity,
                    "第 " + (i + 1) + " 段 · " + line.optString("authorName") +
                        (revisionCount > 0 ? " · 修订 " + revisionCount : ""),
                    13
                );
                byline.addView(author, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
                String authorId = ScreenTools.string(line, "authorId");
                if (!authorId.isEmpty()) {
                    author.setTextColor(Ui.PRIMARY);
                    author.setClickable(true);
                    author.setFocusable(true);
                    author.setOnClickListener(view -> activity.navigate(
                        new CreatorCommunityScreen.CreatorDetailScreen(activity, authorId)
                    ));
                }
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
                TextView content = Ui.text(activity, line.optString("content"), 16, Ui.TEXT);
                content.setLineSpacing(Ui.dp(activity, 7), 1f);
                content.setPadding(0, Ui.dp(activity, 12), 0, 0);
                paragraph.addView(content);
                JSONObject outlineNode = line.optJSONObject("outlineNode");
                if (outlineNode != null) {
                    TextView outlineBadge = Ui.badge(
                        activity,
                        "大纲 · " + outlineNode.optString("title", "共同大纲节点"),
                        Ui.PRIMARY_DARK,
                        Ui.SOFT_GREEN
                    );
                    LinearLayout.LayoutParams outlineParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    outlineParams.topMargin = Ui.dp(activity, 10);
                    paragraph.addView(outlineBadge, outlineParams);
                }
                addContinuationHandoff(paragraph, line.optJSONObject("handoff"));
                Button review = Ui.button(activity, "评审本段", false);
                LinearLayout.LayoutParams reviewParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 42)
                );
                reviewParams.topMargin = Ui.dp(activity, 10);
                paragraph.addView(review, reviewParams);
                review.setOnClickListener(view -> activity.navigate(
                    new CollaborationScreen(
                        activity,
                        projectId,
                        project.optString("name"),
                        CollaborationScreen.TAB_REVIEWS,
                        line.optString("id")
                    )
                ));
                if (own || activity.isAdmin() || revisionCount > 0) {
                    Button revise = Ui.button(
                        activity,
                        own || activity.isAdmin()
                            ? (revisionCount > 0 ? "修订与版本 " + revisionCount : "修订本段")
                            : "版本记录 " + revisionCount,
                        false
                    );
                    LinearLayout.LayoutParams reviseParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        Ui.dp(activity, 42)
                    );
                    reviseParams.topMargin = Ui.dp(activity, 8);
                    paragraph.addView(revise, reviseParams);
                    revise.setOnClickListener(view -> activity.navigate(
                        new ContinuationRevisionScreen(
                            activity,
                            projectId,
                            line.optString("id"),
                            project.optString("name")
                        )
                    ));
                }
                page.addView(paragraph);
                page.addView(Ui.space(activity, 10));
            }
            host.addView(Ui.scroll(activity, page));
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
                TextView hint = Ui.text(activity, "续写权由你持有。完成续写后会自动释放，其他作者即可继续接力。", 13, Ui.MUTED);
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
                actions.addView(Ui.text(
                    activity,
                    complete ? "故事已完成，可以继续阅读与导出。" : ScreenTools.string(project, "currentWriterName") + " 正在续写，请稍后再来。",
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

        private void addContinuationHandoff(LinearLayout parent, JSONObject handoff) {
            if (handoff == null) return;
            String progress = handoff.optString("progress").trim();
            String threads = handoff.optString("openThreads").trim();
            String suggestion = handoff.optString("nextSuggestion").trim();
            if (progress.isEmpty() && threads.isEmpty() && suggestion.isEmpty()) return;

            View divider = Ui.divider(activity);
            LinearLayout.LayoutParams dividerParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 1)
            );
            dividerParams.topMargin = Ui.dp(activity, 13);
            parent.addView(divider, dividerParams);
            TextView title = Ui.heading(activity, "接力交接", 13);
            title.setTextColor(Ui.PRIMARY_DARK);
            title.setPadding(0, Ui.dp(activity, 11), 0, 0);
            parent.addView(title);
            addHandoffLine(parent, "本段推进", progress);
            addHandoffLine(parent, "未解线索", threads);
            addHandoffLine(parent, "下一棒建议", suggestion);
        }

        private void addHandoffLine(LinearLayout parent, String label, String value) {
            if (value.isEmpty()) return;
            TextView line = Ui.text(activity, label + "\n" + value, 13, Ui.TEXT);
            line.setLineSpacing(Ui.dp(activity, 3), 1f);
            line.setPadding(0, Ui.dp(activity, 8), 0, 0);
            parent.addView(line);
        }

        private void showContinueDialog() {
            EditText input = Ui.input(activity, "写下你的续篇", true);
            input.setMinLines(8);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(12000)});
            EditText progress = Ui.input(activity, "本段实际推进了什么", true);
            EditText threads = Ui.input(activity, "仍待解释的线索、冲突或约束", true);
            EditText suggestion = Ui.input(activity, "下一位作者可从哪里接起", true);
            for (EditText handoffInput : new EditText[]{progress, threads, suggestion}) {
                handoffInput.setMinLines(3);
                handoffInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
            }
            List<String> outlineLabels = new ArrayList<>();
            outlineLabels.add("正在读取共同大纲...");
            Spinner outline = WorldbookScreen.spinner(activity, outlineLabels);
            CheckBox completeOutline = new CheckBox(activity);
            completeOutline.setText("本段完成这个节点");
            completeOutline.setTextColor(Ui.TEXT);
            completeOutline.setTextSize(14);
            completeOutline.setEnabled(false);
            LinearLayout holder = Ui.column(activity);
            holder.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            Button contextButton = Ui.button(activity, "查看创作上下文", false);
            LinearLayout.LayoutParams contextParams = fullButton();
            contextParams.bottomMargin = Ui.dp(activity, 4);
            holder.addView(contextButton, contextParams);
            holder.addView(Ui.label(activity, "续写正文"));
            holder.addView(input);
            holder.addView(Ui.label(activity, "回填共同大纲"));
            TextView outlineHint = Ui.text(
                activity,
                "选择本段正在推进的剧情节点，提交后会在正文与大纲之间建立关联。",
                12,
                Ui.MUTED
            );
            outlineHint.setPadding(0, 0, 0, Ui.dp(activity, 7));
            holder.addView(outlineHint);
            holder.addView(outline, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));
            holder.addView(completeOutline);
            holder.addView(Ui.label(activity, "交给下一棒"));
            TextView handoffHint = Ui.text(
                activity,
                "交接单会随本段公开保存，AI 整理后仍可修改。",
                12,
                Ui.MUTED
            );
            handoffHint.setPadding(0, 0, 0, Ui.dp(activity, 8));
            holder.addView(handoffHint);
            Button aiHandoff = Ui.button(activity, "AI 整理交接", false);
            LinearLayout.LayoutParams aiParams = fullButton();
            aiParams.bottomMargin = Ui.dp(activity, 8);
            holder.addView(aiHandoff, aiParams);
            holder.addView(Ui.label(activity, "本段推进"));
            holder.addView(progress);
            holder.addView(Ui.label(activity, "未解线索"));
            holder.addView(threads);
            holder.addView(Ui.label(activity, "下一棒建议"));
            holder.addView(suggestion);
            TextView draftStatus = Ui.text(
                activity,
                "正文与交接单会自动同步，离线时保存在本机。",
                12,
                Ui.MUTED
            );
            draftStatus.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 8));
            holder.addView(draftStatus);
            ContinuationDraftSession draftSession = new ContinuationDraftSession(
                activity,
                projectId,
                input,
                progress,
                threads,
                suggestion,
                outline,
                completeOutline,
                draftStatus
            );
            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("续写下一段")
                .setView(Ui.scroll(activity, holder))
                .setNegativeButton("取消", null)
                .setPositiveButton("提交", null)
                .create();
            contextButton.setOnClickListener(view -> {
                Ui.setBusy(contextButton, true, "查看创作上下文");
                activity.api().get(
                    "/projects/" + projectId + "/writing-context",
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.setBusy(contextButton, false, "查看创作上下文");
                            JSONObject context = data.optJSONObject("context");
                            draftSession.setOutlineNodes(ScreenTools.array(context, "outline"));
                            showWritingContext(context);
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(contextButton, false, "查看创作上下文");
                            Ui.toast(activity, message);
                        }
                    }
                );
            });
            aiHandoff.setOnClickListener(view -> {
                String content = input.getText().toString().trim();
                if (content.isEmpty()) {
                    Ui.toast(activity, "请先写下本次续写正文");
                    return;
                }
                Ui.setBusy(aiHandoff, true, "AI 整理交接");
                activity.api().post(
                    "/projects/" + projectId + "/handoff-draft",
                    ScreenTools.json("content", content),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.setBusy(aiHandoff, false, "AI 整理交接");
                            JSONObject handoff = data.optJSONObject("handoff");
                            if (handoff == null) return;
                            progress.setText(handoff.optString("progress"));
                            threads.setText(handoff.optString("openThreads"));
                            suggestion.setText(handoff.optString("nextSuggestion"));
                            Ui.toast(activity, "交接单已整理，可继续修改");
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(aiHandoff, false, "AI 整理交接");
                            Ui.toast(activity, message);
                        }
                    }
                );
            });
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
                String content = input.getText().toString().trim();
                if (content.isEmpty()) {
                    Ui.toast(activity, "续写内容不能为空");
                    return;
                }
                Button submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                Ui.setBusy(submit, true, "提交");
                draftSession.prepareSubmit(() -> {
                    JSONObject handoff = ScreenTools.json(
                        "progress", progress.getText().toString().trim(),
                        "openThreads", threads.getText().toString().trim(),
                        "nextSuggestion", suggestion.getText().toString().trim()
                    );
                    activity.api().post(
                        "/projects/" + projectId + "/continue",
                        ScreenTools.json(
                            "content", content,
                            "handoff", handoff,
                            "outlineNodeId", draftSession.selectedOutlineNodeId(),
                            "completeOutlineNode",
                                !draftSession.selectedOutlineNodeId().isEmpty() &&
                                    completeOutline.isChecked()
                        ),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                draftSession.clearLocal();
                                dialog.dismiss();
                                Ui.toast(activity, "续写已提交");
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
            activity.api().get(
                "/projects/" + projectId + "/writing-context",
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        draftSession.setOutlineNodes(ScreenTools.array(
                            data.optJSONObject("context"),
                            "outline"
                        ));
                    }

                    @Override
                    public void onError(String message, int status) {
                        draftSession.setOutlineNodes(new JSONArray());
                    }
                }
            );
        }

        private void showWritingContext(JSONObject context) {
            if (context == null) {
                Ui.toast(activity, "创作上下文暂不可用");
                return;
            }
            LinearLayout body = Ui.column(activity);
            body.setPadding(
                Ui.dp(activity, 20),
                0,
                Ui.dp(activity, 20),
                Ui.dp(activity, 12)
            );
            JSONObject counts = context.optJSONObject("counts");
            if (counts != null) {
                body.addView(Ui.text(
                    activity,
                    counts.optInt("adoptedDiscussions") + " 条采纳结论 · " +
                        counts.optInt("outlineOpen") + " 个待推进大纲节点 · " +
                        counts.optInt("activeTasks") + " 项相关待办 · " +
                        counts.optInt("openReviews") + " 条本人待处理评审 · " +
                        counts.optInt("worldbooks") + " 本共享世界书",
                    12,
                    Ui.MUTED
                ));
            }
            addWritingContextSection(
                body,
                "创作方向",
                context.optString("brief", "项目方尚未填写创作方向。")
            );
            addWritingContextSection(
                body,
                "共同大纲",
                outlineContextText(
                    ScreenTools.array(context, "outline"),
                    context.optJSONObject("activeOutlineNode")
                )
            );
            addWritingContextSection(
                body,
                "上一棒交接",
                latestHandoffText(context.optJSONObject("latestHandoff"))
            );
            addWritingContextSection(
                body,
                "已采纳结论",
                discussionContextText(ScreenTools.array(context, "adoptedDiscussions"))
            );
            addWritingContextSection(
                body,
                "当前待办",
                taskContextText(ScreenTools.array(context, "activeTasks"))
            );
            addWritingContextSection(
                body,
                "我的待处理评审",
                reviewContextText(ScreenTools.array(context, "openReviews"))
            );
            addWritingContextSection(
                body,
                "共享世界书",
                worldbookContextText(ScreenTools.array(context, "worldbooks"))
            );
            new AlertDialog.Builder(activity)
                .setTitle("创作上下文")
                .setView(Ui.scroll(activity, body))
                .setNeutralButton("打开协作室", (dialog, which) -> activity.navigate(
                    new CollaborationScreen(activity, projectId, project.optString("name"))
                ))
                .setPositiveButton("关闭", null)
                .show();
        }

        private void addWritingContextSection(
            LinearLayout parent,
            String title,
            String content
        ) {
            parent.addView(Ui.label(activity, title));
            TextView text = Ui.text(
                activity,
                content == null || content.isBlank() ? "暂无内容" : content,
                13,
                Ui.TEXT
            );
            text.setLineSpacing(Ui.dp(activity, 4), 1f);
            parent.addView(text);
        }

        private String latestHandoffText(JSONObject latest) {
            if (latest == null) return "这是故事的第一棒，还没有上一段交接。";
            StringBuilder text = new StringBuilder();
            text.append("第 ")
                .append(latest.optInt("continuationSeq"))
                .append(" 段 · ")
                .append(latest.optString("authorName", "已删除用户"));
            JSONObject handoff = latest.optJSONObject("handoff");
            if (handoff == null ||
                (
                    handoff.optString("progress").isBlank() &&
                    handoff.optString("openThreads").isBlank() &&
                    handoff.optString("nextSuggestion").isBlank()
                )
            ) {
                String preview = latest.optString("contentPreview");
                return text.append("\n").append(
                    preview.isBlank() ? "上一段尚未填写交接单。" : preview
                ).toString();
            }
            appendContextLine(text, "本段推进", handoff.optString("progress"));
            appendContextLine(text, "未解线索", handoff.optString("openThreads"));
            appendContextLine(text, "下一棒建议", handoff.optString("nextSuggestion"));
            return text.toString();
        }

        private String discussionContextText(JSONArray discussions) {
            if (discussions.length() == 0) return "还没有已采纳的创作结论。";
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < discussions.length(); i++) {
                JSONObject item = discussions.optJSONObject(i);
                if (item == null) continue;
                appendContextLine(
                    text,
                    item.optString("categoryLabel", "讨论"),
                    item.optString("outcome", item.optString("proposal"))
                );
            }
            return text.toString();
        }

        private String outlineContextText(JSONArray outline, JSONObject active) {
            if (outline.length() == 0) return "团队还没有建立共同大纲。";
            StringBuilder text = new StringBuilder();
            if (active != null) {
                appendContextLine(
                    text,
                    "当前目标 · " + active.optString("title", "剧情节点"),
                    active.optString("description", active.optString("statusLabel"))
                );
            }
            int added = 0;
            for (int i = 0; i < outline.length() && added < 7; i++) {
                JSONObject node = outline.optJSONObject(i);
                if (node == null || (active != null && active.optString("id")
                    .equals(node.optString("id")))) {
                    continue;
                }
                appendContextLine(
                    text,
                    node.optString("statusLabel", "待写") + " · " +
                        node.optString("title", "剧情节点"),
                    node.optString("description")
                );
                added++;
            }
            return text.toString();
        }

        private String taskContextText(JSONArray tasks) {
            if (tasks.length() == 0) return "没有与你当前接棒直接相关的待办。";
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                String owner = task.optString("assigneeName");
                appendContextLine(
                    text,
                    task.optString("title", "创作任务"),
                    owner.isBlank() ? "待认领" : owner
                );
            }
            return text.toString();
        }

        private String reviewContextText(JSONArray reviews) {
            if (reviews.length() == 0) return "你在本项目没有待处理评审。";
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < reviews.length(); i++) {
                JSONObject review = reviews.optJSONObject(i);
                if (review == null) continue;
                appendContextLine(
                    text,
                    "第 " + review.optInt("continuationSeq") + " 段 · " +
                        review.optString("categoryLabel", "评审"),
                    review.optString("content")
                );
            }
            return text.toString();
        }

        private String worldbookContextText(JSONArray worldbooks) {
            if (worldbooks.length() == 0) return "该小说还没有关联世界书。";
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < worldbooks.length(); i++) {
                JSONObject worldbook = worldbooks.optJSONObject(i);
                if (worldbook == null) continue;
                String overview = worldbook.optString("premise");
                if (overview.isBlank()) overview = worldbook.optString("coreConflict");
                appendContextLine(
                    text,
                    "《" + worldbook.optString("title", "世界书") + "》",
                    overview.isBlank()
                        ? worldbook.optInt("entryCount") + " 条设定"
                        : overview
                );
            }
            return text.toString();
        }

        private void appendContextLine(
            StringBuilder target,
            String label,
            String value
        ) {
            if (value == null || value.isBlank()) return;
            if (target.length() > 0) target.append("\n\n");
            target.append(label).append("：").append(value.trim());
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
            content.setFilters(new InputFilter[]{new InputFilter.LengthFilter(12000)});
            content.setText(revisionContext.optString("currentContent"));
            form.addView(content);
            form.addView(Ui.label(activity, "修改说明"));
            EditText note = Ui.input(activity, "概括本次修改及原因", true);
            note.setMinLines(3);
            note.setFilters(new InputFilter[]{new InputFilter.LengthFilter(500)});
            form.addView(note);

            JSONArray openReviews = ScreenTools.array(revisionContext, "openReviews");
            List<CheckBox> reviewChecks = new ArrayList<>();
            if (openReviews.length() > 0) {
                form.addView(Ui.label(activity, "本次处理的待评审"));
                for (int index = 0; index < openReviews.length(); index++) {
                    JSONObject review = openReviews.optJSONObject(index);
                    if (review == null) continue;
                    CheckBox check = new CheckBox(activity);
                    check.setText(
                        review.optString("categoryLabel") + " · " +
                            review.optString("authorName") + "\n" +
                            review.optString("content")
                    );
                    check.setTextSize(13);
                    check.setTextColor(Ui.TEXT);
                    check.setTag(review.optString("id"));
                    check.setPadding(0, Ui.dp(activity, 5), 0, Ui.dp(activity, 5));
                    form.addView(check);
                    reviewChecks.add(check);
                }
            }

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
                    if (revisionNote.isEmpty()) {
                        Ui.toast(activity, "请填写本次修改说明");
                        return;
                    }
                    JSONArray reviewIds = new JSONArray();
                    for (CheckBox check : reviewChecks) {
                        if (check.isChecked()) reviewIds.put(String.valueOf(check.getTag()));
                    }
                    Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(save, true, "保存修订");
                    activity.api().post(
                        "/projects/" + projectId + "/continuations/" +
                            continuationId + "/revisions",
                        ScreenTools.json(
                            "content", nextContent,
                            "note", revisionNote,
                            "baseRevisionCount", revisionContext.optInt("revisionCount"),
                            "reviewIds", reviewIds
                        ),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                dialog.dismiss();
                                int resolved = data.optInt("resolvedReviewCount");
                                Ui.toast(
                                    activity,
                                    resolved > 0
                                        ? "修订已保存，并处理 " + resolved + " 条评审"
                                        : "修订已保存"
                                );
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
        static final int TAB_BRIEF = 0;
        static final int TAB_OUTLINE = 1;
        static final int TAB_WORLDBOOKS = 2;
        static final int TAB_DISCUSSIONS = 3;
        static final int TAB_REVIEWS = 4;
        static final int TAB_TASKS = 5;
        static final int TAB_TEAM = 6;

        private static final String[] CATEGORY_VALUES = {
            "idea", "plot", "character", "continuity", "world"
        };
        private static final String[] CATEGORY_LABELS = {
            "灵感", "情节", "人物", "衔接", "世界设定"
        };
        private static final String[] REVIEW_CATEGORY_VALUES = {
            "continuity", "character", "plot", "world", "style", "highlight"
        };
        private static final String[] REVIEW_CATEGORY_LABELS = {
            "衔接", "人物", "情节", "世界设定", "文风", "亮点"
        };

        private final MainActivity activity;
        private final String projectId;
        private final String projectName;
        private FrameLayout host;
        private JSONObject collaboration;
        private int activeTab;
        private final String initialReviewTargetId;
        private boolean showResolvedReviews;
        private String pendingDiscussionId;

        CollaborationScreen(MainActivity activity, String projectId, String projectName) {
            this(activity, projectId, projectName, TAB_BRIEF, "");
        }

        CollaborationScreen(
            MainActivity activity,
            String projectId,
            String projectName,
            int initialTab
        ) {
            this(activity, projectId, projectName, initialTab, "");
        }

        CollaborationScreen(
            MainActivity activity,
            String projectId,
            String projectName,
            int initialTab,
            String initialReviewTargetId
        ) {
            this(
                activity,
                projectId,
                projectName,
                initialTab,
                initialReviewTargetId,
                ""
            );
        }

        CollaborationScreen(
            MainActivity activity,
            String projectId,
            String projectName,
            int initialTab,
            String initialReviewTargetId,
            String initialDiscussionId
        ) {
            this.activity = activity;
            this.projectId = projectId;
            this.projectName = projectName;
            this.activeTab = Math.max(TAB_BRIEF, Math.min(TAB_TEAM, initialTab));
            this.initialReviewTargetId = initialReviewTargetId == null ? "" : initialReviewTargetId;
            this.pendingDiscussionId = initialDiscussionId == null ? "" : initialDiscussionId;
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
                ScreenTools.array(collaboration, "team").length() + " 位团队成员  ·  " +
                    ScreenTools.array(collaboration, "worldbooks").length() + " 本共享世界书  ·  " +
                    collaboration.optInt("discussionCount") + " 条讨论  ·  " +
                    collaboration.optInt("openReviewCount") + " 条评审待处理  ·  " +
                    openOutlineCount() + " 个大纲节点待推进  ·  " +
                    openTaskCount() + " 项任务",
                13,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 14));
            page.addView(meta);

            HorizontalScrollView tabScroll = new HorizontalScrollView(activity);
            tabScroll.setHorizontalScrollBarEnabled(false);
            tabScroll.setFillViewport(false);
            LinearLayout tabs = Ui.row(activity);
            addTab(tabs, TAB_BRIEF, "方向");
            addTab(tabs, TAB_OUTLINE, "大纲");
            addTab(tabs, TAB_WORLDBOOKS, "世界书");
            addTab(tabs, TAB_DISCUSSIONS, "讨论");
            addTab(tabs, TAB_REVIEWS, "评审");
            addTab(tabs, TAB_TASKS, "任务");
            addTab(tabs, TAB_TEAM, "团队");
            tabScroll.addView(tabs, new HorizontalScrollView.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            page.addView(tabScroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            page.addView(Ui.space(activity, 14));

            if (activeTab == TAB_BRIEF) renderBrief(page);
            else if (activeTab == TAB_OUTLINE) renderOutline(page);
            else if (activeTab == TAB_WORLDBOOKS) renderWorldbooks(page);
            else if (activeTab == TAB_DISCUSSIONS) renderDiscussions(page);
            else if (activeTab == TAB_REVIEWS) renderReviews(page);
            else if (activeTab == TAB_TASKS) renderTasks(page);
            else renderTeam(page);
            host.addView(Ui.scroll(activity, page));
            if (activeTab == TAB_DISCUSSIONS && !pendingDiscussionId.isEmpty()) {
                String discussionId = pendingDiscussionId;
                pendingDiscussionId = "";
                host.post(() -> openDiscussion(discussionId));
            }
        }

        private void addTab(LinearLayout tabs, int index, String label) {
            Button button = Ui.button(activity, label, activeTab == index);
            button.setSelected(activeTab == index);
            button.setOnClickListener(view -> {
                activeTab = index;
                render();
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                Ui.dp(activity, 78),
                Ui.dp(activity, 44),
                0
            );
            if (index > 0) params.leftMargin = Ui.dp(activity, 7);
            tabs.addView(button, params);
        }

        private void renderBrief(LinearLayout page) {
            page.addView(Ui.sectionTitle(activity, "当前创作方向"));
            EditText brief = Ui.input(activity, "尚未设定创作方向", true);
            brief.setMinLines(7);
            brief.setFilters(new InputFilter[]{new InputFilter.LengthFilter(2000)});
            brief.setText(collaboration.optString("brief"));
            boolean canEdit = collaboration.optBoolean("canEditBrief");
            brief.setFocusable(canEdit);
            brief.setFocusableInTouchMode(canEdit);
            brief.setClickable(canEdit);
            brief.setCursorVisible(canEdit);
            page.addView(brief);
            if (!canEdit) return;

            Button save = Ui.button(activity, "保存方向", true);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 46)
            );
            params.topMargin = Ui.dp(activity, 10);
            page.addView(save, params);
            save.setOnClickListener(view -> {
                Ui.setBusy(save, true, "保存方向");
                activity.api().post(
                    "/projects/" + projectId + "/collaboration/brief",
                    ScreenTools.json("brief", brief.getText().toString().trim()),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.toast(activity, "创作方向已保存");
                            load();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(save, false, "保存方向");
                            Ui.toast(activity, message);
                        }
                    }
                );
            });
        }

        private int openOutlineCount() {
            JSONArray outline = ScreenTools.array(collaboration, "outline");
            int count = 0;
            for (int i = 0; i < outline.length(); i++) {
                JSONObject node = outline.optJSONObject(i);
                if (node != null && !"drafted".equals(node.optString("status"))) count++;
            }
            return count;
        }

        private void renderOutline(LinearLayout page) {
            JSONArray outline = ScreenTools.array(collaboration, "outline");
            if (collaboration.optBoolean("canManageOutline")) {
                Button create = Ui.button(activity, "添加剧情节点", true);
                create.setOnClickListener(view -> showOutlineForm(null));
                page.addView(create, taskFullButton(0));
            }
            page.addView(Ui.sectionTitle(
                activity,
                "共同大纲 · " + openOutlineCount() + " 个待推进 · " +
                    (outline.length() - openOutlineCount()) + " 个已落稿"
            ));
            if (outline.length() == 0) {
                page.addView(Ui.empty(
                    activity,
                    "还没有共同大纲",
                    "团队可先把已采纳结论整理成第一个剧情节点"
                ));
                return;
            }

            for (int index = 0; index < outline.length(); index++) {
                JSONObject node = outline.optJSONObject(index);
                if (node == null) continue;
                if (index > 0) page.addView(Ui.space(activity, 9));
                LinearLayout panel = Ui.panel(activity);
                LinearLayout top = Ui.row(activity);
                TextView title = Ui.heading(
                    activity,
                    (index + 1) + ". " + node.optString("title"),
                    16
                );
                top.addView(title, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                String status = node.optString("status", "planned");
                top.addView(Ui.badge(
                    activity,
                    node.optString("statusLabel", "待写"),
                    "drafted".equals(status)
                        ? Ui.PRIMARY_DARK
                        : ("writing".equals(status) ? Ui.BLUE : Ui.GOLD),
                    "drafted".equals(status)
                        ? Ui.SOFT_GREEN
                        : ("writing".equals(status) ? Ui.SOFT_BLUE : Ui.SOFT_GOLD)
                ));
                panel.addView(top);

                String description = node.optString("description").trim();
                TextView detail = Ui.text(
                    activity,
                    description.isEmpty() ? "尚未补充节点说明。" : description,
                    13,
                    description.isEmpty() ? Ui.MUTED : Ui.TEXT
                );
                detail.setLineSpacing(Ui.dp(activity, 4), 1f);
                detail.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(detail);

                JSONArray sequences = ScreenTools.array(node, "linkedContinuationSeqs");
                StringBuilder metaText = new StringBuilder();
                if (sequences.length() > 0) {
                    metaText.append("已回填第 ");
                    for (int i = 0; i < sequences.length(); i++) {
                        if (i > 0) metaText.append("、");
                        metaText.append(sequences.optInt(i));
                    }
                    metaText.append(" 段");
                } else {
                    metaText.append("尚未回填正文");
                }
                metaText.append("  ·  由 ")
                    .append(node.optString("creatorName", "已删除用户"))
                    .append(" 创建");
                TextView meta = Ui.text(activity, metaText.toString(), 12, Ui.MUTED);
                meta.setPadding(0, Ui.dp(activity, 7), 0, 0);
                panel.addView(meta);

                JSONObject linkedDiscussion = node.optJSONObject("linkedDiscussion");
                if (linkedDiscussion != null) {
                    String outcome = linkedDiscussion.optString("outcome").trim();
                    if (outcome.isEmpty()) outcome = linkedDiscussion.optString("proposal").trim();
                    Button discussion = Ui.button(
                        activity,
                        "查看共识" + (outcome.isEmpty() ? "" : " · " + compact(outcome, 28)),
                        false
                    );
                    discussion.setOnClickListener(view -> {
                        pendingDiscussionId = linkedDiscussion.optString("id");
                        activeTab = TAB_DISCUSSIONS;
                        render();
                    });
                    panel.addView(discussion, taskFullButton(10));
                }
                JSONObject linkedTask = node.optJSONObject("linkedTask");
                if (linkedTask != null) {
                    Button task = Ui.button(
                        activity,
                        "查看任务 · " + linkedTask.optString("title"),
                        false
                    );
                    task.setOnClickListener(view -> {
                        activeTab = TAB_TASKS;
                        render();
                    });
                    panel.addView(task, taskFullButton(8));
                }

                if (node.optBoolean("canMove")) {
                    LinearLayout moves = Ui.row(activity);
                    Button up = Ui.button(activity, "上移", false);
                    up.setEnabled(index > 0);
                    up.setOnClickListener(view -> moveOutlineNode(node.optString("id"), "up", up));
                    moves.addView(up, new LinearLayout.LayoutParams(
                        0,
                        Ui.dp(activity, 42),
                        1
                    ));
                    Button down = Ui.button(activity, "下移", false);
                    down.setEnabled(index < outline.length() - 1);
                    down.setOnClickListener(view -> moveOutlineNode(
                        node.optString("id"),
                        "down",
                        down
                    ));
                    LinearLayout.LayoutParams downParams = new LinearLayout.LayoutParams(
                        0,
                        Ui.dp(activity, 42),
                        1
                    );
                    downParams.leftMargin = Ui.dp(activity, 8);
                    moves.addView(down, downParams);
                    LinearLayout.LayoutParams moveParams = new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    );
                    moveParams.topMargin = Ui.dp(activity, 10);
                    panel.addView(moves, moveParams);
                }
                if (node.optBoolean("canEdit")) {
                    Button edit = Ui.button(activity, "编辑节点", false);
                    edit.setOnClickListener(view -> showOutlineForm(node));
                    panel.addView(edit, taskFullButton(8));
                }
                if (node.optBoolean("canDelete")) {
                    Button delete = Ui.dangerButton(activity, "删除节点");
                    delete.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "删除大纲节点",
                        "删除后无法恢复；已有正文回填的节点不能删除。",
                        "删除",
                        () -> deleteOutlineNode(node.optString("id"))
                    ));
                    panel.addView(delete, taskFullButton(8));
                }
                page.addView(panel);
            }
        }

        private void showOutlineForm(JSONObject node) {
            boolean editing = node != null;
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            EditText title = WorldbookScreen.addInput(
                form,
                "剧情节点标题",
                "例如：倒走的站台时钟",
                false
            );
            title.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
            EditText description = WorldbookScreen.addInput(
                form,
                "节点说明",
                "这一节点要发生什么、解决什么或留下什么悬念",
                true
            );
            description.setMinLines(4);
            description.setFilters(new InputFilter[]{new InputFilter.LengthFilter(2000)});
            if (editing) {
                title.setText(node.optString("title"));
                description.setText(node.optString("description"));
            }

            form.addView(Ui.label(activity, "节点状态"));
            List<String> statusLabels = new ArrayList<>();
            statusLabels.add("待写");
            statusLabels.add("创作中");
            statusLabels.add("已落稿");
            Spinner status = WorldbookScreen.spinner(activity, statusLabels);
            String currentStatus = editing ? node.optString("status", "planned") : "planned";
            status.setSelection(
                "drafted".equals(currentStatus) ? 2 : ("writing".equals(currentStatus) ? 1 : 0)
            );
            form.addView(status, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));

            List<String> taskIds = new ArrayList<>();
            List<String> taskLabels = new ArrayList<>();
            taskIds.add("");
            taskLabels.add("不关联创作任务");
            JSONArray tasks = ScreenTools.array(collaboration, "tasks");
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                taskIds.add(task.optString("id"));
                taskLabels.add(
                    task.optString("statusLabel") + " · " + task.optString("title")
                );
            }
            form.addView(Ui.label(activity, "关联任务"));
            Spinner task = WorldbookScreen.spinner(activity, taskLabels);
            String linkedTaskId = editing && node.optJSONObject("linkedTask") != null
                ? node.optJSONObject("linkedTask").optString("id")
                : "";
            task.setSelection(Math.max(0, taskIds.indexOf(linkedTaskId)));
            form.addView(task, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));

            List<String> discussionIds = new ArrayList<>();
            List<String> discussionLabels = new ArrayList<>();
            discussionIds.add("");
            discussionLabels.add("不关联已采纳结论");
            JSONArray discussions = ScreenTools.array(collaboration, "discussions");
            for (int i = 0; i < discussions.length(); i++) {
                JSONObject discussion = discussions.optJSONObject(i);
                if (discussion == null || !"adopted".equals(discussion.optString("status"))) {
                    continue;
                }
                discussionIds.add(discussion.optString("id"));
                discussionLabels.add(compact(
                    discussion.optString("outcome", discussion.optString("content")),
                    48
                ));
            }
            JSONObject linkedDiscussion = editing ? node.optJSONObject("linkedDiscussion") : null;
            String linkedDiscussionId = linkedDiscussion == null
                ? ""
                : linkedDiscussion.optString("id");
            if (
                !linkedDiscussionId.isEmpty() &&
                !discussionIds.contains(linkedDiscussionId)
            ) {
                discussionIds.add(linkedDiscussionId);
                discussionLabels.add(compact(
                    linkedDiscussion.optString(
                        "outcome",
                        linkedDiscussion.optString("proposal", "历史创作结论")
                    ),
                    48
                ));
            }
            form.addView(Ui.label(activity, "关联共识"));
            Spinner discussion = WorldbookScreen.spinner(activity, discussionLabels);
            discussion.setSelection(Math.max(0, discussionIds.indexOf(linkedDiscussionId)));
            form.addView(discussion, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(editing ? "编辑剧情节点" : "添加剧情节点")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton(editing ? "保存" : "添加", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> {
                    String titleValue = title.getText().toString().trim();
                    if (titleValue.isEmpty()) {
                        Ui.toast(activity, "请填写剧情节点标题");
                        return;
                    }
                    int statusPosition = status.getSelectedItemPosition();
                    String statusValue = statusPosition == 2
                        ? "drafted"
                        : (statusPosition == 1 ? "writing" : "planned");
                    JSONObject body = ScreenTools.json(
                        "title", titleValue,
                        "description", description.getText().toString().trim(),
                        "status", statusValue,
                        "linkedTaskId", taskIds.get(Math.max(0, task.getSelectedItemPosition())),
                        "linkedDiscussionId", discussionIds.get(
                            Math.max(0, discussion.getSelectedItemPosition())
                        )
                    );
                    Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(save, true, editing ? "保存" : "添加");
                    String path = "/projects/" + projectId + "/collaboration/outline" +
                        (editing ? "/" + node.optString("id") : "");
                    activity.api().post(path, body, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, editing ? "大纲节点已保存" : "剧情节点已添加");
                            load();
                        }

                        @Override
                        public void onError(String message, int responseStatus) {
                            Ui.setBusy(save, false, editing ? "保存" : "添加");
                            Ui.toast(activity, message);
                        }
                    });
                }));
            dialog.show();
        }

        private void moveOutlineNode(String nodeId, String direction, Button button) {
            Ui.setBusy(button, true, "up".equals(direction) ? "上移" : "下移");
            activity.api().post(
                "/projects/" + projectId + "/collaboration/outline/" + nodeId + "/move",
                ScreenTools.json("direction", direction),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(button, false, "up".equals(direction) ? "上移" : "下移");
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void deleteOutlineNode(String nodeId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/outline/" + nodeId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "大纲节点已删除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private String compact(String value, int maxLength) {
            String text = value == null ? "" : value.replaceAll("\\s+", " ").trim();
            return text.length() <= maxLength
                ? text
                : text.substring(0, maxLength) + "…";
        }

        private void renderWorldbooks(LinearLayout page) {
            JSONArray books = ScreenTools.array(collaboration, "worldbooks");
            if (books.length() == 0) {
                page.addView(Ui.empty(activity, "还没有共享世界书", "关联世界书后会显示在这里"));
                return;
            }
            for (int index = 0; index < books.length(); index++) {
                JSONObject book = books.optJSONObject(index);
                if (book == null) continue;
                if (index > 0) page.addView(Ui.space(activity, 10));
                LinearLayout panel = Ui.panel(activity);
                LinearLayout top = Ui.row(activity);
                TextView title = Ui.heading(activity, book.optString("title"), 17);
                title.setMaxLines(2);
                top.addView(title, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                Button view = Ui.button(activity, "查看设定", false);
                view.setOnClickListener(button -> showWorldbook(book));
                top.addView(view, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Ui.dp(activity, 40)
                ));
                panel.addView(top);
                JSONArray entries = ScreenTools.array(book, "entries");
                TextView meta = Ui.text(
                    activity,
                    book.optString("ownerName") + "  ·  " + entries.length() + " 条设定  ·  " +
                        ScreenTools.array(book, "relations").length() + " 条关系",
                    12,
                    Ui.MUTED
                );
                meta.setPadding(0, Ui.dp(activity, 7), 0, 0);
                panel.addView(meta);
                page.addView(panel);
            }
        }

        private void showWorldbook(JSONObject book) {
            LinearLayout content = Ui.column(activity);
            content.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 16));
            String overview = joinNonEmpty(
                labelLine("题材", book.optString("genre")),
                labelLine("气质", book.optString("tone")),
                labelLine("世界前提", book.optString("premise")),
                labelLine("核心冲突", book.optString("coreConflict")),
                labelLine("世界规则", book.optString("worldRules"))
            );
            if (!overview.isEmpty()) {
                TextView summary = Ui.text(activity, overview, 14, Ui.TEXT);
                summary.setLineSpacing(Ui.dp(activity, 5), 1f);
                content.addView(summary);
            }

            content.addView(Ui.sectionTitle(activity, "设定条目"));
            JSONArray entries = ScreenTools.array(book, "entries");
            if (entries.length() == 0) {
                content.addView(Ui.text(activity, "还没有设定条目", 13, Ui.MUTED));
            }
            for (int index = 0; index < entries.length(); index++) {
                JSONObject entry = entries.optJSONObject(index);
                if (entry == null) continue;
                if (index > 0) content.addView(Ui.divider(activity));
                TextView heading = Ui.heading(
                    activity,
                    worldCategoryLabel(entry.optString("category")) + " · " + entry.optString("title"),
                    14
                );
                heading.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 5));
                content.addView(heading);
                TextView text = Ui.text(
                    activity,
                    entry.optString("content", "尚未填写内容"),
                    14,
                    Ui.TEXT
                );
                text.setLineSpacing(Ui.dp(activity, 5), 1f);
                content.addView(text);
            }

            JSONArray relations = ScreenTools.array(book, "relations");
            if (relations.length() > 0) {
                content.addView(Ui.sectionTitle(activity, "关系"));
                for (int index = 0; index < relations.length(); index++) {
                    JSONObject relation = relations.optJSONObject(index);
                    if (relation == null) continue;
                    String line = relation.optString("sourceTitle") + " → " +
                        relation.optString("targetTitle") + " · " + relation.optString("label");
                    String description = relation.optString("description");
                    content.addView(Ui.heading(activity, line, 13));
                    if (!description.isEmpty()) {
                        TextView detail = Ui.text(activity, description, 13, Ui.MUTED);
                        detail.setPadding(0, Ui.dp(activity, 3), 0, Ui.dp(activity, 9));
                        content.addView(detail);
                    }
                }
            }

            new AlertDialog.Builder(activity)
                .setTitle(book.optString("title"))
                .setView(Ui.scroll(activity, content))
                .setPositiveButton("关闭", null)
                .show();
        }

        private void renderDiscussions(LinearLayout page) {
            LinearLayout compose = Ui.panel(activity);
            List<String> categories = new ArrayList<>();
            for (String label : CATEGORY_LABELS) categories.add(label);
            Spinner category = WorldbookScreen.spinner(activity, categories);
            compose.addView(category, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));
            EditText input = Ui.input(activity, "写下建议、疑问或接力计划", true);
            input.setMinLines(4);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1200)});
            LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );
            inputParams.topMargin = Ui.dp(activity, 8);
            compose.addView(input, inputParams);
            Button publish = Ui.button(activity, "发布讨论", true);
            LinearLayout.LayoutParams publishParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 44)
            );
            publishParams.topMargin = Ui.dp(activity, 8);
            compose.addView(publish, publishParams);
            page.addView(compose);
            publish.setOnClickListener(view -> {
                String content = input.getText().toString().trim();
                if (content.isEmpty()) {
                    Ui.toast(activity, "请先写下讨论内容");
                    return;
                }
                Ui.setBusy(publish, true, "发布讨论");
                int position = Math.max(0, Math.min(
                    CATEGORY_VALUES.length - 1,
                    category.getSelectedItemPosition()
                ));
                activity.api().post(
                    "/projects/" + projectId + "/collaboration/discussions",
                    ScreenTools.json(
                        "category", CATEGORY_VALUES[position],
                        "content", content
                    ),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.toast(activity, "讨论已发布");
                            pendingDiscussionId = data.optString("id");
                            load();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(publish, false, "发布讨论");
                            Ui.toast(activity, message);
                        }
                    }
                );
            });

            JSONArray discussions = ScreenTools.array(collaboration, "discussions");
            if (discussions.length() == 0) {
                page.addView(Ui.empty(activity, "还没有协作讨论", "写下第一条创作建议"));
                return;
            }
            page.addView(Ui.sectionTitle(activity, "最近讨论"));
            for (int index = 0; index < discussions.length(); index++) {
                JSONObject discussion = discussions.optJSONObject(index);
                if (discussion == null) continue;
                if (index > 0) page.addView(Ui.space(activity, 9));
                LinearLayout panel = Ui.panel(activity);
                LinearLayout top = Ui.row(activity);
                TextView author = Ui.heading(
                    activity,
                    discussion.optString("categoryLabel") + " · " +
                        discussion.optString("authorName"),
                    14
                );
                top.addView(author, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                String discussionStatus = discussion.optString("status", "open");
                int statusColor = "adopted".equals(discussionStatus)
                    ? Ui.PRIMARY_DARK
                    : ("closed".equals(discussionStatus) ? Ui.MUTED : Ui.BLUE);
                int statusBackground = "adopted".equals(discussionStatus)
                    ? Ui.SOFT_GREEN
                    : ("closed".equals(discussionStatus)
                        ? Color.rgb(240, 242, 241)
                        : Ui.SOFT_BLUE);
                top.addView(Ui.badge(
                    activity,
                    discussion.optString("statusLabel", "讨论中"),
                    statusColor,
                    statusBackground
                ));
                panel.addView(top);
                TextView time = Ui.text(
                    activity,
                    ScreenTools.shortDate(discussion.optString("createdAt")),
                    12,
                    Ui.MUTED
                );
                time.setPadding(0, Ui.dp(activity, 4), 0, Ui.dp(activity, 8));
                panel.addView(time);
                TextView content = Ui.text(activity, discussion.optString("content"), 14, Ui.TEXT);
                content.setLineSpacing(Ui.dp(activity, 5), 1f);
                panel.addView(content);
                String outcome = discussion.optString("outcome").trim();
                if (!outcome.isEmpty()) {
                    TextView conclusion = Ui.text(
                        activity,
                        "结论：" + outcome,
                        13,
                        Ui.PRIMARY_DARK
                    );
                    conclusion.setPadding(0, Ui.dp(activity, 9), 0, 0);
                    panel.addView(conclusion);
                }

                if (discussion.optBoolean("canSupport")) {
                    boolean supported = discussion.optBoolean("isSupported");
                    String label = (supported ? "已支持 " : "支持 ") +
                        discussion.optInt("supportCount");
                    Button support = Ui.button(activity, label, supported);
                    support.setOnClickListener(view -> toggleDiscussionSupport(
                        discussion.optString("id"),
                        !supported,
                        support,
                        label
                    ));
                    panel.addView(support, taskFullButton(11));
                } else {
                    TextView supportCount = Ui.text(
                        activity,
                        discussion.optInt("supportCount") + " 人支持",
                        12,
                        Ui.MUTED
                    );
                    supportCount.setPadding(0, Ui.dp(activity, 9), 0, 0);
                    panel.addView(supportCount);
                }

                Button open = Ui.button(
                    activity,
                    "查看讨论 · " + discussion.optInt("replyCount") + " 回复",
                    false
                );
                open.setOnClickListener(view -> openDiscussion(discussion.optString("id")));
                panel.addView(open, taskFullButton(9));

                JSONObject linkedTask = discussion.optJSONObject("linkedTask");
                if (linkedTask != null) {
                    Button task = Ui.button(
                        activity,
                        "查看任务 · " + linkedTask.optString("statusLabel"),
                        false
                    );
                    task.setOnClickListener(view -> {
                        activeTab = TAB_TASKS;
                        render();
                    });
                    panel.addView(task, taskFullButton(9));
                }

                if (discussion.optBoolean("canDelete")) {
                    Button delete = Ui.dangerButton(activity, "删除讨论");
                    delete.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "删除讨论",
                        "这条讨论删除后无法恢复。",
                        "删除",
                        () -> deleteDiscussion(discussion.optString("id"))
                    ));
                    panel.addView(delete, taskFullButton(9));
                }
                page.addView(panel);
            }
        }

        private void toggleDiscussionSupport(
            String discussionId,
            boolean supported,
            Button button,
            String normalText
        ) {
            Ui.setBusy(button, true, normalText);
            activity.api().post(
                "/projects/" + projectId + "/collaboration/discussions/" +
                    discussionId + "/support",
                ScreenTools.json("supported", supported),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        pendingDiscussionId = discussionId;
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(button, false, normalText);
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void openDiscussion(String discussionId) {
            activity.api().get(
                "/projects/" + projectId + "/collaboration/discussions/" + discussionId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        JSONObject discussion = data.optJSONObject("discussion");
                        if (discussion == null) {
                            Ui.toast(activity, "讨论内容不存在");
                            return;
                        }
                        showDiscussion(discussion);
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void showDiscussion(JSONObject discussion) {
            String discussionId = discussion.optString("id");
            LinearLayout content = Ui.column(activity);
            content.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), Ui.dp(activity, 12));

            LinearLayout statusRow = Ui.row(activity);
            statusRow.addView(
                Ui.heading(
                    activity,
                    discussion.optString("categoryLabel") + " · " +
                        discussion.optString("authorName"),
                    15
                ),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1)
            );
            String status = discussion.optString("status", "open");
            statusRow.addView(Ui.badge(
                activity,
                discussion.optString("statusLabel", "讨论中"),
                "adopted".equals(status)
                    ? Ui.PRIMARY_DARK
                    : ("closed".equals(status) ? Ui.MUTED : Ui.BLUE),
                "adopted".equals(status)
                    ? Ui.SOFT_GREEN
                    : ("closed".equals(status) ? Color.rgb(240, 242, 241) : Ui.SOFT_BLUE)
            ));
            content.addView(statusRow);
            TextView time = Ui.text(
                activity,
                ScreenTools.shortDate(discussion.optString("createdAt")) + " · " +
                    discussion.optInt("supportCount") + " 人支持",
                12,
                Ui.MUTED
            );
            time.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 10));
            content.addView(time);
            TextView body = Ui.text(activity, discussion.optString("content"), 14, Ui.TEXT);
            body.setLineSpacing(Ui.dp(activity, 5), 1f);
            content.addView(body);

            String outcome = discussion.optString("outcome").trim();
            if (!outcome.isEmpty()) {
                TextView conclusion = Ui.text(
                    activity,
                    "创作结论\n" + outcome +
                        (discussion.optString("resolvedByName").isEmpty()
                            ? ""
                            : "\n\n" + discussion.optString("resolvedByName") + " · " +
                                ScreenTools.shortDate(discussion.optString("resolvedAt"))),
                    13,
                    Ui.PRIMARY_DARK
                );
                conclusion.setPadding(
                    Ui.dp(activity, 11),
                    Ui.dp(activity, 10),
                    Ui.dp(activity, 11),
                    Ui.dp(activity, 10)
                );
                conclusion.setBackground(Ui.background(
                    Ui.SOFT_GREEN,
                    Color.TRANSPARENT,
                    6,
                    activity
                ));
                LinearLayout.LayoutParams conclusionParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                conclusionParams.topMargin = Ui.dp(activity, 12);
                content.addView(conclusion, conclusionParams);
            }

            final AlertDialog[] dialogHolder = new AlertDialog[1];
            JSONObject linkedTask = discussion.optJSONObject("linkedTask");
            if (linkedTask != null) {
                Button task = Ui.button(
                    activity,
                    "查看任务 · " + linkedTask.optString("title"),
                    false
                );
                task.setOnClickListener(view -> {
                    if (dialogHolder[0] != null) dialogHolder[0].dismiss();
                    activeTab = TAB_TASKS;
                    render();
                });
                content.addView(task, taskFullButton(12));
            }

            JSONArray replies = ScreenTools.array(discussion, "replies");
            content.addView(Ui.sectionTitle(activity, "回复 " + replies.length()));
            if (replies.length() == 0) {
                content.addView(Ui.text(activity, "还没有回复", 13, Ui.MUTED));
            }
            for (int index = 0; index < replies.length(); index++) {
                JSONObject reply = replies.optJSONObject(index);
                if (reply == null) continue;
                content.addView(Ui.divider(activity));
                LinearLayout replyTop = Ui.row(activity);
                TextView replyAuthor = Ui.heading(
                    activity,
                    reply.optString("authorName"),
                    13
                );
                replyTop.addView(replyAuthor, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                if (reply.optBoolean("canDelete")) {
                    Button delete = Ui.dangerButton(activity, "删除");
                    delete.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "删除回复",
                        "这条回复删除后无法恢复。",
                        "删除",
                        () -> {
                            if (dialogHolder[0] != null) dialogHolder[0].dismiss();
                            deleteDiscussionReply(discussionId, reply.optString("id"));
                        }
                    ));
                    replyTop.addView(delete, new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Ui.dp(activity, 38)
                    ));
                }
                content.addView(replyTop);
                TextView replyMeta = Ui.text(
                    activity,
                    ScreenTools.shortDate(reply.optString("createdAt")),
                    12,
                    Ui.MUTED
                );
                replyMeta.setPadding(0, Ui.dp(activity, 3), 0, Ui.dp(activity, 5));
                content.addView(replyMeta);
                TextView replyBody = Ui.text(activity, reply.optString("content"), 14, Ui.TEXT);
                replyBody.setLineSpacing(Ui.dp(activity, 5), 1f);
                content.addView(replyBody);
            }

            if (discussion.optBoolean("canReply")) {
                EditText replyInput = Ui.input(activity, "回应观点或补充接力计划", true);
                replyInput.setMinLines(3);
                replyInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
                LinearLayout.LayoutParams replyInputParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                );
                replyInputParams.topMargin = Ui.dp(activity, 12);
                content.addView(replyInput, replyInputParams);
                Button reply = Ui.button(activity, "发布回复", true);
                reply.setOnClickListener(view -> {
                    String replyText = replyInput.getText().toString().trim();
                    if (replyText.isEmpty()) {
                        Ui.toast(activity, "请先写下回复内容");
                        return;
                    }
                    Ui.setBusy(reply, true, "发布回复");
                    activity.api().post(
                        "/projects/" + projectId + "/collaboration/discussions/" +
                            discussionId + "/replies",
                        ScreenTools.json("content", replyText),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                if (dialogHolder[0] != null) dialogHolder[0].dismiss();
                                pendingDiscussionId = discussionId;
                                Ui.toast(activity, "回复已发布");
                                load();
                            }

                            @Override
                            public void onError(String message, int responseStatus) {
                                Ui.setBusy(reply, false, "发布回复");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                });
                content.addView(reply, taskFullButton(8));
            } else {
                TextView closed = Ui.text(
                    activity,
                    "讨论已关闭，历史回复仍可查看。",
                    13,
                    Ui.MUTED
                );
                closed.setPadding(0, Ui.dp(activity, 12), 0, 0);
                content.addView(closed);
            }

            if (discussion.optBoolean("canManageConsensus")) {
                Button consensus = Ui.button(
                    activity,
                    discussion.optString("outcome").isEmpty() ? "形成创作共识" : "更新讨论结论",
                    true
                );
                consensus.setOnClickListener(view -> {
                    if (dialogHolder[0] != null) dialogHolder[0].dismiss();
                    showDiscussionConsensusForm(discussion);
                });
                content.addView(consensus, taskFullButton(12));
            }

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("创作讨论")
                .setView(Ui.scroll(activity, content))
                .setPositiveButton("关闭", null)
                .create();
            dialogHolder[0] = dialog;
            dialog.show();
        }

        private void deleteDiscussionReply(String discussionId, String replyId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/discussions/" +
                    discussionId + "/replies/" + replyId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        pendingDiscussionId = discussionId;
                        Ui.toast(activity, "回复已删除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void showDiscussionConsensusForm(JSONObject discussion) {
            String discussionId = discussion.optString("id");
            List<String> statuses = new ArrayList<>();
            statuses.add("讨论中");
            statuses.add("已采纳");
            statuses.add("已关闭");
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            form.addView(Ui.label(activity, "讨论状态"));
            Spinner status = WorldbookScreen.spinner(activity, statuses);
            String currentStatus = discussion.optString("status", "open");
            status.setSelection(
                "adopted".equals(currentStatus) ? 1 : ("closed".equals(currentStatus) ? 2 : 0)
            );
            form.addView(status, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));
            EditText outcome = WorldbookScreen.addInput(
                form,
                "创作结论",
                "采纳时写明团队接下来要执行的结论；关闭时可说明原因",
                true
            );
            outcome.setMinLines(4);
            outcome.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1200)});
            outcome.setText(discussion.optString("outcome"));

            JSONObject linkedTask = discussion.optJSONObject("linkedTask");
            CheckBox createTask = new CheckBox(activity);
            createTask.setText("同时生成创作任务");
            createTask.setTextColor(Ui.TEXT);
            createTask.setTextSize(14);
            EditText taskTitle = null;
            LinearLayout taskFields = null;
            final String[] dueDate = {""};
            if (linkedTask == null) {
                form.addView(createTask);
                taskFields = Ui.column(activity);
                taskTitle = WorldbookScreen.addInput(
                    taskFields,
                    "任务名称",
                    "可留空，由讨论内容自动生成",
                    false
                );
                taskTitle.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
                taskFields.addView(Ui.label(activity, "截止日期"));
                Button chooseDate = Ui.button(activity, "选择日期", false);
                chooseDate.setOnClickListener(view -> showDatePicker(dueDate[0], value -> {
                    dueDate[0] = value;
                    chooseDate.setText(value);
                }));
                taskFields.addView(chooseDate, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 44)
                ));
                taskFields.setVisibility(View.GONE);
                form.addView(taskFields);
            } else {
                TextView linked = Ui.text(
                    activity,
                    "已关联任务“" + linkedTask.optString("title") + "”，不会重复创建。",
                    13,
                    Ui.PRIMARY_DARK
                );
                linked.setPadding(0, Ui.dp(activity, 12), 0, 0);
                form.addView(linked);
            }
            LinearLayout finalTaskFields = taskFields;
            EditText finalTaskTitle = taskTitle;
            Runnable syncTaskFields = () -> {
                boolean adopted = status.getSelectedItemPosition() == 1;
                createTask.setEnabled(adopted);
                if (!adopted) createTask.setChecked(false);
                if (finalTaskFields != null) {
                    finalTaskFields.setVisibility(
                        adopted && createTask.isChecked() ? View.VISIBLE : View.GONE
                    );
                }
            };
            status.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                @Override
                public void onItemSelected(
                    android.widget.AdapterView<?> parent,
                    View view,
                    int position,
                    long id
                ) {
                    syncTaskFields.run();
                }

                @Override
                public void onNothingSelected(android.widget.AdapterView<?> parent) {
                }
            });
            createTask.setOnCheckedChangeListener((button, checked) -> syncTaskFields.run());
            syncTaskFields.run();

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("讨论结论")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> {
                    int position = status.getSelectedItemPosition();
                    String statusValue = position == 1 ? "adopted" : (position == 2 ? "closed" : "open");
                    String outcomeValue = outcome.getText().toString().trim();
                    if ("adopted".equals(statusValue) && outcomeValue.isEmpty()) {
                        Ui.toast(activity, "采纳讨论时需要写明结论");
                        return;
                    }
                    boolean shouldCreateTask = linkedTask == null && createTask.isChecked();
                    JSONObject body = ScreenTools.json(
                        "status", statusValue,
                        "outcome", outcomeValue,
                        "createTask", shouldCreateTask
                    );
                    if (shouldCreateTask) {
                        try {
                            body.put(
                                "taskTitle",
                                finalTaskTitle == null
                                    ? ""
                                    : finalTaskTitle.getText().toString().trim()
                            );
                            body.put("dueDate", dueDate[0]);
                        } catch (Exception ignoredPut) {
                        }
                    }
                    Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(save, true, "保存");
                    activity.api().post(
                        "/projects/" + projectId + "/collaboration/discussions/" +
                            discussionId + "/consensus",
                        body,
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                dialog.dismiss();
                                pendingDiscussionId = discussionId;
                                Ui.toast(
                                    activity,
                                    shouldCreateTask
                                        ? "共识已转为创作任务"
                                        : "讨论结论已保存"
                                );
                                load();
                            }

                            @Override
                            public void onError(String message, int responseStatus) {
                                Ui.setBusy(save, false, "保存");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                }));
            dialog.show();
        }

        private void renderReviews(LinearLayout page) {
            JSONArray targets = ScreenTools.array(collaboration, "reviewTargets");
            if (targets.length() == 0) {
                page.addView(Ui.empty(activity, "还没有可评审段落", "正文发布后即可逐段评审"));
                return;
            }

            LinearLayout compose = Ui.panel(activity);
            compose.addView(Ui.label(activity, "评审段落"));
            List<String> targetIds = new ArrayList<>();
            List<String> targetLabels = new ArrayList<>();
            int selectedTarget = 0;
            for (int index = 0; index < targets.length(); index++) {
                JSONObject target = targets.optJSONObject(index);
                if (target == null) continue;
                targetIds.add(target.optString("id"));
                String preview = target.optString("preview").replaceAll("\\s+", " ").trim();
                if (preview.length() > 34) preview = preview.substring(0, 34) + "…";
                targetLabels.add(
                    "第 " + target.optInt("seq") + " 段 · " +
                        target.optString("authorName") +
                        (preview.isEmpty() ? "" : " · " + preview)
                );
                if (initialReviewTargetId.equals(target.optString("id"))) {
                    selectedTarget = targetIds.size() - 1;
                }
            }
            Spinner target = WorldbookScreen.spinner(activity, targetLabels);
            target.setSelection(Math.max(0, selectedTarget));
            compose.addView(target, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));

            compose.addView(Ui.label(activity, "评审分类"));
            List<String> categoryLabels = new ArrayList<>();
            for (String label : REVIEW_CATEGORY_LABELS) categoryLabels.add(label);
            Spinner category = WorldbookScreen.spinner(activity, categoryLabels);
            compose.addView(category, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 48)
            ));

            compose.addView(Ui.label(activity, "具体反馈"));
            EditText input = Ui.input(activity, "指出具体问题、亮点或可执行的修改建议", true);
            input.setMinLines(4);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1200)});
            compose.addView(input);
            Button publish = Ui.button(activity, "提交评审", true);
            LinearLayout.LayoutParams publishParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 44)
            );
            publishParams.topMargin = Ui.dp(activity, 10);
            compose.addView(publish, publishParams);
            page.addView(compose);

            publish.setOnClickListener(view -> {
                String content = input.getText().toString().trim();
                if (content.isEmpty()) {
                    Ui.toast(activity, "请先写下评审内容");
                    return;
                }
                int targetPosition = Math.max(0, Math.min(
                    targetIds.size() - 1,
                    target.getSelectedItemPosition()
                ));
                int categoryPosition = Math.max(0, Math.min(
                    REVIEW_CATEGORY_VALUES.length - 1,
                    category.getSelectedItemPosition()
                ));
                Ui.setBusy(publish, true, "提交评审");
                activity.api().post(
                    "/projects/" + projectId + "/collaboration/reviews",
                    ScreenTools.json(
                        "continuationId", targetIds.get(targetPosition),
                        "category", REVIEW_CATEGORY_VALUES[categoryPosition],
                        "content", content
                    ),
                    new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            Ui.toast(activity, "评审已提交");
                            load();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(publish, false, "提交评审");
                            Ui.toast(activity, message);
                        }
                    }
                );
            });

            JSONArray reviews = ScreenTools.array(collaboration, "reviews");
            LinearLayout reviewHeading = Ui.row(activity);
            reviewHeading.addView(Ui.sectionTitle(
                activity,
                collaboration.optInt("openReviewCount") + " 条待处理 · " +
                    collaboration.optInt("reviewCount") + " 条全部"
            ), new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1
            ));
            Button filter = Ui.button(
                activity,
                showResolvedReviews ? "只看待处理" : "查看全部",
                false
            );
            filter.setOnClickListener(view -> {
                showResolvedReviews = !showResolvedReviews;
                render();
            });
            reviewHeading.addView(filter, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Ui.dp(activity, 40)
            ));
            page.addView(reviewHeading);

            int visibleCount = 0;
            for (int index = 0; index < reviews.length(); index++) {
                JSONObject review = reviews.optJSONObject(index);
                if (review == null) continue;
                boolean resolved = "resolved".equals(review.optString("status"));
                if (resolved && !showResolvedReviews) continue;
                if (visibleCount++ > 0) page.addView(Ui.space(activity, 9));

                LinearLayout panel = Ui.panel(activity);
                LinearLayout top = Ui.row(activity);
                TextView title = Ui.heading(
                    activity,
                    "第 " + review.optInt("continuationSeq") + " 段 · " +
                        review.optString("categoryLabel"),
                    15
                );
                top.addView(title, new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1
                ));
                top.addView(Ui.badge(
                    activity,
                    review.optString("statusLabel"),
                    resolved ? Ui.PRIMARY_DARK : Ui.GOLD,
                    resolved ? Ui.SOFT_GREEN : Ui.SOFT_GOLD
                ));
                panel.addView(top);

                TextView author = Ui.text(
                    activity,
                    review.optString("authorName") + " · " +
                        ScreenTools.shortDate(review.optString("createdAt")),
                    12,
                    Ui.MUTED
                );
                author.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 8));
                panel.addView(author);

                TextView targetText = Ui.text(
                    activity,
                    "评审对象：第 " + review.optInt("continuationSeq") + " 段 · " +
                        review.optString("targetAuthorName") + "\n" +
                        review.optString("targetPreview"),
                    13,
                    Ui.MUTED
                );
                targetText.setPadding(
                    Ui.dp(activity, 10),
                    Ui.dp(activity, 9),
                    Ui.dp(activity, 10),
                    Ui.dp(activity, 9)
                );
                targetText.setBackground(Ui.background(
                    Ui.SOFT_GREEN,
                    Color.TRANSPARENT,
                    6,
                    activity
                ));
                panel.addView(targetText);

                TextView content = Ui.text(activity, review.optString("content"), 14, Ui.TEXT);
                content.setLineSpacing(Ui.dp(activity, 5), 1f);
                content.setPadding(0, Ui.dp(activity, 10), 0, 0);
                panel.addView(content);
                if (resolved && !review.optString("resolvedByName").isEmpty()) {
                    TextView resolvedMeta = Ui.text(
                        activity,
                        "由 " + review.optString("resolvedByName") + " 于 " +
                            ScreenTools.shortDate(review.optString("resolvedAt")) + " 处理",
                        12,
                        Ui.MUTED
                    );
                    resolvedMeta.setPadding(0, Ui.dp(activity, 8), 0, 0);
                    panel.addView(resolvedMeta);
                }
                JSONArray linkedRevisionIds = ScreenTools.array(
                    review,
                    "linkedRevisionIds"
                );
                if (linkedRevisionIds.length() > 0) {
                    Button linkedRevision = Ui.button(activity, "查看关联修订", false);
                    linkedRevision.setOnClickListener(view -> activity.navigate(
                        new ContinuationRevisionScreen(
                            activity,
                            projectId,
                            review.optString("continuationId"),
                            collaboration.optString("projectName", projectName)
                        )
                    ));
                    panel.addView(linkedRevision, taskFullButton(10));
                }
                if (review.optBoolean("canResolve")) {
                    Button resolve = Ui.button(
                        activity,
                        resolved ? "重新打开" : "标记解决",
                        !resolved
                    );
                    resolve.setOnClickListener(view -> updateReviewStatus(
                        resolve,
                        review.optString("id"),
                        !resolved
                    ));
                    panel.addView(resolve, taskFullButton(10));
                }
                if (review.optBoolean("canDelete")) {
                    Button delete = Ui.dangerButton(activity, "删除评审");
                    delete.setOnClickListener(view -> Ui.confirm(
                        activity,
                        "删除评审",
                        "这条评审删除后无法恢复。",
                        "删除",
                        () -> deleteReview(review.optString("id"))
                    ));
                    panel.addView(delete, taskFullButton(8));
                }
                page.addView(panel);
            }
            if (visibleCount == 0) {
                page.addView(Ui.empty(
                    activity,
                    showResolvedReviews ? "还没有正文评审" : "目前没有待处理评审",
                    showResolvedReviews ? "从具体段落发起第一条评审" : "已处理评审可在“查看全部”中回顾"
                ));
            }
        }

        private void updateReviewStatus(Button button, String reviewId, boolean resolved) {
            Ui.setBusy(button, true, resolved ? "标记解决" : "重新打开");
            activity.api().post(
                "/projects/" + projectId + "/collaboration/reviews/" +
                    reviewId + "/resolve",
                ScreenTools.json("resolved", resolved),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, resolved ? "评审已标记为解决" : "评审已重新打开");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.setBusy(button, false, resolved ? "标记解决" : "重新打开");
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private void deleteReview(String reviewId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/reviews/" + reviewId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "评审已删除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private int openTaskCount() {
            JSONArray tasks = ScreenTools.array(collaboration, "tasks");
            int count = 0;
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task != null && !"done".equals(task.optString("status"))) count++;
            }
            return count;
        }

        private void renderTasks(LinearLayout page) {
            JSONArray tasks = ScreenTools.array(collaboration, "tasks");
            if (collaboration.optBoolean("canCreateTasks")) {
                Button create = Ui.button(activity, "创建创作任务", true);
                create.setOnClickListener(view -> showProjectTaskForm(null));
                page.addView(create, taskFullButton(0));
            }
            page.addView(Ui.sectionTitle(
                activity,
                openTaskCount() + " 项待推进 · " + tasks.length() + " 项全部"
            ));
            renderTaskLane(page, tasks, "todo", "待开始");
            renderTaskLane(page, tasks, "in_progress", "进行中");
            renderTaskLane(page, tasks, "done", "已完成");
        }

        private void renderTaskLane(
            LinearLayout page,
            JSONArray tasks,
            String status,
            String label
        ) {
            List<JSONObject> lane = new ArrayList<>();
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task != null && status.equals(task.optString("status"))) lane.add(task);
            }
            page.addView(Ui.sectionTitle(activity, label + " " + lane.size()));
            if (lane.isEmpty()) {
                TextView empty = Ui.text(activity, "暂无任务", 13, Ui.MUTED);
                empty.setPadding(0, 0, 0, Ui.dp(activity, 4));
                page.addView(empty);
                return;
            }
            for (int i = 0; i < lane.size(); i++) {
                if (i > 0) page.addView(Ui.space(activity, 9));
                page.addView(projectTaskCard(lane.get(i)));
            }
        }

        private View projectTaskCard(JSONObject task) {
            LinearLayout panel = Ui.panel(activity);
            LinearLayout top = Ui.row(activity);
            top.addView(Ui.heading(activity, task.optString("title"), 16), new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1
            ));
            int statusColor = "done".equals(task.optString("status"))
                ? Ui.PRIMARY_DARK
                : ("in_progress".equals(task.optString("status")) ? Ui.BLUE : Ui.GOLD);
            int statusBackground = "done".equals(task.optString("status"))
                ? Ui.SOFT_GREEN
                : ("in_progress".equals(task.optString("status")) ? Ui.SOFT_BLUE : Ui.SOFT_GOLD);
            top.addView(Ui.badge(
                activity,
                task.optString("statusLabel"),
                statusColor,
                statusBackground
            ));
            panel.addView(top);

            String assignee = task.optString("assigneeName").trim();
            String dueDate = task.optString("dueDate").trim();
            TextView meta = Ui.text(
                activity,
                (assignee.isEmpty() ? "暂未分配" : "负责人 " + assignee) +
                    (dueDate.isEmpty() ? "" : " · 截止 " + dueDate),
                12,
                Ui.MUTED
            );
            meta.setPadding(0, Ui.dp(activity, 6), 0, 0);
            panel.addView(meta);
            String description = task.optString("description").trim();
            if (!description.isEmpty()) {
                TextView detail = Ui.text(activity, description, 13, Ui.TEXT);
                detail.setPadding(0, Ui.dp(activity, 9), 0, 0);
                panel.addView(detail);
            }
            TextView creator = Ui.text(
                activity,
                "由 " + task.optString("creatorName", "已删除用户") + " 创建",
                12,
                Ui.MUTED
            );
            creator.setPadding(0, Ui.dp(activity, 8), 0, 0);
            panel.addView(creator);

            JSONObject pacaLink = task.optJSONObject("pacaLink");
            if (pacaLink != null) {
                TextView linked = Ui.text(
                    activity,
                    "已加入 " + pacaLink.optString("date") + " 的 PACA",
                    12,
                    Ui.PRIMARY_DARK
                );
                linked.setPadding(0, Ui.dp(activity, 8), 0, 0);
                panel.addView(linked);
            }

            if (task.optBoolean("canClaim")) {
                Button claim = Ui.button(activity, "认领并开始", true);
                claim.setOnClickListener(view -> requestProjectTask(
                    claim,
                    "认领并开始",
                    "/projects/" + projectId + "/collaboration/tasks/" +
                        task.optString("id") + "/claim",
                    new JSONObject(),
                    "任务已认领并开始"
                ));
                panel.addView(claim, taskFullButton(11));
            }
            if (task.optBoolean("canChangeStatus")) {
                String status = task.optString("status");
                String nextStatus = "done".equals(status)
                    ? "todo"
                    : ("in_progress".equals(status) ? "done" : "in_progress");
                String label = "done".equals(status)
                    ? "重新打开"
                    : ("in_progress".equals(status) ? "标记完成" : "开始任务");
                Button update = Ui.button(activity, label, "done".equals(nextStatus));
                update.setOnClickListener(view -> requestProjectTask(
                    update,
                    label,
                    "/projects/" + projectId + "/collaboration/tasks/" + task.optString("id"),
                    ScreenTools.json("status", nextStatus),
                    "done".equals(nextStatus) ? "任务已完成" : "任务状态已更新"
                ));
                panel.addView(update, taskFullButton(9));
            }
            if (task.optBoolean("canAddToPaca")) {
                Button paca = Ui.button(activity, "加入个人 PACA", false);
                paca.setOnClickListener(view -> showProjectTaskPaca(task));
                panel.addView(paca, taskFullButton(9));
            }
            if (task.optBoolean("canEditDetails")) {
                Button edit = Ui.button(activity, "编辑任务", false);
                edit.setOnClickListener(view -> showProjectTaskForm(task));
                panel.addView(edit, taskFullButton(9));
            }
            if (task.optBoolean("canDelete")) {
                Button delete = Ui.dangerButton(activity, "删除任务");
                delete.setOnClickListener(view -> Ui.confirm(
                    activity,
                    "删除创作任务",
                    "个人 PACA 中已经产生的计时、评分和复盘会保留。",
                    "删除",
                    () -> deleteProjectTask(task.optString("id"))
                ));
                panel.addView(delete, taskFullButton(9));
            }
            return panel;
        }

        private LinearLayout.LayoutParams taskFullButton(int topMargin) {
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 44)
            );
            params.topMargin = Ui.dp(activity, topMargin);
            return params;
        }

        private void requestProjectTask(
            Button button,
            String normalText,
            String path,
            JSONObject body,
            String success
        ) {
            Ui.setBusy(button, true, normalText);
            activity.api().post(path, body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    Ui.toast(activity, success);
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(button, false, normalText);
                    Ui.toast(activity, message);
                }
            });
        }

        private void showProjectTaskForm(JSONObject task) {
            boolean editing = task != null;
            boolean canAssign = collaboration.optBoolean("canManageTeam");
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            EditText title = WorldbookScreen.addInput(
                form,
                "任务名称",
                "明确、可执行的创作任务",
                false
            );
            title.setFilters(new InputFilter[]{new InputFilter.LengthFilter(120)});
            EditText description = WorldbookScreen.addInput(
                form,
                "任务说明",
                "完成标准、关联设定或交付内容",
                true
            );
            description.setFilters(new InputFilter[]{new InputFilter.LengthFilter(2000)});
            if (editing) {
                title.setText(task.optString("title"));
                description.setText(task.optString("description"));
            }

            final String[] dueDate = {editing ? task.optString("dueDate") : ""};
            form.addView(Ui.label(activity, "截止日期"));
            LinearLayout dateRow = Ui.row(activity);
            Button chooseDate = Ui.button(
                activity,
                dueDate[0].isEmpty() ? "选择日期" : dueDate[0],
                false
            );
            chooseDate.setOnClickListener(view -> showDatePicker(dueDate[0], value -> {
                dueDate[0] = value;
                chooseDate.setText(value);
            }));
            dateRow.addView(chooseDate, new LinearLayout.LayoutParams(
                0,
                Ui.dp(activity, 44),
                1
            ));
            Button clearDate = Ui.button(activity, "清除", false);
            LinearLayout.LayoutParams clearDateParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Ui.dp(activity, 44)
            );
            clearDateParams.leftMargin = Ui.dp(activity, 8);
            dateRow.addView(clearDate, clearDateParams);
            clearDate.setOnClickListener(view -> {
                dueDate[0] = "";
                chooseDate.setText("选择日期");
            });
            form.addView(dateRow);

            List<String> assigneeIds = new ArrayList<>();
            List<String> assigneeLabels = new ArrayList<>();
            assigneeIds.add("");
            assigneeLabels.add("暂不分配");
            JSONArray team = ScreenTools.array(collaboration, "team");
            String viewerId = activity.user() == null ? "" : activity.user().optString("id");
            for (int i = 0; i < team.length(); i++) {
                JSONObject member = team.optJSONObject(i);
                if (member == null) continue;
                if (!canAssign && !member.optString("userId").equals(viewerId)) continue;
                assigneeIds.add(member.optString("userId"));
                assigneeLabels.add(
                    member.optString("displayName") + " · " + member.optString("role")
                );
            }
            Spinner assignee = null;
            if (!editing || canAssign) {
                form.addView(Ui.label(activity, "负责人"));
                assignee = WorldbookScreen.spinner(activity, assigneeLabels);
                String selected = editing ? task.optString("assigneeId") : "";
                int selectedIndex = assigneeIds.indexOf(selected);
                assignee.setSelection(Math.max(0, selectedIndex));
                form.addView(assignee, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Ui.dp(activity, 48)
                ));
            }
            Spinner finalAssignee = assignee;

            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(editing ? "编辑创作任务" : "创建创作任务")
                .setView(Ui.scroll(activity, form))
                .setNegativeButton("取消", null)
                .setPositiveButton("保存", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> {
                    String name = title.getText().toString().trim();
                    if (name.isEmpty()) {
                        Ui.toast(activity, "请填写任务名称");
                        return;
                    }
                    JSONObject body = ScreenTools.json(
                        "title", name,
                        "description", description.getText().toString().trim(),
                        "dueDate", dueDate[0]
                    );
                    if (finalAssignee != null) {
                        try {
                            body.put(
                                "assigneeId",
                                assigneeIds.get(finalAssignee.getSelectedItemPosition())
                            );
                        } catch (Exception ignoredPut) {
                        }
                    }
                    Button save = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(save, true, "保存");
                    String path = "/projects/" + projectId + "/collaboration/tasks" +
                        (editing ? "/" + task.optString("id") : "");
                    activity.api().post(path, body, new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject data) {
                            dialog.dismiss();
                            Ui.toast(activity, editing ? "创作任务已保存" : "创作任务已创建");
                            load();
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

        private void showProjectTaskPaca(JSONObject task) {
            final String[] date = {ScreenTools.today()};
            LinearLayout form = Ui.column(activity);
            form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
            form.addView(Ui.label(activity, "PACA 日期"));
            Button chooseDate = Ui.button(activity, date[0], false);
            chooseDate.setOnClickListener(view -> showDatePicker(date[0], value -> {
                date[0] = value;
                chooseDate.setText(value);
            }));
            form.addView(chooseDate, taskFullButton(0));
            form.addView(Ui.label(activity, "计划分值"));
            EditText score = Ui.numberInput(activity, "1 到 100");
            score.setText("20");
            form.addView(score);
            AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("加入个人 PACA")
                .setView(form)
                .setNegativeButton("取消", null)
                .setPositiveButton("加入", null)
                .create();
            dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> {
                    int plannedScore;
                    try {
                        plannedScore = Integer.parseInt(score.getText().toString().trim());
                    } catch (Exception error) {
                        plannedScore = 0;
                    }
                    if (plannedScore < 1 || plannedScore > 100) {
                        Ui.toast(activity, "请填写 1 到 100 的计划分值");
                        return;
                    }
                    Button add = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
                    Ui.setBusy(add, true, "加入");
                    activity.api().post(
                        "/projects/" + projectId + "/collaboration/tasks/" +
                            task.optString("id") + "/paca",
                        ScreenTools.json("date", date[0], "plannedScore", plannedScore),
                        new ApiClient.JsonCallback() {
                            @Override
                            public void onSuccess(JSONObject data) {
                                dialog.dismiss();
                                Ui.toast(activity, "任务已加入 " + date[0] + " 的 PACA");
                                load();
                            }

                            @Override
                            public void onError(String message, int status) {
                                Ui.setBusy(add, false, "加入");
                                Ui.toast(activity, message);
                            }
                        }
                    );
                }));
            dialog.show();
        }

        private interface DateSelection {
            void accept(String value);
        }

        private void showDatePicker(String initial, DateSelection selection) {
            Calendar calendar = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));
            try {
                String[] parts = initial.split("-");
                if (parts.length == 3) {
                    calendar.set(
                        Integer.parseInt(parts[0]),
                        Integer.parseInt(parts[1]) - 1,
                        Integer.parseInt(parts[2])
                    );
                }
            } catch (Exception ignored) {
            }
            new DatePickerDialog(
                activity,
                (view, year, month, dayOfMonth) -> {
                    Calendar selected = Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));
                    selected.set(year, month, dayOfMonth);
                    selection.accept(ScreenTools.formatDate(selected.getTime(), "yyyy-MM-dd"));
                },
                calendar.get(Calendar.YEAR),
                calendar.get(Calendar.MONTH),
                calendar.get(Calendar.DAY_OF_MONTH)
            ).show();
        }

        private void deleteProjectTask(String taskId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/tasks/" + taskId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "创作任务已删除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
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
                        : Ui.badge(activity, "未开放", Ui.MUTED, Color.rgb(240, 242, 241))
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

        private void deleteDiscussion(String discussionId) {
            activity.api().delete(
                "/projects/" + projectId + "/collaboration/discussions/" + discussionId,
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "讨论已删除");
                        load();
                    }

                    @Override
                    public void onError(String message, int status) {
                        Ui.toast(activity, message);
                    }
                }
            );
        }

        private String labelLine(String label, String value) {
            String text = value == null ? "" : value.trim();
            return text.isEmpty() ? "" : label + "：" + text;
        }

        private String joinNonEmpty(String... values) {
            StringBuilder result = new StringBuilder();
            for (String value : values) {
                if (value == null || value.isEmpty()) continue;
                if (result.length() > 0) result.append("\n\n");
                result.append(value);
            }
            return result.toString();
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

        private String worldCategoryLabel(String category) {
            switch (category) {
                case "character": return "人物";
                case "location": return "地点";
                case "faction": return "阵营";
                case "timeline": return "时间线";
                case "rule": return "规则";
                default: return "设定";
            }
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
            root.setBackgroundColor(Color.rgb(251, 250, 247));

            LinearLayout toolbar = Ui.row(activity);
            toolbar.setPadding(Ui.dp(activity, 14), Ui.dp(activity, 8), Ui.dp(activity, 14), Ui.dp(activity, 8));
            toolbar.setBackgroundColor(Ui.SURFACE);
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
                    TextView author = Ui.text(activity, line.optString("authorName") + " · " + (i + 1), 12, Ui.MUTED);
                    author.setPadding(0, i == 0 ? 0 : Ui.dp(activity, 22), 0, Ui.dp(activity, 8));
                    paragraphs.addView(author);
                }
                TextView content = Ui.text(activity, line.optString("content"), textSize, Color.rgb(43, 40, 35));
                content.setLineSpacing(Ui.dp(activity, 9), 1f);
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
