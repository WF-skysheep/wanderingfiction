package xyz.wanderingfiction.app;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

public final class AssistantDialog {
    private static final int MAX_HISTORY_ITEMS = 12;
    private static final Map<String, JSONArray> HISTORIES = new HashMap<>();

    private AssistantDialog() {
    }

    /** 退出登录或切换账号时清空会话级助手历史，避免跨账号残留。 */
    static void clearHistory() {
        HISTORIES.clear();
    }

    public static void show(MainActivity activity) {
        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

        LinearLayout root = Ui.column(activity);
        root.setPadding(Ui.dp(activity, 16), Ui.dp(activity, 14), Ui.dp(activity, 16), Ui.dp(activity, 14));
        root.setBackgroundColor(Ui.PANEL);

        LinearLayout header = Ui.row(activity);
        LinearLayout headerText = Ui.column(activity);
        headerText.addView(Ui.heading(activity, "流浪地 AI 助手", 20));
        TextView subtitle = Ui.text(activity, "可协助当前页面的操作", 12, Ui.MUTED);
        subtitle.setPadding(0, Ui.dp(activity, 4), 0, 0);
        headerText.addView(subtitle);
        header.addView(headerText, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button close = Ui.button(activity, "关闭", false);
        close.setOnClickListener(view -> dialog.dismiss());
        header.addView(close);
        root.addView(header);

        LinearLayout messages = Ui.column(activity);
        messages.setPadding(0, Ui.dp(activity, 12), 0, Ui.dp(activity, 12));
        ScrollView scroll = Ui.scroll(activity, messages);
        root.addView(scroll, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1
        ));
        String welcome = activity.isAdmin() && activity.currentScreenForAssistant() instanceof NovelAdminScreen
            ? "管理中心可从「我的」或小说大厅打开。点「栏目」切换功能，点「作品与团队」管理已发布的接力正文。请勿在聊天中填写密码、验证码或申诉人的个人信息。"
            : "你好，我可以说明流浪地的功能，也能带你完成具体操作。";
        addBubble(activity, messages, welcome, false);

        String accountKey = activity.user() == null
            ? "guest"
            : activity.user().optString("id", "guest");
        JSONArray storedHistory = HISTORIES.get(accountKey);
        if (storedHistory == null) {
            storedHistory = new JSONArray();
            HISTORIES.put(accountKey, storedHistory);
        }
        final JSONArray history = storedHistory;
        for (int i = 0; i + 1 < history.length(); i += 2) {
            JSONObject question = history.optJSONObject(i);
            JSONObject answer = history.optJSONObject(i + 1);
            if (question == null || answer == null) continue;
            addBubble(activity, messages, question.optString("content"), true);
            addBubble(activity, messages, answer.optString("content"), false);
        }

        LinearLayout composer = Ui.row(activity);
        EditText input = Ui.input(activity, "输入你的问题", true);
        input.setMinLines(1);
        input.setMaxLines(4);
        composer.addView(input, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button send = Ui.button(activity, "发送", true);
        LinearLayout.LayoutParams sendParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        sendParams.leftMargin = Ui.dp(activity, 8);
        composer.addView(send, sendParams);
        Button stop = Ui.button(activity, "停止", false);
        stop.setVisibility(View.GONE);
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        stopParams.leftMargin = Ui.dp(activity, 6);
        composer.addView(stop, stopParams);
        root.addView(composer);

        final int[] sequence = {0};
        final boolean[] waiting = {false};
        final ScrollView scrollRef = scroll;
        scroll.post(() -> scrollRef.fullScroll(ScrollView.FOCUS_DOWN));

        Runnable finishWaiting = () -> {
            waiting[0] = false;
            Ui.setBusy(send, false, "发送");
            stop.setVisibility(View.GONE);
        };

        stop.setOnClickListener(view -> {
            if (!waiting[0]) return;
            sequence[0]++;
            finishWaiting.run();
            addBubble(activity, messages, "已停止等待本次回答，问题仍保留在输入框。", false);
            scroll.post(() -> scroll.fullScroll(ScrollView.FOCUS_DOWN));
        });

        send.setOnClickListener(view -> {
            if (waiting[0]) return;
            String question = input.getText().toString().trim();
            if (question.isEmpty()) return;
            final int requestSeq = ++sequence[0];
            waiting[0] = true;
            addBubble(activity, messages, question, true);
            input.setText("");
            Ui.setBusy(send, true, "发送");
            stop.setVisibility(View.VISIBLE);
            scroll.post(() -> scroll.fullScroll(ScrollView.FOCUS_DOWN));

            JSONObject body = new JSONObject();
            try {
                body.put("question", question);
                body.put("history", history);
                JSONObject page = new JSONObject();
                AppScreen screen = activity.currentScreenForAssistant();
                page.put("path", screen == null ? "/" : screen.assistantPath());
                page.put("title", screen == null ? "流浪地" : screen.title());
                body.put("page", page);
            } catch (Exception ignored) {
            }
            activity.api().post("/assistant/chat", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    if (requestSeq != sequence[0]) return;
                    String answer = data.optString("answer", "暂时没有找到合适的回答。");
                    addBubble(activity, messages, answer, false);
                    try {
                        history.put(new JSONObject().put("role", "user").put("content", question));
                        history.put(new JSONObject().put("role", "assistant").put("content", answer));
                        while (history.length() > MAX_HISTORY_ITEMS) history.remove(0);
                    } catch (Exception ignored) {
                    }
                    finishWaiting.run();
                    scroll.post(() -> scroll.fullScroll(ScrollView.FOCUS_DOWN));
                }

                @Override
                public void onError(String message, int status) {
                    if (requestSeq != sequence[0]) return;
                    // 失败不进历史；恢复输入便于原样重试。
                    if (input.getText().toString().trim().isEmpty()) {
                        input.setText(question);
                        input.setSelection(input.length());
                    }
                    addBubble(activity, messages, "回答未完成：" + message + "。问题已保留在输入框，可重新发送。", false);
                    finishWaiting.run();
                    scroll.post(() -> scroll.fullScroll(ScrollView.FOCUS_DOWN));
                }
            });
        });

        dialog.setContentView(root);
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            window.setGravity(Gravity.BOTTOM);
        }
        dialog.setOnShowListener(ignored -> {
            Window shown = dialog.getWindow();
            if (shown != null) {
                shown.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            }
        });
        dialog.show();
    }

    private static void addBubble(
        MainActivity activity,
        LinearLayout parent,
        String text,
        boolean user
    ) {
        TextView bubble = Ui.text(activity, text, 14, user ? Ui.ON_PRIMARY : Ui.TEXT);
        bubble.setPadding(Ui.dp(activity, 13), Ui.dp(activity, 10), Ui.dp(activity, 13), Ui.dp(activity, 10));
        bubble.setBackground(user
            ? Ui.background(Ui.PRIMARY, Ui.PRIMARY_LINE, 4, activity)
            : Ui.leftAccentCard(Ui.SURFACE, Ui.BORDER, Ui.GOLD, activity));
        bubble.setMaxWidth(Ui.dp(activity, 320));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.gravity = user ? Gravity.END : Gravity.START;
        params.topMargin = Ui.dp(activity, 8);
        parent.addView(bubble, params);
    }
}
