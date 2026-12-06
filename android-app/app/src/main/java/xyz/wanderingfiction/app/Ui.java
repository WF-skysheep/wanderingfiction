package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.content.Context;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Space;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;
import java.util.regex.Pattern;

public final class Ui {
    public static final int MAX_CONTINUATION_EFFECTIVE_WORDS = 12000;
    public static final int MAX_CONTINUATION_RAW_CHARS = 24000;
    private static final Pattern WHITESPACE_PATTERN =
        Pattern.compile("[\\s\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000\\uFEFF]+");
    public static final int BG = Color.rgb(247, 248, 246);
    public static final int SURFACE = Color.WHITE;
    public static final int TEXT = Color.rgb(29, 33, 31);
    public static final int MUTED = Color.rgb(101, 110, 106);
    public static final int BORDER = Color.rgb(222, 227, 223);
    public static final int PRIMARY = Color.rgb(30, 112, 90);
    public static final int PRIMARY_DARK = Color.rgb(21, 83, 67);
    public static final int BLUE = Color.rgb(48, 89, 145);
    public static final int GOLD = Color.rgb(154, 105, 28);
    public static final int RED = Color.rgb(172, 55, 55);
    public static final int SOFT_GREEN = Color.rgb(232, 243, 238);
    public static final int SOFT_BLUE = Color.rgb(233, 239, 248);
    public static final int SOFT_GOLD = Color.rgb(248, 240, 224);
    public static final int SOFT_RED = Color.rgb(250, 235, 233);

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
        int horizontal = compact ? 12 : 18;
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

    public static TextView heading(Context context, String value, float size) {
        float responsiveSize = size;
        if (isCompact(context)) {
            if (size >= 27) responsiveSize = size - 4;
            else if (size >= 20) responsiveSize = size - 2;
        }
        TextView text = text(context, value, responsiveSize, TEXT);
        text.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return text;
    }

    public static TextView sectionTitle(Context context, String value) {
        boolean compact = isCompact(context);
        TextView text = heading(context, value, compact ? 15 : 17);
        text.setPadding(
            0,
            dp(context, compact ? 12 : 22),
            0,
            dp(context, compact ? 8 : 10)
        );
        return text;
    }

    public static TextView label(Context context, String value) {
        TextView text = heading(context, value, 13);
        text.setPadding(0, dp(context, 12), 0, dp(context, 6));
        return text;
    }

    public static TextView badge(Context context, String value, int foreground, int background) {
        TextView badge = text(context, value, 12, foreground);
        badge.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        int horizontal = isCompact(context) ? 7 : 9;
        badge.setPadding(dp(context, horizontal), dp(context, 4), dp(context, horizontal), dp(context, 4));
        badge.setBackground(Ui.background(background, Color.TRANSPARENT, 40, context));
        return badge;
    }

    public static LinearLayout panel(Context context) {
        LinearLayout panel = column(context);
        boolean compact = isCompact(context);
        int horizontal = compact ? 12 : 16;
        int vertical = compact ? 11 : 15;
        panel.setPadding(dp(context, horizontal), dp(context, vertical), dp(context, horizontal), dp(context, vertical));
        panel.setBackground(background(SURFACE, BORDER, 8, context));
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
        edit.setHintTextColor(Color.rgb(145, 151, 148));
        edit.setTextColor(TEXT);
        edit.setTextSize(15);
        edit.setPadding(dp(context, 12), dp(context, multiline ? 10 : 2), dp(context, 12), dp(context, multiline ? 10 : 2));
        edit.setBackground(background(SURFACE, BORDER, 6, context));
        edit.setSingleLine(!multiline);
        if (multiline) {
            edit.setGravity(Gravity.TOP | Gravity.START);
            edit.setMinLines(isCompact(context) ? 3 : 4);
            edit.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        }
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            multiline ? ViewGroup.LayoutParams.WRAP_CONTENT : dp(context, isCompact(context) ? 44 : 48)
        );
        edit.setLayoutParams(params);
        return edit;
    }

    public static EditText numberInput(Context context, String hint) {
        EditText input = input(context, hint, false);
        input.setInputType(InputType.TYPE_CLASS_NUMBER);
        return input;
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
        button.setTextColor(primary ? Color.WHITE : TEXT);
        button.setBackground(background(primary ? PRIMARY : SURFACE, primary ? PRIMARY : BORDER, 6, context));
        button.setStateListAnimator(null);
        button.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            dp(context, compact ? 40 : 44)
        ));
        return button;
    }

    public static Button dangerButton(Context context, String label) {
        Button button = button(context, label, false);
        button.setTextColor(RED);
        button.setBackground(background(SOFT_RED, Color.rgb(235, 196, 193), 6, context));
        return button;
    }

    public static ImageButton iconButton(Context context, int drawable, String description) {
        boolean compact = isCompact(context);
        ImageButton button = new ImageButton(context);
        button.setImageResource(drawable);
        button.setContentDescription(description);
        button.setBackground(background(Color.TRANSPARENT, Color.TRANSPARENT, 40, context));
        button.setImageTintList(ColorStateList.valueOf(TEXT));
        int size = compact ? 40 : 44;
        int padding = compact ? 10 : 11;
        button.setPadding(dp(context, padding), dp(context, padding), dp(context, padding), dp(context, padding));
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(context, size), dp(context, size)));
        return button;
    }

    public static ProgressBar progress(Context context) {
        ProgressBar progress = new ProgressBar(context);
        progress.setIndeterminateTintList(ColorStateList.valueOf(PRIMARY));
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
        TextView view = text(context, title + "\n" + detail, 15, MUTED);
        view.setGravity(Gravity.CENTER);
        int horizontal = isCompact(context) ? 16 : 24;
        int vertical = isCompact(context) ? 32 : 48;
        view.setPadding(dp(context, horizontal), dp(context, vertical), dp(context, horizontal), dp(context, vertical));
        view.setLineSpacing(dp(context, 7), 1f);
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
        button.setAlpha(busy ? 0.62f : 1f);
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
        track.setBackground(background(Color.rgb(230, 234, 231), Color.TRANSPARENT, 6, context));
        LinearLayout.LayoutParams trackParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(context, 6)
        );
        track.setLayoutParams(trackParams);
        if (clamped > 0) {
            View fill = new View(context);
            fill.setBackground(background(fillColor, Color.TRANSPARENT, 6, context));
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
