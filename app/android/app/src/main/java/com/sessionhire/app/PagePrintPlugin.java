package com.sessionhire.app;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Printing the page, which a web view won't do from window.print() (Colly, 9 December 2026). The page asks for it as
 * PagePrint.print({ name }) (web/src/printing.ts) once the sheet to print is drawn, and is answered when the print is
 * done or put away, so the sheet stays on the page while Android lays it out. Save as PDF is one of its printers.
 */
@CapacitorPlugin(name = "PagePrint")
public class PagePrintPlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Session Hire");
        getActivity().runOnUiThread(() -> {
            WebView web = getBridge().getWebView();
            PrintManager printer = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
            if (web == null || printer == null) {
                call.reject("No page to print");
                return;
            }
            PrintDocumentAdapter drawn = web.createPrintDocumentAdapter(name);
            printer.print(name, new Answering(drawn, call), new PrintAttributes.Builder().build());
        });
    }

    /** The web view's own print, answering the page once Android has finished with it. */
    private static final class Answering extends PrintDocumentAdapter {
        private final PrintDocumentAdapter drawn;
        private final PluginCall call;

        Answering(PrintDocumentAdapter drawn, PluginCall call) {
            this.drawn = drawn;
            this.call = call;
        }

        @Override
        public void onStart() {
            drawn.onStart();
        }

        @Override
        public void onLayout(PrintAttributes was, PrintAttributes now, CancellationSignal cancel, LayoutResultCallback back, Bundle extras) {
            drawn.onLayout(was, now, cancel, back, extras);
        }

        @Override
        public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal cancel, WriteResultCallback back) {
            drawn.onWrite(pages, to, cancel, back);
        }

        @Override
        public void onFinish() {
            drawn.onFinish();
            call.resolve();
        }
    }
}
