package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;

/** Only published relay passages are addressable here. Never fetch a participant's draft. */
final class AdminContent extends AdminPage {
    private final boolean lines;
    private final String path;

    AdminContent(NovelAdminScreen center, Route route, LinearLayout body) {
        super(center, route, body);
        lines = route.section == Section.LINES;
        path = lines ? "/admin/projects/" + encode(route.id) + "/lines" : "/admin/comments";
    }

    @Override void load() {
        LinearLayout tools = card();
        if (!route.id.isEmpty()) {
            title(tools, "《" + route.title + "》");
            if (lines) {
                note(tools, "修订保留署名和版本历史。只能删除尚未被续写的末段，开篇不能单独删除。");
                actions(tools, button("本书评论", () -> center.open(new Route(Section.COMMENTS, route.id, route.title))),
                    button("返回作品", () -> center.returnTo(Section.PROJECTS)));
            } else {
                actions(tools, button("全部评论", () -> center.jump(Section.COMMENTS)),
                    button("返回作品", () -> center.returnTo(Section.PROJECTS)));
            }
            tools.addView(Ui.space(a, 8));
        }
        search(tools, lines ? "段号、作者或正文" : "评论、用户名或书名");
        String project = lines || route.id.isEmpty() ? "" : "&projectId=" + encode(route.id);
        fetch(path + "?limit=12&offset=" + route.page * 12 + "&q=" + encode(route.query) + project, this::render);
    }

    private static String key(JSONObject row) {
        return string(row, "source") + "/" + string(row, "id");
    }

    private void render(JSONObject data) {
        JSONArray items = array(data, lines ? "lines" : "comments");
        boolean more = data.optBoolean("hasMore");
        int hit = -1;
        if (!route.anchor.isEmpty()) {
            for (int i = 0; i < items.length(); i++) {
                if (route.anchor.equals(key(items.optJSONObject(i)))) hit = i;
            }
            if (hit == -1 && lines) {
                LinearLayout missing = card();
                title(missing, "对应段落已变动");
                note(missing, "当前内容与原段落不一致，请重新核对。");
                actions(missing, button("查看当前正文", () -> center.goTo(0)), button("返回", center::handleBack));
                return;
            }
            if (hit == -1) route.anchor = "";
        }
        if (empty(items.length(), lines ? "这部作品暂无已发布段落" : "暂无符合条件的评论")) return;
        View target = null;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            LinearLayout box = card();
            if (i == hit) {
                target = box;
                box.setBackground(Ui.background(Ui.PRIMARY_SOFT, Ui.PRIMARY_LINE, 5, a));
                line(box, lines ? (center.from(Section.COMMENTS) ? "评论所在段落" : "定位段落") : "原评论", 13, Ui.PRIMARY_INK);
            }
            String kind = "review".equals(string(item, "source")) ? "段评" : !item.isNull("parentId") ? "回复" : "评论";
            title(box, (lines ? "第 " + item.optInt("seq") + " 段" : kind) + " · " + string(item, "authorName"));
            int revisions = item.optInt("revisionCount");
            note(box, date(item.opt("createdAt")) + "  ·  " + (lines
                ? revisions > 0 ? "已修订 " + revisions + " 次" : "原始版本" : passage(item)));
            excerpt(box, string(item, "content"));
            if (lines) {
                ArrayList<Button> controls = new ArrayList<>();
                controls.add(button("修订正文", () -> revise(item)));
                if (!route.query.isEmpty()) controls.add(button("查看上下文", () -> locate(item)));
                if (!more && route.query.isEmpty() && i == items.length() - 1 && item.optInt("seq") > 1) {
                    controls.add(danger("删除段落", () -> drop(item)));
                }
                if (i == hit && center.from(Section.COMMENTS)) controls.add(button("返回原评论", center::handleBack));
                actions(box, controls.toArray(new Button[0]));
            } else {
                actions(box, button("查看作品正文", () -> locate(item)), danger("移除评论", () -> moderate(item)));
            }
        }
        pager(more);
        if (target != null) center.moveTo(target);
    }

    private String passage(JSONObject item) {
        return "《" + (lines ? route.title : string(item, "projectName")) + "》第 " + item.optInt("seq") + " 段";
    }

    private void locate(JSONObject item) {
        Route next = new Route(Section.LINES, lines ? route.id : string(item, "projectId"),
            lines ? route.title : string(item, "projectName"));
        next.page = Math.max(0, item.optInt("seq") - 1) / 12;
        // A sequence number may now refer to a replacement. Match the immutable ID as well.
        next.anchor = "/" + string(item, lines ? "id" : "continuationId");
        route.anchor = key(item);
        center.open(next);
    }

    private void moderate(JSONObject item) {
        LinearLayout box = form();
        title(box, passage(item));
        excerpt(box, string(item, "content"));
        EditText why = field(box, "处理理由（对方可见）", 500, true);
        modal("移除评论", box, "继续", () -> {
            if (!filled(why)) return;
            post("移除评论", passage(item) + " · " + string(item, "authorName") + "\n" + string(item, "content")
                + "\n\n处理理由  " + value(why), path + "/" + encode(string(item, "id")) + "/remove",
                json("projectId", string(item, "projectId"), "continuationId", string(item, "continuationId"),
                    "source", string(item, "source"), "reason", value(why)));
        });
    }

    private void drop(JSONObject item) {
        remove("删除段落", passage(item) + " 的正文、评论及修订历史都会永久删除，无法撤销。\n\n"
            + string(item, "content"), "/continuations/" + encode(string(item, "id")), () -> {
            route.anchor = "";
            center.reload();
        });
    }

    private void revise(JSONObject item) {
        LinearLayout box = form();
        String original = string(item, "content");
        note(box, "修订将保留原署名和版本历史，并使原公开授权失效。");
        EditText content = field(box, "已发布正文", Ui.MAX_CONTINUATION_RAW_CHARS, true);
        content.setMinLines(6);
        content.setText(original);
        box.addView(Ui.attachEffectiveWordCounter(a, content));
        EditText why = field(box, "处理理由（站内读者可见）", 500, true);
        modal("修订第 " + item.optInt("seq") + " 段", box, "继续", () -> {
            if (!filled(content, why)) return;
            String revised = value(content);
            if (revised.equals(original.trim())) {
                content.setError("正文尚未修改");
                return;
            }
            if (Ui.countEffectiveChars(revised) > Ui.MAX_CONTINUATION_EFFECTIVE_WORDS) {
                content.setError("正文有效字数超过限制");
                return;
            }
            post("修订正文", passage(item) + " 将生成新版本，原公开授权失效。\n\n" + preview(original, revised)
                + "\n\n处理理由  " + value(why), path + "/" + encode(string(item, "id")) + "/revise",
                json("content", revised, "reason", value(why), "baseRevisionCount", item.optInt("revisionCount")));
        });
    }

    static String preview(String original, String revised) {
        int[] before = original.codePoints().toArray();
        int[] after = revised.codePoints().toArray();
        int start = 0;
        while (start < before.length && start < after.length && before[start] == after[start]) start++;
        return "首处修改对照\n原文  " + segment(before, start) + "\n修订  " + segment(after, start);
    }

    private static String segment(int[] chars, int start) {
        int left = Math.max(0, start - 24);
        int right = Math.min(chars.length, start + 90);
        return (left > 0 ? "…" : "") + new String(chars, left, right - left) + (right < chars.length ? "…" : "");
    }
}
