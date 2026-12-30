package xyz.wanderingfiction.app;

import android.app.Application;
import android.content.Context;

import androidx.test.runner.AndroidJUnitRunner;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** All requests, including app updates, terminate inside the instrumented test process. */
public final class WfTestRunner extends AndroidJUnitRunner {
    @Override public Application newApplication(ClassLoader loader, String name, Context context)
        throws InstantiationException, IllegalAccessException, ClassNotFoundException {
        return super.newApplication(loader, FixtureApp.class.getName(), context);
    }

    public static final class FixtureApp extends Application implements ApiClient.ConnectionFactory {
        volatile Fixture server;

        @Override public HttpURLConnection open(URL url) {
            return new Reply(url, server);
        }
    }

    static final class Fixture {
        volatile String id = "writer";
        volatile boolean admin;
        final AdminFixture center = new AdminFixture();
        volatile boolean bound;
        final AtomicInteger practice = new AtomicInteger();
        final AtomicInteger projects = new AtomicInteger();
        final AtomicInteger adminReads = new AtomicInteger();
        final AtomicInteger writes = new AtomicInteger();
        final CountDownLatch started = new CountDownLatch(3);
        final CountDownLatch release = new CountDownLatch(1);
        final CountDownLatch completed = new CountDownLatch(3);

        JSONObject user() {
            return ScreenTools.json("id", id, "username", id, "role", admin ? "admin" : "user",
                "emailBound", bound);
        }
    }

    private static final class Reply extends HttpURLConnection {
        final Fixture server;
        final ByteArrayOutputStream request = new ByteArrayOutputStream();
        final String path;
        String cookie;
        JSONObject response = new JSONObject();

        Reply(URL url, Fixture server) {
            super(url);
            this.server = server;
            path = url.getPath().replaceFirst("^/wf/api/", "/");
        }

        @Override public int getResponseCode() throws IOException {
            boolean signedIn = ("wf_sid=fixture-" + server.id).equals(getRequestProperty("Cookie"));
            boolean required = !server.admin && !server.bound;
            try {
                JSONObject body = request.size() == 0 ? new JSONObject() : new JSONObject(request.toString("UTF-8"));
                if (path.startsWith("/photos/")) return getRequestProperty("Cookie") == null ? 404 : 400;
                if (path.startsWith("/admin/") || path.startsWith("/public/stories")
                    || path.startsWith("/projects/story/collaboration") || path.startsWith("/continuations/")) {
                    if (!signedIn || !server.admin) return 403;
                    if ("DELETE".equals(method) && (request.size() == 0
                        || !String.valueOf(getRequestProperty("Content-Type")).startsWith("application/json"))) return 415;
                    if ("GET".equals(method)) server.adminReads.incrementAndGet();
                    response = server.center.reply(path, method, url.getQuery(), body);
                    return server.center.stale && !"GET".equals(method) ? 409 : 200;
                }
                switch (path) {
                    case "/auth/me":
                        response = signedIn ? ScreenTools.json("loggedIn", true, "user", server.user(),
                            "emailBindRequired", required, "canManageRoles", server.admin && server.center.canManageRoles,
                            "ban", server.center.banned ? ScreenTools.json("reason", "test") : JSONObject.NULL)
                            : ScreenTools.json("loggedIn", false);
                        break;
                    case "/auth/login":
                        if (!server.id.equals(body.optString("username")) || !"fixture".equals(body.optString("password"))) return 401;
                        cookie = "wf_sid=fixture-" + server.id + "; Path=/";
                        response = ScreenTools.json("user", server.user(), "emailBindRequired", required);
                        break;
                    case "/auth/logout":
                        cookie = "wf_sid=; Max-Age=0; Path=/";
                        break;
                    case "/auth/email/bind":
                        if (!signedIn || !"writer@example.test".equals(body.optString("email"))
                            || !"123456".equals(body.optString("emailCode"))) return 400;
                        server.bound = true;
                        break;
                    case "/downloads/android-release.json":
                        if (getRequestProperty("Cookie") != null) return 400;
                        response = ScreenTools.json("versionCode", 1, "versionName", "fixture");
                        break;
                    case "/practice/home":
                        server.practice.incrementAndGet();
                        if (!signedIn || required) return 403;
                        break;
                    case "/projects":
                        if (!signedIn) return 401;
                        server.projects.incrementAndGet();
                        if (required) {
                            response = ScreenTools.json("code", "EMAIL_BIND_REQUIRED");
                            return 403;
                        }
                        break;
                    case "/practice/prompts/today":
                        if (!signedIn || required) return 403;
                        response = ScreenTools.json("prompt", ScreenTools.json("id", "today", "title", "测试题"),
                            "session", new JSONObject());
                        break;
                    case "/writing-drafts/opening":
                    case "/projects/story/draft":
                    case "/practice/prompts/today/draft":
                        if ("GET".equals(method)) break;
                        server.writes.incrementAndGet();
                        break;
                    case "/delayed":
                        server.started.countDown();
                        if (!server.release.await(20, TimeUnit.SECONDS)) throw new IOException("fixture timeout");
                        cookie = "wf_sid=; Max-Age=0; Path=/";
                        response = ScreenTools.json("code", "EMAIL_BIND_REQUIRED");
                        return 403;
                }
                return 200;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException(e);
            } catch (JSONException e) {
                throw new IOException(e);
            }
        }

        @Override public String getHeaderFieldKey(int i) { return i == 1 && cookie != null ? "Set-Cookie" : null; }
        @Override public String getHeaderField(int i) { return i == 1 ? cookie : null; }
        @Override public Map<String, List<String>> getHeaderFields() { return Collections.emptyMap(); }
        @Override public OutputStream getOutputStream() { return request; }
        @Override public InputStream getInputStream() {
            return new ByteArrayInputStream(response.toString().getBytes(StandardCharsets.UTF_8));
        }
        @Override public InputStream getErrorStream() { return getInputStream(); }
        @Override public void connect() {}
        @Override public boolean usingProxy() { return false; }
        @Override public void disconnect() {
            if (path.equals("/delayed")) server.completed.countDown();
        }
    }
}
