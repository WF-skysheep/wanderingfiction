package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.net.Uri;
import android.text.InputFilter;
import android.view.View;
import android.widget.*;
import org.json.*;

/** Project-wide reader responses, separate from paragraph reviews. */
final class ReaderFeedbackScreen implements AppScreen {
    private final MainActivity activity;
    private final String id, name, path;
    private final boolean complete;
    private LinearLayout list;
    private EditText content;
    private Spinner category;
    private static final String[] KEYS = {"highlight", "question", "inspiration", "suggestion"};

    ReaderFeedbackScreen(MainActivity activity, String id, String name, boolean complete) {
        this.activity = activity;
        this.id = id;
        this.name = name;
        this.complete = complete;
        path = "/projects/" + Uri.encode(id) + "/feedback";
    }
    public String title() { return "读者反馈"; }
    public String navSection() { return NAV_FEATURES; }
    public String assistantPath() { return "/wf.html"; }

    public View createView() {
        LinearLayout page = Ui.page(activity, 16, 28);
        page.addView(Ui.heading(activity, "《" + name + "》作品回响", 20));
        category = new Spinner(activity);
        category.setAdapter(new ArrayAdapter<>(activity, android.R.layout.simple_spinner_dropdown_item,
            new String[]{"喜欢的亮点", "想继续了解", "联想到的灵感", "建设性建议"}));
        page.addView(category);
        content = field("写下具体回响");
        page.addView(content);
        Button submit = Ui.button(activity, "发布反馈", true);
        page.addView(submit);
        submit.setOnClickListener(v -> {
            String text = content.getText().toString().trim();
            if (text.isEmpty()) { content.setError("请填写反馈"); return; }
            submit.setEnabled(false);
            activity.api().post(path, ScreenTools.json("category", KEYS[category.getSelectedItemPosition()], "content", text), new ApiClient.JsonCallback() {
                public void onSuccess(JSONObject result) { submit.setEnabled(true); if (text.equals(content.getText().toString().trim())) content.setText(""); load(); }
                public void onError(String msg, int status) { submit.setEnabled(true); Ui.toast(activity, msg); }
            });
        });
        list = Ui.column(activity);
        page.addView(list);
        load();
        return Ui.scroll(activity, page);
    }
    private EditText field(String hint) {
        EditText input = Ui.input(activity, hint, true);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(600)});
        return input;
    }
    private void load() {
        list.removeAllViews();
        list.addView(Ui.loading(activity));
        activity.api().get(path, new ApiClient.JsonCallback() {
            public void onSuccess(JSONObject data) {
                list.removeAllViews();
                JSONArray rows = ScreenTools.array(data, "feedback");
                list.addView(Ui.sectionTitle(activity, "读者反馈 · " + data.optInt("total", rows.length())));
                for (int i = 0; i < rows.length(); i++) if (rows.optJSONObject(i) != null) showItem(rows.optJSONObject(i));
            }
            public void onError(String message, int status) {
                list.removeAllViews(); list.addView(Ui.text(activity, message, 14, Ui.MUTED));
                action(list, "重试", v -> load());
            }
        });
    }
    private void action(LinearLayout parent, String label, View.OnClickListener listener) {
        Button button = Ui.button(activity, label, false);
        parent.addView(button); button.setOnClickListener(listener);
    }
    private void write(View trigger, String endpoint, JSONObject body) {
        trigger.setEnabled(false);
        ApiClient.JsonCallback callback = new ApiClient.JsonCallback() {
            public void onSuccess(JSONObject result) { trigger.setEnabled(true); load(); }
            public void onError(String msg, int status) { trigger.setEnabled(true); Ui.toast(activity, msg); }
        };
        if (body == null) activity.api().delete(endpoint, callback);
        else activity.api().post(endpoint, body, callback);
    }
    private void showItem(JSONObject item) {
        LinearLayout card = Ui.panel(activity); list.addView(card);
        String endpoint = path + "/" + Uri.encode(item.optString("id"));
        card.addView(Ui.heading(activity, item.optString("authorName") + " · " + item.optString("categoryLabel"), 15));
        card.addView(Ui.text(activity, item.optString("content"), 15, Ui.TEXT));
        JSONObject response = item.optJSONObject("creatorResponse");
        String reply = response == null ? "" : response.optString("content");
        if (response != null) card.addView(Ui.text(activity, response.optString("responderName") + " 回应：" + reply, 14, Ui.MUTED));
        boolean helpful = item.optBoolean("isHelpful");
        String count = "有帮助 · " + item.optInt("helpfulCount");
        if (item.optBoolean("canMarkHelpful")) action(card, (helpful ? "取消" : "") + count,
            v -> write(v, endpoint + "/helpful", helpful ? null : new JSONObject()));
        else card.addView(Ui.text(activity, count, 12, Ui.MUTED));
        JSONObject linked = item.optJSONObject("linkedAction");
        if (linked != null) action(card, linked.optString("label"), v -> {
            boolean task = "task".equals(linked.optString("type"));
            activity.navigate(new NovelScreen.CollaborationScreen(activity, id, name, task ? NovelScreen.CollaborationScreen.TAB_TASKS : NovelScreen.CollaborationScreen.TAB_DISCUSSIONS, "", task ? "" : linked.optString("id")));
        });
        if (item.optBoolean("canManage")) {
            action(card, "回应读者", v -> {
                EditText input = field("作者回应"); input.setText(reply);
                AlertDialog dialog = new AlertDialog.Builder(activity).setTitle("回应读者").setView(input)
                    .setNegativeButton("取消", null).setPositiveButton("保存", null).create();
                dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(b -> {
                    String text = input.getText().toString().trim();
                    if (text.isEmpty()) { input.setError("请填写回应"); return; }
                    dialog.dismiss(); write(v, endpoint + "/response", ScreenTools.json("response", text));
                })); dialog.show();
            });
            if (linked == null) {
                convert(card, endpoint, "discussion", "协作讨论");
                if (!complete) convert(card, endpoint, "task", "创作任务");
            }
        }
        if (item.optBoolean("canDelete")) action(card, "删除反馈", v -> Ui.confirm(activity, "删除反馈", "删除后无法恢复。", "删除", () -> write(v, endpoint, null)));
    }
    private void convert(LinearLayout card, String endpoint, String type, String label) {
        action(card, "转为" + label, v -> Ui.confirm(activity, "转为" + label, "转化后不能更改。", "确认", () -> write(v, endpoint + "/convert", ScreenTools.json("target", type))));
    }
}
