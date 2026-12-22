package xyz.wanderingfiction.app;

import android.net.Uri;
import android.text.InputFilter;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** Native paragraph comments and replies synced with /projects/:id/continuations/:lineId/comments. */
final class ParagraphCommentsScreen implements AppScreen {
    private final MainActivity activity;
    private final String projectId;
    private final String continuationId;
    private final String projectName;
    private final String path;
    private final String targetCommentId;
    private LinearLayout list;
    private ScrollView scroll;
    private EditText input;
    private TextView replyBanner;
    private Button cancelReply;
    private String replyParentId = "";
    private String pendingRequestId = "";
    private String pendingRequestSignature = "";
    private View targetCard;

    ParagraphCommentsScreen(
        MainActivity activity,
        String projectId,
        String continuationId,
        String projectName
    ) {
        this(activity, projectId, continuationId, projectName, "");
    }

    ParagraphCommentsScreen(
        MainActivity activity,
        String projectId,
        String continuationId,
        String projectName,
        String targetCommentId
    ) {
        this.activity = activity;
        this.projectId = projectId;
        this.continuationId = continuationId;
        this.projectName = projectName == null ? "流浪小说" : projectName;
        this.targetCommentId = targetCommentId == null ? "" : targetCommentId;
        this.path = "/projects/" + Uri.encode(projectId) + "/continuations/" + Uri.encode(continuationId) + "/comments";
    }

    @Override
    public String title() {
        return "段落评论";
    }

    @Override
    public String navSection() {
        return NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/wf.html";
    }

    @Override
    public View createView() {
        LinearLayout page = Ui.page(activity, 16, 28);
        page.addView(Ui.heading(activity, "《" + projectName + "》段落评论", 20));

        LinearLayout composer = Ui.panel(activity);
        replyBanner = Ui.text(activity, "发表段落评论", 13, Ui.MUTED);
        composer.addView(replyBanner);
        cancelReply = Ui.button(activity, "取消回复", false);
        cancelReply.setVisibility(View.GONE);
        cancelReply.setOnClickListener(v -> clearReplyTarget());
        composer.addView(cancelReply);

        input = Ui.input(activity, "写下对这一段的想法或回复", true);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(1200)});
        composer.addView(input);

        Button submit = Ui.button(activity, "发布评论", true);
        composer.addView(submit);
        submit.setOnClickListener(v -> {
            String text = input.getText().toString().trim();
            if (text.isEmpty()) {
                input.setError("请填写评论内容");
                return;
            }
            Ui.setBusy(submit, true, "发布中");
            String signature = text + "\n" + replyParentId;
            if (pendingRequestId.isEmpty() || !signature.equals(pendingRequestSignature)) {
                pendingRequestSignature = signature;
                pendingRequestId = ScreenTools.newRequestId();
            }
            JSONObject body = replyParentId.isEmpty()
                ? ScreenTools.json("content", text, "requestId", pendingRequestId)
                : ScreenTools.json("content", text, "parentId", replyParentId, "requestId", pendingRequestId);
            activity.api().post(path, body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject result) {
                    pendingRequestId = "";
                    pendingRequestSignature = "";
                    Ui.setBusy(submit, false, "发布评论");
                    input.setText("");
                    clearReplyTarget();
                    Ui.toast(activity, "评论已发布");
                    load();
                }

                @Override
                public void onError(String message, int status) {
                    if (status != 0) {
                        pendingRequestId = "";
                        pendingRequestSignature = "";
                    }
                    Ui.setBusy(submit, false, "发布评论");
                    Ui.toast(activity, message);
                }
            });
        });
        page.addView(composer);
        page.addView(Ui.space(activity, 12));

        list = Ui.column(activity);
        page.addView(list);
        load();
        scroll = Ui.scroll(activity, page);
        return scroll;
    }

    private void setReplyTarget(String commentId, String authorName) {
        replyParentId = commentId == null ? "" : commentId;
        String name = authorName == null || authorName.isEmpty() ? activity.getString(R.string.reply_author) : authorName;
        replyBanner.setText(activity.getString(R.string.reply_to, name));
        cancelReply.setVisibility(View.VISIBLE);
        input.requestFocus();
    }

    private void clearReplyTarget() {
        replyParentId = "";
        replyBanner.setText("发表段落评论");
        cancelReply.setVisibility(View.GONE);
    }

    private void load() {
        list.removeAllViews();
        list.addView(Ui.loading(activity));
        activity.api().get(path, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                list.removeAllViews();
                targetCard = null;
                JSONArray rows = ScreenTools.array(data, "comments");
                int liveCount = 0;
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject item = rows.optJSONObject(i);
                    if (item != null && !item.optBoolean("deleted")) liveCount++;
                }
                if (liveCount > 0) {
                    list.addView(Ui.sectionTitle(activity, "全部评论 · " + liveCount));
                }
                if (rows.length() == 0) {
                    list.addView(Ui.empty(activity, "还没有评论", "写下第一条关于这一段的想法。"));
                    return;
                }
                for (int i = 0; i < rows.length(); i++) {
                    JSONObject item = rows.optJSONObject(i);
                    if (item != null) renderItem(item);
                }
                if (targetCard != null && scroll != null) {
                    final View target = targetCard;
                    scroll.post(() -> scroll.smoothScrollTo(
                        0,
                        Math.max(0, list.getTop() + target.getTop() - Ui.dp(activity, 18))
                    ));
                }
            }

            @Override
            public void onError(String message, int status) {
                list.removeAllViews();
                list.addView(Ui.empty(activity, "评论读取失败", message));
                Button retry = Ui.button(activity, "重试", false);
                retry.setOnClickListener(v -> load());
                list.addView(retry);
            }
        });
    }

    private void renderItem(JSONObject item) {
        LinearLayout card = Ui.panel(activity);
        boolean deleted = item.optBoolean("deleted");
        if (!targetCommentId.isEmpty() && targetCommentId.equals(item.optString("id"))) {
            card.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 4, activity));
            targetCard = card;
        }
        String author = item.optString("authorName", "读者");
        String createdAt = ScreenTools.shortDate(item.optString("createdAt"));
        String parentAuthor = ScreenTools.string(item, "parentAuthorName");
        String heading = deleted ? "已删除评论" : author + (createdAt.isEmpty() ? "" : " · " + createdAt);
        if (!parentAuthor.isEmpty()) heading = heading + " · 回复 " + parentAuthor;
        card.addView(Ui.heading(activity, heading, 14));
        card.addView(Ui.text(
            activity,
            deleted ? "评论已删除" : item.optString("content"),
            15,
            deleted ? Ui.MUTED : Ui.TEXT
        ));

        LinearLayout actions = Ui.row(activity);
        if (!deleted) {
            Button reply = Ui.button(activity, "回复", false);
            reply.setOnClickListener(v -> setReplyTarget(item.optString("id"), author));
            actions.addView(reply);
        }
        if (item.optBoolean("canDelete") && !deleted) {
            Button del = Ui.button(activity, "删除", false);
            del.setOnClickListener(v -> Ui.confirm(
                activity,
                "删除评论",
                "确认删除这条评论？若已有后续回复将保留讨论串。",
                "删除",
                () -> {
                    Ui.setBusy(del, true, "删除中");
                    activity.api().delete(path + "/" + Uri.encode(item.optString("id")), new ApiClient.JsonCallback() {
                        @Override
                        public void onSuccess(JSONObject result) {
                            Ui.toast(activity, "评论已删除");
                            load();
                        }

                        @Override
                        public void onError(String message, int status) {
                            Ui.setBusy(del, false, "删除");
                            Ui.toast(activity, message);
                        }
                    });
                }
            ));
            actions.addView(del);
        }
        if (actions.getChildCount() > 0) {
            actions.setPadding(0, Ui.dp(activity, 8), 0, 0);
            card.addView(actions);
        }
        list.addView(card);
        list.addView(Ui.space(activity, 8));
    }
}
