package com.sessionhire.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Whether this build of the app can be sent notifications (ADR 0270). Firebase needs the project's settings file built
 * in (google-services.json, written from a secret as the app is built); a build made without it would close the app as
 * soon as it asked Firebase for a token. The page asks PhonePush.ready() first (web/src/native.ts), so an older or
 * unconfigured build simply goes without, and the bell still says it.
 */
@CapacitorPlugin(name = "PhonePush")
public class PhonePushPlugin extends Plugin {
    @PluginMethod
    public void ready(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject answer = new JSObject();
        answer.put("ready", id != 0);
        // This build draws a call on the Lock Screen itself (CallCards), so the server sends it one to draw (ADR 0346).
        answer.put("live", id != 0);
        call.resolve(answer);
    }
}
