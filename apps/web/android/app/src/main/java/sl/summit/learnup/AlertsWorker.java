package sl.summit.learnup;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Scanner;
import org.json.JSONArray;
import org.json.JSONObject;

public class AlertsWorker extends Worker {
    public AlertsWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        SharedPreferences saved = context.getSharedPreferences("alerts", Context.MODE_PRIVATE);
        String url = saved.getString("url", null);
        if (url == null) return Result.success();
        try {
            HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
            http.setConnectTimeout(15000);
            http.setReadTimeout(15000);
            http.setRequestProperty("X-Device-Token", saved.getString("token", ""));
            if (http.getResponseCode() != 200) return Result.success();
            JSONArray titles;
            try (InputStream in = http.getInputStream(); Scanner s = new Scanner(in, "UTF-8").useDelimiter("\\A")) {
                titles = new JSONObject(s.hasNext() ? s.next() : "{}").optJSONArray("titles");
            }
            if (titles == null || titles.length() == 0) return Result.success();
            NotificationManagerCompat manager = NotificationManagerCompat.from(context);
            if (!manager.areNotificationsEnabled()) return Result.success();
            if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(new NotificationChannel("alerts", "School alerts", NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            String text = titles.length() == 1 ? "New alert: " + titles.getString(0) : titles.length() + " new alerts";
            manager.notify(1, new NotificationCompat.Builder(context, "alerts").setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("LearnUp").setContentText(text).setContentIntent(open).setAutoCancel(true).build());
            return Result.success();
        } catch (SecurityException e) {
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }
}
