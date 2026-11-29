package com.canopy.treeeditor;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

// Save As on the tablet: the system's folder picker, then files written into that folder (and its Backups folder)
// through the permission Android keeps for it.
@CapacitorPlugin(name = "CanopyFolder")
public class FolderPlugin extends Plugin {
    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        String start = call.getString("start");
        if (start != null && Build.VERSION.SDK_INT >= 26) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(start));
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("No folder picked", "CANCELLED");
            return;
        }
        Uri tree = data.getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(tree,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception e) {
            // Still usable for this run of the app.
        }
        String id = DocumentsContract.getTreeDocumentId(tree);
        String name = id.substring(Math.max(id.lastIndexOf('/'), id.lastIndexOf(':')) + 1);
        JSObject r = new JSObject();
        r.put("tree", tree.toString());
        r.put("name", name.isEmpty() ? id : name);
        call.resolve(r);
    }

    // path: a file name, or folder/name; folders are made when missing and the file is written over.
    @PluginMethod
    public void write(PluginCall call) {
        String tree = call.getString("tree");
        String path = call.getString("path");
        String data = call.getString("data");
        if (tree == null || path == null || data == null) {
            call.reject("tree, path and data are needed");
            return;
        }
        try {
            Uri t = Uri.parse(tree);
            Uri dir = DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t));
            String[] parts = path.split("/");
            for (int k = 0; k < parts.length - 1; k++) dir = child(t, dir, parts[k], DocumentsContract.Document.MIME_TYPE_DIR);
            Uri file = child(t, dir, parts[parts.length - 1], "application/octet-stream");
            try (OutputStream o = getContext().getContentResolver().openOutputStream(file, "wt")) {
                if (o == null) throw new Exception("Could not open " + path);
                o.write(data.getBytes(StandardCharsets.UTF_8));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Could not write " + path : e.getMessage());
        }
    }

    // The child of dir with this name, made when it is missing.
    private Uri child(Uri tree, Uri dir, String name, String mime) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(dir));
        try (Cursor c = cr.query(kids, new String[] { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            while (c != null && c.moveToNext()) if (name.equals(c.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0));
        }
        Uri made = DocumentsContract.createDocument(cr, dir, mime, name);
        if (made == null) throw new Exception("Could not make " + name);
        return made;
    }
}
