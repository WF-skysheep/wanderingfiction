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
        return "六个功能";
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
        page.addView(Ui.heading(activity, "六个功能，一条路径", 23));
        TextView detail = Ui.text(
            activity,
            Ui.isCompact(activity)
                ? "参考 → 设定 → 试演 → 创作 → 行动 → 整理"
                : "图书馆参考 → 世界书设定 → AI 酒馆试演 → 流浪小说创作 → PACA 行动 → 扶正器整理。账号和数据与网站同步。",
            14,
            Ui.MUTED
        );
        detail.setPadding(0, Ui.dp(activity, 7), 0, Ui.dp(activity, 18));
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

        addModule(grid, activity, narrow, compact, "01", "图书馆", "先找一份可用参考",
            R.drawable.ic_library, Ui.SOFT_BLUE, Ui.BLUE,
            () -> activity.navigate(new LibraryScreen(activity)));
        addModule(grid, activity, narrow, compact, "02", "流浪世界书", "把人物、地点和规则连起来",
            R.drawable.ic_world, Color.rgb(239, 235, 246), Color.rgb(103, 70, 138),
            () -> activity.requireLogin(() -> activity.navigate(new WorldbookScreen(activity))));
        addModule(grid, activity, narrow, compact, "03", "AI 角色酒馆", "先和角色、设定聊一遍",
            R.drawable.ic_chat, Ui.SOFT_GOLD, Ui.GOLD, activity::openTavern);
        addModule(grid, activity, narrow, compact, "04", "流浪小说", "把设定变成可接力的故事",
            R.drawable.ic_story, Ui.SOFT_GREEN, Ui.PRIMARY,
            () -> activity.requireLogin(() -> activity.navigate(new NovelScreen(activity))));
        addModule(grid, activity, narrow, compact, "05", "PACA", "把创作任务变成今天的行动",
            R.drawable.ic_timer, Ui.SOFT_RED, Ui.RED,
            () -> activity.requireLogin(() -> activity.navigate(new PacaScreen(activity))));
        addModule(grid, activity, narrow, compact, "06", "极简扶正器", "完成后把生活空间收拢",
            R.drawable.ic_keeper, Color.rgb(238, 242, 232), Color.rgb(79, 108, 47),
            () -> activity.requireLogin(() -> activity.navigate(new KeeperScreen(activity))));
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
            Ui.dp(activity, narrow ? 11 : 14),
            Ui.dp(activity, narrow ? 10 : 14),
            Ui.dp(activity, narrow ? 11 : 14),
            Ui.dp(activity, narrow ? 10 : 14)
        );
        tile.setBackground(Ui.background(Ui.SURFACE, Ui.BORDER, 8, activity));
        tile.setMinimumHeight(Ui.dp(activity, narrow ? 72 : (compact ? 138 : 150)));
        tile.setOnClickListener(view -> action.run());
        tile.setClickable(true);
        tile.setFocusable(true);

        LinearLayout iconBox = new LinearLayout(activity);
        iconBox.setGravity(Gravity.CENTER);
        iconBox.setBackground(Ui.background(background, Color.TRANSPARENT, 7, activity));
        ImageView image = new ImageView(activity);
        image.setImageResource(icon);
        image.setColorFilter(accent);
        int iconBoxSize = narrow ? 40 : 44;
        iconBox.addView(image, new LinearLayout.LayoutParams(Ui.dp(activity, narrow ? 22 : 25), Ui.dp(activity, narrow ? 22 : 25)));
        TextView badge = Ui.badge(activity, number, accent, background);

        if (narrow) {
            tile.setOrientation(LinearLayout.HORIZONTAL);
            tile.setGravity(Gravity.CENTER_VERTICAL);
            tile.addView(iconBox, new LinearLayout.LayoutParams(Ui.dp(activity, iconBoxSize), Ui.dp(activity, iconBoxSize)));
            LinearLayout copy = Ui.column(activity);
            copy.setPadding(Ui.dp(activity, 10), 0, Ui.dp(activity, 6), 0);
            copy.addView(Ui.heading(activity, name, 14));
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
            title.setPadding(0, Ui.dp(activity, 14), 0, Ui.dp(activity, 6));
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
