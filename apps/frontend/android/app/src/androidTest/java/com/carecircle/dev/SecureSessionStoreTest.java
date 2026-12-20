package com.carecircle.dev;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import android.content.Context;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;

public final class SecureSessionStoreTest {
    @Test public void storesOneEncryptedRecordAndClearsIt() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SecureSessionStore store = new SecureSessionStore(context);
        store.clear();
        try {
            store.replace("synthetic session record");
            assertEquals("synthetic session record", new SecureSessionStore(context).load());
            String stored = context.getSharedPreferences("carecircle_protected", Context.MODE_PRIVATE).getString("session", "");
            assertFalse(stored.contains("synthetic"));
            store.replace("refresh-in-progress");
            assertEquals("refresh-in-progress", new SecureSessionStore(context).load());
        } finally {
            store.clear();
        }
        assertNull(store.load());
    }
}
