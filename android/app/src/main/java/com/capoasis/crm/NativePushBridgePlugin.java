package com.capoasis.crm;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;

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
}
