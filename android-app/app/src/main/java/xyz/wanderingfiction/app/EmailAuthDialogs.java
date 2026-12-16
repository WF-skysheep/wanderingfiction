package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.Color;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/**
 * 与网页端一致的主流邮箱唯一认证弹窗：用户名/邮箱双登录、邮箱验证码注册、
 * 找回用户名并重置密码、存量老账号绑定邮箱。图形验证码使用自托管 SVG
 * （服务端返回 data:image/svg+xml;base64,...），由禁用 JS 的本地 WebView 渲染。
 */
public final class EmailAuthDialogs {
    private static final String CAPTCHA_PLACEHOLDER =
        "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='40'></svg>";

    private EmailAuthDialogs() {
    }

    private static EditText passwordField(MainActivity activity, String hint) {
        EditText input = Ui.input(activity, hint, false);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        return input;
    }

    private static TextView statusView(MainActivity activity) {
        TextView status = Ui.text(activity, "", 12, Ui.GOLD);
        status.setPadding(0, Ui.dp(activity, 8), 0, 0);
        return status;
    }

    private static final class CaptchaBox {
        final LinearLayout row;
        final WebView image;
        final EditText answer;
        final String[] captchaId = {""};

        CaptchaBox(MainActivity activity) {
            row = Ui.row(activity);
            image = new WebView(activity);
            image.setBackgroundColor(Color.TRANSPARENT);
            image.setVerticalScrollBarEnabled(false);
            image.setHorizontalScrollBarEnabled(false);
            image.getSettings().setJavaScriptEnabled(false);
            image.getSettings().setSupportZoom(false);
            image.getSettings().setBuiltInZoomControls(false);
            image.getSettings().setDisplayZoomControls(false);
            image.setContentDescription("图形验证码，点击换一张");
            render(CAPTCHA_PLACEHOLDER);

            row.addView(image, new LinearLayout.LayoutParams(Ui.dp(activity, 120), Ui.dp(activity, 40)));

            answer = Ui.input(activity, "图形验证码", false);
            answer.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
            answer.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(4)});
            LinearLayout.LayoutParams answerParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1);
            answerParams.leftMargin = Ui.dp(activity, 8);
            row.addView(answer, answerParams);

            Button refresh = Ui.smallButton(activity, "换一张", false);
            LinearLayout.LayoutParams refreshParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
            );
            refreshParams.leftMargin = Ui.dp(activity, 6);
            row.addView(refresh, refreshParams);
            refresh.setOnClickListener(view -> load(activity));
            image.setOnClickListener(view -> load(activity));
        }

        void render(String svgDataUrl) {
            String url = svgDataUrl == null || svgDataUrl.isEmpty() ? CAPTCHA_PLACEHOLDER : svgDataUrl;
            String html = "<!doctype html><html><head><meta name='viewport' content='width=120,initial-scale=1'>"
                + "<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}"
                + "img{width:120px;height:40px;display:block;border-radius:3px}</style></head>"
                + "<body><img src='" + url + "' alt=''></body></html>";
            image.loadDataWithBaseURL("https://wanderingfiction.xyz/", html, "text/html", "utf-8", null);
        }

        void load(MainActivity activity) {
            captchaId[0] = "";
            activity.api().get("/auth/captcha", new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    String id = data.optString("captchaId");
                    String svg = data.optString("svgDataUrl");
                    if (id.isEmpty() || svg.isEmpty()) return;
                    captchaId[0] = id;
                    render(svg);
                }

                @Override
                public void onError(String message, int status) {
                    captchaId[0] = "";
                }
            });
        }
    }

    private static Button sendCodeButton(
        MainActivity activity,
        CaptchaBox captcha,
        EditText emailInput,
        EditText codeInput,
        String purpose,
        TextView statusText
    ) {
        Button send = Ui.smallButton(activity, "发送验证码", false);
        send.setTextColor(Ui.GOLD);
        send.setBackground(Ui.background(Ui.SOFT_GOLD, Ui.GOLD_LINE, 3, activity));
        send.setOnClickListener(view -> {
            String email = emailInput.getText().toString().trim();
            String answer = captcha.answer.getText().toString().trim().toUpperCase(Locale.ROOT);
            if (email.isEmpty()) {
                statusText.setText("请先填写邮箱地址");
                emailInput.requestFocus();
                return;
            }
            if (answer.isEmpty()) {
                statusText.setText("请先填写图形验证码");
                captcha.answer.requestFocus();
                return;
            }
            String captchaId = captcha.captchaId[0];
            if (captchaId.isEmpty()) {
                captcha.load(activity);
                captcha.answer.setText("");
                statusText.setText("图形验证码已刷新，请按新图片输入后再发送");
                return;
            }
            send.setEnabled(false);
            send.setText("发送中...");
            JSONObject body = ScreenTools.json(
                "email", email,
                "purpose", purpose,
                "captchaId", captchaId,
                "captchaAnswer", answer
            );
            activity.api().post("/auth/email/send-code", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    statusText.setText("验证码已发送，请查收邮件（10 分钟内有效）");
                    captcha.answer.setText("");
                    int seconds = Math.max(1, data.optInt("cooldownSeconds", 60));
                    startCooldown(send, seconds);
                    captcha.load(activity);
                    if (codeInput.requestFocus()) {
                        activity.getWindow().setSoftInputMode(
                            android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE
                        );
                    }
                }

                @Override
                public void onError(String message, int status) {
                    statusText.setText(message);
                    send.setEnabled(true);
                    send.setText("发送验证码");
                    captcha.load(activity);
                    captcha.answer.setText("");
                }
            });
        });
        return send;
    }

    private static void startCooldown(Button send, int seconds) {
        final int[] remaining = {seconds};
        send.setEnabled(false);
        send.setText("重新发送（" + remaining[0] + "s）");
        final Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            if (!send.isAttachedToWindow()) return;
            remaining[0]--;
            if (remaining[0] <= 0) {
                send.setEnabled(true);
                send.setText("发送验证码");
                return;
            }
            send.setText("重新发送（" + remaining[0] + "s）");
            send.postDelayed(tick[0], 1000L);
        };
        send.postDelayed(tick[0], 1000L);
    }

    private static LinearLayout fieldRow(MainActivity activity, EditText input, Button button) {
        LinearLayout row = Ui.row(activity);
        row.addView(input, new LinearLayout.LayoutParams(0, Ui.dp(activity, 44), 1));
        if (button != null) {
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 44)
            );
            params.leftMargin = Ui.dp(activity, 7);
            row.addView(button, params);
        }
        return row;
    }

    private static void addFormRow(MainActivity activity, LinearLayout form, String label, android.view.View field) {
        form.addView(Ui.label(activity, label));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        form.addView(field, params);
    }

    public static void showLogin(MainActivity activity, Runnable afterLogin, String prefilledAccount) {
        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 20);
        form.setPadding(pad, Ui.dp(activity, 4), pad, Ui.dp(activity, 4));

        EditText account = Ui.input(activity, "用户名或已绑定邮箱", false);
        account.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        if (prefilledAccount != null && !prefilledAccount.isEmpty()) account.setText(prefilledAccount);
        EditText password = passwordField(activity, "密码（至少 6 位）");
        TextView statusText = statusView(activity);

        form.addView(Ui.label(activity, "账号"));
        form.addView(account);
        form.addView(Ui.label(activity, "密码"));
        form.addView(password);
        form.addView(statusText);

        LinearLayout links = Ui.row(activity);
        Button register = Ui.smallButton(activity, "注册新账号", false);
        links.addView(register, new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1));
        Button reset = Ui.smallButton(activity, "忘记账号或密码", false);
        LinearLayout.LayoutParams resetParams = new LinearLayout.LayoutParams(0, Ui.dp(activity, 40), 1);
        resetParams.leftMargin = Ui.dp(activity, 8);
        links.addView(reset, resetParams);
        LinearLayout.LayoutParams linksParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        linksParams.topMargin = Ui.dp(activity, 10);
        form.addView(links, linksParams);

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("登录流浪地")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("登录", null)
            .create();

        Runnable submit = () -> {
            String username = account.getText().toString().trim();
            String pass = password.getText().toString();
            if (username.isEmpty() || pass.length() < 6) {
                statusText.setText("请填写用户名（或已绑定邮箱）和至少 6 位密码");
                return;
            }
            Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(action, true, "登录");
            activity.api().post("/auth/login", ScreenTools.json("username", username, "password", pass), new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    JSONObject loggedIn = data.optJSONObject("user");
                    // 存量未绑定邮箱的老账号：登录成功后立刻切入不可绕过的强制绑定门禁。
                    boolean bindRequired = data.optBoolean("emailBindRequired", false);
                    dialog.dismiss();
                    activity.applyLoginSession(loggedIn, bindRequired);
                    Ui.toast(activity, "已登录");
                    if (!bindRequired && afterLogin != null) afterLogin.run();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(action, false, "登录");
                    statusText.setText(message);
                    Ui.toast(activity, message);
                }
            });
        };

        dialog.setOnShowListener(ignored -> {
            Button login = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            login.setOnClickListener(view -> submit.run());
            register.setOnClickListener(view -> {
                String draft = account.getText().toString().trim();
                dialog.dismiss();
                showRegister(activity, afterLogin, draft.contains("@") ? "" : draft);
            });
            reset.setOnClickListener(view -> {
                dialog.dismiss();
                showReset(activity, afterLogin);
            });
            password.setOnEditorActionListener((view, actionId, event) -> {
                submit.run();
                return true;
            });
        });
        dialog.show();
    }

    private static void showRegister(MainActivity activity, Runnable afterLogin, String initialUsername) {
        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 20);
        form.setPadding(pad, Ui.dp(activity, 4), pad, Ui.dp(activity, 4));

        EditText username = Ui.input(activity, "用户名（至少 2 个字符）", false);
        if (initialUsername != null && !initialUsername.isEmpty()) username.setText(initialUsername);
        EditText email = Ui.input(activity, "主流邮箱（QQ / 163 / 126 / Gmail / Outlook / iCloud 等）", false);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        CaptchaBox captcha = new CaptchaBox(activity);
        EditText emailCode = Ui.input(activity, "6 位邮件验证码", false);
        emailCode.setInputType(InputType.TYPE_CLASS_NUMBER);
        emailCode.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(6)});
        TextView statusText = statusView(activity);
        Button sendCode = sendCodeButton(activity, captcha, email, emailCode, "register", statusText);
        EditText password = passwordField(activity, "设置密码（至少 6 位）");

        form.addView(Ui.label(activity, "用户名"));
        form.addView(username);
        addFormRow(activity, form, "邮箱", email);
        addFormRow(activity, form, "图形验证码", captcha.row);
        addFormRow(activity, form, "邮件验证码", fieldRow(activity, emailCode, sendCode));
        addFormRow(activity, form, "密码", password);
        form.addView(statusText);

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("注册账号（邮箱验证）")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("取消", null)
            .setPositiveButton("注册", null)
            .create();

        dialog.setOnShowListener(ignored -> {
            captcha.load(activity);
            Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            action.setOnClickListener(view -> {
                String name = username.getText().toString().trim();
                String mail = email.getText().toString().trim();
                String code = emailCode.getText().toString().trim();
                String pass = password.getText().toString();
                if (name.length() < 2) {
                    statusText.setText("用户名至少 2 个字符");
                    return;
                }
                if (mail.isEmpty() || !mail.contains("@")) {
                    statusText.setText("请填写有效的主流邮箱");
                    return;
                }
                if (code.length() < 4) {
                    statusText.setText("请填写 6 位邮件验证码");
                    return;
                }
                if (pass.length() < 6) {
                    statusText.setText("密码至少 6 位");
                    return;
                }
                Ui.setBusy(action, true, "注册");
                JSONObject body = ScreenTools.json(
                    "username", name,
                    "password", pass,
                    "email", mail,
                    "emailCode", code
                );
                activity.api().post("/auth/register", body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        dialog.dismiss();
                        Ui.toast(activity, "注册成功，请使用新账号登录");
                        showLogin(activity, afterLogin, name);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        Ui.setBusy(action, false, "注册");
                        statusText.setText(message);
                        Ui.toast(activity, message);
                    }
                });
            });
        });
        dialog.show();
    }

    private static void showReset(MainActivity activity, Runnable afterLogin) {
        LinearLayout form = Ui.column(activity);
        int pad = Ui.dp(activity, 20);
        form.setPadding(pad, Ui.dp(activity, 4), pad, Ui.dp(activity, 4));

        TextView intro = Ui.text(activity, "通过已绑定邮箱验证身份，找回用户名并重设密码。重置后该账号的旧登录会话会全部失效。", 12, Ui.MUTED);
        intro.setPadding(0, 0, 0, Ui.dp(activity, 4));
        form.addView(intro);
        EditText email = Ui.input(activity, "已绑定的邮箱", false);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        CaptchaBox captcha = new CaptchaBox(activity);
        EditText emailCode = Ui.input(activity, "6 位邮件验证码", false);
        emailCode.setInputType(InputType.TYPE_CLASS_NUMBER);
        emailCode.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(6)});
        TextView statusText = statusView(activity);
        Button sendCode = sendCodeButton(activity, captcha, email, emailCode, "reset_password", statusText);
        EditText newPassword = passwordField(activity, "新密码（至少 6 位）");

        addFormRow(activity, form, "绑定邮箱", email);
        addFormRow(activity, form, "图形验证码", captcha.row);
        addFormRow(activity, form, "邮件验证码", fieldRow(activity, emailCode, sendCode));
        addFormRow(activity, form, "新密码", newPassword);
        form.addView(statusText);

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("忘记账号或密码")
            .setView(Ui.scroll(activity, form))
            .setNegativeButton("返回登录", null)
            .setPositiveButton("重置密码", null)
            .create();

        dialog.setOnShowListener(ignored -> {
            captcha.load(activity);
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(view -> {
                dialog.dismiss();
                showLogin(activity, afterLogin, "");
            });
            Button action = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            action.setOnClickListener(view -> {
                String mail = email.getText().toString().trim();
                String code = emailCode.getText().toString().trim();
                String pass = newPassword.getText().toString();
                if (mail.isEmpty() || !mail.contains("@")) {
                    statusText.setText("请填写已绑定的邮箱地址");
                    return;
                }
                if (code.length() < 4) {
                    statusText.setText("请填写 6 位邮件验证码");
                    return;
                }
                if (pass.length() < 6) {
                    statusText.setText("新密码至少 6 位");
                    return;
                }
                Ui.setBusy(action, true, "重置密码");
                JSONObject body = ScreenTools.json(
                    "email", mail,
                    "emailCode", code,
                    "newPassword", pass
                );
                activity.api().post("/auth/password/reset", body, new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        String username = data.optString("username");
                        dialog.dismiss();
                        Ui.toast(activity, "密码已重置（用户名：" + username + "），请使用新密码登录");
                        showLogin(activity, afterLogin, username);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        Ui.setBusy(action, false, "重置密码");
                        statusText.setText(message);
                        Ui.toast(activity, message);
                    }
                });
            });
        });
        dialog.show();
    }

    /**
     * 不可绕过的强制绑定邮箱界面：内嵌主内容区的全屏卡片，没有「暂不 / 稍后 / 关闭」，
     * 也无法用返回键或点击外部取消；只能完成绑定，或点底部次要按钮退出登录 / 切换账号。
     */
    public static View buildMandatoryBindView(MainActivity activity) {
        LinearLayout page = Ui.page(activity, 18, 28);

        LinearLayout introCard = Ui.panel(activity);
        introCard.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.GOLD_LINE, Ui.GOLD, activity));
        introCard.addView(Ui.eyebrow(activity, "ACCOUNT SECURITY"));
        TextView heading = Ui.heading(activity, "绑定主流邮箱以继续使用", 21);
        heading.setPadding(0, Ui.dp(activity, 8), 0, 0);
        introCard.addView(heading);
        TextView intro = Ui.text(
            activity,
            "所有账号都必须先绑定唯一主流邮箱，才能继续使用流浪小说与人生进度条。"
                + "支持 QQ / 163 / 126 / Gmail / Outlook / iCloud 等主流邮箱；"
                + "绑定后永久锁定、不可更换或解绑，并可用于登录与找回账号密码。",
            13,
            Ui.MUTED
        );
        intro.setPadding(0, Ui.dp(activity, 8), 0, 0);
        introCard.addView(intro);
        page.addView(introCard);

        LinearLayout form = Ui.panel(activity);
        LinearLayout.LayoutParams formParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        formParams.topMargin = Ui.dp(activity, 12);
        form.setLayoutParams(formParams);

        EditText email = Ui.input(activity, "主流邮箱（QQ / 163 / 126 / Gmail / Outlook / iCloud 等）", false);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        CaptchaBox captcha = new CaptchaBox(activity);
        EditText emailCode = Ui.input(activity, "6 位邮件验证码", false);
        emailCode.setInputType(InputType.TYPE_CLASS_NUMBER);
        emailCode.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(6)});
        TextView statusText = statusView(activity);
        Button sendCode = sendCodeButton(activity, captcha, email, emailCode, "bind_email", statusText);

        addFormRow(activity, form, "绑定邮箱", email);
        addFormRow(activity, form, "图形验证码", captcha.row);
        addFormRow(activity, form, "邮件验证码", fieldRow(activity, emailCode, sendCode));
        form.addView(statusText);

        final String submitLabel = "绑定邮箱并继续";
        Button submit = Ui.button(activity, submitLabel, true);
        LinearLayout.LayoutParams submitParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 46)
        );
        submitParams.topMargin = Ui.dp(activity, 14);
        form.addView(submit, submitParams);
        submit.setOnClickListener(view -> {
            String mail = email.getText().toString().trim();
            String code = emailCode.getText().toString().trim();
            if (mail.isEmpty() || !mail.contains("@")) {
                statusText.setText("请填写有效的主流邮箱");
                return;
            }
            if (code.length() < 4) {
                statusText.setText("请填写 6 位邮件验证码");
                return;
            }
            Ui.setBusy(submit, true, submitLabel);
            activity.api().post(
                "/auth/email/bind",
                ScreenTools.json("email", mail, "emailCode", code),
                new ApiClient.JsonCallback() {
                    @Override
                    public void onSuccess(JSONObject data) {
                        Ui.toast(activity, "邮箱绑定成功");
                        // 刷新会话：emailBindRequired 归零后，主内容区自动恢复原目标页面与底部导航。
                        activity.refreshSession(null);
                    }

                    @Override
                    public void onError(String message, int statusCode) {
                        Ui.setBusy(submit, false, submitLabel);
                        statusText.setText(message);
                        captcha.answer.setText("");
                        captcha.load(activity);
                    }
                }
            );
        });
        page.addView(form);

        Button logout = Ui.softButton(activity, "退出登录 / 切换账号");
        LinearLayout.LayoutParams logoutParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        );
        logoutParams.topMargin = Ui.dp(activity, 14);
        page.addView(logout, logoutParams);
        logout.setOnClickListener(view -> activity.logout());

        captcha.load(activity);
        return Ui.scroll(activity, page);
    }
}
