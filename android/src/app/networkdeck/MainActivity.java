package app.networkdeck;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.CallLog;
import android.provider.ContactsContract;
import android.provider.ContactsContract.CommonDataKinds;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.OpenableColumns;
import android.speech.RecognizerIntent;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.FileOutputStream;
import java.io.File;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shows the deck, whose files are inside this app, and lets it read the phone's contacts, call history and call recordings.
 * It never records a call: Android does not allow that. The dialer records, and this app reads the folder the user picks.
 * It also installs new versions of itself. That is the one thing it fetches from the internet on its own, not through the page.
 */
public class MainActivity extends Activity {
    /** Android reserves this name for files inside an app, so nothing is ever fetched from the internet for it. */
    private static final String HOST = "appassets.androidplatform.net";
    private static final int ASK_PHONE = 1, ASK_MIC = 2, PICK_FOLDER = 3, PICK_FILE = 4, SAVE_FILE = 5, LISTEN = 6;
    private static final String[] PHONE = {Manifest.permission.READ_CONTACTS, Manifest.permission.READ_CALL_LOG};
    /** Far more than the app weighs. Nothing larger is ever written to the phone for an update. */
    private static final long LARGEST_APP = 100_000_000;
    /** Years of messages without photos. */
    private static final int LARGEST_TEXT = 20_000_000;
    /** The deck that is open, for news of an install, which comes from Android and not from the page. */
    private static MainActivity shown;

    private WebView web;
    private FrameLayout frame;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> fileWanted;
    private PermissionRequest micWanted;
    private Intent confirm;
    private boolean looking;
    private volatile boolean updating;
    /** Files another app has shared, until the page asks for them. */
    private final AtomicReference<List<Uri>> shared = new AtomicReference<>();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        shown = this;
        prefs = getPreferences(MODE_PRIVATE);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "DeckPhone");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Chrome());
        frame = new FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in.consumeSystemWindowInsets();
        });
        setContentView(frame);
        paint();
        // After Android has cleared the app from memory it starts it with the first link again, which is long used by then.
        String link = state == null ? pairing(getIntent()) : null;
        if (state == null) takeShare(getIntent());
        web.loadUrl("https://" + HOST + "/" + (link == null ? "" : link));
    }

    /** A link from the server's dashboard: networkdeck://pair?server=…&pair=…. The page shows it and asks before anything is sent. */
    private static String pairing(Intent i) {
        Uri u = i.getData();
        // Opening the app again from the recent apps repeats the old link.
        if (u == null || !"networkdeck".equals(u.getScheme()) || !u.isHierarchical() || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        String server = u.getQueryParameter("server"), code = u.getQueryParameter("pair");
        return server == null || code == null ? null : "?view=settings#pair=" + Uri.encode(code) + "&server=" + Uri.encode(server);
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String link = pairing(i);
        if (link != null) web.loadUrl("https://" + HOST + "/" + link);
        if (takeShare(i)) tell("shared", "");
    }

    /** The page is told, or asks when it opens. Only then is a file read. */
    private boolean takeShare(Intent i) {
        boolean one = Intent.ACTION_SEND.equals(i.getAction());
        if ((!one && !Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        List<Uri> files = new ArrayList<>();
        if (one) { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) files.add(u); }
        else { ArrayList<Uri> all = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (all != null) files.addAll(all); }
        // Only what the other app hands over. A path into this app's own files would let it read the deck.
        files.removeIf((u) -> u == null || !"content".equals(u.getScheme()));
        shared.set(files);
        return true;
    }

    /** Colours behind the status bar. Same values as PAGE in src/lib/theme.ts. */
    private void paint() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        frame.setBackgroundColor(Color.parseColor(dark ? "#111726" : "#e9ecf3"));
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getDecorView().getWindowInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); paint(); }

    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }

    @Override protected void onResume() { super.onResume(); looking = true; askToInstall(); }

    @Override protected void onPause() { looking = false; super.onPause(); }

    @Override protected void onDestroy() { if (shown == this) shown = null; web.destroy(); super.onDestroy(); }

    /** Tells the page that something it asked for is finished. */
    private void tell(String kind, String value) {
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('deckphone',{detail:{kind:" + JSONObject.quote(kind) + ",value:" + JSONObject.quote(value) + "}}))", null);
    }

    private File toSave() { return new File(getCacheDir(), "to-save"); }

    private boolean has(String permission) { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }

    private void open(Intent intent, int code, String kind, String whenMissing) {
        try { startActivityForResult(intent, code); }
        catch (ActivityNotFoundException e) { Log.w("Whisdeck", "No app for " + intent.getAction()); tell(kind, whenMissing); }
    }

    /** What the page may ask for. Only the deck's own page is ever loaded here, so only it can call these. */
    private class Bridge {
        @JavascriptInterface public String version() { return installed().versionName; }
        @JavascriptInterface public void checkUpdate() {
            new Thread(() -> {
                try {
                    JSONObject latest = latest();
                    if (latest.getLong("versionCode") > installed().getLongVersionCode()) news("ready", latest.getString("version")); else news("none", null);
                } catch (IOException | JSONException | RuntimeException e) { Log.w("Whisdeck", "Could not look for a new version", e); news("failed", null); }
            }).start();
        }
        @JavascriptInterface public void installUpdate() {
            if (updating) return;
            updating = true;
            new Thread(() -> {
                try { install(); }
                catch (IOException | JSONException | NoSuchAlgorithmException | RuntimeException e) { Log.e("Whisdeck", "Could not install the new version", e); news("failed", null); }
                finally { updating = false; }
            }).start();
        }
        @JavascriptInterface public void allow() { runOnUiThread(() -> requestPermissions(PHONE, ASK_PHONE)); }
        @JavascriptInterface public void pickFolder() { runOnUiThread(() -> open(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER, "folder", "")); }
        @JavascriptInterface public void listen(String language) {
            runOnUiThread(() -> open(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, language), LISTEN, "speech", "!none"));
        }
        /** One piece of a file to save. A backup with recordings can be larger than the app's memory, so it goes to a file of the app's own first. */
        @JavascriptInterface public boolean part(String text, boolean first) {
            try (OutputStream out = new FileOutputStream(toSave(), !first)) { out.write(text.getBytes(StandardCharsets.UTF_8)); return true; }
            catch (IOException e) { Log.e("Whisdeck", "Could not prepare the file", e); toSave().delete(); return false; }
        }
        @JavascriptInterface public void save(String name) {
            runOnUiThread(() -> {
                open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(name.endsWith(".csv") ? "text/csv" : "application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE, "save", "");
            });
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == ASK_PHONE) {
            boolean all = has(PHONE[0]) && has(PHONE[1]), never = false;
            for (String p : PHONE) never |= !has(p) && !shouldShowRequestPermissionRationale(p);
            // Android stops asking after two refusals. The app's own settings page is the only way then.
            if (!all && never && prefs.getBoolean("asked", false)) startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
            prefs.edit().putBoolean("asked", true).apply();
            tell("allow", all ? "yes" : "no");
        } else if (code == ASK_MIC && micWanted != null) {
            if (has(Manifest.permission.RECORD_AUDIO)) micWanted.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE}); else micWanted.deny();
            micWanted = null;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK_FILE && fileWanted != null) { fileWanted.onReceiveValue(uri == null ? null : new Uri[] {uri}); fileWanted = null; }
        else if (code == PICK_FOLDER) {
            if (uri != null) { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); prefs.edit().putString("folder", uri.toString()).apply(); }
            tell("folder", "");
        } else if (code == LISTEN) {
            ArrayList<String> heard = result == RESULT_OK && data != null ? data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
            tell("speech", heard == null || heard.isEmpty() ? "" : heard.get(0));
        } else if (code == SAVE_FILE) {
            if (uri == null) { toSave().delete(); tell("save", "cancelled"); return; }
            new Thread(() -> {
                String how = "saved";
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) { Files.copy(toSave().toPath(), out); }
                catch (IOException | RuntimeException e) { Log.e("Whisdeck", "Could not save the file", e); how = "failed"; }
                toSave().delete();
                String said = how;
                runOnUiThread(() -> tell("save", said));
            }).start();
        }
    }

    private class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (fileWanted != null) fileWanted.onReceiveValue(null);
            fileWanted = done;
            try { startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_FILE); }
            catch (ActivityNotFoundException e) { fileWanted = null; return false; }
            return true;
        }
        @Override public void onPermissionRequest(PermissionRequest r) {
            boolean mic = r.getResources().length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0]) && HOST.equals(r.getOrigin().getHost());
            if (!mic) r.deny();
            else if (has(Manifest.permission.RECORD_AUDIO)) r.grant(r.getResources());
            else { micWanted = r; requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MIC); }
        }
    }

    private class Pages extends WebViewClient {
        /** Call, WhatsApp, email and web links open in their own apps. Nothing but the deck opens here. */
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (HOST.equals(u.getHost())) return false;
            String scheme = String.valueOf(u.getScheme());
            if (!scheme.equals("tel") && !scheme.equals("https") && !scheme.equals("mailto")) return true;
            try { startActivity(new Intent(scheme.equals("tel") ? Intent.ACTION_DIAL : scheme.equals("mailto") ? Intent.ACTION_SENDTO : Intent.ACTION_VIEW, u)); }
            catch (ActivityNotFoundException e) { Log.w("Whisdeck", "No app opens " + scheme + " links"); }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
            try {
                if (path.startsWith("/__phone/")) return phone(path.substring(9), u);
                return new WebResourceResponse(typeOf(path), "utf-8", getAssets().open("web" + path));
            } catch (IOException | JSONException | RuntimeException e) {
                Log.w("Whisdeck", "Could not answer " + path, e);
                return new WebResourceResponse("text/plain", "utf-8", path.startsWith("/__phone/") ? 500 : 404, "Failed", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        }
    }

    private static String typeOf(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "woff2": return "font/woff2";
            case "webmanifest": case "json": return "application/json";
            default: return "text/plain";
        }
    }

    /* ---------- new versions ---------- */

    /** What the page hears: ready (with the version), none or failed. */
    private void news(String state, String version) {
        String value = "{\"state\":" + JSONObject.quote(state) + (version == null ? "" : ",\"version\":" + JSONObject.quote(version)) + "}";
        runOnUiThread(() -> tell("update", value));
    }

    private PackageInfo installed() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0); }
        catch (PackageManager.NameNotFoundException e) { throw new IllegalStateException(e); }
    }

    /** One file of the newest release. Only over https, and never more than most bytes. */
    private void download(String name, long most, OutputStream out) throws IOException {
        URL url;
        try { url = new URL(getPackageManager().getApplicationInfo(getPackageName(), PackageManager.GET_META_DATA).metaData.getString("updates") + name); }
        catch (PackageManager.NameNotFoundException e) { throw new IOException(e); }
        if (!url.getProtocol().equals("https")) throw new IOException("Updates come over https only");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        try (InputStream in = c.getInputStream()) {
            byte[] piece = new byte[65536];
            long got = 0;
            for (int n; (n = in.read(piece)) >= 0; out.write(piece, 0, n)) if ((got += n) > most) throw new IOException(name + " is too large");
        } finally { c.disconnect(); }
    }

    /** update.json, which scripts/android.mjs writes beside each APK. */
    private JSONObject latest() throws IOException, JSONException {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        download("update.json", 4096, text);
        return new JSONObject(text.toString("UTF-8"));
    }

    /** Fetches the new app, checks that it is the file the release describes, and hands it to Android. */
    private void install() throws IOException, JSONException, NoSuchAlgorithmException {
        JSONObject latest = latest();
        if (latest.getLong("versionCode") <= installed().getLongVersionCode()) { news("none", null); return; }
        File file = new File(getCacheDir(), "whisdeck.apk");
        try {
            MessageDigest sum = MessageDigest.getInstance("SHA-256");
            try (OutputStream out = new DigestOutputStream(new FileOutputStream(file), sum)) { download("whisdeck.apk", Math.min(latest.getLong("size"), LARGEST_APP), out); }
            if (!String.format("%064x", new BigInteger(1, sum.digest())).equalsIgnoreCase(latest.getString("sha256"))) throw new IOException("Not the file that the release describes");
            hand(file, latest.getString("version"));
        } finally { file.delete(); }
    }

    /** Android installs it only if it is signed with the same key as this app. */
    private void hand(File file, String version) throws IOException {
        PackageInstaller installer = getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (OutputStream out = session.openWrite("app", 0, file.length())) {
                Files.copy(file.toPath(), out);
                session.fsync(out);
            }
            // Android adds how it went to this intent, so it must be mutable. It names its receiver, so nothing else can get it.
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(this, id, new Intent(this, Installed.class).putExtra("version", version), flags).getIntentSender());
        } catch (IOException | RuntimeException e) { installer.abandonSession(id); throw e; }
    }

    /** Android's own question before an install. An app in the background may not open it, so it waits until the deck is looked at. */
    private void askToInstall() {
        if (confirm == null || !looking) return;
        startActivity(confirm);
        confirm = null;
    }

    /**
     * How an install went. It is not exported, so only Android reaches it, through the intent given to it above.
     * It must never be reached through the activity, which any app can start: that app could then have this one open what it likes.
     */
    public static class Installed extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent i) {
            MainActivity deck = shown;
            int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (deck == null || status == PackageInstaller.STATUS_SUCCESS) return;
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (ask == null) return;
                deck.confirm = ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                deck.askToInstall();
            } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) deck.news("ready", i.getStringExtra("version"));
            else {
                Log.e("Whisdeck", "Android did not install the new version: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                deck.news("failed", null);
            }
        }
    }

    /* ---------- what the phone knows ---------- */

    private WebResourceResponse phone(String what, Uri u) throws IOException, JSONException {
        String folder = prefs.getString("folder", "");
        switch (what) {
            case "status": return json(new JSONObject().put("contacts", has(PHONE[0])).put("calls", has(PHONE[1])).put("folder", folderName(folder)));
            case "contacts": return json(contacts());
            case "calls": return json(calls());
            case "shared": return json(shared());
            case "recordings": return json(recordings(Uri.parse(folder)));
            case "recording": {
                Uri file = Uri.parse(u.getQueryParameter("uri"));
                if (folder.isEmpty() || !file.toString().startsWith(folder + "/document/")) throw new IOException("Not in the chosen folder");
                InputStream in = getContentResolver().openInputStream(file);
                if (in == null) throw new IOException("Empty file");
                String type = getContentResolver().getType(file);
                return new WebResourceResponse(type != null && type.startsWith("audio/") ? type : "audio/mpeg", null, in);
            }
            default: throw new IOException("Unknown request");
        }
    }

    private static WebResourceResponse json(Object body) {
        return new WebResourceResponse("application/json", "utf-8", new ByteArrayInputStream(body.toString().getBytes(StandardCharsets.UTF_8)));
    }

    /** Same shape as Draft in src/lib/files.ts. */
    private JSONArray contacts() throws JSONException {
        Map<Long, JSONObject> people = new LinkedHashMap<>();
        String[] columns = {ContactsContract.Data.CONTACT_ID, ContactsContract.Data.DISPLAY_NAME_PRIMARY, ContactsContract.Data.MIMETYPE, ContactsContract.Data.DATA1, CommonDataKinds.Organization.TITLE};
        String where = ContactsContract.Data.MIMETYPE + " IN (?,?,?,?)";
        String[] kinds = {CommonDataKinds.Phone.CONTENT_ITEM_TYPE, CommonDataKinds.Email.CONTENT_ITEM_TYPE, CommonDataKinds.Organization.CONTENT_ITEM_TYPE, CommonDataKinds.Note.CONTENT_ITEM_TYPE};
        try (Cursor c = getContentResolver().query(ContactsContract.Data.CONTENT_URI, columns, where, kinds, ContactsContract.Data.CONTACT_ID + "," + ContactsContract.Data._ID)) {
            while (c != null && c.moveToNext()) {
                JSONObject p = people.get(c.getLong(0));
                if (p == null) {
                    p = new JSONObject().put("name", text(c, 1)).put("phones", new JSONArray()).put("email", "").put("company", "").put("trade", "").put("area", "").put("about", "").put("roles", new JSONArray()).put("verticals", new JSONArray());
                    people.put(c.getLong(0), p);
                }
                String kind = c.getString(2), value = text(c, 3);
                if (kind.equals(kinds[0])) { if (!value.isEmpty()) p.getJSONArray("phones").put(value); }
                else if (kind.equals(kinds[1])) first(p, "email", value);
                else if (kind.equals(kinds[2])) { first(p, "company", value); first(p, "trade", text(c, 4)); }
                else first(p, "about", value);
            }
        }
        return new JSONArray(people.values());
    }

    /** The first text file among those shared, also inside a zip. Photos and voice messages that come along are left alone. */
    private Object shared() throws JSONException {
        List<Uri> files = shared.getAndSet(null);
        if (files == null) return JSONObject.NULL;
        String name = "", text = null;
        for (Uri u : files) {
            String called = "";
            try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) { if (c != null && c.moveToFirst()) called = text(c, 0); }
            catch (RuntimeException e) { Log.w("Whisdeck", "A shared file has no name", e); }
            String type = String.valueOf(getContentResolver().getType(u)), low = called.toLowerCase(Locale.ROOT);
            boolean zip = low.endsWith(".zip") || type.equals("application/zip");
            if (!zip && !low.endsWith(".txt") && !type.startsWith("text/")) continue;
            name = called;
            try (InputStream in = getContentResolver().openInputStream(u)) {
                if (in == null) continue;
                if (!zip) { text = words(in); break; }
                ZipInputStream inside = new ZipInputStream(in);
                for (ZipEntry e; text == null && (e = inside.getNextEntry()) != null;) if (e.getName().toLowerCase(Locale.ROOT).endsWith(".txt")) text = words(inside);
                if (text != null) break;
            } catch (IOException | RuntimeException e) { Log.w("Whisdeck", "Could not read a shared file", e); }
        }
        return new JSONObject().put("name", name).put("text", text == null ? JSONObject.NULL : text);
    }

    private static String words(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] piece = new byte[65536];
        for (int n; (n = in.read(piece)) >= 0; out.write(piece, 0, n)) if (out.size() + n > LARGEST_TEXT) throw new IOException("Too large");
        return out.toString("UTF-8");
    }

    private static void first(JSONObject p, String key, String value) throws JSONException { if (p.getString(key).isEmpty()) p.put(key, value); }
    private static String text(Cursor c, int i) { String s = c.getString(i); return s == null ? "" : s.trim(); }

    /** Same shape as Call in src/lib/calls.ts. */
    private JSONArray calls() throws JSONException {
        JSONArray out = new JSONArray();
        String[] columns = {CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.TYPE};
        try (Cursor c = getContentResolver().query(CallLog.Calls.CONTENT_URI, columns, null, null, CallLog.Calls.DATE + " DESC")) {
            while (c != null && c.moveToNext()) {
                int type = c.getInt(4);
                if (type == CallLog.Calls.BLOCKED_TYPE || type == CallLog.Calls.VOICEMAIL_TYPE) continue;
                boolean talked = type == CallLog.Calls.INCOMING_TYPE || type == CallLog.Calls.OUTGOING_TYPE || type == CallLog.Calls.ANSWERED_EXTERNALLY_TYPE;
                out.put(new JSONObject().put("number", text(c, 0)).put("name", text(c, 1)).put("at", c.getLong(2)).put("seconds", talked ? c.getLong(3) : 0).put("way", type == CallLog.Calls.OUTGOING_TYPE ? "out" : "in"));
            }
        }
        return out;
    }

    private static String folderName(String folder) {
        if (folder.isEmpty()) return "";
        String id = DocumentsContract.getTreeDocumentId(Uri.parse(folder));
        return id.substring(id.indexOf(':') + 1);
    }

    /** Same shape as Recording in src/lib/calls.ts. Some dialers keep a folder per person, so a few levels are read. */
    private JSONArray recordings(Uri tree) throws JSONException {
        JSONArray out = new JSONArray();
        ContentResolver files = getContentResolver();
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_SIZE};
        List<String> level = Collections.singletonList(DocumentsContract.getTreeDocumentId(tree));
        for (int depth = 0; depth < 3 && !level.isEmpty(); depth++) {
            List<String> below = new ArrayList<>();
            for (String id : level) try (Cursor c = files.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), columns, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    String kind = text(c, 2), name = text(c, 1);
                    if (kind.equals(Document.MIME_TYPE_DIR)) below.add(c.getString(0));
                    else if (kind.startsWith("audio/") || name.matches("(?i).*\\.(mp3|m4a|amr|aac|wav|ogg|opus|3gp|mp4)"))
                        out.put(new JSONObject().put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)).toString()).put("name", name).put("modified", c.getLong(3)).put("size", c.getLong(4)));
                }
            }
            level = below;
        }
        return out;
    }
}
