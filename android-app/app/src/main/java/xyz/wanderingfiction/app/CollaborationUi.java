package xyz.wanderingfiction.app;

import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

final class CollaborationUi {
    private CollaborationUi() {
    }

    static void addRequest(
        MainActivity activity,
        LinearLayout parent,
        JSONObject request,
        Runnable refresh
    ) {
        addRequest(activity, parent, request, refresh, false);
    }

    static void addRequest(
        MainActivity activity,
        LinearLayout parent,
        JSONObject request,
        Runnable refresh,
        boolean highlighted
    ) {
        LinearLayout panel = Ui.panel(activity);
        if (highlighted) {
            panel.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 4, activity));
        }
        panel.addView(Ui.heading(
            activity,
            "《" + request.optString("projectName") + "》 · " +
                request.optString("requestTypeLabel") + " · " +
                request.optString("role", "协作者"),
            15
        ));
        TextView route = Ui.text(
            activity,
            request.optString("requesterName") + " → " +
                request.optString("recipientName") + " · " +
                request.optString("statusLabel"),
            12,
            Ui.MUTED
        );
        route.setPadding(0, Ui.dp(activity, 5), 0, 0);
        panel.addView(route);

        String message = request.optString("message").trim();
        if (!message.isEmpty()) {
            TextView detail = Ui.text(activity, message, 14, Ui.TEXT);
            detail.setPadding(0, Ui.dp(activity, 9), 0, 0);
            panel.addView(detail);
        }

        if (request.optBoolean("canRespond")) {
            LinearLayout actions = Ui.row(activity);
            actions.setPadding(0, Ui.dp(activity, 11), 0, 0);
            Button accept = Ui.button(activity, "接受", true);
            Button decline = Ui.button(activity, "拒绝", false);
            accept.setOnClickListener(view -> respond(activity, request, "accept", accept, refresh));
            decline.setOnClickListener(view -> respond(activity, request, "decline", decline, refresh));
            actions.addView(accept, new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 42), 1
            ));
            LinearLayout.LayoutParams declineParams = new LinearLayout.LayoutParams(
                0, Ui.dp(activity, 42), 1
            );
            declineParams.leftMargin = Ui.dp(activity, 8);
            actions.addView(decline, declineParams);
            panel.addView(actions);
        } else if (request.optBoolean("canWithdraw")) {
            Button withdraw = Ui.button(activity, "撤回请求", false);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                Ui.dp(activity, 42)
            );
            params.topMargin = Ui.dp(activity, 11);
            panel.addView(withdraw, params);
            withdraw.setOnClickListener(view -> withdraw(activity, request, withdraw, refresh));
        }
        parent.addView(panel);
    }

    private static void respond(
        MainActivity activity,
        JSONObject request,
        String decision,
        Button button,
        Runnable refresh
    ) {
        String normalText = "accept".equals(decision) ? "接受" : "拒绝";
        Ui.setBusy(button, true, normalText);
        activity.api().post(
            requestPath(request) + "/respond",
            ScreenTools.json("decision", decision),
            callback(activity, button, normalText, "accept".equals(decision) ? "已接受合作请求" : "已拒绝合作请求", refresh)
        );
    }

    private static void withdraw(
        MainActivity activity,
        JSONObject request,
        Button button,
        Runnable refresh
    ) {
        Ui.setBusy(button, true, "撤回请求");
        activity.api().delete(
            requestPath(request),
            callback(activity, button, "撤回请求", "合作请求已撤回", refresh)
        );
    }

    private static ApiClient.JsonCallback callback(
        MainActivity activity,
        Button button,
        String normalText,
        String successMessage,
        Runnable refresh
    ) {
        return new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                Ui.toast(activity, successMessage);
                refresh.run();
            }

            @Override
            public void onError(String message, int status) {
                Ui.setBusy(button, false, normalText);
                Ui.toast(activity, message);
            }
        };
    }

    private static String requestPath(JSONObject request) {
        return "/projects/" + request.optString("projectId") +
            "/collaboration/requests/" + request.optString("id");
    }
}
