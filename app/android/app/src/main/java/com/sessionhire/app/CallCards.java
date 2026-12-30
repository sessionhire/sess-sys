package com.sessionhire.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.CapConfig;
import java.util.Map;

/**
 * Today's job on the Lock Screen (ADR 0346). The server sends the words, worked out once for every phone
 * (shared/src/day-card.ts), and this draws them. On Android 16, where the phone lets the app, it's a Live Update: kept at
 * the top of the Lock Screen with the call time beside the clock. On any other it's an ordinary notification that can be
 * swiped away. Either is taken down by the phone itself once it's over, so one out of signal isn't left with an old call.
 *
 * One swiped away isn't put back. A new time or place still comes, as an ordinary notification.
 */
final class CallCards {

    /** The channel the pages make too (web/src/native.ts, server/src/crew/phone-page.ts), with the same name. */
    private static final String CHANNEL = "calls";

    private CallCards() {}

    /** Whether a message was a card, and so has been dealt with. */
    static boolean handle(Context context, Map<String, String> data) {
        String card = data.get("card");
        if (card == null || card.isEmpty()) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return true;
        // The same as the ordinary notification of this call carries (server/src/push/fcm.ts), so neither sits beside the other.
        String tag = "day-" + card;
        long left = number(data.get("until")) - System.currentTimeMillis();
        if ("end".equals(data.get("event")) || left <= 0) {
            manager.cancel(tag, 0);
            return true;
        }
        boolean start = "start".equals(data.get("event"));
        boolean buzz = "1".equals(data.get("alert"));
        boolean up = start || isUp(manager, tag);
        if (!up && !buzz) return true;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return true;
        makeChannel(manager);
        manager.notify(tag, 0, draw(context, data, left, buzz, up && canBeLive(manager)));
        return true;
    }

    private static Notification draw(Context context, Map<String, String> data, long left, boolean buzz, boolean live) {
        String body = text(data, "body");
        NotificationCompat.Builder card = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setColor(ContextCompat.getColor(context, R.color.notification_red))
            .setContentTitle(text(data, "title"))
            .setContentText(body.replace("\n", " · "))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            // It says nothing of anyone else, and the Lock Screen is where it's wanted.
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(!buzz)
            .setTimeoutAfter(left)
            .setAutoCancel(!live)
            .setContentIntent(opens(context, text(data, "open")));
        if (live) card.setOngoing(true).setRequestPromotedOngoing(true).setShortCriticalText(text(data, "short"));
        String to = text(data, "to");
        if (to.matches("-?\\d{1,3}(\\.\\d+)?,-?\\d{1,3}(\\.\\d+)?")) {
            Intent map = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + to));
            card.addAction(0, "Directions", PendingIntent.getActivity(context, 0, map, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return card.build();
    }

    /** Tapped, it opens the app where the server says, the way a link to the app does (MainActivity). */
    private static PendingIntent opens(Context context, String open) {
        String home = CapConfig.loadDefault(context).getServerUrl();
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (home != null && !open.isEmpty()) {
            String base = home.endsWith("/") ? home.substring(0, home.length() - 1) : home;
            intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse(base + (open.startsWith("/") ? open : "/" + open)));
        }
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean canBeLive(NotificationManager manager) {
        return Build.VERSION.SDK_INT >= 36 && manager.canPostPromotedNotifications();
    }

    private static boolean isUp(NotificationManager manager, String tag) {
        for (StatusBarNotification shown : manager.getActiveNotifications()) if (tag.equals(shown.getTag())) return true;
        return false;
    }

    private static void makeChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Your calls", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("When and where you’re wanted, two hours before");
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }

    private static String text(Map<String, String> data, String name) {
        String value = data.get(name);
        return value == null ? "" : value;
    }

    private static long number(String value) {
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
