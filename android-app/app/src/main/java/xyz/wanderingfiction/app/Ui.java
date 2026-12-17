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

    // ── 动态色板：默认暗夜活字（night），由 applyTheme(key) 整体切换 ──
    // 与网站 site-tokens.css 的 6 套主题严格对应；全部现有调用点保持不变。
    public static int BG = Color.parseColor("#101216");
    public static int BG_ELEVATED = Color.parseColor("#14171b");
    public static int PANEL = Color.parseColor("#191c21");
    public static int SURFACE = Color.parseColor("#20242a");
    public static int SURFACE_2 = Color.parseColor("#2a2f35");
    public static int NAV = Color.parseColor("#0c0f15");
    public static int FIELD = Color.parseColor("#13161a");
    public static int TEXT = Color.parseColor("#f6f0e5");
    public static int MUTED = Color.parseColor("#c0b9ad");
    public static int FAINT = Color.parseColor("#a8a398");
    public static int BORDER = Color.argb(38, 236, 220, 198);
    public static int BORDER_STRONG = Color.argb(71, 236, 220, 198);

    // 主强调：朱砂（实心底色 / 高对比墨色分开使用）
    public static int PRIMARY = Color.parseColor("#b74228");
    public static int PRIMARY_INK = Color.parseColor("#ff9b78");
    public static int PRIMARY_DARK = PRIMARY_INK;
    public static int PRIMARY_SOFT = Color.argb(33, 229, 92, 49);
    public static int PRIMARY_LINE = Color.argb(115, 243, 133, 91);
    public static int ON_PRIMARY = Color.parseColor("#fffbf5");

    // 镀金
    public static int GOLD = Color.parseColor("#e3bd79");
    public static int SOFT_GOLD = Color.argb(28, 226, 184, 112);
    public static int GOLD_LINE = Color.argb(92, 226, 184, 112);

    // 语义色与轨道色
    public static int BLUE = Color.parseColor("#63a4f5");
    public static int SOFT_BLUE = Color.argb(36, 99, 164, 245);
    public static int BLUE_LINE = Color.argb(97, 99, 164, 245);
    public static int OK = Color.parseColor("#69d4a7");
    public static int SOFT_OK = Color.argb(36, 105, 212, 167);
    public static int RED = Color.parseColor("#ff9c9c");
    public static int SOFT_RED = Color.argb(51, 184, 50, 50);
    public static int RED_LINE = Color.argb(92, 255, 156, 156);

    // 称号 / 装扣分档色（对应 site-tokens.css 的 --wf-bronze / --wf-silver / --wf-rim）
    public static int BRONZE = Color.parseColor("#edc099");
    public static int SILVER = Color.parseColor("#dce4f0");
    public static int RIM = Color.parseColor("#edcb8e");

    // 兼容既有引用：与 PRIMARY_DARK（朱砂墨）配对的强调浅底
    public static int SOFT_GREEN = PRIMARY_SOFT;

    // 沉浸阅读专用色
    public static int READER_BG = Color.parseColor("#0c0e13");
    public static int READER_TEXT = Color.parseColor("#eee8da");

    public static final String THEME_NIGHT = "night";
    public static final String THEME_PAPER = "paper";
    public static final String THEME_CELADON = "celadon";
    public static final String THEME_PARCHMENT = "parchment";
    public static final String THEME_PINE = "pine";
    public static final String THEME_INDIGO = "indigo";

    /** 全部合法主题，顺序即顶栏循环切换顺序。 */
    public static final String[] THEME_KEYS = {
        THEME_NIGHT, THEME_PAPER, THEME_CELADON, THEME_PARCHMENT, THEME_PINE, THEME_INDIGO
    };

    /** 需要墨滴解锁的限定皮肤。 */
    public static final String[] LIMITED_THEME_KEYS = {
        THEME_CELADON, THEME_PARCHMENT, THEME_PINE, THEME_INDIGO
    };

    private static String currentThemeKey = THEME_NIGHT;
    private static boolean lightTheme = false;

    /** 色板数组下标：与 paletteFor 返回的数组顺序一一对应。 */
    private static final int P_BG = 0;
    private static final int P_BG_ELEVATED = 1;
    private static final int P_PANEL = 2;
    private static final int P_SURFACE = 3;
    private static final int P_SURFACE_2 = 4;
    private static final int P_NAV = 5;
    private static final int P_FIELD = 6;
    private static final int P_TEXT = 7;
    private static final int P_MUTED = 8;
    private static final int P_FAINT = 9;
    private static final int P_BORDER = 10;
    private static final int P_BORDER_STRONG = 11;
    private static final int P_PRIMARY = 12;
    private static final int P_PRIMARY_INK = 13;
    private static final int P_PRIMARY_SOFT = 14;
    private static final int P_PRIMARY_LINE = 15;
    private static final int P_ON_PRIMARY = 16;
    private static final int P_GOLD = 17;
    private static final int P_SOFT_GOLD = 18;
    private static final int P_GOLD_LINE = 19;
    private static final int P_BLUE = 20;
    private static final int P_SOFT_BLUE = 21;
    private static final int P_BLUE_LINE = 22;
    private static final int P_OK = 23;
    private static final int P_SOFT_OK = 24;
    private static final int P_RED = 25;
    private static final int P_SOFT_RED = 26;
    private static final int P_RED_LINE = 27;
    private static final int P_BRONZE = 28;
    private static final int P_SILVER = 29;
    private static final int P_RIM = 30;
    private static final int P_READER_BG = 31;
    private static final int P_READER_TEXT = 32;
    private static final int P_LIGHT = 33;
    private static final int P_SIZE = 34;

    private static String normalizeTheme(String key) {
        String value = key == null ? "" : key.trim();
        for (String candidate : THEME_KEYS) {
            if (candidate.equals(value)) return candidate;
        }
        return null;
    }

    /** 保留色相与饱和度，仅替换 alpha 通道（0~1）。 */
    public static int withAlpha(int color, double alpha) {
        int a = Math.max(0, Math.min(255, (int) Math.round(alpha * 255)));
        return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color));
    }

    /** 与 site-tokens.css 逐项对应的 6 套主题调色表。 */
    private static int[] paletteFor(String key) {
        String resolved = normalizeTheme(key);
        if (resolved == null) resolved = THEME_NIGHT;
        int[] p = new int[P_SIZE];
        switch (resolved) {
            case THEME_PAPER:
                p[P_BG] = Color.parseColor("#f5f1e8");
                p[P_BG_ELEVATED] = Color.parseColor("#fbf8f1");
                p[P_PANEL] = Color.parseColor("#fffdf8");
                p[P_SURFACE] = Color.parseColor("#f6f2e9");
                p[P_SURFACE_2] = Color.parseColor("#ede7db");
                p[P_NAV] = Color.parseColor("#fcf8f0");
                p[P_FIELD] = Color.parseColor("#fffcf6");
                p[P_TEXT] = Color.parseColor("#29241f");
                p[P_MUTED] = Color.parseColor("#62594f");
                p[P_FAINT] = Color.parseColor("#706559");
                p[P_BORDER] = withAlpha(Color.parseColor("#55412c"), 0.17);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#55412c"), 0.32);
                p[P_PRIMARY] = Color.parseColor("#ab3a22");
                p[P_PRIMARY_INK] = Color.parseColor("#9c331c");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#b83d1e"), 0.08);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#ab3a22"), 0.38);
                p[P_ON_PRIMARY] = Color.parseColor("#fffbf5");
                p[P_GOLD] = Color.parseColor("#805619");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#9d6b1e"), 0.09);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#8a5e19"), 0.33);
                p[P_BLUE] = Color.parseColor("#245b9a");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#336ba9"), 0.10);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#245b9a"), 0.38);
                p[P_OK] = Color.parseColor("#156746");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#156746"), 0.12);
                p[P_RED] = Color.parseColor("#a62e2c");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#ae2c27"), 0.09);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#a62e2c"), 0.36);
                p[P_BRONZE] = Color.parseColor("#85491d");
                p[P_SILVER] = Color.parseColor("#47536a");
                p[P_RIM] = Color.parseColor("#8d682f");
                p[P_READER_BG] = Color.parseColor("#fbf8f1");
                p[P_READER_TEXT] = Color.parseColor("#2b251f");
                p[P_LIGHT] = 1;
                break;
            case THEME_CELADON:
                p[P_BG] = Color.parseColor("#eef4f0");
                p[P_BG_ELEVATED] = Color.parseColor("#f5faf7");
                p[P_PANEL] = Color.parseColor("#fbfefb");
                p[P_SURFACE] = Color.parseColor("#e6efe9");
                p[P_SURFACE_2] = Color.parseColor("#dbe7e0");
                p[P_NAV] = Color.parseColor("#f7fbf8");
                p[P_FIELD] = Color.parseColor("#fdfefd");
                p[P_TEXT] = Color.parseColor("#1e2b26");
                p[P_MUTED] = Color.parseColor("#4b5d55");
                p[P_FAINT] = Color.parseColor("#5b6d65");
                p[P_BORDER] = withAlpha(Color.parseColor("#1c3a2e"), 0.17);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#1c3a2e"), 0.32);
                p[P_PRIMARY] = Color.parseColor("#1c6a5a");
                p[P_PRIMARY_INK] = Color.parseColor("#145648");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#1c6a5a"), 0.09);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#1c6a5a"), 0.38);
                p[P_ON_PRIMARY] = Color.parseColor("#f6fbf8");
                p[P_GOLD] = Color.parseColor("#866319");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#866319"), 0.10);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#866319"), 0.33);
                p[P_BLUE] = Color.parseColor("#245b9a");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#336ba9"), 0.10);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#245b9a"), 0.38);
                p[P_OK] = Color.parseColor("#156746");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#156746"), 0.12);
                p[P_RED] = Color.parseColor("#a8322a");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#a8322a"), 0.09);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#a8322a"), 0.36);
                p[P_BRONZE] = Color.parseColor("#85491d");
                p[P_SILVER] = Color.parseColor("#47536a");
                p[P_RIM] = Color.parseColor("#8a6629");
                p[P_READER_BG] = Color.parseColor("#f5faf7");
                p[P_READER_TEXT] = Color.parseColor("#1e2b26");
                p[P_LIGHT] = 1;
                break;
            case THEME_PARCHMENT:
                p[P_BG] = Color.parseColor("#f3ead8");
                p[P_BG_ELEVATED] = Color.parseColor("#f8f1e2");
                p[P_PANEL] = Color.parseColor("#fcf6ea");
                p[P_SURFACE] = Color.parseColor("#efe5d1");
                p[P_SURFACE_2] = Color.parseColor("#e6d9c1");
                p[P_NAV] = Color.parseColor("#f9f2e4");
                p[P_FIELD] = Color.parseColor("#fdf8ee");
                p[P_TEXT] = Color.parseColor("#2d2318");
                p[P_MUTED] = Color.parseColor("#5d4f3f");
                p[P_FAINT] = Color.parseColor("#6c5d4a");
                p[P_BORDER] = withAlpha(Color.parseColor("#5c4224"), 0.18);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#5c4224"), 0.33);
                p[P_PRIMARY] = Color.parseColor("#a3381f");
                p[P_PRIMARY_INK] = Color.parseColor("#93301a");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#a3381f"), 0.09);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#a3381f"), 0.38);
                p[P_ON_PRIMARY] = Color.parseColor("#fffaf0");
                p[P_GOLD] = Color.parseColor("#7a5715");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#7a5715"), 0.10);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#7a5715"), 0.34);
                p[P_BLUE] = Color.parseColor("#245b9a");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#336ba9"), 0.10);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#245b9a"), 0.38);
                p[P_OK] = Color.parseColor("#1d6540");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#1d6540"), 0.12);
                p[P_RED] = Color.parseColor("#a32e2a");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#a32e2a"), 0.09);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#a32e2a"), 0.36);
                p[P_BRONZE] = Color.parseColor("#7d4a1c");
                p[P_SILVER] = Color.parseColor("#4b5568");
                p[P_RIM] = Color.parseColor("#86622a");
                p[P_READER_BG] = Color.parseColor("#f8f1e2");
                p[P_READER_TEXT] = Color.parseColor("#2d2318");
                p[P_LIGHT] = 1;
                break;
            case THEME_PINE:
                p[P_BG] = Color.parseColor("#0e1714");
                p[P_BG_ELEVATED] = Color.parseColor("#121d19");
                p[P_PANEL] = Color.parseColor("#16231e");
                p[P_SURFACE] = Color.parseColor("#1c2b25");
                p[P_SURFACE_2] = Color.parseColor("#24352e");
                p[P_NAV] = Color.parseColor("#111c18");
                p[P_FIELD] = Color.parseColor("#121d19");
                p[P_TEXT] = Color.parseColor("#edf2ec");
                p[P_MUTED] = Color.parseColor("#b3c2b6");
                p[P_FAINT] = Color.parseColor("#94a598");
                p[P_BORDER] = withAlpha(Color.parseColor("#d6e8da"), 0.15);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#d6e8da"), 0.28);
                p[P_PRIMARY] = Color.parseColor("#c0532f");
                p[P_PRIMARY_INK] = Color.parseColor("#ffa07e");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#e06038"), 0.14);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#f3855b"), 0.45);
                p[P_ON_PRIMARY] = Color.parseColor("#fffbf5");
                p[P_GOLD] = Color.parseColor("#d8c486");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#d8c486"), 0.12);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#d8c486"), 0.36);
                p[P_BLUE] = Color.parseColor("#63a4f5");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#63a4f5"), 0.14);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#63a4f5"), 0.38);
                p[P_OK] = Color.parseColor("#6fd3a4");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#6fd3a4"), 0.14);
                p[P_RED] = Color.parseColor("#ff9c9c");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#b83232"), 0.22);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#ff9c9c"), 0.36);
                p[P_BRONZE] = Color.parseColor("#edc099");
                p[P_SILVER] = Color.parseColor("#dce4f0");
                p[P_RIM] = Color.parseColor("#d8c486");
                p[P_READER_BG] = Color.parseColor("#0b1311");
                p[P_READER_TEXT] = Color.parseColor("#e9efe8");
                p[P_LIGHT] = 0;
                break;
            case THEME_INDIGO:
                p[P_BG] = Color.parseColor("#0d1320");
                p[P_BG_ELEVATED] = Color.parseColor("#111827");
                p[P_PANEL] = Color.parseColor("#151d2e");
                p[P_SURFACE] = Color.parseColor("#1b2436");
                p[P_SURFACE_2] = Color.parseColor("#232e44");
                p[P_NAV] = Color.parseColor("#101725");
                p[P_FIELD] = Color.parseColor("#111827");
                p[P_TEXT] = Color.parseColor("#eef1f8");
                p[P_MUTED] = Color.parseColor("#b6bfd2");
                p[P_FAINT] = Color.parseColor("#99a3b9");
                p[P_BORDER] = withAlpha(Color.parseColor("#d2def6"), 0.15);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#d2def6"), 0.28);
                p[P_PRIMARY] = Color.parseColor("#c25230");
                p[P_PRIMARY_INK] = Color.parseColor("#ffa485");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#e2623a"), 0.14);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#f58c64"), 0.45);
                p[P_ON_PRIMARY] = Color.parseColor("#fdfbff");
                p[P_GOLD] = Color.parseColor("#e6c97f");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#e6c97f"), 0.12);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#e6c97f"), 0.36);
                p[P_BLUE] = Color.parseColor("#63a4f5");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#63a4f5"), 0.14);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#63a4f5"), 0.38);
                p[P_OK] = Color.parseColor("#6fd6ac");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#6fd6ac"), 0.14);
                p[P_RED] = Color.parseColor("#ffa0a0");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#b83232"), 0.22);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#ffa0a0"), 0.36);
                p[P_BRONZE] = Color.parseColor("#edc099");
                p[P_SILVER] = Color.parseColor("#dbe4f5");
                p[P_RIM] = Color.parseColor("#e6c97f");
                p[P_READER_BG] = Color.parseColor("#0a0f1a");
                p[P_READER_TEXT] = Color.parseColor("#eaeef6");
                p[P_LIGHT] = 0;
                break;
            default:
                p[P_BG] = Color.parseColor("#101216");
                p[P_BG_ELEVATED] = Color.parseColor("#14171b");
                p[P_PANEL] = Color.parseColor("#191c21");
                p[P_SURFACE] = Color.parseColor("#20242a");
                p[P_SURFACE_2] = Color.parseColor("#2a2f35");
                p[P_NAV] = Color.parseColor("#0c0f15");
                p[P_FIELD] = Color.parseColor("#13161a");
                p[P_TEXT] = Color.parseColor("#f6f0e5");
                p[P_MUTED] = Color.parseColor("#c0b9ad");
                p[P_FAINT] = Color.parseColor("#a8a398");
                p[P_BORDER] = withAlpha(Color.parseColor("#ecdcC6"), 0.15);
                p[P_BORDER_STRONG] = withAlpha(Color.parseColor("#ecdcC6"), 0.28);
                p[P_PRIMARY] = Color.parseColor("#b74228");
                p[P_PRIMARY_INK] = Color.parseColor("#ff9b78");
                p[P_PRIMARY_SOFT] = withAlpha(Color.parseColor("#e55c31"), 0.13);
                p[P_PRIMARY_LINE] = withAlpha(Color.parseColor("#f3855b"), 0.45);
                p[P_ON_PRIMARY] = Color.parseColor("#fffbf5");
                p[P_GOLD] = Color.parseColor("#e3bd79");
                p[P_SOFT_GOLD] = withAlpha(Color.parseColor("#e2b870"), 0.11);
                p[P_GOLD_LINE] = withAlpha(Color.parseColor("#e2b870"), 0.36);
                p[P_BLUE] = Color.parseColor("#63a4f5");
                p[P_SOFT_BLUE] = withAlpha(Color.parseColor("#63a4f5"), 0.14);
                p[P_BLUE_LINE] = withAlpha(Color.parseColor("#63a4f5"), 0.38);
                p[P_OK] = Color.parseColor("#69d4a7");
                p[P_SOFT_OK] = withAlpha(Color.parseColor("#69d4a7"), 0.14);
                p[P_RED] = Color.parseColor("#ff9c9c");
                p[P_SOFT_RED] = withAlpha(Color.parseColor("#b83232"), 0.20);
                p[P_RED_LINE] = withAlpha(Color.parseColor("#ff9c9c"), 0.36);
                p[P_BRONZE] = Color.parseColor("#edc099");
                p[P_SILVER] = Color.parseColor("#dce4f0");
                p[P_RIM] = Color.parseColor("#edcb8e");
                p[P_READER_BG] = Color.parseColor("#0c0e13");
                p[P_READER_TEXT] = Color.parseColor("#eee8da");
                p[P_LIGHT] = 0;
                break;
        }
        return p;
    }

    /** 切换全端主题；key 非法时保持现有主题并返回 false。 */
    public static boolean applyTheme(String key) {
        String resolved = normalizeTheme(key);
        if (resolved == null) return false;
        int[] p = paletteFor(resolved);
        BG = p[P_BG];
        BG_ELEVATED = p[P_BG_ELEVATED];
        PANEL = p[P_PANEL];
        SURFACE = p[P_SURFACE];
        SURFACE_2 = p[P_SURFACE_2];
        NAV = p[P_NAV];
        FIELD = p[P_FIELD];
        TEXT = p[P_TEXT];
        MUTED = p[P_MUTED];
        FAINT = p[P_FAINT];
        BORDER = p[P_BORDER];
        BORDER_STRONG = p[P_BORDER_STRONG];
        PRIMARY = p[P_PRIMARY];
        PRIMARY_INK = p[P_PRIMARY_INK];
        PRIMARY_DARK = PRIMARY_INK;
        PRIMARY_SOFT = p[P_PRIMARY_SOFT];
        PRIMARY_LINE = p[P_PRIMARY_LINE];
        ON_PRIMARY = p[P_ON_PRIMARY];
        GOLD = p[P_GOLD];
        SOFT_GOLD = p[P_SOFT_GOLD];
        GOLD_LINE = p[P_GOLD_LINE];
        BLUE = p[P_BLUE];
        SOFT_BLUE = p[P_SOFT_BLUE];
        BLUE_LINE = p[P_BLUE_LINE];
        OK = p[P_OK];
        SOFT_OK = p[P_SOFT_OK];
        RED = p[P_RED];
        SOFT_RED = p[P_SOFT_RED];
        RED_LINE = p[P_RED_LINE];
        BRONZE = p[P_BRONZE];
        SILVER = p[P_SILVER];
        RIM = p[P_RIM];
        SOFT_GREEN = PRIMARY_SOFT;
        READER_BG = p[P_READER_BG];
        READER_TEXT = p[P_READER_TEXT];
        lightTheme = p[P_LIGHT] == 1;
        currentThemeKey = resolved;
        return true;
    }

    public static String currentTheme() {
        return currentThemeKey;
    }

    public static boolean isLightTheme() {
        return lightTheme;
    }

    public static String themeName(String key) {
        String resolved = normalizeTheme(key);
        if (resolved == null) return "暗夜活字";
        switch (resolved) {
            case THEME_PAPER:
                return "日间纸色";
            case THEME_CELADON:
                return "青玉宣纸";
            case THEME_PARCHMENT:
                return "古籍羊皮";
            case THEME_PINE:
                return "松烟墨绿";
            case THEME_INDIGO:
                return "鬻蓝夜航";
            default:
                return "暗夜活字";
        }
    }

    /** 该主题是否为需要墨滴解锁的限定皮肤。 */
    public static boolean isLimitedTheme(String key) {
        String value = key == null ? "" : key.trim();
        for (String candidate : LIMITED_THEME_KEYS) {
            if (candidate.equals(value)) return true;
        }
        return false;
    }

    /** 商城卡片预览色板：依次为 背景 / 卡面 / 主强调 / 镀金 / 正文。 */
    public static int[] themePreviewSwatch(String key) {
        int[] p = paletteFor(key);
        return new int[]{p[P_BG], p[P_SURFACE], p[P_PRIMARY], p[P_GOLD], p[P_TEXT]};
    }

    /** 墨滴限定称号徽章：与写作勋章不同，额外带一圈同色描边以作视觉区分。 */
    public static TextView practiceTitleBadge(Context context, String title, String tier) {
        String label = title == null ? "" : title.trim();
        int fg;
        int bg;
        if ("bronze".equals(tier)) {
            fg = BRONZE;
            bg = withAlpha(BRONZE, 0.16);
        } else if ("silver".equals(tier)) {
            fg = SILVER;
            bg = withAlpha(SILVER, 0.16);
        } else if ("vermilion".equals(tier)) {
            fg = PRIMARY_INK;
            bg = PRIMARY_SOFT;
        } else if ("obsidian".equals(tier)) {
            fg = Color.rgb(248, 218, 146);
            bg = Color.rgb(22, 18, 14);
        } else {
            fg = GOLD;
            bg = SOFT_GOLD;
        }
        TextView badge = badge(context, label, fg, bg);
        badge.setBackground(background(bg, withAlpha(fg, 0.42), 3, context));
        return badge;
    }

    public static TextView practiceTitleBadge(Context context, org.json.JSONObject title) {
        if (title == null) return practiceTitleBadge(context, "", "");
        return practiceTitleBadge(context, title.optString("title"), title.optString("tier"));
    }

    /** 作者名片装扣：vermilion / gilded / jade，其余回退为普通卡面。 */
    public static void applyNamecardStyle(View view, String style) {
        if (view == null) return;
        Context context = view.getContext();
        String key = style == null ? "" : style.trim();
        if ("vermilion".equals(key)) {
            view.setBackground(leftAccentCard(SURFACE, PRIMARY_LINE, PRIMARY, context));
        } else if ("gilded".equals(key)) {
            view.setBackground(leftAccentCard(SURFACE, GOLD_LINE, GOLD, context));
        } else if ("jade".equals(key)) {
            view.setBackground(leftAccentCard(SURFACE, withAlpha(OK, 0.42), OK, context));
        } else {
            view.setBackground(background(SURFACE, BORDER, 4, context));
        }
    }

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
        edit.setBackground(background(FIELD, BORDER_STRONG, 3, context));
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
        spinner.setBackground(background(FIELD, BORDER_STRONG, 3, context));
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

    /** 与后端 countEffectiveChars 同一口径的「不含空白有效字数」别名。 */
    public static int countEffectiveWords(CharSequence text) {
        return countEffectiveChars(text);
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
