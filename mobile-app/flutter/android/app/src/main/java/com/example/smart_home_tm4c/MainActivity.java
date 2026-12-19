package com.example.smart_home_tm4c;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import io.flutter.embedding.android.FlutterActivity;
import io.flutter.embedding.engine.FlutterEngine;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;
import io.flutter.plugin.common.MethodChannel.Result;

/** Bonded Classic SPP. Only the main thread owns the active session.
 * Blocking connect, reads and ordered writes all run off the UI thread. */
public final class MainActivity extends FlutterActivity {
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int NEARBY = 301;
    private static final int NOTIFICATIONS = 302;
    private static final String TEMPERATURE_CHANNEL = "temperature_alerts";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService readers = Executors.newCachedThreadPool();
    private final ExecutorService writes = Executors.newSingleThreadExecutor();
    private MethodChannel channel;
    private Result permissionRequest;
    private Session current;

    private static <T> Map<String,T> pair(String key, T value, String key2, T value2) {
        Map<String,T> map = new HashMap<>();
        map.put(key, value);
        map.put(key2, value2);
        return map;
    }

    private static final class Session {
        final int id;
        final BluetoothSocket socket;
        Result connecting;
        Runnable timeout;
        Session(int id, BluetoothSocket socket, Result connecting) {
            this.id = id;
            this.socket = socket;
            this.connecting = connecting;
        }
    }

    @Override public void configureFlutterEngine(FlutterEngine engine) {
        super.configureFlutterEngine(engine);
        channel = new MethodChannel(engine.getDartExecutor().getBinaryMessenger(), "smart_home_tm4c/board");
        channel.setMethodCallHandler(this::handle);
    }

    private boolean permitted() {
        return Build.VERSION.SDK_INT < 31 ||
            (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
             && checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == NEARBY && permissionRequest != null) {
            Result r = permissionRequest;
            permissionRequest = null;
            if (permitted()) listDevices(r);
            else r.error("permission", "Allow Nearby devices in Android app permissions to connect to HC-05.", null);
        }
    }

    private BluetoothAdapter adapter() {
        BluetoothManager manager = getSystemService(BluetoothManager.class);
        return manager == null ? null : manager.getAdapter();
    }

    @SuppressLint("MissingPermission")
    private void listDevices(Result result) {
        try {
            BluetoothAdapter adapter = adapter();
            if (adapter == null) {
                result.error("unsupported", "Bluetooth is unavailable. You can use Virtual Mode.", null);
            } else if (!adapter.isEnabled()) {
                result.error("disabled", "Bluetooth is disabled. Enable it in Android Bluetooth Settings.", null);
            } else {
                List<Map<String,String>> devices = new ArrayList<>();
                for (BluetoothDevice device : adapter.getBondedDevices()) {
                    String name = device.getName();
                    devices.add(pair("name", name == null ? "Unknown Device" : name, "address", device.getAddress()));
                }
                result.success(devices);
            }
        } catch (RuntimeException ex) {
            result.error("devices", ex.getMessage(), null);
        }
    }

    private void prepareTemperatureChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;
            NotificationChannel alerts = new NotificationChannel(TEMPERATURE_CHANNEL,
                    "Temperature alerts", NotificationManager.IMPORTANCE_HIGH);
            alerts.setDescription("Alerts when the TM4C123 reports a high temperature");
            alerts.enableVibration(true);
            manager.createNotificationChannel(alerts);
        }
    }

    private boolean showTemperatureNotification(String title, String body) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            return false;
        prepareTemperatureChannel();
        if (Build.VERSION.SDK_INT >= 26 &&
                manager.getNotificationChannel(TEMPERATURE_CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE)
            return false;
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder alert = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, TEMPERATURE_CHANNEL)
                : new Notification.Builder(this);
        alert.setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_ALARM);
        if (Build.VERSION.SDK_INT < 26)
            alert.setPriority(Notification.PRIORITY_HIGH)
                    .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
        manager.notify(1001, alert.build());
        return true;
    }

    private void handle(MethodCall call, Result result) {
        try {
            switch (call.method) {
                case "notificationPermission":
                    prepareTemperatureChannel();
                    if (Build.VERSION.SDK_INT >= 33 &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATIONS);
                    result.success(null);
                    break;
                case "temperatureNotification":
                    result.success(showTemperatureNotification(call.argument("title"), call.argument("body")));
                    break;
                case "load":
                    result.success(getSharedPreferences("history", MODE_PRIVATE).getString("door_logs", "[]"));
                    break;
                case "save":
                    getSharedPreferences("history", MODE_PRIVATE).edit()
                        .putString("door_logs", (String)call.arguments).apply();
                    result.success(null);
                    break;
                case "settings":
                    startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
                    result.success(null);
                    break;
                case "permissions":
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            android.net.Uri.parse("package:" + getPackageName())));
                    result.success(null);
                    break;
                case "devices":
                    if (permitted()) listDevices(result);
                    else if (permissionRequest != null) result.error("busy", "Permission request in progress.", null);
                    else {
                        permissionRequest = result;
                        requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT,
                                Manifest.permission.BLUETOOTH_SCAN}, NEARBY);
                    }
                    break;
                case "connect":
                    connect(call.argument("id"), call.argument("address"), result);
                    break;
                case "write":
                    write(call.argument("id"), call.argument("bytes"), result);
                    break;
                case "disconnect":
                    if (current != null && current.id == (int)call.arguments) close(current, null);
                    result.success(null);
                    break;
                default: result.notImplemented();
            }
        } catch (RuntimeException | IOException ex) {
            if (permissionRequest == result) permissionRequest = null;
            result.error("bluetooth", ex.toString(), null);
        }
    }

    @SuppressLint("MissingPermission")
    private void connect(int id, String address, Result result) throws IOException {
        if (current != null) close(current, null);
        BluetoothAdapter adapter = adapter();
        if (!permitted() || adapter == null || !adapter.isEnabled()) {
            result.error("unavailable", "Check Bluetooth and Nearby devices permission.", null);
            return;
        }
        BluetoothDevice device = adapter.getRemoteDevice(address);
        if (device.getBondState() != BluetoothDevice.BOND_BONDED) {
            result.error("pair", "Pair this module in Android Bluetooth Settings first.", null);
            return;
        }
        adapter.cancelDiscovery();
        Session s = new Session(id, device.createRfcommSocketToServiceRecord(SPP), result);
        current = s;
        s.timeout = () -> close(s, "Connection timed out. Check module power and pairing.");
        main.postDelayed(s.timeout, 15000);
        readers.execute(() -> {
            try {
                s.socket.connect();
                InputStream input = s.socket.getInputStream();
                main.post(() -> {
                    if (current != s) return;
                    main.removeCallbacks(s.timeout);
                    s.connecting.success(null);
                    s.connecting = null;
                });
                byte[] buffer = new byte[512];
                while (true) {
                    int count = input.read(buffer);
                    if (count < 0) throw new IOException("Bluetooth connection closed.");
                    if (count == 0) continue;
                    byte[] data = Arrays.copyOf(buffer, count);
                    main.post(() -> {
                        if (current == s) channel.invokeMethod("data", pair("id", id, "bytes", data));
                    });
                }
            } catch (IOException | RuntimeException ex) {
                main.post(() -> close(s, "HC-05: " + ex.getMessage()));
            }
        });
    }

    private void write(int id, byte[] bytes, Result result) {
        Session s = current;
        if (s == null || s.id != id || s.connecting != null) {
            result.error("closed", "Bluetooth connection closed.", null);
            return;
        }
        writes.execute(() -> {
            try {
                OutputStream output = s.socket.getOutputStream();
                output.write(bytes);
                output.flush();
                main.post(() -> result.success(null));
            } catch (IOException | RuntimeException ex) {
                main.post(() -> {
                    result.error("write", "Bluetooth write failed.", null);
                    close(s, "Bluetooth write failed.");
                });
            }
        });
    }

    private void close(Session s, String reason) {
        if (current != s) return;
        current = null;
        main.removeCallbacks(s.timeout);
        try { s.socket.close(); } catch (IOException ignored) { }
        if (s.connecting != null) {
            s.connecting.error("connect", reason == null ? "Connection cancelled." : reason, null);
            s.connecting = null;
        } else if (reason != null) {
            channel.invokeMethod("closed", pair("id", s.id, "reason", reason));
        }
    }

    @Override public void cleanUpFlutterEngine(FlutterEngine engine) {
        if (current != null) close(current, null);
        if (permissionRequest != null) {
            permissionRequest.error("cancelled", "Activity closed.", null);
            permissionRequest = null;
        }
        channel.setMethodCallHandler(null);
        readers.shutdownNow();
        writes.shutdownNow();
        super.cleanUpFlutterEngine(engine);
    }
}
