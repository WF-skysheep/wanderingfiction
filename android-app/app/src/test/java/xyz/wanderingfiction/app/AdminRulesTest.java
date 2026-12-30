package xyz.wanderingfiction.app;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

public class AdminRulesTest {
    @Test public void aBannedOrUnverifiedSessionNeverGetsAdminTools() {
        JSONObject admin = ScreenTools.json("id", "user", "role", "admin");
        assertFalse(AccountSession.fromMe(ScreenTools.json("loggedIn", true, "user", admin, "ban",
            ScreenTools.json("reason", "test"))).isAdmin());
        assertFalse(AccountSession.fromMe(ScreenTools.json("user", admin)).isAdmin());
        assertTrue(AccountSession.fromMe(ScreenTools.json("loggedIn", true, "user", admin, "ban", JSONObject.NULL)).isAdmin());
    }

    @Test public void balanceChangesMustBeNonzeroBoundedIntegersAndNeverOverdraw() {
        assertEquals(-11, AdminAccounts.validDelta("-11", 11));
        assertEquals(100000, AdminAccounts.validDelta("100000", 0));
        assertEquals(-100000, AdminAccounts.validDelta("-100000", 100000));
        for (String invalid : new String[]{"", "0", "0.5", "-12", "100001", "-100001", "2147483648", "-2147483648"}) {
            assertEquals(0, AdminAccounts.validDelta(invalid, 11));
        }
    }

    @Test public void revisionPreviewUsesCodePointsAndIsBoundedAroundFirstChange() {
        String start = "🌊".repeat(130);
        String end = "尾".repeat(150);
        String preview = AdminContent.preview(start + "🍎" + end, start + "🍐" + end);
        assertTrue(preview.contains("…" + "🌊".repeat(24) + "🍎"));
        assertTrue(preview.contains("…" + "🌊".repeat(24) + "🍐"));
        assertFalse(preview.contains("尾".repeat(90)));
        assertTrue(AdminContent.preview("甲", "甲乙").contains("甲乙"));
    }

    @Test public void auditSeparatesEditorialActionsAndPreservesRestrictionSemantics() {
        assertEquals("精选", AdminAudit.classify("set_editorial_pick", "project"));
        assertEquals("通知", AdminAudit.classify("send_message", "user"));
        assertEquals("修订正文", AdminAudit.actionName("revise_continuation"));
        assertEquals("永久", AdminAudit.format(ScreenTools.json("hours", JSONObject.NULL), "hours"));
        assertEquals("已解除", AdminAudit.format(ScreenTools.json("hours", 0), "hours"));
        assertEquals("长椅", AdminEditorial.photoName("bench"));
    }
}
