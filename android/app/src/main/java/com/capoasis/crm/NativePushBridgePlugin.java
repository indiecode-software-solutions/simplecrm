package com.capoasis.crm;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativePushBridge")
public class NativePushBridgePlugin extends Plugin {

    public static void ensureNotificationChannels(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel alerts = new NotificationChannel(
            "crm_alerts",
            "Lead & Workspace Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        alerts.setDescription("New lead assignments and workspace budget alerts");
        alerts.enableVibration(true);
        nm.createNotificationChannel(alerts);

        NotificationChannel followups = new NotificationChannel(
            "crm_followups",
            "Follow-up Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        followups.setDescription("Today and missed follow-up reminders");
        followups.enableVibration(true);
        nm.createNotificationChannel(followups);

        NotificationChannel announcements = new NotificationChannel(
            "crm_announcements",
            "Team Wins & Announcements",
            NotificationManager.IMPORTANCE_HIGH
        );
        announcements.setDescription("Deal closed announcements across your team");
        announcements.enableVibration(true);
        nm.createNotificationChannel(announcements);
    }

    @PluginMethod
    public void isFirebaseConfigured(PluginCall call) {
        Context ctx = getContext();
        boolean configured = false;
        if (ctx != null) {
            int resId = ctx.getResources().getIdentifier(
                "google_app_id",
                "string",
                ctx.getPackageName()
            );
            configured = resId != 0;
        }
        JSObject ret = new JSObject();
        ret.put("configured", configured);
        call.resolve(ret);
    }

    @PluginMethod
    public void areNotificationsEnabled(PluginCall call) {
        Context ctx = getContext();
        boolean enabled = ctx != null && NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.reject("Missing context");
                return;
            }
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open notification settings: " + e.getMessage());
        }
    }
}
