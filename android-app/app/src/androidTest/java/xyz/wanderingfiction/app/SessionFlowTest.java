package xyz.wanderingfiction.app;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.action.ViewActions.replaceText;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.withHint;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;

public class SessionFlowTest {
    private static final String GATE = "绑定主流邮箱以继续使用";
    private static final String EDITOR = "接着引文往下写…";
    private final WfTestRunner.Fixture server = new WfTestRunner.Fixture();
    private ActivityScenario<MainActivity> scenario;
    private Context app;

    @Before public void before() {
        app = InstrumentationRegistry.getInstrumentation().getTargetContext().getApplicationContext();
        assertTrue(app instanceof WfTestRunner.FixtureApp);
        assertEquals("xyz.wanderingfiction.app.debug", app.getPackageName());
        ((WfTestRunner.FixtureApp) app).server = server;
        for (String name : new String[]{"wf_session", "wf_appearance", "wf_updates",
                                      "wf_practice_drafts", "wf_writing_drafts"}) {
            app.getSharedPreferences(name, Context.MODE_PRIVATE).edit().clear().apply();
        }
        launch();
    }

    @After public void after() {
        server.release.countDown();
        if (scenario != null) scenario.close();
    }

    private void launch() {
        scenario = ActivityScenario.launch(MainActivity.class);
        await("首页加载", a -> a.currentScreenForAssistant() != null);
    }

    private void await(String label, Predicate<MainActivity> ready) {
        long deadline = SystemClock.uptimeMillis() + 10000;
        boolean[] result = {false};
        do {
            scenario.onActivity(a -> result[0] = ready.test(a));
            if (result[0]) return;
            SystemClock.sleep(30);
        } while (SystemClock.uptimeMillis() < deadline);
        fail("等待超时 " + label);
    }

    private static TextView find(View v, String label) {
        if (!v.isShown()) return null;
        if (v instanceof EditText field && String.valueOf(field.getHint()).startsWith(label)) return field;
        if (v instanceof TextView text && label.contentEquals(text.getText())) return text;
        if (v instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) {
                TextView match = find(group.getChildAt(i), label);
                if (match != null) return match;
            }
        }
        return null;
    }

    private static TextView find(MainActivity a, String label) {
        return find(a.getWindow().getDecorView(), label);
    }

    private void login() {
        loginFrom("登录或注册");
    }

    private void loginFrom(String button) {
        scenario.onActivity(a -> assertTrue(find(a, button).performClick()));
        onView(withHint("用户名或已绑定邮箱")).inRoot(isDialog()).perform(replaceText(server.id));
        onView(withHint("密码（至少 6 位）")).inRoot(isDialog()).perform(replaceText("fixture"));
        onView(withText("登录")).inRoot(isDialog()).perform(click());
        await("登录", a -> server.id.equals(a.session().id));
    }

    private void logout() {
        scenario.onActivity(MainActivity::logout);
        await("退出登录", a -> !a.isLoggedIn() && !a.api().hasSession());
    }

    private void openAdmin() {
        scenario.onActivity(a -> assertTrue(find(a, "小说").performClick()));
        await("管理入口", a -> find(a, "管理") != null);
        scenario.onActivity(a -> {
            assertTrue(a.isAdmin());
            assertFalse(a.user().optBoolean("emailBound", true));
            assertNull(find(a, GATE));
            assertTrue(find(a, "管理").performClick());
        });
        await("管理页", a -> find(a, "用户") != null && server.adminReads.get() > 0);
    }

    private void bind() {
        scenario.onActivity(a -> {
            find(a, "主流邮箱（").setText("writer@example.test");
            find(a, "6 位邮件验证码").setText("123456");
            assertTrue(find(a, "绑定邮箱并继续").performClick());
        });
        await("绑定完成", a -> a.session().canUseWorkspace() && a.user().optBoolean("emailBound")
            && find(a, "小说") != null && find(a, GATE) == null);
    }

    @Test public void unboundAdminUsesWorkspaceAfterLoginAndRelaunch() {
        server.admin = true;
        login();
        openAdmin();
        int reads = server.adminReads.get();
        scenario.close();
        launch();
        scenario.onActivity(a -> {
            assertTrue(find(a, "我的").performClick());
            assertNotNull(find(a, "未绑定邮箱（管理员可免绑）"));
        });
        openAdmin();
        assertTrue(server.adminReads.get() > reads);
    }

    @Test public void ordinaryUserMustBindBeforeOriginalDestinationOpens() {
        loginFrom("练笔");
        await("邮箱绑定", a -> find(a, GATE) != null);
        scenario.onActivity(a -> {
            assertNull(find(a, "小说"));
            a.navigateBack();
            assertNotNull(find(a, GATE));
            assertEquals(0, server.practice.get());
        });
        bind();
        await("回到练笔页", a -> a.currentScreenForAssistant() instanceof PracticeScreen && server.practice.get() > 0);
        scenario.onActivity(a -> assertTrue(find(a, "小说").performClick()));
        await("普通用户小说页", a -> find(a, "接力广场") != null && server.projects.get() > 0);
        scenario.onActivity(a -> assertNull(find(a, "管理")));
    }

    @Test public void demotionDropsAdminPageAndRechecksBinding() {
        server.admin = true;
        login();
        openAdmin();
        server.admin = false;
        scenario.onActivity(a -> a.refreshSession(null));
        await("角色变更", a -> !a.isAdmin() && find(a, GATE) != null);
        int reads = server.adminReads.get();
        bind();
        scenario.onActivity(a -> assertTrue(a.currentScreenForAssistant() instanceof HomeScreen));
        assertEquals(reads, server.adminReads.get());
    }

    @Test public void businessResponseCanRequireBindingAndLogoutClearsPendingDestination() {
        server.bound = true;
        login();
        server.bound = false;
        scenario.onActivity(a -> assertTrue(find(a, "小说").performClick()));
        await("业务请求触发绑定", a -> find(a, GATE) != null);
        logout();
        loginFrom("练笔");
        await("新登录的绑定页", a -> find(a, GATE) != null);
        scenario.onActivity(a -> assertTrue(find(a, "退出登录 / 切换账号").performClick()));
        await("切换账号", a -> !a.isLoggedIn());
        server.id = "second";
        server.bound = true;
        login();
        assertEquals(0, server.practice.get());
        scenario.onActivity(a -> assertTrue(a.currentScreenForAssistant() instanceof HomeScreen));
    }

    private void practice() {
        scenario.onActivity(a -> a.showRoot(new PracticeScreen.PracticeSessionScreen(a, "today")));
        await("练笔编辑器", a -> find(a, EDITOR) != null);
    }

    @Test public void practiceDraftIsRestoredOnlyForItsOwner() {
        server.bound = true;
        login();
        practice();
        TextView[] old = new TextView[1];
        scenario.onActivity(a -> {
            old[0] = find(a, EDITOR);
            old[0].setText("第一份草稿");
        });
        logout();
        server.id = "second";
        login();
        practice();
        scenario.onActivity(a -> {
            assertEquals("", find(a, EDITOR).getText().toString());
            find(a, EDITOR).setText("第二份草稿");
            old[0].setText("过期输入");
        });
        SharedPreferences drafts = app.getSharedPreferences(PracticeScreen.DRAFT_PREFERENCES, Context.MODE_PRIVATE);
        assertEquals("第一份草稿", drafts.getString("writer:today", ""));
        assertEquals("第二份草稿", drafts.getString("second:today", ""));
        logout();
        server.id = "writer";
        login();
        practice();
        scenario.onActivity(a -> assertEquals("第一份草稿", find(a, EDITOR).getText().toString()));
    }

    @Test public void oldNovelEditorsSaveLocallyButCannotSyncOrPublishAfterSwitch() throws Exception {
        server.bound = true;
        login();
        NovelScreen.OpeningDraftSession[] opening = new NovelScreen.OpeningDraftSession[1];
        NovelScreen.ContinuationDraftSession[] continuation = new NovelScreen.ContinuationDraftSession[1];
        scenario.onActivity(a -> {
            EditText title = new EditText(a), text = new EditText(a);
            opening[0] = new NovelScreen.OpeningDraftSession(a, title, new EditText(a), new EditText(a),
                new TextView(a), new Button(a), new Button(a), new Button(a), new TextView(a));
            continuation[0] = new NovelScreen.ContinuationDraftSession(a, "story", text, new TextView(a));
            opening[0].start();
            continuation[0].start();
            title.setText("原账号开篇");
            text.setText("原账号续写");
            a.logout();
        });
        await("退出原账号", a -> !a.isLoggedIn());
        server.id = "second";
        login();
        scenario.onActivity(a -> {
            opening[0].close();
            continuation[0].close();
            opening[0].prepareSubmit(() -> fail("不能提交其他账号的开篇"));
            continuation[0].prepareSubmit(() -> fail("不能提交其他账号的续写"));
        });
        SharedPreferences drafts = app.getSharedPreferences("wf_writing_drafts", Context.MODE_PRIVATE);
        assertEquals("原账号开篇", new JSONObject(drafts.getString("opening_writer", "")).getString("title"));
        assertEquals("原账号续写", new JSONObject(drafts.getString("continuation_writer_story", "")).getString("content"));
        assertFalse(drafts.contains("opening_second"));
        assertFalse(drafts.contains("continuation_second_story"));
        assertEquals(0, server.writes.get());
    }

    @Test public void queuedWritesAndLateSessionRepliesCannotFollowAnAccountSwitch() throws Exception {
        server.bound = true;
        login();
        ApiClient queue = new ApiClient(app);
        AtomicInteger stale = new AtomicInteger();
        queue.setEmailBindRequiredListener(stale::incrementAndGet);
        ApiClient.JsonCallback previous = new ApiClient.JsonCallback() {
            @Override public void onSuccess(JSONObject data) { stale.incrementAndGet(); }
            @Override public void onError(String message, int status) { stale.incrementAndGet(); }
        };
        try {
            for (int i = 0; i < 3; i++) queue.get("/delayed", previous);
            assertTrue(server.started.await(5, TimeUnit.SECONDS));
            queue.savePracticeDraft("today", "原账号操作", previous);
            logout();
            server.id = "second";
            login();
            CountDownLatch current = new CountDownLatch(1);
            queue.get("/auth/me", new ApiClient.JsonCallback() {
                @Override public void onSuccess(JSONObject data) {
                    if (server.id.equals(AccountSession.fromMe(data).id)) current.countDown();
                }
                @Override public void onError(String message, int status) { fail(message); }
            });
            server.release.countDown();
            assertTrue(server.completed.await(5, TimeUnit.SECONDS));
            assertTrue(current.await(5, TimeUnit.SECONDS));
            InstrumentationRegistry.getInstrumentation().waitForIdleSync();
            assertEquals(0, stale.get());
            assertEquals(0, server.writes.get());
            assertEquals("wf_sid=fixture-second", queue.getSessionCookie());
        } finally {
            server.release.countDown();
            queue.close();
        }
    }

    @Test public void publicUpdateManifestIsIndependentOfLogin() throws Exception {
        server.bound = true;
        login();
        CountDownLatch received = new CountDownLatch(1);
        scenario.onActivity(a -> a.api().get("https://wanderingfiction.xyz/downloads/android-release.json",
            new ApiClient.JsonCallback() {
                @Override public void onSuccess(JSONObject data) {
                    if ("fixture".equals(data.optString("versionName"))) received.countDown();
                }
                @Override public void onError(String message, int status) { fail(message); }
            }));
        assertTrue(received.await(5, TimeUnit.SECONDS));
        scenario.onActivity(a -> assertTrue(a.api().hasSession()));
    }

    @Test public void effectiveWordCounterIgnoresWhitespaceAndUpdatesLive() {
        scenario.onActivity(a -> {
            EditText field = new EditText(a);
            TextView counter = Ui.attachEffectiveWordCounter(a, field);
            field.setText("　第一 行\n第二行\t！ ");
            assertEquals("7 / 12000 字（不含空白）", counter.getText().toString());
            field.setText("");
            assertEquals("0 / 12000 字（不含空白）", counter.getText().toString());
        });
    }
}
