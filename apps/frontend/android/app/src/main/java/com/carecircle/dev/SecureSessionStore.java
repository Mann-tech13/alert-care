package com.carecircle.dev;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SecureSessionStore {
    private static final String ALIAS = "carecircle_session_v1";
    private static final String RECORD = "session";
    private final SharedPreferences storage;

    SecureSessionStore(Context context) {
        storage = context.getSharedPreferences("carecircle_protected", Context.MODE_PRIVATE);
    }

    private KeyStore store() throws Exception {
        KeyStore keystore = KeyStore.getInstance("AndroidKeyStore");
        keystore.load(null);
        return keystore;
    }

    private SecretKey key(boolean create) throws Exception {
        SecretKey key = (SecretKey) store().getKey(ALIAS, null);
        if (key != null || !create) return key;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return generator.generateKey();
    }

    synchronized String load() throws Exception {
        String entry = storage.getString(RECORD, null);
        if (entry == null) return null;
        try {
            byte[] data = Base64.decode(entry, Base64.NO_WRAP);
            if (data.length < 29 || data[0] != 1) throw new GeneralSecurityException();
            SecretKey key = key(false);
            if (key == null) throw new GeneralSecurityException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, data, 1, 12));
            cipher.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(data, 13, data.length - 13), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException error) {
            clear();
            return null;
        }
    }

    synchronized void replace(String value) throws Exception {
        if (value == null || value.length() > 2048) throw new GeneralSecurityException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(ALIAS.getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        if (iv.length != 12) throw new GeneralSecurityException();
        byte[] envelope = ByteBuffer.allocate(1 + iv.length + encrypted.length).put((byte) 1).put(iv).put(encrypted).array();
        if (!storage.edit().putString(RECORD, Base64.encodeToString(envelope, Base64.NO_WRAP)).commit()) {
            throw new GeneralSecurityException();
        }
    }

    synchronized void clear() throws Exception {
        store().deleteEntry(ALIAS);
        if (!storage.edit().remove(RECORD).commit()) throw new GeneralSecurityException();
    }
}
