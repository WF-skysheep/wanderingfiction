package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.graphics.drawable.InsetDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;

/** One authenticated surface for all moderation tools. History holds navigation, never server rows. */
public final class NovelAdminScreen implements AppScreen {
    enum Section {
        HOME("运营概览"), USERS("账号管理"), SUPPORT("反馈与申诉"), PROJECTS("作品与团队"),
        COMMENTS("评论审核"), PICKS("编辑精选"), NOTICES("公告与群发"), AUDIT("操作记录"),
        LINES("已发布正文"), TEAM("创作团队"), THREAD("反馈详情"), FEATURE("精选设置");

        final String label;
        Section(String label) { this.label = label; }
    }

    static final class Route {
        final Section section;
        final String id;
        final String title;
        String query = "";
        String filter = "";
        String anchor = "";
        String expanded = "";
        int page;
        int scroll;

        Route(Section section) { this(section, "", ""); }

        Route(Section section, String id, String title) {
            this.section = section;
            this.id = id;
            this.title = title;
        }

        void reset(int next) {
            page = Math.max(0, next);
            scroll = 0;
            anchor = "";
            expanded = "";
        }
    }

    final MainActivity activity;
    final String owner;
    boolean canManageRoles;
    private final ArrayDeque<Route> back = new ArrayDeque<>();
    private final ArrayList<AlertDialog> dialogs = new ArrayList<>();
    private Route route = new Route(Section.HOME);
    private FrameLayout host;
    private ScrollView scroll;
    private AdminPage page;
    private boolean hidden;
    private int check;

    public NovelAdminScreen(MainActivity activity) {
        this.activity = activity;
        owner = activity.session().id;
    }

    @Override public String title() { return "管理中心"; }
    @Override public String navSection() { return NAV_PROFILE; }
    @Override public String assistantPath() { return "/admin.html"; }

    @Override public View createView() {
        host = new FrameLayout(activity);
        verify();
        return host;
    }

    private boolean active() {
        return !hidden && !activity.isFinishing() && !activity.isDestroyed()
            && activity.currentScreenForAssistant() == this
            && activity.isAdmin() && activity.session().ownsWorkspace(owner);
    }

    boolean current(AdminPage candidate) { return page == candidate && active(); }

    AlertDialog.Builder dialog(String title) {
        int style = Ui.isLightTheme() ? android.R.style.Theme_Material_Light_Dialog_Alert
            : android.R.style.Theme_Material_Dialog_Alert;
        TextView header = Ui.heading(activity, title, 19);
        int inset = Ui.dp(activity, 20);
        header.setPadding(inset, inset, inset, Ui.dp(activity, 12));
        return new AlertDialog.Builder(activity, style).setCustomTitle(header);
    }

    void show(AlertDialog dialog) {
        if (!active()) return;
        AlertDialog previous = dialogs.isEmpty() ? null : dialogs.get(dialogs.size() - 1);
        if (previous != null) previous.hide();
        dialogs.add(dialog);
        dialog.setOnDismissListener(event -> {
            dialogs.remove(dialog);
            if (active() && previous != null && dialogs.contains(previous)) previous.show();
        });
        dialog.show();
        if (dialog.getWindow() != null) {
            dialog.getWindow().setBackgroundDrawable(new InsetDrawable(
                Ui.background(Ui.SURFACE, Ui.BORDER_STRONG, 10, activity), Ui.dp(activity, 12)));
        }
        Button yes = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        if (yes != null) yes.setTextColor(Ui.PRIMARY_INK);
        Button no = dialog.getButton(AlertDialog.BUTTON_NEGATIVE);
        if (no != null) no.setTextColor(Ui.TEXT);
    }

    private void clear() {
        page = null;
        scroll = null;
        for (AlertDialog dialog : new ArrayList<>(dialogs)) dialog.dismiss();
        dialogs.clear();
        if (host != null) host.removeAllViews();
    }

    @Override public void onHidden() {
        if (scroll != null) route.scroll = scroll.getScrollY();
        hidden = true;
        check++;
        clear();
    }

    @Override public void onForeground() {
        if (hidden) verify();
    }

    private void verify() {
        hidden = false;
        clear();
        int ticket = ++check;
        if (!active()) {
            host.addView(Ui.empty(activity, "没有管理权限", "请使用管理员账号登录。"));
            return;
        }
        host.addView(Ui.loading(activity));
        activity.api().get("/auth/me", new ApiClient.JsonCallback() {
            @Override public void onSuccess(JSONObject data) {
                if (ticket != check || !active()) return;
                AccountSession fresh = AccountSession.fromMe(data);
                if (!fresh.isAdmin() || !fresh.id.equals(owner)) {
                    deny();
                    return;
                }
                canManageRoles = data.optBoolean("canManageRoles", false);
                render();
            }

            @Override public void onError(String message, int status) {
                if (ticket != check || !active()) return;
                if (status == 401 || status == 403) {
                    deny();
                    return;
                }
                host.removeAllViews();
                LinearLayout box = Ui.page(activity, 24, 24);
                box.addView(Ui.empty(activity, "无法核对管理权限", message));
                Button retry = Ui.button(activity, "重新验证", true);
                retry.setOnClickListener(v -> verify());
                box.addView(retry);
                host.addView(box);
            }
        });
    }

    void deny() {
        check++;
        clear();
        Ui.toast(activity, "管理权限已变化，请重新核对账号");
        activity.showRoot(new ProfileScreen(activity));
        activity.refreshSession(null);
    }

    private void menu() {
        ArrayList<Section> sections = new ArrayList<>();
        ArrayList<String> labels = new ArrayList<>();
        for (Section item : Section.values()) {
            if (item == Section.LINES) break;
            sections.add(item);
            labels.add(item.label);
        }
        show(dialog("切换栏目")
            .setItems(labels.toArray(new String[0]), (d, i) -> jump(sections.get(i)))
            .setNegativeButton("取消", null).create());
    }

    void jump(Section section) {
        back.clear();
        if (section != Section.HOME) back.push(new Route(Section.HOME));
        route = new Route(section);
        render();
    }

    void open(Route next) {
        if (scroll != null) route.scroll = scroll.getScrollY();
        back.push(route);
        route = next;
        render();
    }

    boolean from(Section section) {
        return !back.isEmpty() && back.peek().section == section;
    }

    void returnTo(Section section) {
        while (!back.isEmpty() && !from(section)) back.pop();
        if (!handleBack()) jump(section);
    }

    @Override public boolean handleBack() {
        if (page == null || back.isEmpty() || !active()) return false;
        route = back.pop();
        render();
        return true;
    }

    void reload() {
        if (scroll != null) route.scroll = scroll.getScrollY();
        render();
    }

    private void render() {
        if (!active()) return;
        clear();
        LinearLayout root = Ui.column(activity);
        LinearLayout bar = Ui.page(activity, 8, 8);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        Button menu = Ui.button(activity, "栏目 ▾", false);
        menu.setOnClickListener(v -> menu());
        bar.addView(menu);
        TextView title = Ui.heading(activity, route.section.label, 17);
        title.setGravity(Gravity.CENTER);
        bar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button refresh = Ui.button(activity, "刷新", false);
        refresh.setOnClickListener(v -> {
            if (scroll != null) route.scroll = scroll.getScrollY();
            verify();
        });
        bar.addView(refresh);
        root.addView(bar);
        root.addView(Ui.divider(activity));
        LinearLayout body = Ui.page(activity, 12, 28);
        scroll = Ui.scroll(activity, body);
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        host.addView(root);
        page = switch (route.section) {
            case HOME, NOTICES, AUDIT -> new AdminOperations(this, route, body);
            case USERS, SUPPORT, THREAD -> new AdminAccounts(this, route, body);
            case PROJECTS, TEAM -> new AdminProjects(this, route, body);
            case COMMENTS, LINES -> new AdminContent(this, route, body);
            case PICKS, FEATURE -> new AdminEditorial(this, route, body);
        };
        page.load();
    }

    void moveTo(View target) {
        ScrollView container = scroll;
        container.post(() -> {
            if (container != scroll) return;
            int y = route.scroll;
            if (target != null && target.isAttachedToWindow()) {
                int[] position = new int[2];
                int[] origin = new int[2];
                target.getLocationInWindow(position);
                container.getLocationInWindow(origin);
                y = container.getScrollY() + position[1] - origin[1] - Ui.dp(activity, 8);
            }
            container.scrollTo(0, Math.max(0, y));
        });
    }

    void goTo(int number) {
        route.reset(number);
        render();
    }
}
