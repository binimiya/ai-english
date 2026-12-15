package com.aienglish.app;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

@CapacitorPlugin(name = "AutoUpdate")
public class AutoUpdatePlugin extends Plugin {
    private static final String UPDATE_URL =
            "https://bdkqwiqzhxkojlgsfhua.supabase.co/storage/v1/object/public/updates/latest.json";

    private JSONObject fetchManifest() throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(UPDATE_URL + "?ts=" + System.currentTimeMillis());
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Cache-Control", "no-cache");
            int code = conn.getResponseCode();
            if (code != 200) throw new Exception("update server " + code);
            InputStream in = conn.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new JSONObject(out.toString(StandardCharsets.UTF_8.name()));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private long currentVersionCode() throws Exception {
        PackageManager pm = getContext().getPackageManager();
        if (Build.VERSION.SDK_INT >= 28) {
            return pm.getPackageInfo(getContext().getPackageName(), 0).getLongVersionCode();
        }
        return pm.getPackageInfo(getContext().getPackageName(), 0).versionCode;
    }

    private String currentVersionName() throws Exception {
        return getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0).versionName;
    }

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT >= 26) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    private void openUnknownSourcesSettings() {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void info(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("versionName", currentVersionName());
            ret.put("versionCode", currentVersionCode());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("读取版本信息失败");
        }
    }

    @PluginMethod
    public void check(PluginCall call) {
        try {
            JSONObject manifest = fetchManifest();
            JSONObject android = manifest.optJSONObject("android");
            if (android == null) {
                call.resolve();
                return;
            }
            long remoteCode = android.optLong("versionCode", 0);
            long localCode = currentVersionCode();
            if (remoteCode <= localCode) {
                call.resolve();
                return;
            }
            JSObject ret = new JSObject();
            ret.put("version", android.optString("versionName", manifest.optString("version", "")));
            ret.put("currentVersion", currentVersionName());
            ret.put("notes", manifest.optString("notes", ""));
            ret.put("size", android.optLong("size", 0));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("检查更新失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        try {
            if (!canInstallPackages()) {
                openUnknownSourcesSettings();
                JSObject ret = new JSObject();
                ret.put("needsPermission", true);
                call.resolve(ret);
                return;
            }

            JSONObject manifest = fetchManifest();
            JSONObject android = manifest.optJSONObject("android");
            if (android == null || android.optString("url").isEmpty()) {
                call.reject("更新清单缺少安装包地址");
                return;
            }
            String versionName = android.optString("versionName", manifest.optString("version", "new"));
            String expectedSha = android.optString("sha256", "").toLowerCase();
            long total = android.optLong("size", 0);

            File dir = new File(getContext().getCacheDir(), "updates");
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("无法创建更新缓存目录");
                return;
            }
            File apk = new File(dir, "aienglish-" + versionName.replaceAll("[^0-9A-Za-z._-]", "_") + ".apk");

            HttpURLConnection conn = null;
            try {
                URL url = new URL(android.optString("url"));
                if (!"https".equalsIgnoreCase(url.getProtocol())) {
                    call.reject("更新地址不合法");
                    return;
                }
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(60000);
                conn.setInstanceFollowRedirects(true);
                int code = conn.getResponseCode();
                if (code != 200) {
                    call.reject("下载更新失败（" + code + "）");
                    return;
                }
                long contentLength = conn.getContentLengthLong();
                long size = contentLength > 0 ? contentLength : total;
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                InputStream in = conn.getInputStream();
                BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(apk));
                byte[] buf = new byte[65536];
                long received = 0;
                int lastPercent = -1;
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    digest.update(buf, 0, n);
                    received += n;
                    if (size > 0) {
                        int percent = (int) Math.min(99, received * 100 / size);
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("percent", percent);
                            notifyListeners("progress", progress);
                        }
                    }
                }
                out.flush();
                out.close();
                in.close();

                String actualSha = toHex(digest.digest());
                if (!expectedSha.isEmpty() && !expectedSha.equals(actualSha)) {
                    apk.delete();
                    call.reject("更新包校验失败，请重试");
                    return;
                }
                JSObject progressDone = new JSObject();
                progressDone.put("percent", 100);
                notifyListeners("progress", progressDone);

                Uri uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                final Intent launchIntent = intent;
                getActivity().runOnUiThread(() -> getActivity().startActivity(launchIntent));

                JSObject ret = new JSObject();
                ret.put("started", true);
                call.resolve(ret);
            } catch (Exception e) {
                if (apk.exists()) apk.delete();
                call.reject("下载更新失败：" + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        } catch (Exception e) {
            call.reject("更新失败：" + e.getMessage());
        }
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
