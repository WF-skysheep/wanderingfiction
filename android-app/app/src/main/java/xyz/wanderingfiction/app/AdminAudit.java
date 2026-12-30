package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.AdminPage.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Locale;

final class AdminAudit {
    private final AdminPage page;
    private final NovelAdminScreen.Route route;

    AdminAudit(AdminPage page) {
        this.page = page;
        route = page.route;
    }

    void draw(JSONArray logs) {
        LinearLayout tools = page.card();
        page.search(tools, "操作、管理员、对象或理由");
        ArrayList<Entry> matches = new ArrayList<>();
        LinkedHashSet<String> groups = new LinkedHashSet<>();
        groups.add("");
        for (int i = 0; i < logs.length(); i++) {
            Entry item = new Entry(logs.optJSONObject(i));
            groups.add(item.group);
            if (!route.filter.isEmpty() && !route.filter.equals(item.group)) continue;
            if (item.terms.contains(route.query.toLowerCase(Locale.ROOT))) matches.add(item);
        }
        String[] values = groups.toArray(new String[0]);
        String[] names = values.clone();
        names[0] = "全部类别";
        page.filters(tools, values, names);
        page.note(tools, "最近 " + logs.length() + " 条记录  ·  匹配 " + matches.size() + " 条");
        if (page.empty(matches.size(), "没有匹配记录")) return;
        int first = route.page * 15;
        if (first >= matches.size()) {
            page.center.goTo((matches.size() - 1) / 15);
            return;
        }
        String day = "";
        for (int i = first; i < Math.min(first + 15, matches.size()); i++) {
            Entry entry = matches.get(i);
            String stamp = entry.timestamp;
            String date = stamp.substring(0, Math.min(stamp.length(), 10));
            if (!date.equals(day)) {
                day = date;
                page.body.addView(Ui.sectionTitle(page.a, day));
            }
            LinearLayout box = page.card();
            page.note(box, (stamp.length() > 10 ? stamp.substring(11) + "  ·  " : "") + entry.group + "  ·  " + entry.by);
            page.title(box, entry.action + (entry.subject.isEmpty() ? "" : "  ·  " + entry.subject));
            if (!entry.hint.isEmpty()) page.note(box, entry.hint);
            TextView details = page.line(box, entry.detail, 14, Ui.TEXT);
            details.setTextIsSelectable(true);
            details.setVisibility(View.GONE);
            Button toggle = Ui.smallSoftButton(page.a, "操作详情");
            box.addView(toggle);
            toggle.setOnClickListener(v -> {
                boolean show = details.getVisibility() != View.VISIBLE;
                details.setVisibility(show ? View.VISIBLE : View.GONE);
                toggle.setText(show ? "收起详情" : "操作详情");
            });
        }
        page.pager(first + 15 < matches.size());
    }

    private static final class Entry {
        final String group, timestamp, action, by, subject, hint, detail, terms;

        Entry(JSONObject log) {
            String key = string(log, "action");
            action = actionName(key);
            group = classify(key, string(log, "target_type"));
            timestamp = date(log.opt("created_at"));
            String operator = string(log, "operator");
            by = !operator.isEmpty() ? operator : "writer_lock_auto_released".equals(key) ? "系统" : "已删除账号";
            JSONObject data;
            String raw = string(log, "details");
            try {
                data = raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
            } catch (JSONException ex) {
                data = json("note", "该条历史记录的详情无法解析");
            }
            String user = string(data, "username");
            String title = string(data, "title");
            subject = !user.isEmpty() ? user : !title.isEmpty() ? title : string(log, "subject");
            hint = ("adjust_ink".equals(key) ? num(data, "before") + " → " + num(data, "balance") + " 墨滴  " : "")
                + string(data, "reason");
            StringBuilder fields = new StringBuilder("对象编号  ").append(string(log, "target_id"));
            Iterator<String> names = data.keys();
            while (names.hasNext()) {
                String field = names.next();
                fields.append("\n").append(fieldName(field)).append("  ").append(format(data, field));
            }
            detail = fields.toString();
            terms = (group + " " + action + " " + key + " " + by + " " + subject + " " + timestamp
                + " " + detail + " " + raw).toLowerCase(Locale.ROOT);
        }
    }

    static String classify(String action, String type) {
        if ("broadcast".equals(type) || "send_message".equals(action)) return "通知";
        if ("user".equals(type)) return "账号";
        if ("continuation".equals(type) || "comment".equals(type) || "review".equals(type)) return "正文与评论";
        if (action.matches(".*(feature|editorial|retained_opening|first_issue|first_opening).*")) return "精选";
        return "project".equals(type) ? "作品与团队" : "其他";
    }

    static String format(JSONObject data, String field) {
        if ("hours".equals(field)) return data.isNull(field) ? "永久" : data.optInt(field) == 0 ? "已解除" : data.optInt(field) + " 小时";
        if (data.isNull(field)) return "—";
        Object value = data.opt(field);
        if (value instanceof Boolean) return (Boolean) value ? "是" : "否";
        String text = string(data, field);
        if (value instanceof JSONArray) {
            StringBuilder out = new StringBuilder();
            JSONArray items = (JSONArray) value;
            for (int i = 0; i < items.length(); i++) {
                if (i > 0) out.append("、");
                out.append(items.optString(i));
            }
            return out.toString();
        }
        return switch (field) {
            case "until", "revokedAt" -> date(value);
            case "role" -> "admin".equals(text) ? "管理员" : "普通账号";
            case "via" -> "operator-cli".equals(text) ? "站点维护" : "preview".equals(text) ? "本地预览" : text;
            case "slot" -> "opening".equals(text) ? "每周一个开头" : "turn".equals(text) ? "本周最意外的一笔" : text;
            case "photo" -> AdminEditorial.photoName(text);
            case "delta" -> (data.optInt(field) > 0 ? "+" : "") + num(data, field);
            default -> value instanceof Number ? num(data, field) : text;
        };
    }

    static String actionName(String key) {
        return switch (key) {
            case "ban_user" -> "封禁账号";
            case "unban_user" -> "解除封禁";
            case "mute_user" -> "禁言";
            case "unmute_user" -> "解除禁言";
            case "grant_admin" -> "任命管理员";
            case "revoke_admin" -> "撤销管理员";
            case "adjust_ink" -> "调整墨滴";
            case "send_message" -> "发送站内消息";
            case "delete_user" -> "删除账号";
            case "remove_comment" -> "移除评论";
            case "revise_continuation" -> "修订正文";
            case "delete_any_continuation" -> "删除正文段落";
            case "publish_broadcast" -> "发布通知";
            case "unpublish_banner" -> "撤下全站公告";
            case "force_complete_project" -> "强制完结";
            case "reopen_project" -> "重新开放作品";
            case "force_delete_project" -> "删除作品";
            case "force_release_writer" -> "释放续写权";
            case "pin_project" -> "置顶作品";
            case "unpin_project" -> "取消置顶";
            case "revoke_project_boost" -> "撤回限时置顶";
            case "writer_lock_auto_released" -> "续写权到期";
            case "release_first_issue" -> "发布首期接力";
            case "retain_first_opening" -> "保留首期开篇";
            case "set_editorial_pick" -> "本周选稿";
            case "clear_editorial_pick" -> "撤下本周选稿";
            case "select_retained_opening" -> "调整开篇精选";
            case "unfeature_story" -> "撤下精选";
            case "feature_story" -> "选入精选";
            case "feature_story_photo" -> "更换精选配图";
            case "feature_story_issue" -> "调整期号";
            case "update_project_recruitment" -> "调整招募";
            case "remove_project_team_member" -> "移除团队成员";
            default -> key;
        };
    }

    private static String fieldName(String key) {
        return switch (key) {
            case "username" -> "用户名";
            case "title" -> "标题";
            case "role" -> "账号身份";
            case "hours" -> "生效时长";
            case "until" -> "截止时间";
            case "released" -> "释放续写权数";
            case "before" -> "原余额";
            case "delta" -> "调整数量";
            case "balance" -> "新余额";
            case "content" -> "消息内容";
            case "reason" -> "处理理由";
            case "projectId" -> "作品编号";
            case "continuationId" -> "段落编号";
            case "authorId" -> "作者编号";
            case "revisionId" -> "修订编号";
            case "userId" -> "用户编号";
            case "releasedUserId" -> "执笔人编号";
            case "releasedUsername" -> "执笔人";
            case "lastActiveAt" -> "最近活跃";
            case "timeoutHours" -> "超时小时数";
            case "banner" -> "全站公告";
            case "sent" -> "送达账号数";
            case "replaced" -> "替换公告编号";
            case "slot" -> "栏目";
            case "seq" -> "段号";
            case "week" -> "当周起始日";
            case "via" -> "操作来源";
            case "pinned" -> "置顶";
            case "featured" -> "入选精选";
            case "photo" -> "配图";
            case "from" -> "原期号";
            case "issue" -> "新期号";
            case "isOpen" -> "开放招募";
            case "boostIds" -> "助力编号";
            case "revokedAt" -> "撤回时间";
            case "note" -> "说明";
            default -> key;
        };
    }
}
