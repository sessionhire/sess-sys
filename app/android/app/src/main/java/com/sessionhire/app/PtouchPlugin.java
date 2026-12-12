package com.sessionhire.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A label printer on the Wi-Fi (ADR 0277, ADR 0191): the Brother PT-P900W and the Zebra, each a plain socket to its raw
 * port (9100). The page builds the bytes itself (shared/src/ptouch.ts, shared/src/zpl.ts) and this only carries them:
 * open({ id }) connects to net:host:port, write({ data }) sends base64 bytes, read({ bytes, timeoutMs }) answers what
 * came back in that time, and close() lets it go. The socket is tied to the Wi-Fi the phone has joined, because a
 * warehouse Wi-Fi with no internet isn't where Android sends an app's traffic by itself: it goes by mobile data, and
 * never reaches the printer. printers() and find() are from when a printer could be paired by Bluetooth; they answer
 * none, for a page older than this app.
 */
@CapacitorPlugin(name = "Ptouch")
public class PtouchPlugin extends Plugin {
    private final ExecutorService line = Executors.newSingleThreadExecutor();
    private Closeable link;
    private InputStream in;
    private OutputStream out;

    /** The Wi-Fi the phone has joined (or its wired network), whether or not it leads to the internet; null with none. */
    private Network local() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return null;
            Network wired = null;
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities c = cm.getNetworkCapabilities(n);
                if (c == null) continue;
                if (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return n;
                if (c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) wired = n;
            }
            return wired;
        } catch (Exception e) {
            // Not let look: the socket goes wherever the phone sends it, as it did before.
            return null;
        }
    }

    @PluginMethod
    public void printers(PluginCall call) {
        JSObject none = new JSObject();
        none.put("printers", new JSArray());
        call.resolve(none);
    }

    @PluginMethod
    public void find(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void open(PluginCall call) {
        String id = call.getString("id");
        if (id == null || !id.startsWith("net:") || id.lastIndexOf(':') < 5) {
            call.reject("No such printer");
            return;
        }
        line.execute(() -> {
            Network local = local();
            try {
                shut();
                // net:host:port, the host perhaps an IPv6 address with colons of its own.
                String rest = id.substring(4);
                int colon = rest.lastIndexOf(':');
                String host = rest.substring(0, colon).replace("[", "").replace("]", "");
                Socket s = new Socket();
                if (local != null) local.bindSocket(s);
                link = s;
                s.connect(new InetSocketAddress(host, Integer.parseInt(rest.substring(colon + 1))), 5000);
                s.setTcpNoDelay(true);
                in = s.getInputStream();
                out = s.getOutputStream();
                call.resolve();
            } catch (Exception e) {
                shut();
                // "nowifi" when the phone is on no Wi-Fi at all, so the page can say that rather than blame the printer.
                call.reject("Couldn't connect", local == null ? "nowifi" : "unreachable", e);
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
