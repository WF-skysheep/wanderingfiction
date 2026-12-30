package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.app.AlertDialog;
import android.text.Editable;
import android.text.InputFilter;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.Date;
import java.util.Locale;
import java.util.function.Consumer;

/** Shared controls and request lifecycle. Discard responses from hidden pages or different accounts. */
abstract class AdminPage {
    final NovelAdminScreen center;
    final Route route;
    final MainActivity a;
    final LinearLayout body;
    private boolean submitting;

    AdminPage(NovelAdminScreen center, Route route, LinearLayout body) {
        this.center = center;
        this.route = route;
        this.a = center.activity;
        this.body = body;
    }

    abstract void load();

    boolean current() { return center.current(this); }

    void fetch(String path, Consumer<JSONObject> draw) {
        View busy = Ui.loading(a);
        body.addView(busy);
        a.api().get(path, new ApiClient.JsonCallback() {
            @Override public void onSuccess(JSONObject data) {
                if (!current()) return;
                body.removeView(busy);
                draw.accept(data);
                if (current() && route.anchor.isEmpty()) center.moveTo(null);
            }

            @Override public void onError(String message, int status) {
                if (!current()) return;
                if (status == 401 || status == 403) {
                    center.deny();
                    return;
                }
                body.removeView(busy);
                LinearLayout error = card();
                title(error, "暂时无法读取");
                note(error, message);
                actions(error, button("重新加载", center::reload));
            }
        });
    }

    int dp(int n) { return Ui.dp(a, n); }

    static String date(Object value) {
        if (value == null || value == JSONObject.NULL) return "—";
        if (value instanceof Number) return formatDate(new Date(((Number) value).longValue()), "yyyy-MM-dd HH:mm");
        String raw = value.toString().replace('T', ' ');
        return raw.substring(0, Math.min(raw.length(), 16));
    }

    static String joinNames(JSONArray values) {
        StringBuilder names = new StringBuilder();
        for (int i = 0; i < values.length(); i++) {
            if (i > 0) names.append("、");
            names.append(values.optString(i));
        }
        return names.toString();
    }

    static String num(JSONObject data, String key) {
        if (data == null || data.isNull(key)) return "—";
        return NumberFormat.getIntegerInstance(Locale.CHINA).format(data.optLong(key));
    }

    LinearLayout card() {
        if (body.getChildCount() > 0) body.addView(Ui.space(a, 12));
        LinearLayout box = Ui.panel(a);
        body.addView(box);
        return box;
    }

    TextView title(LinearLayout box, String text) {
        TextView v = Ui.heading(a, text, 17);
        box.addView(v);
        return v;
    }

    TextView note(LinearLayout box, String text) { return line(box, text, 13, Ui.MUTED); }

    TextView line(LinearLayout box, String text, int size, int ink) {
        TextView v = Ui.text(a, text, size, ink);
        v.setPadding(0, dp(5), 0, dp(2));
        box.addView(v);
        return v;
    }

    void excerpt(LinearLayout box, String text) {
        TextView v = line(box, text, 15, Ui.TEXT);
        v.setTextIsSelectable(true);
        if (text.length() <= 180 && text.split("\n").length <= 4) return;
        v.setMaxLines(5);
        v.setEllipsize(android.text.TextUtils.TruncateAt.END);
        Button toggle = Ui.smallSoftButton(a, "展开全文");
        box.addView(toggle);
        toggle.setOnClickListener(view -> {
            boolean open = v.getMaxLines() == 5;
            v.setMaxLines(open ? Integer.MAX_VALUE : 5);
            v.setEllipsize(open ? null : android.text.TextUtils.TruncateAt.END);
            toggle.setText(open ? "收起全文" : "展开全文");
            if (!open) center.moveTo(box);
        });
    }

    Button button(String label, Runnable run) { return wire(Ui.button(a, label, false), run); }
    Button primary(String label, Runnable run) { return wire(Ui.button(a, label, true), run); }
    Button danger(String label, Runnable run) { return wire(Ui.dangerButton(a, label), run); }

    private Button wire(Button b, Runnable run) {
        b.setPadding(dp(6), dp(6), dp(6), dp(6));
        b.setMinimumHeight(dp(44));
        b.setOnClickListener(v -> {
            if (!current() || submitting) return;
            run.run();
        });
        return b;
    }

    void actions(LinearLayout box, Button... buttons) {
        int columns = a.getResources().getConfiguration().screenWidthDp >= 620 ? 3 : 2;
        for (int i = 0; i < buttons.length; i += columns) {
            int n = Math.min(columns, buttons.length - i);
            View[] row = new View[n];
            System.arraycopy(buttons, i, row, 0, n);
            split(box, row);
        }
    }

    void split(LinearLayout box, View... views) {
        LinearLayout row = Ui.row(a);
        row.setGravity(Gravity.CENTER_VERTICAL);
        box.addView(Ui.space(a, 8));
        box.addView(row);
        for (View view : views) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            if (row.getChildCount() != 0) p.leftMargin = dp(7);
            row.addView(view, p);
        }
    }

    void filters(LinearLayout box, String[] values, String[] labels) {
        Button[] options = new Button[values.length];
        for (int i = 0; i < labels.length; i++) {
            String key = values[i];
            Runnable choose = () -> {
                if (route.filter.equals(key)) return;
                route.filter = key;
                center.goTo(0);
            };
            options[i] = route.filter.equals(key) ? primary(labels[i], choose) : button(labels[i], choose);
            options[i].setSelected(route.filter.equals(key));
        }
        if (values.length <= 3) split(box, options);
        else actions(box, options);
    }

    void search(LinearLayout box, String hint) {
        LinearLayout row = Ui.row(a);
        box.addView(row);
        EditText input = Ui.input(a, hint, false);
        input.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        input.setText(route.query);
        input.setContentDescription(hint);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(46), 1);
        p.rightMargin = dp(7);
        row.addView(input, p);
        Runnable run = () -> {
            InputMethodManager keyboard = a.getSystemService(InputMethodManager.class);
            if (keyboard != null) keyboard.hideSoftInputFromWindow(input.getWindowToken(), 0);
            route.query = value(input);
            center.goTo(0);
        };
        Button search = primary("搜索", run);
        search.setMinWidth(dp(60));
        row.addView(search);
        input.setOnEditorActionListener((v, action, event) -> {
            if (action != EditorInfo.IME_ACTION_SEARCH || !current()) return false;
            run.run();
            return true;
        });
        if (!route.query.isEmpty()) {
            actions(box, button("清除搜索", () -> {
                route.query = "";
                center.goTo(0);
            }));
        }
    }

    void expandable(LinearLayout box, String id, String label, Consumer<LinearLayout> content) {
        LinearLayout panel = Ui.column(a);
        boolean open = route.expanded.equals(id);
        Button toggle = Ui.smallSoftButton(a, open ? "收起" : label);
        box.addView(Ui.space(a, 6));
        box.addView(toggle);
        box.addView(panel);
        panel.setVisibility(open ? View.VISIBLE : View.GONE);
        if (open) content.accept(panel);
        toggle.setOnClickListener(v -> {
            if (!current()) return;
            boolean show = panel.getVisibility() != View.VISIBLE;
            route.expanded = show ? id : "";
            toggle.setText(show ? "收起" : label);
            panel.setVisibility(show ? View.VISIBLE : View.GONE);
            if (show && panel.getChildCount() == 0) content.accept(panel);
            if (show) center.moveTo(box);
        });
    }

    void pager(boolean more) {
        if (!more && route.page == 0) return;
        Button prev = button("上一页", () -> center.goTo(route.page - 1));
        Button next = button("下一页", () -> center.goTo(route.page + 1));
        prev.setEnabled(route.page > 0);
        next.setEnabled(more);
        prev.setAlpha(prev.isEnabled() ? 1f : 0.45f);
        next.setAlpha(more ? 1f : 0.45f);
        TextView position = Ui.text(a, "第 " + (route.page + 1) + " 页", 14, Ui.MUTED);
        position.setGravity(Gravity.CENTER);
        split(body, prev, position, next);
    }

    boolean empty(int count, String message) {
        if (count != 0) return false;
        if (route.page > 0 && route.anchor.isEmpty()) center.goTo(route.page - 1);
        else body.addView(Ui.empty(a, message, route.query.isEmpty() ? "可刷新后再试" : "试试其他关键词"));
        return true;
    }

    static String value(EditText input) { return input.getText().toString().trim(); }

    EditText field(LinearLayout box, String label, int limit, boolean multi) {
        TextView labelView = Ui.label(a, label);
        box.addView(labelView);
        EditText input = Ui.input(a, label, multi);
        input.setContentDescription(label);
        input.setSaveEnabled(false);
        if (limit > 0) input.setFilters(new InputFilter[]{ new InputFilter.LengthFilter(limit) });
        if (multi) input.setMaxLines(12);
        box.addView(input);
        return input;
    }

    static void watch(EditText input, Runnable change) {
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) { change.run(); }
        });
    }

    boolean filled(EditText... inputs) {
        for (EditText input : inputs) {
            if (!value(input).isEmpty()) continue;
            input.setError("请填写" + input.getHint());
            input.requestFocus();
            return false;
        }
        return true;
    }

    LinearLayout form() {
        LinearLayout box = Ui.panel(a);
        box.setPadding(dp(20), dp(10), dp(20), dp(16));
        return box;
    }

    AlertDialog modal(String title, LinearLayout box, String positive, Runnable next) {
        ScrollView scroller = Ui.scroll(a, box);
        scroller.setBackgroundColor(Ui.SURFACE);
        scroller.setFillViewport(false);
        AlertDialog.Builder builder = center.dialog(title)
            .setView(scroller).setNegativeButton(next == null ? "关闭" : "取消", null);
        if (next != null) builder.setPositiveButton(positive, null);
        AlertDialog dialog = builder.create();
        center.show(dialog);
        if (next != null && dialog.isShowing()) {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                if (current() && !submitting) next.run();
            });
        }
        return dialog;
    }

    void post(String action, String details, String path, JSONObject payload) {
        confirm(action, details, "POST", path, payload, center::reload);
    }

    void remove(String action, String details, String path, Runnable done) {
        confirm(action, details, "DELETE", path, null, done);
    }

    void confirm(String action, String details, String method, String path, JSONObject payload, Runnable done) {
        LinearLayout box = form();
        line(box, details, 15, Ui.TEXT);
        TextView error = line(box, "", 14, Ui.RED);
        error.setVisibility(View.GONE);
        AlertDialog dialog = center.dialog("确认" + action + "？")
            .setView(Ui.scroll(a, box)).setNegativeButton("取消", null)
            .setPositiveButton("确认" + action, null).create();
        center.show(dialog);
        if (!dialog.isShowing()) return;
        Button yes = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        yes.setOnClickListener(v -> {
            if (!current() || submitting) return;
            submitting = true;
            dialog.setCancelable(false);
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(false);
            yes.setEnabled(false);
            yes.setText("提交中…");
            error.setVisibility(View.GONE);
            a.api().request(method, path, payload, new ApiClient.JsonCallback() {
                @Override public void onSuccess(JSONObject result) {
                    if (!current()) return;
                    submitting = false;
                    dialog.dismiss();
                    Ui.toast(a, result.optInt("sent") > 0 ? "已送达 " + result.optInt("sent") + " 个账号" : "已完成 · " + action);
                    done.run();
                }

                @Override public void onError(String message, int status) {
                    if (!current()) return;
                    submitting = false;
                    if (status == 403 && path.endsWith("/role") && message.contains("密码")) {
                        dialog.dismiss();
                        Ui.toast(a, message);
                        return;
                    }
                    if (status == 401 || status == 403) {
                        center.deny();
                        return;
                    }
                    dialog.setCancelable(true);
                    dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(true);
                    boolean stale = status == 409 || status == 404;
                    error.setText(stale ? a.getString(R.string.admin_conflict, message) : message);
                    error.setVisibility(View.VISIBLE);
                    error.requestFocus();
                    Ui.toast(a, message);
                    yes.setEnabled(true);
                    yes.setText(stale ? "刷新数据" : "确认" + action);
                    if (stale) yes.setOnClickListener(view -> center.reload());
                }
            });
        });
    }
}
