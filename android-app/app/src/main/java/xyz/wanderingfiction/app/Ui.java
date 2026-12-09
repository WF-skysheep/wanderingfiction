package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Space;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Nocturne Atelier（暗夜活字 · 墨玉与朱砂）Android 设计令牌与原生控件库。
 * 色板、圆角与层级严格对齐网站 site-tokens.css。
 */
public final class Ui {
    public static final int MAX_CONTINUATION_EFFECTIVE_WORDS = 12000;
    public static final int MAX_CONTINUATION_RAW_CHARS = 24000;
    private static final Pattern WHITESPACE_PATTERN =
        Pattern.compile("[\\s\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000\\uFEFF]+");

    // ── 网站同源色板（site-tokens.css） ──
    public static final int BG = Color.rgb(9, 10, 13);                // --wf-bg #090a0d
    public static final int BG_ELEVATED = Color.rgb(14, 16, 21);      // --wf-bg-elevated #0e1015
    public static final int PANEL = Color.rgb(17, 19, 24);            // --wf-panel #111318
    public static final int SURFACE = Color.rgb(23, 26, 33);          // --wf-surface #171a21
    public static final int SURFACE_2 = Color.rgb(31, 35, 44);        // --wf-surface-2 #1f232c
    public static final int TEXT = Color.rgb(242, 236, 225);          // --wf-text #f2ece1
    public static final int MUTED = Color.rgb(158, 150, 136);         // --wf-muted #9e9688
    public static final int FAINT = Color.rgb(116, 109, 98);          // --wf-faint #746d62
    public static final int BORDER = Color.rgb(39, 42, 49);           // ~rgba(240,232,218,0.11) on panel
    public static final int BORDER_STRONG = Color.rgb(62, 64, 70);    // ~rgba(240,232,218,0.21) on panel

    // 主强调：朱砂（#c94628 实底，#f08060 暗底高对比文字）
    public static final int PRIMARY = Color.rgb(201, 70, 40);         // --wf-primary #c94628
    public static final int PRIMARY_INK = Color.rgb(240, 128, 96);    // --wf-primary-ink #f08060
    public static final int PRIMARY_DARK = PRIMARY_INK;               // 暗底文字统一走 7.04:1 高对比朱砂墨色
    public static final int PRIMARY_SOFT = Color.argb(46, 201, 70, 40);
    public static final int PRIMARY_LINE = Color.argb(96, 240, 128, 96);
    public static final int ON_PRIMARY = Color.rgb(255, 248, 242);    // #fff8f2

    // 鎏金
    public static final int GOLD = Color.rgb(207, 169, 104);          // --wf-gold #cfa968
    public static final int SOFT_GOLD = Color.argb(38, 207, 169, 104);
    public static final int GOLD_LINE = Color.argb(92, 207, 169, 104);

    // 语义色与轨道色
    public static final int BLUE = Color.rgb(99, 164, 245);           // --wf-paca-action #63a4f5（日常轨）
    public static final int SOFT_BLUE = Color.argb(38, 99, 164, 245);
    public static final int BLUE_LINE = Color.argb(96, 99, 164, 245);
    public static final int OK = Color.rgb(62, 196, 143);             // --wf-ok #3ec48f
    public static final int SOFT_OK = Color.argb(36, 62, 196, 143);
    public static final int RED = Color.rgb(244, 123, 123);           // --wf-danger #f47b7b
    public static final int SOFT_RED = Color.argb(52, 184, 50, 50);
    public static final int RED_LINE = Color.argb(92, 244, 123, 123);

    // 兼容既有引用：与 PRIMARY_DARK（朱砂墨）配对的强调浅底
    public static final int SOFT_GREEN = PRIMARY_SOFT;

    // 卡片顶部高光微调色
    public static final int READER_BG = Color.rgb(12, 14, 19);        // 夜间沉浸阅读底色
    public static final int READER_TEXT = Color.rgb(238, 232, 218);   // #eee8da 暖米纸墨

    private Ui() {
    }

    public static int dp(Context context, float value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    public static boolean isCompact(Context context) {
        Configuration configuration = context.getResources().getConfiguration();
        return configuration.screenWidthDp > 0 && configuration.screenWidthDp <= 320;
    }

    public static LinearLayout page(Context context, int topDp, int bottomDp) {
        LinearLayout page = column(context);
        boolean compact = isCompact(context);
        int horizontal = compact ? 12 : 16;
        int top = compact ? Math.min(topDp, 12) : topDp;
        int bottom = compact ? Math.min(bottomDp, 22) : bottomDp;
        page.setPadding(
            dp(context, horizontal),
            dp(context, top),
            dp(context, horizontal),
            dp(context, bottom)
        );
        return page;
    }

    public static GradientDrawable background(int color, int stroke, int radiusDp, Context context) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(context, radiusDp));
        if (stroke != Color.TRANSPARENT) drawable.setStroke(dp(context, 1), stroke);
        return drawable;
    }

    /** 左侧或顶部带主题强调条的暗夜卡片（对齐网站 .node / .day-item / .wallet-item） */
    public static LayerDrawable leftAccentCard(int fill, int border, int accent, Context context) {
        GradientDrawable base = background(fill, border, 4, context);
        GradientDrawable bar = new GradientDrawable();
        bar.setColor(accent);
        float r = dp(context, 4);
        bar.setCornerRadii(new float[]{r, r, 0, 0, 0, 0, r, r});
        LayerDrawable layer = new LayerDrawable(new android.graphics.drawable.Drawable[]{base, bar});
        layer.setLayerInset(1, 0, 0, 0, 0);
        layer.setLayerWidth(1, dp(context, 3));
        return layer;
    }

    public static LayerDrawable topAccentCard(int fill, int border, int accent, Context context) {
        GradientDrawable base = background(fill, border, 4, context);
        GradientDrawable bar = new GradientDrawable();
        bar.setColor(accent);
        float r = dp(context, 4);
        bar.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
        LayerDrawable layer = new LayerDrawable(new android.graphics.drawable.Drawable[]{base, bar});
        layer.setLayerHeight(1, dp(context, 2));
        layer.setLayerGravity(1, Gravity.TOP);
        return layer;
    }

    public static LinearLayout column(Context context) {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setClipToPadding(false);
        return layout;
    }

    public static LinearLayout row(Context context) {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.HORIZONTAL);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    public static ScrollView scroll(Context context, View child) {
        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        scroll.setBackgroundColor(BG);
        scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        scroll.addView(child, new ScrollView.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        return scroll;
    }

    public static TextView text(Context context, String value, float size, int color) {
        TextView text = new TextView(context);
        text.setText(value);
        text.setTextSize(size);
        text.setTextColor(color);
        text.setIncludeFontPadding(false);
        text.setLineSpacing(dp(context, 2), 1f);
        return text;
    }

    public static TextView eyebrow(Context context, String value) {
        TextView text = text(context, value, 11, GOLD);
        text.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        text.setLetterSpacing(0.14f);
        return text;
    }

    public static TextView heading(Context context, String value, float size) {
        float responsiveSize = size;
        if (isCompact(context)) {
            if (size >= 27) responsiveSize = size - 4;
            else if (size >= 20) responsiveSize = size - 2;
        }
        TextView text = text(context, value, responsiveSize, TEXT);
        text.setTypeface(size >= 16 ? Typeface.SERIF : Typeface.DEFAULT, Typeface.BOLD);
        return text;
    }

    public static TextView sectionTitle(Context context, String value) {
        boolean compact = isCompact(context);
        TextView text = heading(context, value, compact ? 16 : 18);
        text.setPadding(
            0,
            dp(context, compact ? 14 : 20),
            0,
            dp(context, compact ? 8 : 10)
        );
        return text;
    }

    public static TextView label(Context context, String value) {
        TextView text = text(context, value, 12, GOLD);
        text.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        text.setLetterSpacing(0.04f);
        text.setPadding(0, dp(context, 12), 0, dp(context, 6));
        return text;
    }

    public static TextView badge(Context context, String value, int foreground, int background) {
        TextView badge = text(context, value, 11, foreground);
        badge.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        int horizontal = isCompact(context) ? 6 : 8;
        badge.setPadding(dp(context, horizontal), dp(context, 3), dp(context, horizontal), dp(context, 3));
        badge.setBackground(Ui.background(background, Color.TRANSPARENT, 3, context));
        return badge;
    }

    /** 朱砂方印 WF 徽标，对齐网站 .home-brand-mark */
    public static TextView brandMark(Context context, int sizeDp) {
        TextView mark = new TextView(context);
        mark.setText("WF");
        mark.setTextSize(sizeDp >= 36 ? 15 : 12);
        mark.setTypeface(Typeface.SERIF, Typeface.BOLD);
        mark.setTextColor(ON_PRIMARY);
        mark.setGravity(Gravity.CENTER);
        mark.setBackground(background(PRIMARY, GOLD_LINE, 3, context));
        mark.setLayoutParams(new LinearLayout.LayoutParams(dp(context, sizeDp), dp(context, sizeDp)));
        return mark;
    }

    public static LinearLayout panel(Context context) {
        LinearLayout panel = column(context);
        boolean compact = isCompact(context);
        int horizontal = compact ? 12 : 15;
        int vertical = compact ? 11 : 14;
        panel.setPadding(dp(context, horizontal), dp(context, vertical), dp(context, horizontal), dp(context, vertical));
        panel.setBackground(background(SURFACE, BORDER, 4, context));
        return panel;
    }

    public static View divider(Context context) {
        View view = new View(context);
        view.setBackgroundColor(BORDER);
        view.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(context, 1)
        ));
        return view;
    }

    public static Space space(Context context, int heightDp) {
        Space space = new Space(context);
        space.setLayoutParams(new LinearLayout.LayoutParams(1, dp(context, heightDp)));
        return space;
    }

    public static EditText input(Context context, String hint, boolean multiline) {
        EditText edit = new EditText(context);
        edit.setHint(hint);
        edit.setHintTextColor(FAINT);
        edit.setTextColor(TEXT);
        edit.setTextSize(15);
        edit.setPadding(dp(context, 12), dp(context, multiline ? 10 : 4), dp(context, 12), dp(context, multiline ? 10 : 4));
        edit.setBackground(background(BG_ELEVATED, BORDER_STRONG, 3, context));
        edit.setSingleLine(!multiline);
        if (multiline) {
            edit.setGravity(Gravity.TOP | Gravity.START);
            edit.setMinLines(isCompact(context) ? 3 : 4);
            edit.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        }
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            multiline ? ViewGroup.LayoutParams.WRAP_CONTENT : dp(context, isCompact(context) ? 44 : 46)
        );
        edit.setLayoutParams(params);
        return edit;
    }

    public static EditText numberInput(Context context, String hint) {
        EditText input = input(context, hint, false);
        input.setInputType(InputType.TYPE_CLASS_NUMBER);
        return input;
    }

    public static Spinner darkSpinner(Context context, List<String> items) {
        Spinner spinner = new Spinner(context);
        spinner.setBackground(background(BG_ELEVATED, BORDER_STRONG, 3, context));
        spinner.setPadding(dp(context, 10), 0, dp(context, 10), 0);
        ArrayAdapter<String> adapter = new ArrayAdapter<>(context, android.R.layout.simple_spinner_item, items) {
            @Override
            public View getView(int position, View convertView, ViewGroup parent) {
                TextView v = (TextView) super.getView(position, convertView, parent);
                v.setTextColor(TEXT);
                v.setTextSize(14);
                return v;
            }

            @Override
            public View getDropDownView(int position, View convertView, ViewGroup parent) {
                TextView v = (TextView) super.getDropDownView(position, convertView, parent);
                v.setTextColor(TEXT);
                v.setBackgroundColor(SURFACE);
                v.setTextSize(14);
                int p = dp(context, 12);
                v.setPadding(p, p, p, p);
                return v;
            }
        };
        spinner.setAdapter(adapter);
        return spinner;
    }

    public static Button button(Context context, String label, boolean primary) {
        boolean compact = isCompact(context);
        Button button = new Button(context);
        button.setText(label);
        button.setTextSize(compact ? 13 : 14);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setAllCaps(false);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setMinHeight(0);
        button.setMinimumHeight(0);
        button.setPadding(dp(context, compact ? 10 : 14), 0, dp(context, compact ? 10 : 14), 0);
        button.setTextColor(primary ? ON_PRIMARY : TEXT);
        button.setBackground(background(
            primary ? PRIMARY : SURFACE_2,
            primary ? PRIMARY : BORDER_STRONG,
            3,
            context
        ));
        button.setStateListAnimator(null);
        button.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(context, compact ? 40 : 42)
        ));
        return button;
    }

    public static Button softButton(Context context, String label) {
        Button button = button(context, label, false);
        button.setTextColor(GOLD);
        button.setBackground(background(SOFT_GOLD, GOLD_LINE, 3, context));
        return button;
    }

    public static Button smallButton(Context context, String label, boolean primary) {
        Button button = button(context, label, primary);
        button.setTextSize(12);
        button.setPadding(dp(context, 10), 0, dp(context, 10), 0);
        button.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(context, 34)
        ));
        return button;
    }

    public static Button smallSoftButton(Context context, String label) {
        Button button = smallButton(context, label, false);
        button.setTextColor(GOLD);
        button.setBackground(background(SOFT_GOLD, GOLD_LINE, 3, context));
        return button;
    }

    public static Button dangerButton(Context context, String label) {
        Button button = button(context, label, false);
        button.setTextColor(RED);
        button.setBackground(background(SOFT_RED, RED_LINE, 3, context));
        return button;
    }

    public static Button smallDangerButton(Context context, String label) {
        Button button = smallButton(context, label, false);
        button.setTextColor(RED);
        button.setBackground(background(SOFT_RED, RED_LINE, 3, context));
        return button;
    }

    public static ImageButton iconButton(Context context, int drawable, String description) {
        boolean compact = isCompact(context);
        ImageButton button = new ImageButton(context);
        button.setImageResource(drawable);
        button.setContentDescription(description);
        button.setBackground(background(Color.TRANSPARENT, Color.TRANSPARENT, 3, context));
        button.setImageTintList(ColorStateList.valueOf(TEXT));
        int size = compact ? 40 : 44;
        int padding = compact ? 10 : 11;
        button.setPadding(dp(context, padding), dp(context, padding), dp(context, padding), dp(context, padding));
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(context, size), dp(context, size)));
        return button;
    }

    public static ProgressBar progress(Context context) {
        ProgressBar progress = new ProgressBar(context);
        progress.setIndeterminateTintList(ColorStateList.valueOf(PRIMARY_INK));
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
            dp(context, 40), dp(context, 40), Gravity.CENTER
        );
        progress.setLayoutParams(params);
        return progress;
    }

    public static View loading(Context context) {
        FrameLayout frame = new FrameLayout(context);
        frame.setBackgroundColor(BG);
        frame.addView(progress(context));
        return frame;
    }

    public static TextView empty(Context context, String title, String detail) {
        String combined = detail == null || detail.isEmpty() ? title : title + "\n" + detail;
        TextView view = text(context, combined, 14, MUTED);
        view.setGravity(Gravity.CENTER);
        int horizontal = isCompact(context) ? 16 : 24;
        int vertical = isCompact(context) ? 28 : 40;
        view.setPadding(dp(context, horizontal), dp(context, vertical), dp(context, horizontal), dp(context, vertical));
        view.setLineSpacing(dp(context, 6), 1f);
        return view;
    }

    public static void toast(Context context, String message) {
        Toast.makeText(context, message, Toast.LENGTH_SHORT).show();
    }

    public static void confirm(
        Context context,
        String title,
        String message,
        String action,
        Runnable onConfirm
    ) {
        new AlertDialog.Builder(context)
            .setTitle(title)
            .setMessage(message)
            .setNegativeButton("取消", null)
            .setPositiveButton(action, (dialog, which) -> onConfirm.run())
            .show();
    }

    public static void setBusy(Button button, boolean busy, String normalText) {
        button.setEnabled(!busy);
        button.setAlpha(busy ? 0.56f : 1f);
        button.setText(busy ? "处理中..." : normalText);
    }

    public static int countEffectiveChars(CharSequence text) {
        if (text == null || text.length() == 0) return 0;
        return WHITESPACE_PATTERN.matcher(text).replaceAll("").length();
    }

    public static String formatNumber(int value) {
        return String.format(Locale.CHINA, "%,d", value);
    }

    public static View progressTrack(Context context, int pct, int fillColor) {
        int clamped = Math.max(0, Math.min(100, pct));
        LinearLayout track = row(context);
        track.setBackground(background(SURFACE_2, Color.TRANSPARENT, 3, context));
        LinearLayout.LayoutParams trackParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(context, 5)
        );
        track.setLayoutParams(trackParams);
        if (clamped > 0) {
            View fill = new View(context);
            fill.setBackground(background(fillColor, Color.TRANSPARENT, 3, context));
            track.addView(fill, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, clamped));
        }
        if (clamped < 100) {
            View rest = new View(context);
            track.addView(rest, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 100 - clamped));
        }
        return track;
    }

    public static TextView attachEffectiveWordCounter(Context context, EditText input) {
        TextView counter = text(context, "0 / " + MAX_CONTINUATION_EFFECTIVE_WORDS + " 字", 12, MUTED);
        counter.setGravity(Gravity.END);
        counter.setPadding(0, dp(context, 6), 0, dp(context, 4));
        Runnable refresh = () -> {
            int n = countEffectiveChars(input.getText());
            counter.setText(n + " / " + MAX_CONTINUATION_EFFECTIVE_WORDS + " 字（不含空白）");
            if (n > MAX_CONTINUATION_EFFECTIVE_WORDS) {
                counter.setTextColor(RED);
            } else if (n > 10000) {
                counter.setTextColor(GOLD);
            } else {
                counter.setTextColor(MUTED);
            }
        };
        refresh.run();
        input.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
            }

            @Override
            public void afterTextChanged(Editable s) {
                refresh.run();
            }
        });
        return counter;
    }
}
