package xyz.wanderingfiction.app;

import org.json.JSONObject;

/** 登录与恢复会话共用服务端的绑定决定，不能用是否填写过邮箱推断权限。 */
final class AccountSession {
    static final AccountSession GUEST = new AccountSession(null, false, false);

    final JSONObject user;
    final String id;
    final boolean bindingRequired;

    private final boolean banned;

    private AccountSession(JSONObject user, boolean bindingRequired, boolean banned) {
        this.banned = banned;
        this.user = user;
        this.id = user == null ? "" : user.optString("id", "");
        this.bindingRequired = user != null && bindingRequired;
    }

    static AccountSession fromLogin(JSONObject response) {
        JSONObject user = response.optJSONObject("user");
        if (user == null || user.isNull("id") || user.optString("id").isEmpty()) return GUEST;
        return new AccountSession(user, response.optBoolean("emailBindRequired", false),
            response.optJSONObject("ban") != null);
    }

    static AccountSession fromMe(JSONObject response) {
        return response.optBoolean("loggedIn") ? fromLogin(response) : GUEST;
    }

    AccountSession requireBinding() {
        return user == null || bindingRequired ? this : new AccountSession(user, true, banned);
    }

    boolean canUseWorkspace() {
        return user != null && !bindingRequired;
    }

    boolean ownsWorkspace(String ownerId) {
        return canUseWorkspace() && id.equals(ownerId);
    }

    boolean isAdmin() {
        return canUseWorkspace() && !banned && "admin".equals(user.optString("role"));
    }

    String practiceDraftKey(String promptId) {
        if (!canUseWorkspace() || promptId == null || promptId.isEmpty()) {
            throw new IllegalStateException("练笔草稿需要当前账号和题目");
        }
        return id + ":" + promptId;
    }
}
