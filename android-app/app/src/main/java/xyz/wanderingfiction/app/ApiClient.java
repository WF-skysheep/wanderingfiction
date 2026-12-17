package xyz.wanderingfiction.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class ApiClient {
    private static final String API_ORIGIN = "https://api.wanderingfiction.xyz";
    private static final String API_BASE = API_ORIGIN + "/wf/api";
    private static final String SESSION_KEY = "session_cookie";
    private static final Pattern SESSION_COOKIE_PATTERN =
        Pattern.compile("(?:^|,\\s*)wf_sid=([^;,\\s]*)", Pattern.CASE_INSENSITIVE);

    public interface JsonCallback {
        void onSuccess(JSONObject data);
        void onError(String message, int status);

        /** 需要读取冲突响应体（如 version/current）时可覆盖；默认沿用旧回调。 */
        default void onError(String message, int status, JSONObject data) {
            onError(message, status);
        }
    }

    public interface BinaryCallback {
        void onSuccess(byte[] data, String contentType, String fileName);
        void onError(String message, int status);
    }

    /** 全员强制绑定邮箱门禁：业务接口返回 403 + EMAIL_BIND_REQUIRED 时在主线程回调。 */
    public interface OnEmailBindRequiredListener {
        void onEmailBindRequired();
    }

    private static volatile OnEmailBindRequiredListener emailBindRequiredListener;

    public static void setEmailBindRequiredListener(OnEmailBindRequiredListener listener) {
        emailBindRequiredListener = listener;
    }

    private static void notifyEmailBindRequired() {
        OnEmailBindRequiredListener listener = emailBindRequiredListener;
        if (listener != null) listener.onEmailBindRequired();
    }

    private final SharedPreferences preferences;
    private final ExecutorService executor = Executors.newFixedThreadPool(3);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final String userAgent;
    private volatile boolean closed;

    public ApiClient(Context context) {
        preferences = context.getSharedPreferences("wf_session", Context.MODE_PRIVATE);
        userAgent = buildUserAgent(context);

    }

    public String getSessionCookie() {
        return preferences.getString(SESSION_KEY, "");
    }

    public boolean hasSession() {
        return !getSessionCookie().isEmpty();
    }

    public void clearSession() {
        preferences.edit().remove(SESSION_KEY).apply();
    }

    public void get(String path, JsonCallback callback) {
        request("GET", path, null, callback);
    }

    public void post(String path, JSONObject body, JsonCallback callback) {
        request("POST", path, body == null ? new JSONObject() : body, callback);
    }

    public void delete(String path, JsonCallback callback) {
        request("DELETE", path, null, callback);
    }

    public void delete(String path, JSONObject body, JsonCallback callback) {
        request("DELETE", path, body, callback);
    }

    // ── 练笔工坊与墨滴权益体系（对齐 Stage A 全部路由） ──

    public void getPracticeHome(JsonCallback callback) {
        get("/practice/home", callback);
    }

    public void createCustomPracticePrompt(
        String genre,
        String skill,
        String difficulty,
        String inspiration,
        JsonCallback callback
    ) {
        post("/practice/prompts/custom", ScreenTools.json(
            "genre", genre == null ? "" : genre,
            "skill", skill == null ? "" : skill,
            "difficulty", difficulty == null ? "" : difficulty,
            "inspiration", inspiration == null ? "" : inspiration
        ), callback);
    }

    public void getPracticePromptDetail(String promptId, JsonCallback callback) {
        get("/practice/prompts/" + ScreenTools.encode(promptId), callback);
    }

    public void savePracticeDraft(String promptId, String content, JsonCallback callback) {
        request(
            "PUT",
            "/practice/prompts/" + ScreenTools.encode(promptId) + "/draft",
            ScreenTools.json("content", content == null ? "" : content),
            callback
        );
    }

    public void submitPracticeAttempt(String promptId, String content, JsonCallback callback) {
        post(
            "/practice/prompts/" + ScreenTools.encode(promptId) + "/submit",
            ScreenTools.json("content", content == null ? "" : content),
            callback
        );
    }

    /** 409 冲突时 onError(message, 409, data) 可读取 data.conflict / data.existingTitle。 */
    public void transferPracticeToOpening(
        String promptId,
        boolean includePrompt,
        String title,
        boolean force,
        JsonCallback callback
    ) {
        post(
            "/practice/prompts/" + ScreenTools.encode(promptId) + "/transfer-opening",
            ScreenTools.json(
                "includePrompt", includePrompt,
                "title", title == null ? "" : title,
                "force", force
            ),
            callback
        );
    }

    public void getPracticeHistory(int limit, int offset, JsonCallback callback) {
        get(
            "/practice/history?limit=" + Math.max(1, Math.min(50, limit))
                + "&offset=" + Math.max(0, offset),
            callback
        );
    }

    public void getInkStore(String projectId, JsonCallback callback) {
        String query = projectId == null || projectId.trim().isEmpty()
            ? ""
            : "?projectId=" + ScreenTools.encode(projectId.trim());
        get("/ink/store" + query, callback);
    }

    public void getInkLedger(int limit, int offset, JsonCallback callback) {
        get(
            "/ink/ledger?limit=" + Math.max(1, Math.min(100, limit))
                + "&offset=" + Math.max(0, offset),
            callback
        );
    }

    public void unlockInkPerk(String perkKey, JsonCallback callback) {
        post("/ink/perks/unlock", ScreenTools.json("perkKey", perkKey == null ? "" : perkKey), callback);
    }

    public void equipInkPerk(String type, String key, JsonCallback callback) {
        post("/ink/perks/equip", ScreenTools.json(
            "type", type == null ? "" : type,
            "key", key == null ? "" : key
        ), callback);
    }

    public void boostProject(String projectId, String tierKey, JsonCallback callback) {
        post(
            "/projects/" + ScreenTools.encode(projectId) + "/boost",
            ScreenTools.json("tierKey", tierKey == null ? "" : tierKey),
            callback
        );
    }

    public void adminRevokeProjectBoost(String projectId, JsonCallback callback) {
        post("/admin/projects/" + ScreenTools.encode(projectId) + "/boost/revoke", new JSONObject(), callback);
    }

    public void sendContinuationGift(
        String continuationId,
        String giftKey,
        String message,
        JsonCallback callback
    ) {
        post(
            "/continuations/" + ScreenTools.encode(continuationId) + "/gifts",
            ScreenTools.json(
                "giftKey", giftKey == null ? "" : giftKey,
                "message", message == null ? "" : message
            ),
            callback
        );
    }

    public void getContinuationGifts(String continuationId, JsonCallback callback) {
        get("/continuations/" + ScreenTools.encode(continuationId) + "/gifts", callback);
    }

    public void request(String method, String path, JSONObject body, JsonCallback callback) {
        execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = open(method, path);
                if (body != null) {
                    byte[] encoded = body.toString().getBytes(StandardCharsets.UTF_8);
                    connection.setDoOutput(true);
                    connection.setFixedLengthStreamingMode(encoded.length);
                    connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    try (OutputStream output = connection.getOutputStream()) {
                        output.write(encoded);
                    }
                }
                int status = connection.getResponseCode();
                captureCookie(connection);
                byte[] bytes = readResponse(connection, status);
                String raw = new String(bytes, StandardCharsets.UTF_8);
                JSONObject data = raw.isBlank() ? new JSONObject() : new JSONObject(raw);
                if (status >= 200 && status < 300) {
                    deliver(() -> callback.onSuccess(data));
                } else {
                    String message = data.optString("error", "请求失败，请稍后重试");
                    String code = data.optString("code", "");
                    // 未绑定邮箱的账号访问业务接口一律 403 + EMAIL_BIND_REQUIRED：
                    // 先通知全局门禁，再把文案回传原回调，避免调用方卡在 loading 状态。
                    if (status == 403 && "EMAIL_BIND_REQUIRED".equals(code)) {
                        deliver(ApiClient::notifyEmailBindRequired);
                    }
                    deliver(() -> callback.onError(message, status, data));
                }
            } catch (Exception error) {
                String message = error.getMessage();
                deliver(() -> callback.onError(
                    message == null || message.isBlank() ? "网络连接失败，请稍后重试" : message,
                    0
                ));
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    public void download(String path, BinaryCallback callback) {
        execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = open("GET", path);
                int status = connection.getResponseCode();
                captureCookie(connection);
                byte[] bytes = readResponse(connection, status);
                if (status >= 200 && status < 300) {
                    String type = connection.getContentType();
                    String fileName = fileNameFromDisposition(
                        connection.getHeaderField("Content-Disposition")
                    );
                    deliver(() -> callback.onSuccess(bytes, type, fileName));
                } else {
                    String raw = new String(bytes, StandardCharsets.UTF_8);
                    String message = "下载失败，请稍后重试";
                    try {
                        message = new JSONObject(raw).optString("error", message);
                    } catch (Exception ignored) {
                        // The server may return plain text for a failed download.
                    }
                    String finalMessage = message;
                    deliver(() -> callback.onError(finalMessage, status));
                }
            } catch (Exception error) {
                String message = error.getMessage();
                deliver(() -> callback.onError(
                    message == null || message.isBlank() ? "下载失败，请检查网络" : message,
                    0
                ));
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private HttpURLConnection open(String method, String path) throws Exception {
        URL url = new URL(resolveUrl(path));
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(90000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("User-Agent", userAgent);
        String cookie = getSessionCookie();
        if (!cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
        return connection;
    }

    private String resolveUrl(String path) {
        if (path.startsWith("https://")) return path;
        if (path.startsWith("/api/")) return API_ORIGIN + path;
        return API_BASE + (path.startsWith("/") ? path : "/" + path);
    }

    public String url(String path) {
        return resolveUrl(path);
    }

    private byte[] readResponse(HttpURLConnection connection, int status) throws Exception {
        InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        if (input == null) return new byte[0];
        try (input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
            return output.toByteArray();
        }
    }

    private void captureCookie(HttpURLConnection connection) {
        String activeCookie = "";
        boolean sessionCleared = false;
        boolean foundIndexedHeader = false;
        for (int index = 1; ; index += 1) {
            String key = connection.getHeaderFieldKey(index);
            String value = connection.getHeaderField(index);
            if (key == null && value == null) break;
            if (!"set-cookie".equalsIgnoreCase(key) || value == null) continue;
            foundIndexedHeader = true;
            Matcher matcher = SESSION_COOKIE_PATTERN.matcher(value.trim());
            while (matcher.find()) {
                String token = matcher.group(1);
                if (token == null || token.isEmpty()) {
                    sessionCleared = true;
                } else {
                    activeCookie = "wf_sid=" + token;
                }
            }
        }
        if (!foundIndexedHeader) {
            for (Map.Entry<String, List<String>> entry : connection.getHeaderFields().entrySet()) {
                if (entry.getKey() == null || !"set-cookie".equalsIgnoreCase(entry.getKey())) {
                    continue;
                }
                for (String header : entry.getValue()) {
                    if (header == null) continue;
                    Matcher matcher = SESSION_COOKIE_PATTERN.matcher(header.trim());
                    while (matcher.find()) {
                        String token = matcher.group(1);
                        if (token == null || token.isEmpty()) {
                            sessionCleared = true;
                        } else {
                            activeCookie = "wf_sid=" + token;
                        }
                    }
                }
            }
        }
        if (!activeCookie.isEmpty()) {
            preferences.edit().putString(SESSION_KEY, activeCookie).apply();

        } else if (sessionCleared) {
            clearSession();
        }
    }

    private String fileNameFromDisposition(String disposition) {
        if (disposition == null) return "";
        int utfIndex = disposition.toLowerCase(Locale.ROOT).indexOf("filename*=utf-8''");
        if (utfIndex >= 0) {
            try {
                String value = disposition.substring(utfIndex + 17).split(";", 2)[0].trim();
                return java.net.URLDecoder.decode(value, "UTF-8");
            } catch (Exception ignored) {
                return "";
            }
        }
        int index = disposition.toLowerCase(Locale.ROOT).indexOf("filename=");
        if (index < 0) return "";
        return disposition.substring(index + 9).split(";", 2)[0].replace("\"", "").trim();
    }

    private void deliver(Runnable action) {
        if (!closed) main.post(() -> {
            if (!closed) action.run();
        });
    }

    private void execute(Runnable action) {
        if (closed) return;
        try {
            executor.execute(action);
        } catch (java.util.concurrent.RejectedExecutionException ignored) {
        }
    }

    public void close() {
        closed = true;
        main.removeCallbacksAndMessages(null);
        executor.shutdownNow();
    }

    private String buildUserAgent(Context context) {
        try {
            String version = context.getPackageManager()
                .getPackageInfo(context.getPackageName(), 0)
                .versionName;
            return "WanderingFictionAndroid/" + (version == null ? "" : version);
        } catch (Exception ignored) {
            return "WanderingFictionAndroid";
        }
    }
}
