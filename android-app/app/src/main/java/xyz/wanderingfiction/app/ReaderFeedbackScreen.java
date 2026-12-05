package xyz.wanderingfiction.app;

import android.net.Uri;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONObject;

/** Read-only archive for historical project-wide feedback; new feedback uses paragraph comments. */
final class ReaderFeedbackScreen implements AppScreen {
    private final MainActivity activity;
    private final String id, name, path;
    private LinearLayout list;

    ReaderFeedbackScreen(MainActivity activity, String id, String name, boolean ignoredComplete) {
        this.activity = activity;
        this.id = id;
        this.name = name;
        this.path = "/projects/" + Uri.encode(id) + "/feedback";
    }

    public String title() { return "历史作品回响"; }
    public String navSection() { return NAV_FEATURES; }
    public String assistantPath() { return "/wf.html"; }

    public View createView() {
        LinearLayout page = Ui.page(activity, 16, 28);
        page.addView(Ui.heading(activity, "《" + name + "》历史回响", 20));
        page.addView(Ui.text(
            activity,
            "作品回响已归档为只读。如需发表新反馈，请返回作品详情并在对应段落下方使用段落评论与回复。",
            13,
            Ui.MUTED
        ));
        page.addView(Ui.space(activity, 10));
        list = Ui.column(activity);
        page.addView(list);
        load();
        return Ui.scroll(activity, page);
    }

    private void load() {
        list.removeAllViews();
        list.addView(Ui.loading(activity));
        activity.api().get(path, new ApiClient.JsonCallback() {
            public void onSuccess(JSONObject data) {
                list.removeAllViews();
                JSONArray rows = ScreenTools.array(data, "feedback");
                list.addView(Ui.sectionTitle(activity, "历史归档 · " + data.optInt("total", rows.length())));
                if (rows.length() == 0) {
                    list.addView(Ui.empty(activity, "暂无历史回响", "新反馈请使用段落评论功能。"));
                    return;
                }
                for (int i = 0; i < rows.length(); i++) {
                    if (rows.optJSONObject(i) != null) showItem(rows.optJSONObject(i));
                }
            }

            public void onError(String message, int status) {
                list.removeAllViews();
                list.addView(Ui.text(activity, message, 14, Ui.MUTED));
                Button retry = Ui.button(activity, "重试", false);
                retry.setOnClickListener(v -> load());
                list.addView(retry);
            }
        });
    }

    private void showItem(JSONObject item) {
        LinearLayout card = Ui.panel(activity);
        list.addView(card);
        String endpoint = path + "/" + Uri.encode(item.optString("id"));
        card.addView(Ui.heading(activity, item.optString("authorName") + " · " + item.optString("categoryLabel"), 15));
        card.addView(Ui.text(activity, item.optString("content"), 15, Ui.TEXT));
        JSONObject response = item.optJSONObject("creatorResponse");
        if (response != null) {
            card.addView(Ui.text(
                activity,
                response.optString("responderName") + " 回应：" + response.optString("content"),
                14,
                Ui.MUTED
            ));
        }
        if (item.optBoolean("canDelete")) {
            Button del = Ui.button(activity, "删除归档", false);
            del.setOnClickListener(v -> Ui.confirm(activity, "删除历史回响", "删除后无法恢复。", "删除", () -> {
                del.setEnabled(false);
                activity.api().delete(endpoint, new ApiClient.JsonCallback() {
                    public void onSuccess(JSONObject result) { del.setEnabled(true); load(); }
                    public void onError(String msg, int status) { del.setEnabled(true); Ui.toast(activity, msg); }
                });
            }));
            card.addView(del);
        }
        list.addView(Ui.space(activity, 8));
    }
}
