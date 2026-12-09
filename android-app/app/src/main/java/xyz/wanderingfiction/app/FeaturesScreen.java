package xyz.wanderingfiction.app;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class FeaturesScreen implements AppScreen {
    private final MainActivity activity;

    public FeaturesScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "核心功能";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/";
    }

    @Override
    public View createView() {
        LinearLayout page = Ui.page(activity, 18, 28);
        page.addView(Ui.eyebrow(activity, "WANDERINGFICTION"));
        TextView heading = Ui.heading(activity, "创作与行动", 24);
        heading.setPadding(0, Ui.dp(activity, 6), 0, 0);
        page.addView(heading);
        TextView detail = Ui.text(
            activity,
            Ui.isCompact(activity)
                ? "小说 · 世界书 · 人生进度条"
                : "流浪小说、流浪世界书与人生进度条，账号与数据全端同步。",
            13,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 6), 0, Ui.dp(activity, 16));
        page.addView(detail);
        page.addView(moduleGrid(activity, false));
        return Ui.scroll(activity, page);
    }

    public static View moduleGrid(MainActivity activity, boolean compact) {
        boolean narrow = Ui.isCompact(activity);
        GridLayout grid = new GridLayout(activity);
        grid.setColumnCount(narrow ? 1 : 2);
        grid.setAlignmentMode(GridLayout.ALIGN_BOUNDS);
        grid.setUseDefaultMargins(false);

        addModule(grid, activity, narrow, compact, "01", "流浪小说", "接力续写与共享创作",
            R.drawable.ic_story, Ui.PRIMARY_SOFT, Ui.PRIMARY_INK,
            () -> activity.requireLogin(() -> activity.navigate(new NovelScreen(activity))));
        addModule(grid, activity, narrow, compact, "02", "流浪世界书", "正典设定与关系图谱",
            R.drawable.ic_world, Ui.SOFT_GOLD, Ui.GOLD,
            () -> activity.requireLogin(() -> activity.navigate(new WorldbookScreen(activity))));
        addModule(grid, activity, narrow, compact, "03", "人生进度条", "主线支线任务树与商店",
            R.drawable.ic_life, Ui.SOFT_BLUE, Ui.BLUE,
            () -> activity.requireLogin(() -> activity.navigate(new LifeProgressScreen(activity))));
        return grid;
    }

    private static void addModule(
        GridLayout grid,
        MainActivity activity,
        boolean narrow,
        boolean compact,
        String number,
        String name,
        String detail,
        int icon,
        int background,
        int accent,
        Runnable action
    ) {
        LinearLayout tile = Ui.column(activity);
        tile.setPadding(
            Ui.dp(activity, narrow ? 12 : 14),
            Ui.dp(activity, narrow ? 11 : 14),
            Ui.dp(activity, narrow ? 12 : 14),
            Ui.dp(activity, narrow ? 11 : 14)
        );
        tile.setBackground(Ui.topAccentCard(Ui.SURFACE, Ui.BORDER, accent, activity));
        tile.setMinimumHeight(Ui.dp(activity, narrow ? 72 : (compact ? 132 : 144)));
        tile.setOnClickListener(view -> action.run());
        tile.setClickable(true);
        tile.setFocusable(true);

        LinearLayout iconBox = new LinearLayout(activity);
        iconBox.setGravity(Gravity.CENTER);
        iconBox.setBackground(Ui.background(background, Color.TRANSPARENT, 3, activity));
        ImageView image = new ImageView(activity);
        image.setImageResource(icon);
        image.setColorFilter(accent);
        int iconBoxSize = narrow ? 38 : 42;
        iconBox.addView(image, new LinearLayout.LayoutParams(Ui.dp(activity, narrow ? 20 : 22), Ui.dp(activity, narrow ? 20 : 22)));
        TextView badge = Ui.badge(activity, number, accent, background);

        if (narrow) {
            tile.setOrientation(LinearLayout.HORIZONTAL);
            tile.setGravity(Gravity.CENTER_VERTICAL);
            tile.addView(iconBox, new LinearLayout.LayoutParams(Ui.dp(activity, iconBoxSize), Ui.dp(activity, iconBoxSize)));
            LinearLayout copy = Ui.column(activity);
            copy.setPadding(Ui.dp(activity, 10), 0, Ui.dp(activity, 6), 0);
            copy.addView(Ui.heading(activity, name, 15));
            TextView subtitle = Ui.text(activity, detail, 11, Ui.MUTED);
            subtitle.setMaxLines(2);
            subtitle.setPadding(0, Ui.dp(activity, 3), 0, 0);
            copy.addView(subtitle);
            tile.addView(copy, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            tile.addView(badge);
        } else {
            LinearLayout top = Ui.row(activity);
            top.addView(iconBox, new LinearLayout.LayoutParams(Ui.dp(activity, iconBoxSize), Ui.dp(activity, iconBoxSize)));
            LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            badgeParams.gravity = Gravity.TOP;
            badgeParams.leftMargin = Ui.dp(activity, 8);
            top.addView(badge, badgeParams);
            tile.addView(top);

            TextView title = Ui.heading(activity, name, 16);
            title.setPadding(0, Ui.dp(activity, 13), 0, Ui.dp(activity, 5));
            tile.addView(title);
            TextView subtitle = Ui.text(activity, detail, 12, Ui.MUTED);
            subtitle.setMaxLines(2);
            tile.addView(subtitle);
        }

        GridLayout.LayoutParams params = new GridLayout.LayoutParams();
        params.width = 0;
        params.height = ViewGroup.LayoutParams.WRAP_CONTENT;
        params.columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f);
        params.setMargins(
            narrow || grid.getChildCount() % 2 == 0 ? 0 : Ui.dp(activity, 5),
            Ui.dp(activity, 5),
            narrow ? 0 : (grid.getChildCount() % 2 == 0 ? Ui.dp(activity, 5) : 0),
            Ui.dp(activity, 5)
        );
        grid.addView(tile, params);
    }
}
