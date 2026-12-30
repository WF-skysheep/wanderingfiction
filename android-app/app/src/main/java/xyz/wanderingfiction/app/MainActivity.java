package xyz.wanderingfiction.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.InputType;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

@SuppressWarnings("deprecation")
public final class MainActivity extends Activity {
    private final List<AppScreen> history = new ArrayList<>();
    private final List<NavItem> navItems = new ArrayList<>();
    private ApiClient api;
    private AccountSession session = AccountSession.GUEST;
    private int unreadCount;
    private FrameLayout content;
    private TextView title;
    private TextView brandMark;
    private ImageButton backButton;
    private LinearLayout bottomBar;
    private AppScreen currentScreen;
    private AppUpdateManager updateManager;
    private Runnable afterBinding;
    private int sessionRequest;
    private boolean bindGateShown;

    private static final String APPEARANCE_PREFERENCES = "wf_appearance";
    private static final String APPEARANCE_THEME_KEY = "active_theme";
    private final List<String> unlockedThemes = new ArrayList<>();
    private JSONObject preferences = new JSONObject();
    private int inkBalance;

    private static final class NavItem {
        final String section;
        final LinearLayout root;
        final ImageView icon;
        final TextView label;

        NavItem(String section, LinearLayout root, ImageView icon, TextView label) {
            this.section = section;
            this.root = root;
            this.icon = icon;
            this.label = label;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        api = new ApiClient(this);
        api.setEmailBindRequiredListener(this::onEmailBindRequired);
        updateManager = new AppUpdateManager(this);
        applyCachedTheme();
        setContentView(buildShell());
        configureSystemBars();
        configureInsets();
        configureBackNavigation();
        content.addView(Ui.loading(this));
        refreshSession(() -> {
            if (currentScreen == null) showRoot(new HomeScreen(this));
        });
        updateManager.checkAutomatically();
    }

    public ApiClient api() {
        return api;
    }

    public JSONObject user() {
        return session.user;
    }

    AccountSession session() {
        return session;
    }

    public boolean isLoggedIn() {
        return session.user != null;
    }

    public boolean isAdmin() {
        return session.isAdmin();
    }

    /** 当前登录账号是否必须先绑定主流邮箱才能继续使用业务功能。 */
    public boolean isEmailBindRequired() {
        return session.bindingRequired;
    }

    /** 供页面内「返回」按钮调用，等价于系统返回键。 */
    public void navigateBack() {
        handleBackNavigation();
    }

    public int unreadCount() {
        return unreadCount;
    }

    public AppScreen currentScreenForAssistant() {
        return currentScreen;
    }

    public void checkForUpdates() {
        updateManager.checkManually();
    }

    public String currentVersionName() {
        return updateManager.currentVersionName();
    }

    public void setUnreadCount(int value) {
        unreadCount = Math.max(0, value);
    }

    // ── 全端动态主题与墨滴权益 ──

    public int inkBalance() {
        return inkBalance;
    }

    /** 业务接口返回最新余额时回写，避免其它入口展示陈旧墨滴数。 */
    public void setInkBalance(int value) {
        inkBalance = Math.max(0, value);
    }

    public JSONObject preferences() {
        return preferences;
    }

    public List<String> unlockedThemes() {
        return unlockedThemes;
    }

    /** 限定皮肤需账号已解锁；内置的 night / paper 始终可用。 */
    public boolean isThemeUnlocked(String themeKey) {
        if (!Ui.isLimitedTheme(themeKey)) return true;
        return unlockedThemes.contains(themeKey);
    }

    /** 顶栏快捷切换顺序：night → paper → 已解锁的限定皮肤（按全站固定顺序）。 */
    public List<String> themeCycle() {
        List<String> cycle = new ArrayList<>();
        cycle.add(Ui.THEME_NIGHT);
        cycle.add(Ui.THEME_PAPER);
        for (String key : Ui.THEME_KEYS) {
            if (Ui.isLimitedTheme(key) && unlockedThemes.contains(key)) cycle.add(key);
        }
        return cycle;
    }

    public void cycleTheme() {
        List<String> cycle = themeCycle();
        int index = cycle.indexOf(Ui.currentTheme());
        String next = cycle.get((index + 1) % cycle.size());
        switchTheme(next, true);
        Ui.toast(this, "已切换主题：" + Ui.themeName(next));
    }

    /** 切换全端主题：更新色板、写本机缓存、重建外壳与当前屏幕，并按需同步云端。 */
    public void switchTheme(String themeKey, boolean syncServer) {
        String resolved = themeKey == null ? "" : themeKey.trim();
        if (!isThemeUnlocked(resolved)) resolved = Ui.THEME_NIGHT;
        if (!Ui.applyTheme(resolved)) return;
        cacheTheme(resolved);
        rebuildShell();
        if (!syncServer || !isLoggedIn() || isEmailBindRequired()) return;
        api.equipInkPerk("theme", resolved, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                JSONObject prefs = data.optJSONObject("preferences");
                if (prefs == null) return;
                preferences = prefs;
                syncUnlockedThemes();
            }

            @Override
            public void onError(String message, int status) {
            }
        });
    }

    /** 练笔工坊「一键转开篇」成功后：直达流浪小说并打开开篇草稿编辑框。 */
    public void openNovelOpeningDraft() {
        requireLogin(() -> navigate(new NovelScreen(this, true)));
    }

    public void openPracticeStore() {
        requireLogin(() -> navigate(new PracticeScreen(this, PracticeScreen.TAB_STORE)));
    }

    private void cacheTheme(String themeKey) {
        getSharedPreferences(APPEARANCE_PREFERENCES, Context.MODE_PRIVATE)
            .edit()
            .putString(APPEARANCE_THEME_KEY, themeKey)
            .apply();
    }

    private void applyCachedTheme() {
        String cached = getSharedPreferences(APPEARANCE_PREFERENCES, Context.MODE_PRIVATE)
            .getString(APPEARANCE_THEME_KEY, Ui.THEME_NIGHT);
        if (!Ui.applyTheme(cached)) Ui.applyTheme(Ui.THEME_NIGHT);
    }

    private boolean applyLocalTheme(String themeKey) {
        if (!Ui.applyTheme(themeKey)) return false;
        cacheTheme(themeKey);
        return true;
    }

    private void syncUnlockedThemes() {
        unlockedThemes.clear();
        JSONArray unlocked = preferences.optJSONArray("unlockedThemes");
        if (unlocked == null) return;
        for (int i = 0; i < unlocked.length(); i++) {
            String key = unlocked.optString(i, "");
            if (Ui.isLimitedTheme(key) && !unlockedThemes.contains(key)) unlockedThemes.add(key);
        }
    }

    /** 消费 /auth/me 的墨滴余额与外观偏好，返回本次是否发生了主题变化。 */
    private boolean applySessionAppearance(JSONObject data) {
        if (data == null) return false;
        if (!data.optBoolean("loggedIn", isLoggedIn())) return resetAppearanceForGuest();
        inkBalance = data.optInt("inkBalance", inkBalance);
        JSONObject prefs = data.optJSONObject("preferences");
        if (prefs != null) preferences = prefs;
        syncUnlockedThemes();
        String serverTheme = preferences.optString("activeTheme", "");
        String localTheme = Ui.currentTheme();
        if (!serverTheme.isEmpty() && isThemeUnlocked(serverTheme)) {
            return serverTheme.equals(localTheme) ? false : applyLocalTheme(serverTheme);
        }
        if (Ui.isLimitedTheme(localTheme) && !unlockedThemes.contains(localTheme)) {
            return applyLocalTheme(Ui.THEME_NIGHT);
        }
        return false;
    }

    /** 未登录 / 退出登录：清空解锁记录，限定皮肤回落暗夜活字。 */
    private boolean resetAppearanceForGuest() {
        unlockedThemes.clear();
        preferences = new JSONObject();
        inkBalance = 0;
        if (Ui.isLimitedTheme(Ui.currentTheme())) return applyLocalTheme(Ui.THEME_NIGHT);
        return false;
    }

    /** 主题变化后重建外壳（顶栏 / 底部导航 / 系统栏）与当前屏幕视图。 */
    private void rebuildShell() {
        AppScreen visibleScreen = currentScreen;
        setContentView(buildShell());
        configureSystemBars();
        configureInsets();
        if (visibleScreen == null) {
            content.addView(Ui.loading(this));
        } else {
            display(visibleScreen);
        }
    }

    public void openNotification(JSONObject notification) {
        if (notification == null) return;
        String messageId = notification.optString("id");
        if (!notification.optBoolean("isRead") && !messageId.isEmpty()) {
            unreadCount = Math.max(0, unreadCount - 1);
            api.post(
                "/messages/" + messageId + "/read",
                new JSONObject(),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject ignored) {
                    }

                    @Override
                    public void onError(String message, int status) {
                    }
                }
            );
        }

        String action = notification.optString("action");
        String projectId = notification.optString("projectId");
        String projectName = notification.optString("projectName", "流浪小说");
        String targetId = notification.optString("targetId");
        if ("community".equals(action)) {
            if (!projectId.isEmpty()) {
                // 团队申请/邀请/变更通知：直达对应作品协作室并定位该条请求。
                navigate(new NovelScreen.CollaborationScreen(
                    this,
                    projectId,
                    projectName,
                    targetId
                ));
            } else {
                navigate(new CreatorCommunityScreen(
                    this,
                    CreatorCommunityScreen.TAB_ACTIVITY
                ));
            }
        } else if ("awards".equals(action)) {
            // 通知里的「查看勋章」直达接力广场「我的」标签并定位到写作勋章墙。
            navigate(new CreatorCommunityScreen(
                this,
                CreatorCommunityScreen.TAB_PROFILE,
                true
            ));
        // 世界书已下线：历史 worldbook 通知直接回到关联作品详情（若存在），否则回到“我的”
        } else if ("worldbook".equals(action) || "worldbook_proposal".equals(action)) {
            if (!projectId.isEmpty()) {
                navigate(new NovelScreen.NovelDetailScreen(this, projectId));
            } else {
                showRoot(new ProfileScreen(this));
            }
        } else if ("comments".equals(action) && !projectId.isEmpty() && !targetId.isEmpty()) {
            navigate(new ParagraphCommentsScreen(
                this,
                projectId,
                targetId,
                projectName,
                notification.optString("commentId", "")
            ));
        } else if (
            "revisions".equals(action) &&
            !projectId.isEmpty() &&
            !targetId.isEmpty()
        ) {
            navigate(new NovelScreen.ContinuationRevisionScreen(
                this,
                projectId,
                targetId,
                projectName
            ));
        // 墨滴权益通知（kind = gift / boost）由后端统一带 action = "project"，
        // 因此与作品类通知一样直达对应作品详情，无需额外分支。
        } else if (!projectId.isEmpty() && (
            "project".equals(action) ||
            "tasks".equals(action) ||
            "outline".equals(action) ||
            "discussions".equals(action) ||
            "reviews".equals(action) ||
            "comments".equals(action)
        )) {
            navigate(new NovelScreen.NovelDetailScreen(this, projectId));
        } else {
            showRoot(new ProfileScreen(this));
        }
    }

    public void navigate(AppScreen screen) {
        if (currentScreen != null) history.add(currentScreen);
        display(screen);
    }

    public void showRoot(AppScreen screen) {
        history.clear();
        display(screen);
    }

    public void refreshCurrent() {
        if (currentScreen != null) display(currentScreen);
    }

    public void requireLogin(Runnable action) {
        if (session.canUseWorkspace()) {
            action.run();
            return;
        }
        if (isEmailBindRequired()) return;
        showAuthDialog(action);
    }

    public void showAuthDialog(Runnable afterLogin) {
        EmailAuthDialogs.showLogin(this, afterLogin, "");
    }

    /** 账号变化时丢弃旧账号的导航、待执行操作和展示数据，保留按账号分开的草稿。 */
    private boolean replaceSession(AccountSession next) {
        boolean changed = isLoggedIn() && (!session.id.equals(next.id)
            || ("admin".equals(session.user.optString("role")) && !next.isAdmin()));
        if (changed) {
            afterBinding = null;
            history.clear();
            if (currentScreen != null) currentScreen.onHidden();
            currentScreen = new HomeScreen(this);
            AssistantDialog.clearHistory();
            resetAppearanceForGuest();
        }
        session = next;
        return changed;
    }

    void applyLoginSession(JSONObject response, Runnable destination) {
        replaceSession(AccountSession.fromLogin(response));
        unreadCount = 0;
        afterBinding = isEmailBindRequired() ? destination : null;
        applySessionAppearance(response);
        refreshCurrent();
        // 登录响应不含墨滴余额与装扮偏好，登录后立刻拉取会话补齐跨设备外观。
        refreshSession(null);
        if (session.canUseWorkspace() && destination != null) destination.run();
    }

    /** 业务接口返回 403 + EMAIL_BIND_REQUIRED：立刻把主内容区换成不可绕过的绑定界面。 */
    private void onEmailBindRequired() {
        if (!isLoggedIn()) return;
        session = session.requireBinding();
        if (bindGateShown) return;
        sessionRequest++;
        if (currentScreen == null) {
            showRoot(new HomeScreen(this));
        } else {
            display(currentScreen);
        }
    }

    public void logout() {
        api.post("/auth/logout", new JSONObject(), new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                finishLogout();
            }

            @Override
            public void onError(String message, int status) {
                finishLogout();
            }
        });
    }

    private void finishLogout() {
        sessionRequest++;
        api.clearSession();
        replaceSession(AccountSession.GUEST);
        unreadCount = 0;
        bindGateShown = false;
        Ui.toast(this, "已退出登录");
        rebuildShell();
    }

    public void refreshSession(Runnable finished) {
        int request = ++sessionRequest;
        api.get("/auth/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (request != sessionRequest) return;
                boolean refreshVisibleScreen = currentScreen != null;
                boolean changed = replaceSession(AccountSession.fromMe(data));
                unreadCount = data.optInt("unreadCount", 0);
                if (!isLoggedIn() && api.hasSession()) api.clearSession();
                boolean themeChanged = applySessionAppearance(data);
                if (finished != null) finished.run();
                if (changed || themeChanged) {
                    rebuildShell();
                } else if (refreshVisibleScreen && !(bindGateShown && isEmailBindRequired())) {
                    refreshCurrent();
                }
                if (session.canUseWorkspace() && afterBinding != null) {
                    Runnable destination = afterBinding;
                    afterBinding = null;
                    destination.run();
                }
            }

            @Override
            public void onError(String message, int status) {
                if (request != sessionRequest) return;
                boolean refreshVisibleScreen = currentScreen != null;
                boolean changed = false;
                if (status == 401) {
                    changed = replaceSession(AccountSession.GUEST);
                    unreadCount = 0;
                    api.clearSession();
                }
                if (finished != null) finished.run();
                if (changed) {
                    rebuildShell();
                } else if (refreshVisibleScreen && currentScreen != null) {
                    refreshCurrent();
                }
            }
        });
    }

    public void saveDownload(String requestedName, String mimeType, byte[] bytes) {
        try {
            String name = sanitizeFileName(requestedName);
            String type = mimeType == null || mimeType.isBlank()
                ? "application/octet-stream"
                : mimeType.split(";", 2)[0];
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/WanderingFiction");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("无法创建下载文件");
                try (OutputStream output = resolver.openOutputStream(uri)) {
                    if (output == null) throw new IllegalStateException("无法写入下载文件");
                    output.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
            } else {
                File directory = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (directory == null || (!directory.exists() && !directory.mkdirs())) {
                    throw new IllegalStateException("无法创建下载目录");
                }
                try (OutputStream output = new FileOutputStream(new File(directory, name))) {
                    output.write(bytes);
                }
            }
            Ui.toast(this, "已保存到下载目录：" + name);
        } catch (Exception error) {
            Ui.toast(this, "保存失败，请稍后重试");
        }
    }



    public void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Ui.toast(this, "没有可打开此内容的应用");
        }
    }

    private View buildShell() {
        navItems.clear();
        boolean compact = Ui.isCompact(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Ui.BG);

        LinearLayout shell = Ui.column(this);
        root.addView(shell, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout top = Ui.row(this);
        top.setPadding(
            Ui.dp(this, compact ? 6 : 10),
            Ui.dp(this, compact ? 4 : 6),
            Ui.dp(this, compact ? 6 : 10),
            Ui.dp(this, compact ? 4 : 6)
        );
        top.setBackgroundColor(Ui.PANEL);
        shell.addView(top, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, compact ? 52 : 58)
        ));

        backButton = Ui.iconButton(this, R.drawable.ic_back, "返回");
        backButton.setOnClickListener(view -> handleBackNavigation());
        top.addView(backButton);

        brandMark = Ui.brandMark(this, compact ? 28 : 32);
        LinearLayout.LayoutParams markParams = (LinearLayout.LayoutParams) brandMark.getLayoutParams();
        markParams.leftMargin = Ui.dp(this, 4);
        markParams.rightMargin = Ui.dp(this, 10);
        top.addView(brandMark, markParams);

        title = Ui.heading(this, "流浪地", compact ? 17 : 19);
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));

        ImageButton themeButton = Ui.iconButton(this, R.drawable.ic_theme, "切换主题");
        themeButton.setImageTintList(ColorStateList.valueOf(Ui.GOLD));
        themeButton.setOnClickListener(view -> cycleTheme());
        top.addView(themeButton);

        ImageButton assistant = Ui.iconButton(this, R.drawable.ic_assistant, "AI 助手");
        assistant.setImageTintList(ColorStateList.valueOf(Ui.GOLD));
        assistant.setOnClickListener(view -> AssistantDialog.show(this));
        top.addView(assistant);

        ImageButton account = Ui.iconButton(this, R.drawable.ic_person, "账户");
        account.setOnClickListener(view -> showRoot(new ProfileScreen(this)));
        top.addView(account);

        View border = new View(this);
        border.setBackgroundColor(Ui.BORDER);
        shell.addView(border, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 1)
        ));

        content = new FrameLayout(this);
        content.setBackgroundColor(Ui.BG);
        shell.addView(content, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));

        View bottomBorder = new View(this);
        bottomBorder.setBackgroundColor(Ui.BORDER);
        shell.addView(bottomBorder, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 1)
        ));

        bottomBar = Ui.row(this);
        bottomBar.setGravity(Gravity.CENTER);
        int bottomPadding = Ui.dp(this, compact ? 2 : 4);
        bottomBar.setPadding(bottomPadding, bottomPadding, bottomPadding, bottomPadding);
        bottomBar.setBackgroundColor(Ui.NAV);
        shell.addView(bottomBar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, compact ? 58 : 64)
        ));
        addNavItem(
            "首页",
            R.drawable.ic_home,
            AppScreen.NAV_HOME,
            () -> showRoot(new HomeScreen(this))
        );
        addNavItem(
            "小说",
            R.drawable.ic_story,
            AppScreen.NAV_NOVEL,
            () -> showRoot(new NovelScreen(this))
        );
        addNavItem(
            "练笔",
            R.drawable.ic_pen,
            AppScreen.NAV_PRACTICE,
            () -> requireLogin(() -> showRoot(new PracticeScreen(this)))
        );
        addNavItem(
            "进度",
            R.drawable.ic_life,
            AppScreen.NAV_LIFE,
            () -> requireLogin(() -> showRoot(new LifeProgressScreen(this)))
        );
        addNavItem(
            "我的",
            R.drawable.ic_person,
            AppScreen.NAV_PROFILE,
            () -> showRoot(new ProfileScreen(this))
        );
        return root;
    }

    private void addNavItem(
        String label,
        int icon,
        String section,
        Runnable action
    ) {
        LinearLayout item = Ui.column(this);
        item.setGravity(Gravity.CENTER);
        item.setContentDescription(label);
        item.setClickable(true);
        item.setFocusable(true);
        item.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        item.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        item.setPadding(0, Ui.dp(this, Ui.isCompact(this) ? 1 : 3), 0, Ui.dp(this, Ui.isCompact(this) ? 1 : 3));
        item.setBackground(navBackground(false));
        View.OnClickListener navigate = view -> action.run();
        item.setOnClickListener(navigate);

        ImageView image = new ImageView(this);
        image.setImageResource(icon);
        image.setImageTintList(ColorStateList.valueOf(Ui.MUTED));
        image.setClickable(true);
        image.setFocusable(false);
        image.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        image.setOnClickListener(navigate);
        item.addView(image, new LinearLayout.LayoutParams(
            Ui.dp(this, Ui.isCompact(this) ? 22 : 25),
            Ui.dp(this, Ui.isCompact(this) ? 22 : 25)
        ));

        TextView text = Ui.text(this, label, Ui.isCompact(this) ? 10 : 11, Ui.MUTED);
        text.setGravity(Gravity.CENTER);
        text.setSingleLine(true);
        text.setClickable(true);
        text.setFocusable(false);
        text.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        text.setOnClickListener(navigate);
        LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        textParams.topMargin = Ui.dp(this, 2);
        item.addView(text, textParams);

        navItems.add(new NavItem(section, item, image, text));
        bottomBar.addView(item, new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.MATCH_PARENT, 1
        ));
    }

    private RippleDrawable navBackground(boolean selected) {
        return new RippleDrawable(
            ColorStateList.valueOf(Ui.PRIMARY_SOFT),
            Ui.background(
                selected ? Ui.PRIMARY_SOFT : Color.TRANSPARENT,
                selected ? Ui.PRIMARY_LINE : Color.TRANSPARENT,
                3,
                this
            ),
            null
        );
    }

    private void updateNavSelection(AppScreen screen) {
        String activeSection = screen.navSection();
        for (NavItem item : navItems) {
            boolean selected = item.section.equals(activeSection);
            int color = selected ? Ui.PRIMARY_INK : Ui.MUTED;
            item.root.setSelected(selected);
            item.label.setTextColor(color);
            item.icon.setImageTintList(ColorStateList.valueOf(color));
            item.root.setBackground(navBackground(selected));
        }
    }

    private void display(AppScreen screen) {
        if (currentScreen != null) currentScreen.onHidden();
        currentScreen = screen;
        if (isEmailBindRequired()) {
            showMandatoryBindGate();
            return;
        }
        bindGateShown = false;
        if (bottomBar != null) bottomBar.setVisibility(View.VISIBLE);
        title.setText(screen.title());
        boolean isRoot = history.isEmpty();
        backButton.setVisibility(isRoot ? View.GONE : View.VISIBLE);
        if (brandMark != null) brandMark.setVisibility(isRoot ? View.VISIBLE : View.GONE);
        updateNavSelection(screen);
        content.removeAllViews();
        View view;
        try {
            view = screen.createView();
        } catch (Exception error) {
            view = Ui.empty(this, "页面暂时无法显示", "请返回后重试");
        }
        content.addView(view, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        screen.onVisible();
    }

    /**
     * 仅在服务端要求绑定时隐藏导航和返回键，不创建业务页面视图。
     */
    private void showMandatoryBindGate() {
        bindGateShown = true;
        title.setText("绑定邮箱");
        backButton.setVisibility(View.GONE);
        if (brandMark != null) brandMark.setVisibility(View.VISIBLE);
        if (bottomBar != null) bottomBar.setVisibility(View.GONE);
        content.removeAllViews();
        View view;
        try {
            view = EmailAuthDialogs.buildMandatoryBindView(this);
        } catch (Exception error) {
            view = Ui.empty(this, "页面暂时无法显示", "请稍后重试");
        }
        content.addView(view, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void configureSystemBars() {
        Window window = getWindow();
        // 浅色主题下系统栏图标改用深色前景，保证状态栏与导航栏文字可读。
        boolean light = Ui.isLightTheme();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Ui.NAV);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(light ? flags : 0, flags);
            }
        } else {
            window.setStatusBarColor(Ui.PANEL);
            window.setNavigationBarColor(Ui.NAV);
            int visibility = light ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : 0;
            if (light && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                visibility |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(visibility);
        }
    }

    private void configureInsets() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        View root = findViewById(android.R.id.content);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return insets;
        });
        root.requestApplyInsets();
    }

    private void configureBackNavigation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                this::handleBackNavigation
            );
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        rebuildShell();
    }

    private void handleBackNavigation() {
        // 门禁期间禁止用返回键绕过强制绑定，只能在绑定界面里退出登录或切换账号。
        if (isEmailBindRequired()) return;
        if (currentScreen != null && currentScreen.handleBack()) return;
        if (!history.isEmpty()) {
            AppScreen previous = history.remove(history.size() - 1);
            display(previous);
        } else {
            finishAfterTransition();
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU && keyCode == KeyEvent.KEYCODE_BACK) {
            handleBackNavigation();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    private String sanitizeFileName(String requested) {
        String safe = requested == null ? "" : requested.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return safe.isEmpty() ? "wandering-fiction-download" : safe;
    }

    @Override
    protected void onStop() {
        if (currentScreen != null) currentScreen.onHidden();
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (currentScreen != null) currentScreen.onForeground();
        if (updateManager != null) updateManager.onResume();
    }

    @Override
    protected void onDestroy() {
        if (updateManager != null) updateManager.destroy();
        if (api != null) {
            api.setEmailBindRequiredListener(null);
            api.close();
        }
        super.onDestroy();
    }
}
