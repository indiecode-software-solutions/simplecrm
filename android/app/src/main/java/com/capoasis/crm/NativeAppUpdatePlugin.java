package com.capoasis.crm;

import android.app.Activity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

@CapacitorPlugin(name = "NativeAppUpdate")
public class NativeAppUpdatePlugin extends Plugin {

    private static final int UPDATE_REQUEST_CODE = 4201;
    private AppUpdateManager appUpdateManager;
    private InstallStateUpdatedListener installListener;

    @Override
    public void load() {
        super.load();
        if (getContext() != null) {
            appUpdateManager = AppUpdateManagerFactory.create(getContext());
            installListener = state -> {
                if (state.installStatus() == InstallStatus.DOWNLOADED && appUpdateManager != null) {
                    appUpdateManager.completeUpdate();
                }
            };
            appUpdateManager.registerListener(installListener);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (appUpdateManager != null && installListener != null) {
            appUpdateManager.unregisterListener(installListener);
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void checkAndPrompt(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || appUpdateManager == null) {
            JSObject res = new JSObject();
            res.put("available", false);
            call.resolve(res);
            return;
        }

        appUpdateManager.getAppUpdateInfo()
            .addOnSuccessListener(info -> {
                boolean available = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE;
                if (available) {
                    int updateType = info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                        ? AppUpdateType.FLEXIBLE
                        : AppUpdateType.IMMEDIATE;
                    if (info.isUpdateTypeAllowed(updateType)) {
                        try {
                            appUpdateManager.startUpdateFlowForResult(
                                info,
                                activity,
                                AppUpdateOptions.newBuilder(updateType).build(),
                                UPDATE_REQUEST_CODE
                            );
                        } catch (Exception ignored) {
                            // Safe no-op if Play Store UI cannot launch
                        }
                    }
                } else if (info.installStatus() == InstallStatus.DOWNLOADED) {
                    appUpdateManager.completeUpdate();
                }

                JSObject res = new JSObject();
                res.put("available", available);
                res.put("availableVersionCode", info.availableVersionCode());
                call.resolve(res);
            })
            .addOnFailureListener(err -> {
                // Fails silently when installed via sideloaded APK or without Play Store
                JSObject res = new JSObject();
                res.put("available", false);
                call.resolve(res);
            });
    }
}
