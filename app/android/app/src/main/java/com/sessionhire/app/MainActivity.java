package com.sessionhire.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PagePrintPlugin.class);
        registerPlugin(PhoneFilePlugin.class);
        registerPlugin(PhoneBodyPlugin.class);
        registerPlugin(PhonePushPlugin.class);
        registerPlugin(PtouchPlugin.class);
        super.onCreate(savedInstanceState);
    }

    /**
     * A link to the app tapped somewhere else on the phone (ADR 0271). The app's own page hears of it and goes there
     * (web/src/native.ts). A freelancer's page, which the server draws, has no such ear: when one of those is showing,
     * the app's own page is loaded again first, and hears of the link as it starts.
     */
    @Override
    protected void onNewIntent(Intent intent) {
        try {
            Uri link = intent == null ? null : intent.getData();
            String home = getBridge() == null ? null : getBridge().getServerUrl();
            if (link != null && home != null && Intent.ACTION_VIEW.equals(intent.getAction()) && "https".equals(link.getScheme())) {
                String shown = getBridge().getWebView().getUrl();
                String path = shown == null ? null : Uri.parse(shown).getPath();
                if (path != null && !path.isEmpty() && !path.equals("/")) getBridge().getWebView().loadUrl(home);
            }
        } catch (Exception e) {
            // The link still reaches the app's page when it is next shown.
        }
        super.onNewIntent(intent);
    }
}
