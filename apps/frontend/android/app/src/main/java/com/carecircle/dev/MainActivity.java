package com.carecircle.dev;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AlertDialog;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(CareNativePlugin.class);
        super.onCreate(state);
        WebView view = getBridge().getWebView();
        WebSettings settings = view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled(false);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (!view.canGoBack()) { moveTaskToBack(true); return; }
                String url = view.getUrl();
                if (url != null && url.matches(".*(?:/new|/edit|/history/[^/?]+)(?:\\?.*)?$")) {
                    new AlertDialog.Builder(MainActivity.this)
                        .setMessage("Go back? Changes on this screen may be lost.")
                        .setNegativeButton("Stay", null).setPositiveButton("Go back", (dialog, button) -> view.goBack()).show();
                } else view.goBack();
            }
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        CareNativePlugin.takeIntent(intent);
    }

    @Override public void onResume() {
        super.onResume();
        CareNativePlugin.notifyActive("foreground");
    }
}
