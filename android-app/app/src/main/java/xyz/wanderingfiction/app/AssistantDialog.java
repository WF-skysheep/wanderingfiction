package xyz.wanderingfiction.app;

import android.app.Dialog;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

public final class AssistantDialog {
    private AssistantDialog() {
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
        addBubble(activity, messages, "你好，我可以说明流浪地的功能，也能带你完成具体操作。", false);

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
        root.addView(composer);

        JSONArray history = new JSONArray();
        send.setOnClickListener(view -> {
            String question = input.getText().toString().trim();
            if (question.isEmpty()) return;
            addBubble(activity, messages, question, true);
            input.setText("");
            Ui.setBusy(send, true, "发送");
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
                    String answer = data.optString("answer", "暂时没有找到合适的回答。");
                    addBubble(activity, messages, answer, false);
                    try {
                        history.put(new JSONObject().put("role", "user").put("content", question));
                        history.put(new JSONObject().put("role", "assistant").put("content", answer));
                        while (history.length() > 12) history.remove(0);
                    } catch (Exception ignored) {
                    }
                    Ui.setBusy(send, false, "发送");
                    scroll.post(() -> scroll.fullScroll(ScrollView.FOCUS_DOWN));
                }

                @Override
                public void onError(String message, int status) {
                    addBubble(activity, messages, message, false);
                    Ui.setBusy(send, false, "发送");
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
