package xyz.wanderingfiction.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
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
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

@SuppressWarnings("deprecation")
public final class MainActivity extends Activity {
    public interface FileConsumer {
        void accept(Uri uri, String fileName, String mimeType, byte[] bytes);
    }

    private static final int FILE_REQUEST = 1201;

    private final List<AppScreen> history = new ArrayList<>();
    private final List<NavItem> navItems = new ArrayList<>();
    private ApiClient api;
    private JSONObject user;
    private int unreadCount;
    private FrameLayout content;
    private TextView title;
    private ImageButton backButton;
    private LinearLayout bottomBar;
    private AppScreen currentScreen;
    private FileConsumer fileConsumer;
    private AppUpdateManager updateManager;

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
            navigate(new CreatorCommunityScreen(
                this,
                CreatorCommunityScreen.TAB_COLLABORATION
            ));
        } else if ("tasks".equals(action) && !projectId.isEmpty()) {
            navigate(new NovelScreen.CollaborationScreen(
                this,
                projectId,
                projectName,
                NovelScreen.CollaborationScreen.TAB_TASKS
            ));
        } else if ("outline".equals(action) && !projectId.isEmpty()) {
            navigate(new NovelScreen.CollaborationScreen(
                this,
                projectId,
                projectName,
                NovelScreen.CollaborationScreen.TAB_OUTLINE
            ));
        } else if ("discussions".equals(action) && !projectId.isEmpty()) {
            navigate(new NovelScreen.CollaborationScreen(
                this,
                projectId,
                projectName,
                NovelScreen.CollaborationScreen.TAB_DISCUSSIONS,
                "",
                targetId
            ));
        } else if ("reviews".equals(action) && !projectId.isEmpty()) {
            navigate(new NovelScreen.CollaborationScreen(
                this,
                projectId,
                projectName,
                NovelScreen.CollaborationScreen.TAB_REVIEWS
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
        } else if ("project".equals(action) && !projectId.isEmpty()) {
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
        LinearLayout form = Ui.column(this);
        int pad = Ui.dp(this, 20);
        form.setPadding(pad, 0, pad, 0);
        EditText username = Ui.input(this, "用户名", false);
        EditText password = Ui.input(this, "密码（至少 6 位）", false);
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        form.addView(username);
        form.addView(Ui.space(this, 10));
        form.addView(password);

        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("登录流浪地")
            .setView(form)
            .setNegativeButton("取消", null)
            .setNeutralButton("注册", null)
            .setPositiveButton("登录", null)
            .create();
        dialog.setOnShowListener(ignored -> {
            Button login = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Button register = dialog.getButton(AlertDialog.BUTTON_NEUTRAL);
            login.setOnClickListener(view -> authenticate(
                false, username, password, login, dialog, afterLogin
            ));
            register.setOnClickListener(view -> authenticate(
                true, username, password, register, dialog, afterLogin
            ));
        });
        dialog.show();
    }

    private void authenticate(
        boolean register,
        EditText usernameInput,
        EditText passwordInput,
        Button actionButton,
        AlertDialog dialog,
        Runnable afterLogin
    ) {
        String username = usernameInput.getText().toString().trim();
        String password = passwordInput.getText().toString();
        if (username.length() < 2 || password.length() < 6) {
            Ui.toast(this, "用户名至少 2 个字符，密码至少 6 位");
            return;
        }
        String label = register ? "注册" : "登录";
        Ui.setBusy(actionButton, true, label);
        JSONObject body = new JSONObject();
        try {
            body.put("username", username);
            body.put("password", password);
        } catch (Exception ignored) {
        }
        api.post("/auth/" + (register ? "register" : "login"), body, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                if (register) {
                    Ui.setBusy(actionButton, false, label);
                    Ui.toast(MainActivity.this, "注册成功，请使用新账号登录");
                    return;
                }
                user = data.optJSONObject("user");
                unreadCount = 0;
                dialog.dismiss();
                api.syncWebCookie();
                Ui.toast(MainActivity.this, "已登录");
                refreshCurrent();
                if (afterLogin != null) afterLogin.run();
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(actionButton, false, label);
                Ui.toast(MainActivity.this, message);
            }
        });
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
        api.clearSession();
        user = null;
        unreadCount = 0;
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
                    api.clearSession();
                }
                if (finished != null) finished.run();
                if (refreshVisibleScreen && currentScreen != null) refreshCurrent();
            }
        });
    }

    public void enqueueAuthenticatedDownload(String path, String requestedName, String mimeType) {
        try {
            String name = sanitizeFileName(requestedName);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(api.url(path)))
                .setTitle(name)
                .setDescription("流浪地正在下载文件")
                .setMimeType(mimeType == null || mimeType.isBlank()
                    ? "application/octet-stream"
                    : mimeType)
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                );
            String cookie = api.getSessionCookie();
            if (!cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    "WanderingFiction/" + name
                );
            } else {
                request.setDestinationInExternalFilesDir(
                    this,
                    Environment.DIRECTORY_DOWNLOADS,
                    name
                );
            }
            DownloadManager manager =
                (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            manager.enqueue(request);
            Ui.toast(this, "已交给系统下载");
        } catch (Exception error) {
            Ui.toast(this, "无法开始下载，请稍后重试");
        }
    }

    public void openDocument(String mimeType, FileConsumer consumer) {
        fileConsumer = consumer;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType == null || mimeType.isBlank() ? "*/*" : mimeType);
        try {
            startActivityForResult(intent, FILE_REQUEST);
        } catch (ActivityNotFoundException error) {
            fileConsumer = null;
            Ui.toast(this, "当前设备没有可用的文件选择器");
        }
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

    public void openTavern() {
        requireLogin(() -> {
            api.syncWebCookie();
            startActivity(new Intent(this, TavernActivity.class));
        });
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
            Ui.dp(this, compact ? 5 : 8),
            Ui.dp(this, compact ? 4 : 6),
            Ui.dp(this, compact ? 5 : 8),
            Ui.dp(this, compact ? 4 : 6)
        );
        top.setBackgroundColor(Ui.SURFACE);
        shell.addView(top, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, compact ? 50 : 58)
        ));

        backButton = Ui.iconButton(this, R.drawable.ic_back, "返回");
        backButton.setOnClickListener(view -> handleBackNavigation());
        top.addView(backButton);

        title = Ui.heading(this, "流浪地", compact ? 17 : 18);
        title.setGravity(Gravity.CENTER_VERTICAL);
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        top.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));

        ImageButton assistant = Ui.iconButton(this, R.drawable.ic_assistant, "AI 助手");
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
        shell.addView(content, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));

        bottomBar = Ui.row(this);
        bottomBar.setGravity(Gravity.CENTER);
        int bottomPadding = Ui.dp(this, compact ? 2 : 4);
        bottomBar.setPadding(bottomPadding, bottomPadding, bottomPadding, bottomPadding);
        bottomBar.setBackgroundColor(Ui.SURFACE);
        bottomBar.setElevation(Ui.dp(this, 8));
        shell.addView(bottomBar, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, compact ? 58 : 66)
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
            "PACA",
            R.drawable.ic_timer,
            AppScreen.NAV_PACA,
            () -> requireLogin(() -> showRoot(new PacaScreen(this)))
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
            ColorStateList.valueOf(Color.argb(34, 30, 112, 90)),
            Ui.background(selected ? Ui.SOFT_GREEN : Color.TRANSPARENT, Color.TRANSPARENT, 6, this),
            null
        );
    }

    private void updateNavSelection(AppScreen screen) {
        String activeSection = screen.navSection();
        for (NavItem item : navItems) {
            boolean selected = item.section.equals(activeSection);
            int color = selected ? Ui.PRIMARY : Ui.MUTED;
            item.root.setSelected(selected);
            item.label.setTextColor(color);
            item.icon.setImageTintList(ColorStateList.valueOf(color));
            item.root.setBackground(navBackground(selected));
        }
    }

    private void display(AppScreen screen) {
        currentScreen = screen;
        title.setText(screen.title());
        backButton.setVisibility(history.isEmpty() ? View.GONE : View.VISIBLE);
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

    private void configureSystemBars() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Ui.BG);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(flags, flags);
            }
        } else {
            window.setStatusBarColor(Ui.SURFACE);
            window.setNavigationBarColor(Ui.SURFACE);
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(flags);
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

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST) {
            FileConsumer consumer = fileConsumer;
            fileConsumer = null;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || consumer == null) return;
            Uri uri = data.getData();
            try {
                ContentResolver resolver = getContentResolver();
                String mimeType = resolver.getType(uri);
                String fileName = queryFileName(resolver, uri);
                byte[] bytes;
                try (InputStream input = resolver.openInputStream(uri)) {
                    if (input == null) throw new IllegalStateException("无法读取文件");
                    try (ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[16 * 1024];
                        int read;
                        while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
                        bytes = output.toByteArray();
                    }
                }
                consumer.accept(uri, fileName, mimeType == null ? "" : mimeType, bytes);
            } catch (Exception error) {
                Ui.toast(this, "文件读取失败");
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private String queryFileName(ContentResolver resolver, Uri uri) {
        try (android.database.Cursor cursor = resolver.query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        } catch (Exception ignored) {
        }
        String segment = uri.getLastPathSegment();
        return segment == null ? "document" : segment;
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
        if (api != null) api.close();
        super.onDestroy();
    }
}
