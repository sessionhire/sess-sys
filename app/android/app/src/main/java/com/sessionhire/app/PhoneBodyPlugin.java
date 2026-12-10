package com.sessionhire.app;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's own body, for what a web view can't reach (web/src/native.ts): the screen kept on while kit is picked, so
 * it isn't unlocked again between scans, and a short buzz in the hand when a label is read. The page asks for them as
 * PhoneBody.stayAwake({ on }) and PhoneBody.buzz({ ms }).
 */
@CapacitorPlugin(name = "PhoneBody")
public class PhoneBodyPlugin extends Plugin {
    @PluginMethod
    public void stayAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void buzz(PluginCall call) {
        Integer asked = call.getInt("ms", 60);
        long ms = Math.max(1, Math.min(asked == null ? 60 : asked, 500));
        try {
            Vibrator hand = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            if (hand != null && hand.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) hand.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                else hand.vibrate(ms);
            }
        } catch (Exception e) {
            // A phone that won't buzz: the sound and the screen still say it was read.
        }
        call.resolve();
    }
}
