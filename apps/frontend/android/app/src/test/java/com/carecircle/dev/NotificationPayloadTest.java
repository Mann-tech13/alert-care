package com.carecircle.dev;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public final class NotificationPayloadTest {
    @Test public void acceptsOnlyAnOpaqueAlertId() {
        assertTrue(CareNativePlugin.validAlertId("eb6c2cf4-e259-44ca-90cd-b378b94f059e"));
        assertFalse(CareNativePlugin.validAlertId("https://example.test/redirect"));
        assertFalse(CareNativePlugin.validAlertId("eb6c2cf4-e259-44ca-90cd-b378b94f059e?token=test"));
        assertFalse(CareNativePlugin.validAlertId(null));
    }
}
