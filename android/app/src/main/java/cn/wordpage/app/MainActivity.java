package cn.wordpage.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Point;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final String LOCAL_HOST = "appassets.androidplatform.net";
    private static final int PICK_PHOTO = 10;
    private static final int TAKE_PHOTO = 11;

    private WebView page;
    private ValueCallback<Uri[]> chooser;
    private File capture;
    private Uri captureUri;
    private TextRecognizer recognizer;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        removeOldCaptures();
        recognizer = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        page = new WebView(this);
        setContentView(page);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // The system picker supplies content:// URIs that WebView uses for file inputs.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        page.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isLocal(uri)) return assets.shouldInterceptRequest(uri);
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                    return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result, FileChooserParams options) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = result;
                if (options.isCaptureEnabled() && openCamera()) return true;
                openGallery(options.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                return true;
            }
        });
        page.addJavascriptInterface(new NativeOcr(), "WordpageOCR");
        page.loadUrl("https://" + LOCAL_HOST + "/assets/index.html");
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && LOCAL_HOST.equals(uri.getHost());
    }

    private void removeOldCaptures() {
        File[] images = new File(getCacheDir(), "captures").listFiles();
        if (images == null) return;
        long cutoff = System.currentTimeMillis() - 86_400_000L;
        for (File image : images) {
            if (image.isFile() && image.lastModified() < cutoff) image.delete();
        }
    }

    private boolean openCamera() {
        try {
            File directory = new File(getCacheDir(), "captures");
            if (!directory.exists() && !directory.mkdirs()) return false;
            capture = File.createTempFile("page-", ".jpg", directory);
            captureUri = FileProvider.getUriForFile(this, getPackageName() + ".photos", capture);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
            intent.setClipData(ClipData.newRawUri("photo", captureUri));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, TAKE_PHOTO);
            return true;
        } catch (ActivityNotFoundException | IOException | IllegalArgumentException | SecurityException error) {
            if (capture != null) capture.delete();
            capture = null;
            captureUri = null;
            Toast.makeText(this, "无法打开相机，可以从相册选择照片。", Toast.LENGTH_SHORT).show();
            return false;
        }
    }

    private void openGallery(boolean multiple) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        try {
            startActivityForResult(intent, PICK_PHOTO);
        } catch (ActivityNotFoundException error) {
            finishChooser(null);
            Toast.makeText(this, "找不到系统的照片选择器。", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == TAKE_PHOTO) {
            Uri[] uris = result == RESULT_OK && capture != null && capture.length() > 0
                    ? new Uri[]{captureUri} : null;
            if (uris == null && capture != null) capture.delete();
            capture = null;
            captureUri = null;
            finishChooser(uris);
        } else if (request == PICK_PHOTO) {
            ArrayList<Uri> uris = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData items = data.getClipData();
                if (items != null) {
                    for (int index = 0; index < items.getItemCount(); index++) {
                        Uri uri = items.getItemAt(index).getUri();
                        if (uri != null) uris.add(uri);
                    }
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }
            }
            finishChooser(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
        }
    }

    private void finishChooser(Uri[] uris) {
        ValueCallback<Uri[]> result = chooser;
        chooser = null;
        if (result != null) result.onReceiveValue(uris);
    }

    private final class NativeOcr {
        @JavascriptInterface
        public void scan(String id, String jpeg) {
            if (id == null || !id.matches("\\d{1,12}") || jpeg == null || jpeg.length() > 10_000_000) {
                if (id != null) sendError(id, "照片过大，请裁成单页后再试。");
                return;
            }
            Bitmap bitmap;
            try {
                byte[] data = Base64.decode(jpeg, Base64.DEFAULT);
                bitmap = BitmapFactory.decodeByteArray(data, 0, data.length);
            } catch (IllegalArgumentException error) {
                bitmap = null;
            }
            if (bitmap == null) {
                sendError(id, "无法读取这张照片。");
                return;
            }
            Bitmap decoded = bitmap;
            try {
                recognizer.process(InputImage.fromBitmap(decoded, 0))
                        .addOnSuccessListener(text -> sendLines(id, text))
                        .addOnFailureListener(error -> sendError(id, "本地文字识别失败，请换一张清晰的书页。"))
                        .addOnCompleteListener(task -> decoded.recycle());
            } catch (RuntimeException error) {
                decoded.recycle();
                sendError(id, "无法启动本地文字识别。");
            }
        }
    }

    private void sendLines(String id, Text text) {
        try {
            JSONArray items = new JSONArray();
            for (Text.TextBlock block : text.getTextBlocks()) {
                for (Text.Line line : block.getLines()) {
                    JSONArray polygon = new JSONArray();
                    Point[] points = line.getCornerPoints();
                    Rect rect = line.getBoundingBox();
                    if (points != null && points.length != 0) {
                        for (Point point : points) polygon.put(point(point.x, point.y));
                    } else if (rect != null) {
                        polygon.put(point(rect.left, rect.top)).put(point(rect.right, rect.bottom));
                    }
                    if (polygon.length() == 0) continue;
                    items.put(new JSONObject().put("text", line.getText()).put("poly", polygon)
                            .put("score", 1));
                }
            }
            sendResult(id, new JSONObject().put("items", items));
        } catch (JSONException error) {
            sendError(id, "无法整理识别结果。");
        }
    }

    private static JSONArray point(int x, int y) {
        return new JSONArray().put(x).put(y);
    }

    private void sendError(String id, String message) {
        try {
            sendResult(id, new JSONObject().put("error", message));
        } catch (JSONException ignored) {
            // The error field always contains a non-null string.
        }
    }

    private void sendResult(String id, JSONObject data) {
        runOnUiThread(() -> {
            if (page == null || isDestroyed()) return;
            page.evaluateJavascript("window.wordpageNativeResult(" + JSONObject.quote(id) + "," + data + ")", null);
        });
    }

    @Override
    protected void onDestroy() {
        finishChooser(null);
        recognizer.close();
        page.destroy();
        page = null;
        super.onDestroy();
    }
}
