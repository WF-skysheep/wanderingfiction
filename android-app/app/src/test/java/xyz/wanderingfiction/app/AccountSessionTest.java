package xyz.wanderingfiction.app;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class AccountSessionTest {
    private static JSONObject payload(String id, String role, boolean bound, boolean required) throws Exception {
        return new JSONObject().put("loggedIn", true)
            .put("user", new JSONObject().put("id", id).put("role", role).put("emailBound", bound))
            .put("emailBindRequired", required);
    }

    @Test public void loginAndRestoredAdminKeepTheActualEmailState() throws Exception {
        JSONObject data = payload("a", "admin", false, false);
        AccountSession restored = AccountSession.fromMe(data);
        data.remove("loggedIn");
        AccountSession login = AccountSession.fromLogin(data);
        for (AccountSession state : new AccountSession[]{login, restored}) {
            assertTrue(state.canUseWorkspace());
            assertTrue(state.isAdmin());
            assertFalse(state.bindingRequired);
            assertFalse(state.user.getBoolean("emailBound"));
        }
    }

    @Test public void bindingBlocksDataAndDraftsUntilConfirmed() throws Exception {
        AccountSession blocked = AccountSession.fromLogin(payload("u", "user", false, true));
        assertTrue(blocked.bindingRequired);
        assertFalse(blocked.canUseWorkspace());
        assertThrows(IllegalStateException.class, () -> blocked.practiceDraftKey("today"));
        AccountSession bound = AccountSession.fromMe(payload("u", "user", true, false));
        assertTrue(bound.canUseWorkspace());
        assertFalse(bound.isAdmin());
        assertEquals("u:today", bound.practiceDraftKey("today"));
    }

    @Test public void sessionRefreshHonorsRoleChange() throws Exception {
        AccountSession admin = AccountSession.fromLogin(payload("a", "admin", false, false));
        AccountSession demoted = AccountSession.fromMe(payload("a", "user", false, true));
        assertEquals(admin.id, demoted.id);
        assertFalse(demoted.isAdmin());
        assertTrue(demoted.bindingRequired);
        assertFalse(demoted.canUseWorkspace());
    }

    @Test public void serverDecisionOverridesCachedRoleAndEmail() throws Exception {
        AccountSession admin = AccountSession.fromLogin(payload("a", "admin", false, false));
        AccountSession blocked = admin.requireBinding();
        assertTrue(blocked.bindingRequired);
        assertFalse(blocked.isAdmin());
        assertSame(blocked, blocked.requireBinding());
        assertFalse(AccountSession.fromMe(payload("a", "admin", true, true)).canUseWorkspace());
        assertTrue(AccountSession.fromMe(payload("u", "user", false, false)).canUseWorkspace());
    }

    @Test public void guestCannotInheritAnOldSessionOrDraft() throws Exception {
        JSONObject data = payload("a", "admin", false, false).put("loggedIn", false);
        AccountSession guest = AccountSession.fromMe(data);
        assertSame(AccountSession.GUEST, guest);
        assertNull(guest.user);
        assertFalse(guest.isAdmin());
        assertFalse(guest.requireBinding().bindingRequired);
        assertThrows(IllegalStateException.class, () -> guest.practiceDraftKey("today"));
    }

    @Test public void missingAccountIsNotAnActiveSession() throws Exception {
        assertSame(AccountSession.GUEST, AccountSession.fromLogin(new JSONObject()));
        assertSame(AccountSession.GUEST, AccountSession.fromMe(payload("", "admin", true, false)));
        assertSame(AccountSession.GUEST, AccountSession.fromLogin(payload(null, "user", false, true)));
    }

    @Test public void sharedPromptsKeepSeparateDraftsAndLegacyKeys() throws Exception {
        AccountSession first = AccountSession.fromMe(payload("a", "admin", false, false));
        AccountSession second = AccountSession.fromMe(payload("b", "user", true, false));
        assertEquals("a:today", first.practiceDraftKey("today"));
        assertNotEquals(first.practiceDraftKey("today"), second.practiceDraftKey("today"));
        assertNotEquals(first.practiceDraftKey("today"), first.practiceDraftKey("other"));
        assertThrows(IllegalStateException.class, () -> first.practiceDraftKey(""));
    }
}
