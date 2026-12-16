package xyz.wanderingfiction.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

public final class ScreenTools {
    private ScreenTools() {
    }

    public static JSONObject json(Object... pairs) {
        JSONObject object = new JSONObject();
        try {
            for (int i = 0; i + 1 < pairs.length; i += 2) {
                object.put(String.valueOf(pairs[i]), pairs[i + 1]);
            }
        } catch (Exception ignored) {
        }
        return object;
    }

    public static JSONArray array(JSONObject object, String key) {
        JSONArray value = object == null ? null : object.optJSONArray(key);
        return value == null ? new JSONArray() : value;
    }

    public static String string(JSONObject object, String key) {
        if (object == null || object.isNull(key)) return "";
        return object.optString(key, "");
    }

    public static String encode(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value, "UTF-8");
        } catch (Exception ignored) {
            return "";
        }
    }

    public static String shortDate(String value) {
        if (value == null || value.isBlank()) return "";
        return value.replace('T', ' ').replace("Z", "").substring(0, Math.min(16, value.length()));
    }

    public static String today() {
        return formatDate(new Date(), "yyyy-MM-dd");
    }

    public static String month() {
        return formatDate(new Date(), "yyyy-MM");
    }

    public static String formatDate(Date date, String pattern) {
        SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.CHINA);
        format.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        return format.format(date);
    }

    /** 32 位小写十六进制请求编号，用于开篇/续写/评论/兑换等服务端幂等回执。 */
    public static String newRequestId() {
        return java.util.UUID.randomUUID().toString().replace("-", "");
    }

    public static String safeFileName(String value, String fallback) {
        String safe = value == null ? "" : value.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return safe.isEmpty() ? fallback : safe;
    }
}
