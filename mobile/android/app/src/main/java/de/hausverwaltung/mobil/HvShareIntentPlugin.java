package de.hausverwaltung.mobil;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

@CapacitorPlugin(name = "HvShareIntent")
public class HvShareIntentPlugin extends Plugin {
    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private static JSObject pendingShare = null;

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleShareIntent(intent);
    }

    public void handleShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action)) return;

        Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (streamUri == null) return;

        try {
            ContentResolver resolver = getContext().getContentResolver();
            String mimeType = intent.getType();
            if (mimeType == null || mimeType.trim().isEmpty()) {
                mimeType = resolver.getType(streamUri);
            }
            if (mimeType == null || mimeType.trim().isEmpty()) {
                mimeType = "application/octet-stream";
            }

            String fileName = resolveFileName(resolver, streamUri, mimeType);
            byte[] data = readBytesWithLimit(resolver, streamUri);
            if (data == null || data.length == 0) return;

            String base64 = Base64.encodeToString(data, Base64.NO_WRAP);
            JSObject payload = new JSObject();
            payload.put("fileName", fileName);
            payload.put("mimeType", mimeType);
            payload.put("contentBase64", base64);

            pendingShare = payload;
            notifyListeners("shareReceived", payload, true);
        } catch (Exception ignored) {
            // Fehlerhafte oder zu große geteilte Datei still ignorieren
        }
    }

    private String resolveFileName(ContentResolver resolver, Uri uri, String mimeType) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, null, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {
            // Fallback unten
        } finally {
            if (cursor != null) cursor.close();
        }

        if ("application/pdf".equalsIgnoreCase(mimeType)) return "geteilter_beleg.pdf";
        if (mimeType.toLowerCase().contains("xml")) return "geteilter_beleg.xml";
        if (mimeType.toLowerCase().startsWith("image/")) return "geteiltes_foto.jpg";
        return "geteilte_datei";
    }

    private byte[] readBytesWithLimit(ContentResolver resolver, Uri uri) throws Exception {
        InputStream in = resolver.openInputStream(uri);
        if (in == null) return null;
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buf)) != -1) {
                total += read;
                if (total > MAX_BYTES) {
                    return null;
                }
                out.write(buf, 0, read);
            }
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    @PluginMethod
    public void getPendingShare(PluginCall call) {
        JSObject result = new JSObject();
        result.put("file", pendingShare);
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingShare(PluginCall call) {
        pendingShare = null;
        call.resolve();
    }
}
