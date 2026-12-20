package com.carecircle.dev;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.RingtoneManager;

public final class CareCircleApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        create(manager, true, true);
        create(manager, true, false);
        create(manager, false, true);
        create(manager, false, false);
    }

    private void create(NotificationManager manager, boolean sound, boolean vibration) {
        String id = "carecircle_" + (sound ? "sound" : "silent") + "_" + (vibration ? "vibrate" : "steady");
        if (manager.getNotificationChannel(id) != null) return;
        String label = (sound ? "Reminders with sound" : "Silent reminders") + (vibration ? " and vibration" : "");
        NotificationChannel channel = new NotificationChannel(id, label, NotificationManager.IMPORTANCE_DEFAULT);
        channel.setSound(sound ? RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) : null,
            new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION).build());
        channel.enableVibration(vibration);
        channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }
}
