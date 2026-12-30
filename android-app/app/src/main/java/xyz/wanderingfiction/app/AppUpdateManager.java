package xyz.wanderingfiction.app;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@SuppressWarnings("deprecation")
public final class AppUpdateManager {
    private static final String MANIFEST_URL =
        "https://wanderingfiction.xyz/downloads/android-release.json";
    private static final String PREFERENCES = "wf_updates";
    private static final String PENDING_DOWNLOAD = "pending_download";
    private static final String PENDING_VERSION = "pending_version_code";
    private static final String PENDING_SHA256 = "pending_sha256";
    private static final String LAST_PROMPTED_CODE = "last_prompted_code";
    private static final String LAST_PROMPTED_AT = "last_prompted_at";
    private static final String LAST_CHECKED_AT = "last_checked_at";
    private static final long REMIND_INTERVAL_MS = 24L * 60L * 60L * 1000L;
    private static final long AUTOMATIC_CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L;

    private final MainActivity activity;
    private final SharedPreferences preferences;
    private final DownloadManager downloadManager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final BroadcastReceiver downloadReceiver;
    private ExecutorService verifier;
    private boolean receiverRegistered;
    private boolean automaticCheckStarted;
    private boolean checking;
    private long verifyingId = -1L;
    private boolean destroyed;
    private boolean permissionPromptShown;

    public AppUpdateManager(MainActivity activity) {
        this.activity = activity;
        preferences = activity.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
        downloadManager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
                long completed = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (completed == preferences.getLong(PENDING_DOWNLOAD, -1L)) {
                    verifyAndInstall(completed);
                }
            }
        };
        if (preferences.getLong(PENDING_DOWNLOAD, -1L) > 0) {
            // Before 1.1.33, the version was recorded when the download prompt opened.
            long target = preferences.getLong(PENDING_VERSION, preferences.getLong(LAST_PROMPTED_CODE, 0L));
            if (target <= currentVersionCode()) {
                // A manual or store install may have completed while our installer was waiting.
                clearPending();
            } else {
                preferences.edit().putLong(PENDING_VERSION, target).apply();
                registerDownloadReceiver();
            }
        }
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    private void registerLegacyReceiver(IntentFilter filter) {
        activity.registerReceiver(downloadReceiver, filter);
    }

    private void registerDownloadReceiver() {
        if (receiverRegistered) return;
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            registerLegacyReceiver(filter);
        }
        receiverRegistered = true;
    }

    private void unregisterDownloadReceiver() {
        if (!receiverRegistered) return;
        try {
            activity.unregisterReceiver(downloadReceiver);
        } catch (Exception ignored) {
        }
        receiverRegistered = false;
    }

    public void checkAutomatically() {
        if (automaticCheckStarted) return;
        automaticCheckStarted = true;
        if (System.currentTimeMillis() - preferences.getLong(LAST_CHECKED_AT, 0L)
            < AUTOMATIC_CHECK_INTERVAL_MS) {
            return;
        }
        check(false);
    }

    public void checkManually() {
        check(true);
    }

    public String currentVersionName() {
        try {
            return activity.getPackageManager()
                .getPackageInfo(activity.getPackageName(), 0)
                .versionName;
        } catch (Exception ignored) {
            return "";
        }
    }

    public void onResume() {
        long pending = preferences.getLong(PENDING_DOWNLOAD, -1L);
        if (pending > 0) {
            registerDownloadReceiver();
            main.postDelayed(() -> verifyAndInstall(pending), 350);
        }
    }

    public void destroy() {
        destroyed = true;
        main.removeCallbacksAndMessages(null);
        unregisterDownloadReceiver();
        if (verifier != null) verifier.shutdownNow();
    }

    private void check(boolean manual) {
        if (checking) {
            if (manual) Ui.toast(activity, "正在检查更新");
            return;
        }
        checking = true;
        activity.api().get(MANIFEST_URL, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject release) {
                checking = false;
                if (!manual) {
                    preferences.edit()
                        .putLong(LAST_CHECKED_AT, System.currentTimeMillis())
                        .apply();
                }
                long latestCode = release.optLong("versionCode", 0L);
                long currentCode = currentVersionCode();
                if (latestCode <= 0 || ScreenTools.string(release, "versionName").isEmpty()) {
                    if (manual) Ui.toast(activity, "更新信息暂时不可用");
                    return;
                }
                if (latestCode <= currentCode) {
                    if (manual) showRelease(release, false, true);
                    return;
                }
                if (!manual && recentlyPrompted(latestCode)) return;
                preferences.edit()
                    .putLong(LAST_PROMPTED_CODE, latestCode)
                    .putLong(LAST_PROMPTED_AT, System.currentTimeMillis())
                    .apply();
                showRelease(release, true, false);
            }

            @Override
            public void onError(String message, int status) {
                checking = false;
                if (manual) Ui.toast(activity, "检查失败，请稍后重试");
            }
        });
    }

    private long currentVersionCode() {
        try {
            android.content.pm.PackageInfo info = activity.getPackageManager()
                .getPackageInfo(activity.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
            return info.versionCode;
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private boolean recentlyPrompted(long versionCode) {
        return preferences.getLong(LAST_PROMPTED_CODE, -1L) == versionCode
            && System.currentTimeMillis() - preferences.getLong(LAST_PROMPTED_AT, 0L)
                < REMIND_INTERVAL_MS;
    }

    private void showRelease(JSONObject release, boolean available, boolean current) {
        String version = ScreenTools.string(release, "versionName");
        String releasedAt = ScreenTools.string(release, "releasedAt");
        int minimumAndroid = release.optInt("minimumAndroid", 24);
        boolean supported = minimumAndroid <= Build.VERSION.SDK_INT;

        LinearLayout body = Ui.column(activity);
        int padding = Ui.dp(activity, 20);
        body.setPadding(padding, Ui.dp(activity, 4), padding, Ui.dp(activity, 8));

        String meta = "V" + version + (releasedAt.isEmpty() ? "" : " · " + releasedAt);
        body.addView(Ui.heading(activity, meta, 17));
        String summary = ScreenTools.string(release, "summary");
        if (!summary.isEmpty()) {
            TextView summaryView = Ui.text(activity, summary, 14, Ui.MUTED);
            summaryView.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 12));
            body.addView(summaryView);
        }

        JSONArray notes = release.optJSONArray("notes");
        if (notes != null) {
            for (int index = 0; index < notes.length(); index += 1) {
                String note = notes.optString(index).trim();
                if (note.isEmpty()) continue;
                TextView item = Ui.text(activity, "• " + note, 14, Ui.TEXT);
                item.setPadding(0, 0, 0, Ui.dp(activity, 8));
                body.addView(item);
            }
        }
        if (!supported) {
            TextView warning = Ui.text(
                activity,
                "此版本需要 Android API " + minimumAndroid + " 或更高版本。",
                13,
                Ui.RED
            );
            warning.setPadding(0, Ui.dp(activity, 8), 0, 0);
            body.addView(warning);
        }

        String dialogTitle = current ? "已是最新版本" : "发现新版本";
        AlertDialog.Builder builder = new AlertDialog.Builder(activity)
            .setTitle(dialogTitle)
            .setView(Ui.scroll(activity, body));

        boolean required = release.optBoolean("required", false);
        if (available && supported) {
            if (!required) builder.setNegativeButton("稍后", null);
            builder.setPositiveButton("下载更新", (dialog, which) -> downloadRelease(release));
        } else {
            builder.setPositiveButton("知道了", null);
        }
        AlertDialog dialog = builder.create();
        if (required && available && supported) {
            dialog.setCancelable(false);
            dialog.setCanceledOnTouchOutside(false);
        }
        dialog.show();
    }

    private void downloadRelease(JSONObject release) {
        String version = ScreenTools.string(release, "versionName");
        String apkUrl = ScreenTools.string(release, "apkUrl");
        String sha256 = ScreenTools.string(release, "sha256").toLowerCase(Locale.ROOT);
        Uri uri = Uri.parse(apkUrl);
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme())
            || host == null
            || !(host.equals("wanderingfiction.xyz") || host.endsWith(".wanderingfiction.xyz"))
            || !sha256.matches("[0-9a-f]{64}")) {
            Ui.toast(activity, "更新信息校验失败");
            return;
        }
        try {
            long previous = preferences.getLong(PENDING_DOWNLOAD, -1L);
            if (previous > 0) downloadManager.remove(previous);

            String safeVersion = version.replaceAll("[^A-Za-z0-9._-]", "");
            String fileName = "WanderingFiction-v" + safeVersion + ".apk";
            DownloadManager.Request request = new DownloadManager.Request(uri)
                .setTitle("流浪地 V" + version)
                .setDescription("正在下载应用更新")
                .setMimeType("application/vnd.android.package-archive")
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                request.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    "WanderingFiction/" + fileName
                );
            } else {
                request.setDestinationInExternalFilesDir(
                    activity,
                    Environment.DIRECTORY_DOWNLOADS,
                    fileName
                );
            }
            long id = downloadManager.enqueue(request);
            preferences.edit()
                .putLong(PENDING_DOWNLOAD, id)
                .putLong(PENDING_VERSION, release.optLong("versionCode"))
                .putString(PENDING_SHA256, sha256)
                .apply();
            registerDownloadReceiver();
            Ui.toast(activity, "更新已开始下载");
        } catch (Exception error) {
            Ui.toast(activity, "无法开始下载，请稍后重试");
        }
    }

    private void verifyAndInstall(long downloadId) {
        if (destroyed || verifyingId == downloadId || downloadId <= 0
            || downloadId != preferences.getLong(PENDING_DOWNLOAD, -1L)) return;
        Uri downloadedUri = completedDownloadUri(downloadId);
        if (downloadedUri == null) return;
        String expected = preferences.getString(PENDING_SHA256, "");
        if (!expected.matches("[0-9a-f]{64}")) {
            clearPending();
            Ui.toast(activity, "更新校验信息已失效，请重新下载");
            return;
        }
        verifyingId = downloadId;
        if (verifier == null || verifier.isShutdown()) {
            verifier = Executors.newSingleThreadExecutor();
        }
        verifier.execute(() -> {
            String actual = digest(downloadedUri);
            main.post(() -> {
                if (destroyed || verifyingId != downloadId || downloadId != preferences.getLong(PENDING_DOWNLOAD, -1L)) return;
                verifyingId = -1L;
                if (!expected.equals(actual)) {
                    downloadManager.remove(downloadId);
                    clearPending();
                    Ui.toast(activity, "安装包校验失败，已停止安装");
                    return;
                }
                openInstaller(downloadedUri, downloadId);
            });
        });
    }

    private Uri completedDownloadUri(long downloadId) {
        try (Cursor cursor = downloadManager.query(
            new DownloadManager.Query().setFilterById(downloadId)
        )) {
            if (cursor == null) return null;
            if (!cursor.moveToFirst()) {
                clearPending();
                return null;
            }
            int statusIndex = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
            if (statusIndex < 0) return null;
            int status = cursor.getInt(statusIndex);
            if (status == DownloadManager.STATUS_FAILED) {
                clearPending();
                Ui.toast(activity, "更新下载失败，请重新尝试");
                return null;
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) return null;
            return downloadManager.getUriForDownloadedFile(downloadId);
        } catch (Exception ignored) {
            return null;
        }
    }

    private String digest(Uri uri) {
        try (InputStream input = activity.getContentResolver().openInputStream(uri)) {
            if (input == null) return "";
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
            StringBuilder hex = new StringBuilder();
            for (byte value : digest.digest()) hex.append(String.format("%02x", value));
            return hex.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    private void openInstaller(Uri uri, long downloadId) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !activity.getPackageManager().canRequestPackageInstalls()) {
            if (permissionPromptShown) return;
            permissionPromptShown = true;
            new AlertDialog.Builder(activity)
                .setTitle("允许安装应用更新")
                .setMessage("请在系统设置中允许“流浪地”安装此更新，返回后会继续。")
                .setNegativeButton("取消", (dialog, which) -> cancelPending(downloadId))
                .setOnCancelListener(dialog -> cancelPending(downloadId))
                .setPositiveButton("前往设置", (dialog, which) -> {
                    try {
                        Intent settings = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + activity.getPackageName())
                        );
                        activity.startActivity(settings);
                    } catch (ActivityNotFoundException error) {
                        Ui.toast(activity, "请在系统设置中允许安装未知应用");
                    }
                })
                .show();
            return;
        }
        permissionPromptShown = false;
        Intent install = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            activity.startActivity(install);
            clearPending();
        } catch (ActivityNotFoundException error) {
            Ui.toast(activity, "没有可用的安装程序");
        }
    }

    private void cancelPending(long downloadId) {
        if (downloadId == preferences.getLong(PENDING_DOWNLOAD, -1L)) clearPending();
    }

    private void clearPending() {
        permissionPromptShown = false;
        verifyingId = -1L;
        preferences.edit()
            .remove(PENDING_DOWNLOAD)
            .remove(PENDING_VERSION)
            .remove(PENDING_SHA256)
            .apply();
        unregisterDownloadReceiver();
    }
}
