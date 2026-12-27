package sl.summit.learnup;

import android.Manifest;
import android.content.Context;
import android.os.Build;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "Alerts", permissions = { @Permission(alias = "notify", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class AlertsPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        getContext().getSharedPreferences("alerts", Context.MODE_PRIVATE).edit()
            .putString("url", call.getString("url")).putString("token", call.getString("token")).apply();
        PeriodicWorkRequest work = new PeriodicWorkRequest.Builder(AlertsWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork("alerts", ExistingPeriodicWorkPolicy.KEEP, work);
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != PermissionState.GRANTED) requestPermissionForAlias("notify", call, "done");
        else call.resolve();
    }

    @PermissionCallback
    private void done(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void stop(PluginCall call) {
        WorkManager.getInstance(getContext()).cancelUniqueWork("alerts");
        getContext().getSharedPreferences("alerts", Context.MODE_PRIVATE).edit().clear().apply();
        call.resolve();
    }
}
