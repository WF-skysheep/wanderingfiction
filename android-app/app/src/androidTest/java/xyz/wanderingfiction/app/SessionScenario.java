package xyz.wanderingfiction.app;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.action.ViewActions.replaceText;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.matcher.ViewMatchers.withHint;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

import android.content.Context;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.TextView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.After;
import org.junit.Before;

import java.util.function.Predicate;

public abstract class SessionScenario {
    static final String GATE = "绑定主流邮箱以继续使用";
    static final String EDITOR = "接着引文往下写…";
    final WfTestRunner.Fixture server = new WfTestRunner.Fixture();
    ActivityScenario<MainActivity> scenario;
    Context app;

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

    void launch() {
        scenario = ActivityScenario.launch(MainActivity.class);
        await("首页加载", a -> a.currentScreenForAssistant() != null);
    }

    void await(String label, Predicate<MainActivity> ready) {
        long deadline = SystemClock.uptimeMillis() + 10000;
        boolean[] result = {false};
        do {
            scenario.onActivity(a -> result[0] = ready.test(a));
            if (result[0]) return;
            SystemClock.sleep(30);
        } while (SystemClock.uptimeMillis() < deadline);
        fail("等待超时 " + label);
    }

    static TextView find(View v, String label) {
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

    static TextView find(MainActivity a, String label) {
        return find(a.getWindow().getDecorView(), label);
    }

    void login() {
        loginFrom("登录或注册");
    }

    void loginFrom(String button) {
        scenario.onActivity(a -> assertTrue(find(a, button).performClick()));
        onView(withHint("用户名或已绑定邮箱")).inRoot(isDialog()).perform(replaceText(server.id));
        onView(withHint("密码（至少 6 位）")).inRoot(isDialog()).perform(replaceText("fixture"));
        onView(withText("登录")).inRoot(isDialog()).perform(click());
        await("登录", a -> server.id.equals(a.session().id));
    }

    void logout() {
        scenario.onActivity(MainActivity::logout);
        await("退出登录", a -> !a.isLoggedIn() && !a.api().hasSession());
    }

}
