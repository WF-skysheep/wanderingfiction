package xyz.wanderingfiction.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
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
    private JSONObject user;
    private int unreadCount;
    private FrameLayout content;
    private TextView title;
    private TextView brandMark;
    private ImageButton backButton;
    private LinearLayout bottomBar;
    private AppScreen currentScreen;
    private AppUpdateManager updateManager;
    private boolean emailBindRequired;
    private boolean bindGateShown;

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
        return user;
    }

    public boolean isLoggedIn() {
        return user != null;
    }

    public boolean isAdmin() {
        return user != null && "admin".equals(user.optString("role"));
    }

    /** 当前登录账号是否必须先绑定主流邮箱才能继续使用业务功能。 */
    public boolean isEmailBindRequired() {
        return isLoggedIn() && emailBindRequired;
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
        if (isLoggedIn()) {
            action.run();
            return;
        }
        showAuthDialog(action);
    }

    public void showAuthDialog(Runnable afterLogin) {
        EmailAuthDialogs.showLogin(this, afterLogin, "");
    }

    /** 登录成功后由认证弹窗回填会话用户，并刷新当前页面。 */
    public void applyLoginSession(JSONObject userData) {
        applyLoginSession(userData, false);
    }

    /** 登录响应带 emailBindRequired 时，登录后立刻切入强制绑定门禁。 */
    public void applyLoginSession(JSONObject userData, boolean bindRequired) {
        user = userData;
        unreadCount = 0;
        emailBindRequired = user != null && bindRequired;
        refreshCurrent();
    }

    /** 业务接口返回 403 + EMAIL_BIND_REQUIRED：立刻把主内容区换成不可绕过的绑定界面。 */
    private void onEmailBindRequired() {
        if (!isLoggedIn()) return;
        emailBindRequired = true;
        if (bindGateShown) return;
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
        AssistantDialog.clearHistory();
        api.clearSession();
        user = null;
        unreadCount = 0;
        emailBindRequired = false;
        bindGateShown = false;
        Ui.toast(this, "已退出登录");
        showRoot(new HomeScreen(this));
    }

    public void refreshSession(Runnable finished) {
        api.get("/auth/me", new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                boolean refreshVisibleScreen = currentScreen != null;
                user = data.optBoolean("loggedIn") ? data.optJSONObject("user") : null;
                unreadCount = data.optInt("unreadCount", 0);
                emailBindRequired = user != null && data.optBoolean("emailBindRequired", false);
                if (user == null && api.hasSession()) api.clearSession();
                if (finished != null) finished.run();
                if (refreshVisibleScreen && currentScreen != null) refreshCurrent();
            }

            @Override
            public void onError(String message, int status) {
                boolean refreshVisibleScreen = currentScreen != null;
                if (status == 401) {
                    user = null;
                    unreadCount = 0;
                    emailBindRequired = false;
                    api.clearSession();
                }
                if (finished != null) finished.run();
                if (refreshVisibleScreen && currentScreen != null) refreshCurrent();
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
        bottomBar.setBackgroundColor(Ui.PANEL);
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
            "功能",
            R.drawable.ic_grid,
            AppScreen.NAV_FEATURES,
            () -> showRoot(new FeaturesScreen(this))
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
            ColorStateList.valueOf(Color.argb(46, 201, 70, 40)),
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
     * 全员强制绑定邮箱门禁：主内容区只展示不可绕过的绑定卡片，隐藏底部导航与返回键，
     * 并且不创建任何业务页面视图，从源头阻止未绑定邮箱的账号发出业务 API 请求。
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Ui.PANEL);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(0, flags);
            }
        } else {
            window.setStatusBarColor(Ui.PANEL);
            window.setNavigationBarColor(Ui.PANEL);
            window.getDecorView().setSystemUiVisibility(0);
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
    protected void onResume() {
        super.onResume();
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
