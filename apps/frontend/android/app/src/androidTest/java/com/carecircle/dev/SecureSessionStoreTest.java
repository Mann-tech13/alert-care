package com.carecircle.dev;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import android.content.Context;
import android.content.SharedPreferences;
import androidx.test.platform.app.InstrumentationRegistry;
import java.security.KeyStore;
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

    @Test public void discardsCorruptedRecordsAndRecordsWithMissingKeys() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SharedPreferences preferences = context.getSharedPreferences("carecircle_protected", Context.MODE_PRIVATE);
        SecureSessionStore store = new SecureSessionStore(context);
        store.clear();
        try {
            store.replace("synthetic record before corruption");
            preferences.edit().putString("session", "invalid envelope").commit();
            assertNull(store.load());
            assertFalse(preferences.contains("session"));

            store.replace("synthetic record without key");
            KeyStore keystore = KeyStore.getInstance("AndroidKeyStore");
            keystore.load(null);
            keystore.deleteEntry("carecircle_session_v1");
            assertNull(store.load());
            assertFalse(preferences.contains("session"));
        } finally {
            store.clear();
        }
    }
}
