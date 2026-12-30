package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.app.AlertDialog;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;

final class AdminAccounts extends AdminPage {
    AdminAccounts(NovelAdminScreen center, Route route, LinearLayout body) {
        super(center, route, body);
    }

    @Override void load() {
        switch (route.section) {
            case USERS -> users();
            case SUPPORT -> queue();
            case THREAD -> thread();
            default -> throw new IllegalStateException();
        }
    }

    private void users() {
        if (route.filter.isEmpty()) route.filter = "all";
        LinearLayout tools = card();
        search(tools, "搜索用户名");
        filters(tools, new String[]{"all", "admin", "ban", "mute"}, new String[]{"全部账号", "管理员", "封禁中", "禁言中"});
        fetch("/admin/users?limit=13&offset=" + route.page * 12 + "&q=" + encode(route.query)
            + "&scope=" + route.filter, data -> {
            JSONArray rows = array(data, "users");
            if (empty(rows.length(), "没有符合条件的账号")) return;
            for (int i = 0; i < Math.min(rows.length(), 12); i++) user(rows.optJSONObject(i));
            pager(rows.length() > 12);
        });
    }

    private void user(JSONObject row) {
        String id = string(row, "id");
        String name = string(row, "username");
        boolean self = center.owner.equals(id);
        boolean admin = "admin".equals(string(row, "role"));
        boolean delegated = row.optBoolean("delegated");
        LinearLayout box = card();
        String role = admin ? (delegated ? "管理员 · 站内任命" : "管理员 · 站点授权") : "普通账号";
        title(box, name + (self ? "  ·  本人" : ""));
        line(box, role, 13, admin ? Ui.PRIMARY_INK : Ui.MUTED);
        String created = date(row.opt("created_at"));
        note(box, created.substring(0, Math.min(created.length(), 10)) + " 注册  ·  "
            + num(row, "project_count") + " 部作品  ·  " + num(row, "inkBalance") + " 墨滴");
        for (String kind : new String[]{"ban", "mute"}) {
            JSONObject restriction = row.optJSONObject(kind);
            if (restriction != null) {
                String until = restriction.isNull("until") ? "永久" : "至 " + date(restriction.opt("until"));
                line(box, ("ban".equals(kind) ? "封禁中" : "禁言中") + "  " + until
                    + "\n" + string(restriction, "reason"), 13, Ui.RED);
            }
        }
        if (self) return;
        String path = "/admin/users/" + encode(id);
        expandable(box, id, "管理账号", tools -> {
            ArrayList<Button> controls = new ArrayList<>();
            controls.add(button("发消息", () -> message(id, name)));
            if (!admin) {
                controls.add(button("调整墨滴", () -> ink(path, name, row.optLong("inkBalance"))));
                controls.add(restriction(path, name, "mute", !row.isNull("mute")));
                controls.add(restriction(path, name, "ban", !row.isNull("ban")));
            }
            if (center.canManageRoles && (!admin || delegated)) {
                controls.add(admin ? danger("撤销管理员", () -> changeRole(path, name, false))
                    : button("任命管理员", () -> changeRole(path, name, true)));
            }
            if (!admin) controls.add(danger("删除账号", () -> deleteAccount(path, name)));
            actions(tools, controls.toArray(new Button[0]));
        });
    }

    private void message(String id, String name) {
        LinearLayout box = form();
        EditText content = field(box, "站内消息", 1200, true);
        modal("发消息给 " + name, box, "继续", () -> {
            if (filled(content)) post("发送消息", name + " 将收到这条站内消息。\n\n" + value(content),
                "/admin/messages", json("toUserId", id, "content", value(content)));
        });
    }

    private void changeRole(String path, String name, boolean grant) {
        String action = grant ? "任命管理员" : "撤销管理员";
        LinearLayout box = form();
        note(box, "对方需要重新登录。站内任命的管理员不能任免其他账号。");
        EditText password = field(box, "验证你的管理员密码", 0, false);
        password.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        if (android.os.Build.VERSION.SDK_INT >= 26) password.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        EditText why = reason(box);
        AlertDialog dialog = modal(action + " · " + name, box, "继续", () -> {
            if (!filled(password, why)) return;
            JSONObject payload = json("password", password.getText().toString(), "role", grant ? "admin" : "user",
                "reason", value(why));
            password.setText("");
            post(action, name + " 将退出所有已登录设备。" + (grant ? "重新登录后可管理作品、用户、全站公告和墨滴。" : "")
                + "\n\n处理理由  " + value(why), path + "/role", payload);
        });
        dialog.setOnCancelListener(d -> password.setText(""));
        dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> {
            password.setText("");
            dialog.dismiss();
        });
    }

    private EditText reason(LinearLayout box) { return field(box, "处理理由（对方可见）", 300, true); }

    static int validDelta(String value, long balance) {
        try {
            int amount = Integer.parseInt(value);
            return amount < -100000 || amount > 100000 || balance < -amount ? 0 : amount;
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    private void ink(String path, String name, long balance) {
        LinearLayout box = form();
        EditText amount = field(box, "调整数量，扣除填负数", 8, false);
        amount.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_SIGNED);
        TextView preview = note(box, "当前余额 " + balance + " 墨滴");
        watch(amount, () -> {
            int delta = validDelta(value(amount), balance);
            preview.setText(delta == 0 ? "请输入非零整数，最多增减 100000，余额不能为负"
                : balance + " → " + (balance + delta) + " 墨滴");
            preview.setTextColor(delta == 0 ? Ui.RED : Ui.OK);
        });
        EditText why = reason(box);
        modal("调整墨滴 · " + name, box, "继续", () -> {
            int delta = validDelta(value(amount), balance);
            if (delta == 0) {
                amount.setError("请核对调整数量和余额");
                return;
            }
            if (filled(why)) post("调整墨滴", name + " 的墨滴余额将从 " + balance + " 变为 " + (balance + delta)
                + "。\n\n处理理由  " + value(why), path + "/ink",
                json("delta", delta, "expectedBalance", balance, "reason", value(why)));
        });
    }

    private Button restriction(String path, String name, String kind, boolean lift) {
        boolean ban = "ban".equals(kind);
        String label = (lift ? "解除" : "") + (ban ? "封禁" : "禁言");
        Runnable open = () -> {
            LinearLayout box = form();
            String[] names = {"1 小时", "24 小时", "3 天", "7 天", "30 天", "永久"};
            Object[] hours = {1, 24, 72, 168, 720, JSONObject.NULL};
            Spinner duration = Ui.darkSpinner(a, Arrays.asList(names));
            duration.setSelection(1);
            if (!lift) {
                box.addView(Ui.label(a, "生效时长"));
                box.addView(duration);
                note(box, "释放正在占用的续写权，保留草稿和申诉渠道。" + (ban ? "暂停站内业务。" : "仍可阅读和私人写作。"));
            }
            EditText why = reason(box);
            modal(label + " · " + name, box, "继续", () -> {
                if (!filled(why)) return;
                int index = duration.getSelectedItemPosition();
                String impact = lift ? name + " 将解除该项限制。" : name + " 将被" + label + "（" + names[index] + "）。";
                post(label, impact + "\n\n处理理由  " + value(why), path + "/restriction",
                    json("kind", kind, "hours", lift ? 0 : hours[index], "reason", value(why)));
            });
        };
        return ban && !lift ? danger(label, open) : button(label, open);
    }

    private void deleteAccount(String path, String name) {
        LinearLayout box = form();
        line(box, "账号及关联的私人数据将被永久删除。请输入用户名「" + name + "」确认。", 15, Ui.RED);
        EditText check = field(box, "用户名", 0, false);
        modal("删除账号", box, "继续", () -> {
            if (!name.equals(check.getText().toString())) {
                check.setError("用户名不匹配");
                return;
            }
            remove("删除账号", name + " 的账号及关联的私人数据将被永久删除，无法恢复。", path, center::reload);
        });
    }

    private static String kind(JSONObject record) {
        return switch (string(record, "kind")) {
            case "report" -> "举报";
            case "appeal" -> "申诉";
            default -> "使用反馈";
        };
    }

    private void queue() {
        if (route.filter.isEmpty()) route.filter = "pending";
        boolean pending = "pending".equals(route.filter);
        LinearLayout tools = card();
        filters(tools, new String[]{"pending", "answered"}, new String[]{"待处理", "已回复"});
        note(tools, pending ? "最早提交的排在前面" : "最近回复的排在前面");
        fetch("/admin/support?status=" + route.filter + "&page=" + (route.page + 1), data -> {
            JSONArray rows = array(data, "items");
            if (empty(rows.length(), pending ? "暂无待处理记录" : "暂无回复记录")) return;
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.optJSONObject(i);
                LinearLayout box = card();
                title(box, kind(row) + (row.optInt("version") > 2 ? " · 复核" : ""));
                note(box, date(row.opt("updatedAt")));
                excerpt(box, string(row, "summary"));
                actions(box, button("查看处理记录", () -> center.open(new Route(Section.THREAD, string(row, "id"), kind(row)))));
            }
            pager(data.optBoolean("hasMore"));
        });
    }

    private void thread() {
        String path = "/admin/support/" + encode(route.id);
        fetch(path, data -> {
            LinearLayout header = card();
            title(header, string(data, "from") + " · " + kind(data));
            boolean pending = "pending".equals(string(data, "status"));
            note(header, pending ? "待处理" : "已回复");
            LinearLayout entries = Ui.column(a);
            body.addView(entries);
            int version = data.optInt("version");
            history(entries, path, data, version);
            if (!pending) return;
            if (data.optBoolean("own")) {
                note(card(), "自己的记录需要其他管理员回复。");
                return;
            }
            LinearLayout reply = card();
            title(reply, "回复 " + string(data, "from"));
            note(reply, "意见和依据均对提交人可见，提交后无法修改。");
            EditText opinion = field(reply, "处理意见", 2000, true);
            EditText basis = field(reply, "处理依据", 600, true);
            actions(reply, primary("提交回复", () -> {
                if (!filled(opinion, basis)) return;
                confirm("提交回复", "将一并送达 " + string(data, "from") + "，提交后无法修改。\n\n处理意见\n"
                    + value(opinion) + "\n\n处理依据\n" + value(basis), "POST", path + "/reply",
                    json("content", value(opinion), "basis", value(basis), "version", version), center::handleBack);
            }));
        });
    }

    private void history(LinearLayout container, String path, JSONObject data, int version) {
        JSONArray entries = array(data, "entries");
        LinearLayout batch = Ui.column(a);
        container.addView(batch, 0);
        if (data.optBoolean("hasEarlier") && entries.length() > 0) {
            int before = entries.optJSONObject(0).optInt("seq");
            Button more = Ui.button(a, "更早记录", false);
            batch.addView(more);
            more.setOnClickListener(v -> {
                more.setEnabled(false);
                a.api().get(path + "?before=" + before, new ApiClient.JsonCallback() {
                    @Override public void onSuccess(JSONObject older) {
                        if (!current()) return;
                        if (older.optInt("version") != version) {
                            Ui.toast(a, "记录已变化，请刷新后再处理");
                            return;
                        }
                        batch.removeView(more);
                        history(container, path, older, version);
                    }
                    @Override public void onError(String message, int status) {
                        if (!current()) return;
                        if (status == 401 || status == 403) center.deny();
                        else {
                            more.setEnabled(true);
                            Ui.toast(a, message);
                        }
                    }
                });
            });
        }
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            batch.addView(Ui.space(a, 10));
            LinearLayout box = Ui.panel(a);
            batch.addView(box);
            String basis = string(entry, "basis");
            String type = !basis.isEmpty() ? "管理员回复" : entry.optInt("seq") == 1 ? "提交记录" : "申请复核";
            line(box, type + " · " + date(entry.opt("createdAt")), 13, basis.isEmpty() ? Ui.MUTED : Ui.GOLD);
            excerpt(box, string(entry, "content"));
            if (!basis.isEmpty()) note(box, "处理依据  " + basis);
        }
    }
}
