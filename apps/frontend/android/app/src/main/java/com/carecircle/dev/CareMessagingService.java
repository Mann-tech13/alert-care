package com.carecircle.dev;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Arrays;
import java.util.List;

public final class CareMessagingService extends FirebaseMessagingService {
    private static final List<String> CHANNELS = Arrays.asList("carecircle_sound_vibrate", "carecircle_sound_steady",
        "carecircle_silent_vibrate", "carecircle_silent_steady");

    @Override public void onNewToken(String token) {
        CareNativePlugin.notifyActive("pushChanged");
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        String id = message.getData().get("alertId");
        if (!CareNativePlugin.validAlertId(id)) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        RemoteMessage.Notification received = message.getNotification();
        String channel = received == null ? null : received.getChannelId();
        if (channel == null || !CHANNELS.contains(channel)) channel = "carecircle_silent_steady";
        Intent open = new Intent(this, MainActivity.class).putExtra("alertId", id)
            .setData(Uri.parse("carecircle-notification:" + id))
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(this, channel)
            .setSmallIcon(R.drawable.carecircle_notification)
            .setContentTitle("CareCircle")
            .setContentText("You have a new CareCircle notification.")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setOnlyAlertOnce(true).setContentIntent(tap).build();
        try { manager.notify(id, 0, notification); } catch (SecurityException ignored) { /* Permission may change during delivery. */ }
        CareNativePlugin.notifyActive("pushChanged");
    }
}
