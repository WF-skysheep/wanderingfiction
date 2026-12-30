package xyz.wanderingfiction.app;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.action.ViewActions.replaceText;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.withHint;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import androidx.lifecycle.Lifecycle;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Test;

public class AdminFlowTest extends SessionScenario {
    final AdminFixture api = server.center;

    @After public void checkRoutes() {
        assertEquals(0, api.unexpected.get());
    }

    void start() {
        server.admin = true;
        login();
        tap("我的");
        tap("管理中心");
        waitFor("今日概况");
    }

    void waitFor(String label) {
        await(label, a -> find(a, label) != null);
    }

    void tap(String label) {
        waitFor(label);
        scenario.onActivity(a -> {
            TextView view = find(a, label);
            assertNotNull(label, view);
            assertTrue(label, view.isEnabled());
            assertTrue(label, view.performClick());
        });
    }

    private EditText field(View view, String hint) {
        if (!view.isShown()) return null;
        if (view instanceof EditText edit && hint.contentEquals(edit.getHint())) return edit;
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) {
                EditText result = field(group.getChildAt(i), hint);
                if (result != null) return result;
            }
        }
        return null;
    }

    void type(String hint, String text) {
        await(hint, a -> field(a.getWindow().getDecorView(), hint) != null);
        scenario.onActivity(a -> field(a.getWindow().getDecorView(), hint).setText(text));
    }

    void absent(String label) {
        scenario.onActivity(a -> assertNull(label, find(a, label)));
    }

    void dialog(String label) {
        onView(withText(label)).inRoot(isDialog()).perform(click());
    }

    void input(String hint, String value) {
        onView(withHint(hint)).inRoot(isDialog()).perform(replaceText(value));
    }

    void back() {
        scenario.onActivity(MainActivity::navigateBack);
    }

    JSONObject sent(String endpoint) {
        await(endpoint, a -> api.submitted.get() > 0 && api.lastPath.equals(endpoint));
        return api.payload;
    }

    @Test public void overviewRoutesAndDelegatedRolesAreScoped() {
        api.canManageRoles = false;
        start();
        waitFor("站内任命   /   2 位管理员   ·   42 部接力   ·   386 段");
        tap("近 30 天");
        tap("浏览量");
        tap("前一天");
        waitFor("2026-12-29    浏览量  261");
        tap("每日明细");
        dialog("关闭");
        tap("账号管理");
        tap("管理账号");
        waitFor("发消息");
        absent("任命管理员");
        absent("撤销管理员");
        tap("禁言");
        dialog("取消");
        assertEquals(0, api.submitted.get());
        back();
        tap("操作记录");
        waitFor("核对错字");
        tap("操作详情");
        type("操作、管理员、对象或理由", "错字");
        tap("搜索");
        waitFor("最近 2 条记录  ·  匹配 1 条");
        absent("移除评论");
    }

    @Test public void roleProtectionAndInkConfirmationUseLoadedBalance() {
        start();
        tap("账号管理");
        tap("管理账号");
        waitFor("任命管理员");
        tap("调整墨滴");
        input("调整数量，扣除填负数", "-6");
        input("处理理由（对方可见）", "核对");
        dialog("继续");
        dialog("取消");
        assertEquals(0, api.submitted.get());
        dialog("继续");
        dialog("确认调整墨滴");
        JSONObject change = sent("/admin/users/guest/ink");
        assertEquals(42, change.optInt("expectedBalance"));
        assertEquals(-6, change.optInt("delta"));
        assertEquals("核对", change.optString("reason"));
        assertEquals(1, api.submitted.get());
    }

    @Test public void postResumeRoleLossClosesToolsAndPendingForms() {
        start();
        tap("账号管理");
        tap("管理账号");
        tap("任命管理员");
        scenario.moveToState(Lifecycle.State.CREATED);
        server.admin = false;
        server.bound = true;
        scenario.moveToState(Lifecycle.State.RESUMED);
        await("重新确认权限", a -> !a.isAdmin() && !(a.currentScreenForAssistant() instanceof NovelAdminScreen));
        tap("我的");
        absent("管理中心");
        assertEquals(0, api.submitted.get());
    }

    @Test public void linkToCommentVerifiesImmutableIdAndRestoresSearch() {
        start();
        tap("评论审核");
        type("评论、用户名或书名", "测试");
        tap("搜索");
        tap("查看作品正文");
        waitFor("评论所在段落");
        assertTrue(api.lastQuery.contains("offset=12"));
        tap("返回原评论");
        waitFor("原评论");
        scenario.onActivity(a -> assertEquals("测试", find(a, "评论、用户名或书名").getText().toString()));
        api.replaced = true;
        tap("查看作品正文");
        waitFor("对应段落已变动");
        absent("修订正文");
        absent("删除段落");
        assertEquals(0, api.submitted.get());
    }

    @Test public void revisionSendsOnlyPublishedIdContentReasonAndBaseVersion() {
        start();
        tap("评论审核");
        tap("查看作品正文");
        tap("修订正文");
        input("已发布正文", "本段修订内容");
        input("处理理由（站内读者可见）", "改正错字");
        dialog("继续");
        dialog("确认修订正文");
        JSONObject change = sent("/admin/projects/story/lines/line/revise");
        assertEquals(2, change.optInt("baseRevisionCount"));
        assertEquals("本段修订内容", change.optString("content"));
        assertEquals("改正错字", change.optString("reason"));
        assertEquals(3, change.length());
    }

    @Test public void deletingTheLastPublishedLineUsesJsonEvenWithNoParameters() {
        start();
        tap("评论审核");
        tap("查看作品正文");
        tap("删除段落");
        dialog("确认删除段落");
        assertEquals(0, sent("/continuations/line").length());
        assertEquals("DELETE", api.lastMethod);
    }

    @Test public void projectAndTeamUseContextAndLockVersion() {
        start();
        tap("作品与团队");
        tap("管理作品");
        tap("创作团队");
        waitFor("团队招募");
        absent("移除成员");
        type("搜索受邀作者", "测试");
        tap("查找");
        waitFor("发送邀请");
        waitFor("接受");
        waitFor("拒绝");
        back();
        tap("释放续写权");
        dialog("确认释放续写权");
        assertEquals(17, sent("/admin/projects/story/release-writer").optInt("ifLockVersion"));
    }

    @Test public void supportDoesNotAllowSelfReplyAndConfirmsBothFields() {
        api.own = true;
        start();
        tap("反馈与申诉    3 项待处理");
        tap("查看处理记录");
        waitFor("自己的记录需要其他管理员回复。");
        absent("提交回复");
        api.own = false;
        tap("刷新");
        type("处理意见", "已核对");
        type("处理依据", "接力规则");
        tap("提交回复");
        dialog("确认提交回复");
        JSONObject reply = sent("/admin/support/ticket/reply");
        assertEquals(3, reply.optInt("version"));
        assertEquals("已核对", reply.optString("content"));
        assertEquals("接力规则", reply.optString("basis"));
    }

    @Test public void weeklyEditorialSelectionCarriesWeekAndPublicVersion() {
        start();
        tap("编辑精选");
        tap("精选设置");
        tap("公开原文 · 1 笔");
        waitFor("公开原文内容");
        tap("选入本周");
        dialog("确认选入本周");
        JSONObject pick = sent("/admin/featured/story/columns");
        assertEquals("turn", pick.optString("slot"));
        assertEquals(2, pick.optInt("seq"));
        assertEquals("edition-B", pick.optString("version"));
        assertEquals("2026-12-28", pick.optString("week"));
        assertFalse(pick.optBoolean("remove", true));
    }

    @Test public void broadcastDefaultsToBannerOnlyAndChecksConflicts() {
        start();
        tap("公告与群发");
        type("标题", "测试标题");
        type("正文", "演示通知");
        tap("预览并确认");
        dialog("取消");
        assertEquals(0, api.submitted.get());
        api.stale = true;
        tap("预览并确认");
        dialog("确认发布");
        JSONObject data = sent("/admin/broadcasts");
        assertTrue(data.optBoolean("banner"));
        assertFalse(data.optBoolean("inbox", true));
        assertEquals(158, data.optInt("expectedUsers"));
        assertTrue(data.has("expectedBanner") && data.isNull("expectedBanner"));
        assertEquals(36, data.optString("id").length());
        dialog("刷新数据");
        waitFor("发布通知");
        assertEquals(1, api.submitted.get());
    }
}
