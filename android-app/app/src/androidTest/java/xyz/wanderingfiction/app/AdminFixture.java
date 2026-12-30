package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.ScreenTools.json;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicInteger;

/** No production data, sessions or network. Exercise the same paths and payloads as the website. */
final class AdminFixture {
    volatile boolean canManageRoles = true;
    volatile boolean own;
    volatile boolean replaced;
    volatile boolean banned;
    volatile boolean stale;
    volatile String lastPath = "";
    volatile String lastMethod = "";
    volatile String lastQuery = "";
    volatile JSONObject payload;
    final AtomicInteger submitted = new AtomicInteger();
    final AtomicInteger unexpected = new AtomicInteger();

    static JSONArray rows(Object... entries) {
        JSONArray list = new JSONArray();
        for (Object item : entries) list.put(item);
        return list;
    }

    JSONObject reply(String path, String method, String query, JSONObject body) {
        if (!"GET".equals(method)) {
            lastPath = path;
            lastMethod = method;
            payload = body;
            submitted.incrementAndGet();
            return stale ? json("error", "记录已更新") : json("ok", true);
        }
        lastQuery = query;
        String time = "2026-12-30 16:00:00";
        switch (path) {
            case "/admin/dashboard":
                JSONArray series = new JSONArray();
                for (int i = 1; i <= 30; i++) series.put(json("day", "2026-12-" + (i < 10 ? "0" : "") + i,
                    "joined", i % 8, "active", i < 25 ? JSONObject.NULL : i * 4, "views", i < 25 ? JSONObject.NULL : i * 9));
                return json("users", 158, "admins", 2, "pending", 3, "projects", 42, "lines", 386,
                    "start", "2026-12-25", "days", series, "banner", JSONObject.NULL);
            case "/admin/users":
                return json("users", rows(
                    json("id", "writer", "username", "当前账号", "role", "admin", "created_at", time,
                        "project_count", 8, "inkBalance", 112),
                    json("id", "guest", "username", "测试作者", "role", "user", "created_at", time,
                        "project_count", 3, "inkBalance", 42),
                    json("id", "staff", "username", "编辑", "role", "admin", "created_at", time,
                        "project_count", 1, "inkBalance", 18, "delegated", true)));
            case "/admin/projects":
                return json("projects", rows(json("id", "story", "name", "测试接力", "creator_name", "测试作者",
                    "created_at", time, "status", "in_progress", "is_pinned", 0, "current_writer_id", "guest",
                    "writer_name", "测试作者", "activeBoost", json("id", "boost"), "lock_version", 17)));
            case "/projects/story/collaboration":
                return json("collaboration", json("canManageTeam", true,
                    "team", rows(json("userId", "writer", "displayName", "项目创建人", "role", "作者", "isOwner", true)),
                    "requests", rows(json("id", "req", "requesterName", "申请人", "recipientName", "项目创建人",
                        "requestTypeLabel", "申请", "role", "校对", "statusLabel", "待处理", "canRespond", true)),
                    "recruitment", json("isOpen", true, "roles", rows("主笔", "校对"), "pitch", "欢迎加入")));
            case "/admin/comments":
                return json("comments", rows(json("id", "comment", "source", "review", "projectId", "story",
                    "projectName", "测试接力", "authorName", "测试作者", "createdAt", time, "content", "一则测试段评",
                    "seq", 13, "continuationId", "line")));
            case "/admin/projects/story/lines":
                return json("lines", rows(json("id", replaced ? "changed" : "line", "seq", 13, "authorName", "测试作者",
                    "content", "这是已发布的第十三段。", "revisionCount", 2, "createdAt", time)));
            case "/admin/support":
                return json("items", rows(json("id", "ticket", "version", 3, "kind", "appeal",
                    "updatedAt", time, "summary", "申请复核")));
            case "/admin/support/ticket":
                return json("from", "测试作者", "version", 3, "kind", "appeal", "status", "pending", "own", own,
                    "entries", rows(json("seq", 1, "content", "检查反馈记录", "createdAt", time)));
            case "/admin/audit-logs":
                return json("logs", rows(json("action", "revise_continuation", "target_type", "continuation",
                    "target_id", "line", "operator", "编辑", "created_at", time, "details", json("reason", "核对错字").toString()),
                    json("action", "remove_comment", "target_type", "comment", "created_at", time, "details", "damaged")));
            case "/admin/broadcasts":
                return json("users", 158, "items", rows(), "banner", JSONObject.NULL);
            case "/public/stories":
                return json("stories", rows(json("id", "story", "title", "测试接力", "bylines", rows("作者"),
                    "lineCount", 2, "excerpt", "公开片段", "featured", true)), "columns", json());
            case "/public/stories/story":
                return json("title", "测试接力", "featured", true, "issue", 18,
                    "lines", rows(json("seq", 1, "byline", "作者", "content", "公开原文内容")));
            case "/admin/featured/story/columns":
                return json("week", "2026-12-28", "current", json("opening", json("seq", 1, "here", true, "title", "测试接力")),
                    "options", rows(json("seq", 1, "version", "edition-A", "excerpt", "开篇"),
                        json("seq", 2, "version", "edition-B", "excerpt", "续写")));
            default:
                unexpected.incrementAndGet();
                return json("error", "未知接口");
        }
    }
}
