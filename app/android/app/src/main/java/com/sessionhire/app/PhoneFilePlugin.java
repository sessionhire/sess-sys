package com.sessionhire.app;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/**
 * A file the page has in hand (a quote's PDF, a job's document, a certificate, a sheet), given to the phone, which a web
 * view can't do: it has no downloads and no share sheet, and can't show a PDF (the review of web, iPhone and Android,
 * 10 December 2026). The page asks for it as PhoneFile.give({ name, type, data, open }) (web/src/files.ts), the file in
 * base64. It is written to the app's own cache, the last one cleared first, and lent to other apps for reading only:
 * opened in the phone's viewer when `open` is asked and there is one, otherwise offered to the apps that can take it
 * (Drive, Files, mail, a message).
 */
@CapacitorPlugin(name = "PhoneFile")
public class PhoneFilePlugin extends Plugin {
    @PluginMethod
    public void give(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        String type = call.getString("type", "application/octet-stream");
        boolean open = Boolean.TRUE.equals(call.getBoolean("open", false));
        if (name == null || data == null) {
            call.reject("No file to give");
            return;
        }
        try {
            File folder = new File(getContext().getCacheDir(), "handed");
            File[] before = folder.listFiles();
            if (before != null) for (File old : before) old.delete();
            folder.mkdirs();
            // Only the name's last part: a name is never a path out of the folder.
            File file = new File(folder, new File(name).getName());
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            if (open) {
                Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    getActivity().startActivity(view);
                    call.resolve();
                    return;
                } catch (ActivityNotFoundException none) {
                    // Nothing on the phone shows this kind of file: offered to the apps that can take it instead.
                }
            }
            Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // The sheet's own preview reads the file through this.
            send.setClipData(ClipData.newRawUri(file.getName(), uri));
            getActivity().startActivity(Intent.createChooser(send, file.getName()));
            call.resolve();
        } catch (Exception e) {
            call.reject("The phone couldn't take the file", e);
        }
    }
}
