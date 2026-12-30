package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

final class AdminProjects extends AdminPage {
    private int searchTicket;
    private boolean downloading;

    AdminProjects(NovelAdminScreen center, Route route, LinearLayout body) {
        super(center, route, body);
    }

    @Override void load() {
        if (route.section == Section.TEAM) {
            team();
            return;
        }
        search(card(), "书名、创建者或执笔人");
        fetch("/admin/projects?limit=13&offset=" + route.page * 12 + "&q=" + encode(route.query), data -> {
            JSONArray projects = array(data, "projects");
            if (empty(projects.length(), "没有符合条件的作品")) return;
            for (int i = 0; i < Math.min(12, projects.length()); i++) project(projects.optJSONObject(i));
            pager(projects.length() > 12);
        });
    }

    private void project(JSONObject row) {
        String id = string(row, "id");
        String name = string(row, "name");
        String creator = string(row, "creator_name");
        String writer = string(row, "writer_name");
        boolean complete = "completed".equals(string(row, "status"));
        boolean pinned = row.optInt("is_pinned") == 1 || row.optBoolean("is_pinned");
        boolean boosted = !row.isNull("activeBoost");
        LinearLayout box = card();
        title(box, name);
        line(box, (complete ? "已完结" : "连载中") + (pinned ? "  ·  已置顶" : "") + (boosted ? "  ·  限时置顶" : ""),
            13, complete ? Ui.MUTED : Ui.GOLD);
        note(box, (creator.isEmpty() ? "已删除用户" : creator) + "  ·  " + date(row.opt("created_at")));
        if (!writer.isEmpty()) note(box, writer + " 正在执笔");
        expandable(box, id, "管理作品", panel -> {
            actions(panel, primary("管理正文", () -> center.open(new Route(Section.LINES, id, name))),
                button("本书评论", () -> center.open(new Route(Section.COMMENTS, id, name))));
            actions(panel, button("创作团队", () -> {
                Route team = new Route(Section.TEAM, id, name);
                team.filter = string(row, "status");
                center.open(team);
            }));
            actions(panel, button("复制全文", () -> export(id, name, true)),
                button("导出 TXT", () -> export(id, name, false)));
            panel.addView(Ui.space(a, 12));
            panel.addView(Ui.divider(a));
            note(panel, "作品设置");
            ArrayList<Button> controls = new ArrayList<>();
            String author = writer.isEmpty() ? "" : writer + " 正在执笔。";
            controls.add(pinned ? operation(row, "取消置顶", "unpin", "恢复作品的常规排序。")
                : operation(row, "置顶", "pin", "作品将优先展示。"));
            controls.add(complete ? operation(row, "重新开放", "reopen", "作者可以继续接笔，参与者和追更者将收到通知。")
                : operation(row, "强制完结", "complete", author + "本次接力将结束，未提交的草稿仍可由本人取回。"));
            if (!string(row, "current_writer_id").isEmpty()) {
                controls.add(operation(row, "释放续写权", "release-writer", author + "将通知当前执笔人，其他作者可以接笔。"));
            }
            if (boosted) controls.add(operation(row, "撤回限时置顶", "boost/revoke", "本次墨滴助力将立即结束。"));
            controls.add(operation(row, "删除作品", "", author + "整部作品、所有段落、评论及相关草稿都会永久删除，无法撤销。"));
            actions(panel, controls.toArray(new Button[0]));
        });
    }

    private Button operation(JSONObject row, String label, String action, String impact) {
        String base = "/admin/projects/" + encode(string(row, "id"));
        boolean delete = action.isEmpty();
        Runnable submit = () -> confirm(label, "《" + string(row, "name") + "》\n\n" + impact, delete ? "DELETE" : "POST",
            delete ? base : base + "/" + action, json("ifLockVersion", row.opt("lock_version")), center::reload);
        return delete ? danger(label, submit) : button(label, submit);
    }

    private void export(String id, String name, boolean copy) {
        if (downloading) return;
        downloading = true;
        a.api().download("/projects/" + encode(id) + "/export.txt", new ApiClient.BinaryCallback() {
            @Override public void onSuccess(byte[] data, String type, String fileName) {
                if (!current()) return;
                downloading = false;
                if (!copy) {
                    a.saveDownload(safeFileName(name, "接力作品") + ".txt", "text/plain", data);
                    return;
                }
                ClipboardManager clipboard = a.getSystemService(ClipboardManager.class);
                try {
                    if (clipboard == null || data.length > 700000) {
                        Ui.toast(a, "剪贴板容量有限，请使用导出 TXT");
                        return;
                    }
                    clipboard.setPrimaryClip(ClipData.newPlainText(name, new String(data, StandardCharsets.UTF_8)));
                    Ui.toast(a, "已复制全文");
                } catch (RuntimeException ex) {
                    Ui.toast(a, "无法复制，请使用导出 TXT");
                }
            }

            @Override public void onError(String message, int status) {
                if (!current()) return;
                downloading = false;
                if (status == 401 || status == 403) center.deny();
                else Ui.toast(a, message);
            }
        });
    }

    private void team() {
        String path = "/projects/" + encode(route.id) + "/collaboration";
        boolean closed = "completed".equals(route.filter);
        fetch(path, response -> {
            JSONObject data = response.optJSONObject("collaboration");
            if (data == null || !data.optBoolean("canManageTeam")) {
                body.addView(Ui.empty(a, "无法管理该团队", "请返回作品列表刷新权限。"));
                return;
            }
            JSONArray members = array(data, "team");
            LinearLayout head = card();
            title(head, "《" + route.title + "》");
            note(head, "团队成员  " + members.length() + " / 20" + (closed ? "  ·  作品已完结" : ""));
            for (int i = 0; i < members.length(); i++) {
                JSONObject user = members.optJSONObject(i);
                String name = string(user, "displayName");
                String login = string(user, "username");
                head.addView(Ui.space(a, 8));
                head.addView(Ui.divider(a));
                line(head, name + (!login.isEmpty() && !login.equals(name) ? "  @" + login : "") + " · "
                    + string(user, "role"), 15, Ui.TEXT);
                if (!user.optBoolean("isOwner")) {
                    Button leave = Ui.smallDangerButton(a, "移除成员");
                    leave.setOnClickListener(v -> remove("移除成员", "将 " + name + " 移出《" + route.title
                        + "》团队。已有署名和公开接力不受影响。", path + "/team/" + encode(string(user, "userId")), center::reload));
                    head.addView(leave);
                }
            }
            JSONObject recruitment = data.optJSONObject("recruitment");
            if (recruitment != null) recruitment(path, recruitment, closed);
            if (!closed) invite(path, members);
            JSONArray requests = array(data, "requests");
            body.addView(Ui.sectionTitle(a, "申请与邀请  " + requests.length()));
            if (requests.length() == 0) note(body, "暂无申请或邀请");
            for (int i = 0; i < requests.length(); i++) request(path, requests.optJSONObject(i), closed);
        });
    }

    private void recruitment(String path, JSONObject data, boolean closed) {
        LinearLayout box = card();
        title(box, "团队招募");
        CheckBox open = new CheckBox(a);
        open.setText("开放团队招募");
        open.setTextColor(Ui.TEXT);
        open.setEnabled(!closed);
        open.setChecked(!closed && data.optBoolean("isOpen"));
        box.addView(open);
        EditText roles = field(box, "招募角色（最多 8 项，用逗号分隔）", 0, false);
        roles.setText(joinNames(array(data, "roles")));
        EditText pitch = field(box, "招募说明", 1200, true);
        pitch.setText(string(data, "pitch"));
        actions(box, button("保存招募设置", () -> post("保存招募设置", "《" + route.title + "》"
            + (open.isChecked() ? "开放招募" : "关闭招募") + "\n" + value(roles) + "\n" + value(pitch),
            path + "/recruitment", json("isOpen", open.isChecked(), "roles", value(roles), "pitch", value(pitch)))));
    }

    private void request(String path, JSONObject row, boolean closed) {
        LinearLayout box = card();
        String kind = string(row, "requestTypeLabel");
        String summary = string(row, "requesterName") + " → " + string(row, "recipientName") + " · " + string(row, "role");
        title(box, kind + " · " + string(row, "statusLabel"));
        line(box, summary, 15, Ui.TEXT);
        note(box, date(row.opt("createdAt")));
        if (!string(row, "message").isEmpty()) excerpt(box, string(row, "message"));
        String endpoint = path + "/requests/" + encode(string(row, "id"));
        ArrayList<Button> buttons = new ArrayList<>();
        if (row.optBoolean("canRespond")) {
            if (!closed) buttons.add(primary("接受", () -> post("接受" + kind, summary, endpoint + "/respond", json("decision", "accept"))));
            buttons.add(danger("拒绝", () -> post("拒绝" + kind, summary, endpoint + "/respond", json("decision", "decline"))));
        }
        if (row.optBoolean("canWithdraw")) buttons.add(danger("撤回", () -> remove("撤回" + kind, summary, endpoint, center::reload)));
        actions(box, buttons.toArray(new Button[0]));
    }

    private void invite(String path, JSONArray members) {
        LinearLayout box = card();
        title(box, "邀请作者");
        EditText search = field(box, "搜索受邀作者", 80, false);
        LinearLayout result = Ui.column(a);
        watch(search, () -> {
            searchTicket++;
            result.removeAllViews();
        });
        actions(box, button("查找", () -> find(path, members, search, result, 0)));
        box.addView(result);
    }

    private void find(String path, JSONArray members, EditText term, LinearLayout result, int start) {
        if (!filled(term)) return;
        int ticket = ++searchTicket;
        result.removeAllViews();
        result.addView(Ui.loading(a));
        a.api().get("/admin/users?limit=11&offset=" + start + "&q=" + encode(value(term)), new ApiClient.JsonCallback() {
            @Override public void onSuccess(JSONObject data) {
                if (!current() || ticket != searchTicket) return;
                result.removeAllViews();
                JSONArray users = array(data, "users");
                ArrayList<String> names = new ArrayList<>();
                ArrayList<String> ids = new ArrayList<>();
                for (int i = 0; i < Math.min(10, users.length()); i++) {
                    JSONObject user = users.optJSONObject(i);
                    String id = string(user, "id");
                    boolean member = center.owner.equals(id);
                    for (int j = 0; j < members.length(); j++) {
                        if (id.equals(string(members.optJSONObject(j), "userId"))) member = true;
                    }
                    if (member || id.isEmpty()) continue;
                    ids.add(id);
                    names.add(string(user, "username"));
                }
                ArrayList<Button> pages = new ArrayList<>();
                if (start > 0) pages.add(button("上一页", () -> find(path, members, term, result, start - 10)));
                if (users.length() > 10) pages.add(button("下一页", () -> find(path, members, term, result, start + 10)));
                actions(result, pages.toArray(new Button[0]));
                if (names.isEmpty()) {
                    note(result, "本页没有可邀请的账号");
                    return;
                }
                result.addView(Ui.label(a, "受邀账号"));
                Spinner recipient = Ui.darkSpinner(a, names);
                result.addView(recipient);
                EditText role = field(result, "邀请角色", 30, false);
                role.setText("协作者");
                EditText message = field(result, "邀请说明", 800, true);
                actions(result, primary("发送邀请", () -> {
                    if (!filled(role)) return;
                    int i = recipient.getSelectedItemPosition();
                    if (i < 0 || i >= ids.size()) return;
                    post("发送邀请", "邀请 " + names.get(i) + " 以「" + value(role) + "」身份加入《" + route.title
                        + "》团队。\n" + value(message), path + "/invitations", json("targetUserId", ids.get(i),
                        "role", value(role), "message", value(message)));
                }));
            }

            @Override public void onError(String message, int status) {
                if (!current() || ticket != searchTicket) return;
                result.removeAllViews();
                if (status == 401 || status == 403) center.deny();
                else note(result, message);
            }
        });
    }
}
