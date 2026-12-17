package com.capoasis.crm;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeVibration")
public class NativeVibrationPlugin extends Plugin {

    private Vibrator getVibrator() {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            return vm != null ? vm.getDefaultVibrator() : null;
        } else {
            return (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        }
    }

    @PluginMethod
    public void vibrate(PluginCall call) {
        int duration = call.getInt("duration", 300);
        int amplitude = call.getInt("amplitude", 255);
        vibrateInternal(call, duration, amplitude);
    }

    @PluginMethod
    public void impact(PluginCall call) {
        // Strong fallback pulses: Light=75ms/200, Medium=150ms/255, Heavy=300ms/255
        String style = call.getString("style", "MEDIUM");
        int duration;
        int amplitude;
        switch (style != null ? style.toUpperCase() : "MEDIUM") {
            case "LIGHT":
                duration = 75;
                amplitude = 200;
                break;
            case "HEAVY":
                duration = 300;
                amplitude = 255;
                break;
            default:
                duration = 150;
                amplitude = 255;
                break;
        }
        vibrateInternal(call, duration, amplitude);
    }

    // Internal helper so impact() can reuse vibrate logic
    private void vibrateInternal(PluginCall call, int duration, int amplitude) {
        try {
            Vibrator v = getVibrator();
            if (v != null && v.hasVibrator()) {
                int safeAmplitude = Math.max(1, Math.min(amplitude, 255));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v.vibrate(VibrationEffect.createOneShot(duration, safeAmplitude));
                } else {
                    v.vibrate(duration);
                }
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Vibrate failed: " + e.getMessage());
        }
    }
}
