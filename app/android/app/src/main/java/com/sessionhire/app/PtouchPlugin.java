package com.sessionhire.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A Brother P-touch (ADR 0277): the PT-P900W over Wi-Fi, a plain socket to its raw port (9100); the PT-E560BT over
 * Bluetooth, which speaks the Serial Port Profile. The page builds the bytes itself (shared/src/ptouch.ts) and this only
 * carries them: printers() lists the P-touches paired with the phone by Bluetooth, open({ id }) connects to one (an id of
 * net:host:port opens a socket), write({ data }) sends base64 bytes, read({ bytes, timeoutMs }) answers what came back
 * in that time, and close() lets it go. find() opens the phone's Bluetooth settings to pair one.
 */
@CapacitorPlugin(
    name = "Ptouch",
    permissions = { @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bluetooth") }
)
public class PtouchPlugin extends Plugin {
    /** The Serial Port Profile every P-touch with Bluetooth Classic answers on. */
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final ExecutorService line = Executors.newSingleThreadExecutor();
    private Closeable link;
    private InputStream in;
    private OutputStream out;

    /** Android 12 and later ask the person before an app may talk to a paired device; earlier ones don't. */
    private boolean mayConnect() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bluetooth") == PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    @PluginMethod
    public void printers(PluginCall call) {
        if (!mayConnect()) {
            requestPermissionForAlias("bluetooth", call, "printersAllowed");
            return;
        }
        listPrinters(call);
    }

    @PermissionCallback
    private void printersAllowed(PluginCall call) {
        if (!mayConnect()) {
            call.reject("Bluetooth not allowed", "denied");
            return;
        }
        listPrinters(call);
    }

    @SuppressLint("MissingPermission")
    private void listPrinters(PluginCall call) {
        JSArray list = new JSArray();
        BluetoothAdapter a = adapter();
        if (a != null && a.isEnabled()) {
            for (BluetoothDevice d : a.getBondedDevices()) {
                String name = d.getName();
                if (name == null || !name.startsWith("PT-")) continue;
                JSObject p = new JSObject();
                p.put("id", d.getAddress());
                p.put("name", name);
                list.put(p);
            }
        }
        JSObject out = new JSObject();
        out.put("printers", list);
        call.resolve(out);
    }

    @PluginMethod
    public void find(PluginCall call) {
        try {
            Intent settings = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
        } catch (Exception e) {
            // No settings screen to open: the page still says how to pair one.
        }
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void open(PluginCall call) {
        String id = call.getString("id");
        boolean net = id != null && id.startsWith("net:");
        if (id == null || (!net && !mayConnect())) {
            call.reject("No printer, or Bluetooth not allowed");
            return;
        }
        line.execute(() -> {
            try {
                shut();
                if (net) {
                    // net:host:port, the host perhaps an IPv6 address with colons of its own.
                    String rest = id.substring(4);
                    int colon = rest.lastIndexOf(':');
                    String host = rest.substring(0, colon).replace("[", "").replace("]", "");
                    Socket s = new Socket();
                    s.connect(new InetSocketAddress(host, Integer.parseInt(rest.substring(colon + 1))), 5000);
                    s.setTcpNoDelay(true);
                    link = s;
                    in = s.getInputStream();
                    out = s.getOutputStream();
                } else {
                    BluetoothAdapter a = adapter();
                    if (a == null) throw new IllegalStateException("No Bluetooth");
                    a.cancelDiscovery();
                    BluetoothSocket s = a.getRemoteDevice(id).createRfcommSocketToServiceRecord(SPP);
                    s.connect();
                    link = s;
                    in = s.getInputStream();
                    out = s.getOutputStream();
                }
                call.resolve();
            } catch (Exception e) {
                shut();
                call.reject("Couldn't connect", e);
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        String data = call.getString("data", "");
        line.execute(() -> {
            try {
                if (out == null) throw new IllegalStateException("Not open");
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                // In pieces, so a long run of labels doesn't sit in one buffer.
                for (int i = 0; i < bytes.length; i += 4096) out.write(bytes, i, Math.min(4096, bytes.length - i));
                out.flush();
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't send", e);
            }
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        int want = Math.max(1, Math.min(call.getInt("bytes", 32), 4096));
        long until = System.currentTimeMillis() + Math.max(0, Math.min(call.getInt("timeoutMs", 1000), 120000));
        line.execute(() -> {
            try {
                if (in == null) throw new IllegalStateException("Not open");
                ByteArrayOutputStream got = new ByteArrayOutputStream();
                byte[] buf = new byte[want];
                while (got.size() < want && System.currentTimeMillis() < until) {
                    int ready = in.available();
                    if (ready > 0) {
                        int n = in.read(buf, 0, Math.min(ready, want - got.size()));
                        if (n < 0) break;
                        got.write(buf, 0, n);
                    } else {
                        Thread.sleep(20);
                    }
                }
                JSObject out = new JSObject();
                out.put("data", Base64.encodeToString(got.toByteArray(), Base64.NO_WRAP));
                call.resolve(out);
            } catch (Exception e) {
                call.reject("Couldn't read", e);
            }
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        line.execute(() -> {
            shut();
            call.resolve();
        });
    }

    private void shut() {
        try {
            if (link != null) link.close();
        } catch (Exception e) {
            // Already gone.
        }
        link = null;
        in = null;
        out = null;
    }

    @Override
    protected void handleOnDestroy() {
        shut();
        line.shutdown();
    }
}
