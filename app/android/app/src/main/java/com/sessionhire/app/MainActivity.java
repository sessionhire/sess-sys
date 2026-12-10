package com.sessionhire.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PagePrintPlugin.class);
        registerPlugin(PhoneFilePlugin.class);
        registerPlugin(PhoneBodyPlugin.class);
        registerPlugin(PhonePushPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
