package com.capoasis.crm;

import android.content.Context;
import android.media.AudioManager;
import android.view.SoundEffectConstants;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeTapSound")
public class NativeTapSoundPlugin extends Plugin {

    private AudioManager getAudioManager() {
        Context ctx = getContext();
        if (ctx == null) return null;
        return (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
    }

    @Override
    public void load() {
        super.load();
        try {
            AudioManager am = getAudioManager();
            if (am != null) {
                am.loadSoundEffects();
            }
        } catch (Exception ignored) {
            // Safe no-op if OEM blocks preloading
        }
    }

    @PluginMethod
    public void playClick(PluginCall call) {
        try {
            AudioManager am = getAudioManager();
            if (am != null) {
                // Respects Android OS Touch Sounds & Ringer mode natively via AudioService
                am.playSoundEffect(AudioManager.FX_KEY_CLICK);
                call.resolve();
                return;
            }

            // Fallback: play via WebView on UI thread if AudioManager lookup failed
            if (getBridge() != null && getBridge().getWebView() != null && getActivity() != null) {
                WebView webView = getBridge().getWebView();
                getActivity().runOnUiThread(() -> {
                    webView.setSoundEffectsEnabled(true);
                    webView.playSoundEffect(SoundEffectConstants.CLICK);
                });
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Tap sound failed: " + e.getMessage());
        }
    }
}
