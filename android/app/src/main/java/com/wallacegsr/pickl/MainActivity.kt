package com.wallacegsr.pickl

import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import java.io.File
import com.wallacegsr.pickl.databinding.ActivityMainBinding

/**
 * The app proper: a WebView pointed at the user's own server.
 *
 * Deliberately thin. Because the WebView's origin *is* the server's origin,
 * the existing cookie session works untouched -- no token rework, no API
 * shim, no second copy of the UI to keep in step. What this class does is
 * cover the handful of things a bare WebView gets wrong.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var origin: String
    private var lastLoadFailed = false

    // A file input the page opened and is waiting on, and where the camera was
    // asked to save, if "Take a photo" was offered. Both are cleared as soon as
    // the page has its answer.
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCapture: Pair<File, Uri>? = null

    private val fileChooser =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileCallback ?: return@registerForActivityResult
            pendingFileCallback = null
            val capture = pendingCapture
            pendingCapture = null

            val picked = mutableListOf<Uri>()
            if (result.resultCode == RESULT_OK) {
                val data = result.data
                // Several files come back as ClipData; one comes back as data.
                data?.clipData?.let { clip ->
                    for (i in 0 until clip.itemCount) picked += clip.getItemAt(i).uri
                }
                if (picked.isEmpty()) data?.data?.let { picked += it }
                // The camera returns nothing; the photo is where we asked it to go.
                if (picked.isEmpty() && capture != null && capture.first.length() > 0) picked += capture.second
            }
            // null, not an empty array, is how a WebView is told "cancelled";
            // either way the page's input must be answered or it never opens again.
            callback.onReceiveValue(picked.takeIf { it.isNotEmpty() }?.toTypedArray())
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Only ever the saved server. This activity is exported (for sharing),
        // so an extra naming a server could come from any app on the phone and
        // would turn this WebView -- cookie jar, JS bridge and all -- on a
        // host of its choosing. ConnectActivity saves before it opens us, so
        // the saved value is always the one it meant.
        origin = ServerStore.saved(this)
            // Storage cleared behind our back, or a share arrived before any
            // server was set up: the normal connect flow, rather than a crash.
            ?: run {
                startActivity(Intent(this, ConnectActivity::class.java))
                finish()
                return
            }

        // Light icons on the green bars, in light and dark mode alike, matching
        // the header the web app draws directly beneath them.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(getColor(R.color.pickl_green_dark)),
            navigationBarStyle = SystemBarStyle.dark(getColor(R.color.pickl_green_dark)),
        )
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        padForSystemBars(binding.root)

        configureWebView()
        configureBackNavigation()

        binding.swipeRefresh.setOnRefreshListener { binding.webView.reload() }
        binding.retryButton.setOnClickListener { retry() }
        // The only way back to the connect screen when the page will not load.
        // Without it, a wrong address or a server that has moved leaves the app
        // permanently stuck on the error panel with no way to correct it --
        // the web menu that normally offers this cannot render.
        binding.changeServerButton.setOnClickListener { confirmChangeServer() }

        if (savedInstanceState == null) {
            val shared = sharedImportUrl(intent)
            binding.webView.loadUrl(shared ?: origin)
            if (shared == null && intent?.action == Intent.ACTION_SEND) {
                showSnack(getString(R.string.share_no_link))
            }
        } else {
            binding.webView.restoreState(savedInstanceState)
        }
    }

    /**
     * A share while the app is already open (singleTask delivers it here
     * rather than starting a second copy). Anything that is not a share with
     * a link in it is ignored, and the page the person was on stays put.
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val url = sharedImportUrl(intent)
        if (url != null) {
            binding.errorPanel.visibility = View.GONE
            binding.swipeRefresh.visibility = View.VISIBLE
            binding.webView.loadUrl(url)
        } else if (intent.action == Intent.ACTION_SEND) {
            showSnack(getString(R.string.share_no_link))
        }
    }

    /**
     * For "Share -> Pickl": the saved server's /share page with the shared
     * link, or null if the intent is not a share or carries no http(s) link.
     * /share goes on to the import page, by way of the login page if the
     * session has expired, so the link survives signing in.
     *
     * Browsers put the link in EXTRA_TEXT, often after the page title
     * ("Easy chicken curry https://..."); a few put it in EXTRA_SUBJECT. Only
     * the link travels on -- to our own server's page, which fetches a
     * draft and saves nothing until the person presses Save.
     */
    private fun sharedImportUrl(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val candidates = listOfNotNull(
            intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            intent.getStringExtra(Intent.EXTRA_SUBJECT),
        )
        val link = candidates.firstNotNullOfOrNull { text ->
            SHARED_LINK.find(text)?.value?.trimEnd(')', '.', ',', ';', ':', '!', '?', ']')
        } ?: return null
        val scheme = Uri.parse(link).scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        return "$origin/share?url=${Uri.encode(link)}"
    }

    private fun configureWebView() = with(binding.webView.settings) {
        javaScriptEnabled = true

        // Pickl keeps the theme preference, the sidebar collapse state and the
        // meal-plan column widths in localStorage, and reads them in a
        // pre-hydration inline script. This is off by default in a WebView;
        // leaving it off makes dark mode silently fail to persist.
        domStorageEnabled = true

        loadsImagesAutomatically = true
        mediaPlaybackRequiresUserGesture = true

        // No file:// or content:// access: no page needs to load local files,
        // and a WebView that can is a much larger target. Uploads are a
        // different path -- a file the person picks reaches the page through
        // onShowFileChooser (PicklChromeClient), not by URL.
        allowFileAccess = false
        allowContentAccess = false

        // Let the server recognise the shell if it ever wants to adapt.
        userAgentString = "$userAgentString ${ServerProbe.USER_AGENT_SUFFIX}"

        cacheMode = WebSettings.LOAD_DEFAULT

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(binding.webView, true)
        }

        binding.webView.webViewClient = PicklWebViewClient()
        binding.webView.webChromeClient = PicklChromeClient()
        binding.webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            startDownload(url, userAgent, contentDisposition, mimeType)
        }

        // Lets the web app's own account menu offer Reload and Change server,
        // so the app has one menu instead of a native toolbar stacked above the
        // page's own header.
        //
        // Only @JavascriptInterface-annotated methods are reachable (true since
        // API 17; this app requires 26). The surface is deliberately two no-arg
        // methods: an injected object is visible to every frame, including any
        // iframe, so the worst a hostile one could do is reload the page or
        // raise a dialog the user can cancel. Nothing here acts without either
        // being harmless or asking first.
        binding.webView.addJavascriptInterface(PicklBridge(), "PicklShell")
    }

    /** @see com.wallacegsr.pickl web app `src/lib/shell.ts` for the contract. */
    private inner class PicklBridge {

        // Both of these arrive on a background thread -- WebView calls
        // JavascriptInterface methods off the UI thread -- so every line that
        // touches a View or shows a dialog has to be posted back.

        @android.webkit.JavascriptInterface
        fun reload() {
            runOnUiThread { binding.webView.reload() }
        }

        @android.webkit.JavascriptInterface
        fun changeServer() {
            runOnUiThread { confirmChangeServer() }
        }
    }

    /**
     * Hands a download to Android's DownloadManager.
     *
     * The cookie forwarding is the part that is easy to miss: DownloadManager
     * runs in a different process with its own (empty) cookie jar, so without
     * this every export -- the meal plan JSON and iCal, the shopping list --
     * would follow the server's redirect to /login and silently save the login
     * page instead of the file.
     */
    private fun startDownload(
        url: String,
        userAgent: String?,
        contentDisposition: String?,
        mimeType: String?
    ) {
        // Only ever download from the configured server. A page cannot use us
        // as a general-purpose fetcher for somewhere else.
        if (!isSameOrigin(url)) {
            openExternally(url)
            return
        }

        try {
            val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                CookieManager.getInstance().getCookie(url)?.let {
                    addRequestHeader("Cookie", it)
                }
                userAgent?.let { addRequestHeader("User-Agent", it) }
                setMimeType(mimeType)
                setTitle(filename)
                setDescription(getString(R.string.download_from_pickl))
                setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
            }
            (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            showSnack(getString(R.string.download_started, filename))
        } catch (_: Exception) {
            showSnack(getString(R.string.download_failed))
        }
    }

    private inner class PicklWebViewClient : WebViewClient() {

        /*
         * Note what is NOT overridden here: onReceivedSslError.
         *
         * Overriding it to call proceed() is the standard cure-all found in
         * WebView tutorials, and it silently disables certificate validation
         * for every request the app makes -- turning a self-hosted app that
         * carries a session cookie into something trivially interceptable. If
         * the certificate does not validate, the right fix is on the server
         * (Let's Encrypt via the DSM reverse proxy), not here.
         */

        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest
        ): Boolean {
            val url = request.url.toString()

            // Keep the app on the user's server; everything else -- a recipe's
            // source link, a mailto:, a tel: -- belongs to the system, so the
            // user is never trapped in a page with no way back.
            if (isSameOrigin(url)) return false

            openExternally(url)
            return true
        }

        override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
            lastLoadFailed = false
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            binding.swipeRefresh.isRefreshing = false
            // Persist the session cookie now rather than at process death,
            // which is not guaranteed to run.
            CookieManager.getInstance().flush()

            if (!lastLoadFailed) {
                binding.errorPanel.visibility = View.GONE
                binding.swipeRefresh.visibility = View.VISIBLE
            }
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            // Subresource failures (a missing icon) must not blank the app.
            if (!request.isForMainFrame) return

            lastLoadFailed = true
            binding.swipeRefresh.isRefreshing = false
            binding.errorText.text = getString(R.string.error_unreachable, origin)
            binding.errorPanel.visibility = View.VISIBLE
            binding.swipeRefresh.visibility = View.GONE
        }
    }

    /**
     * Opens the system picker for a page's <input type="file">.
     *
     * A bare WebView ignores file inputs entirely, so without this the recipe
     * form's "Add photos" and the import page's "Choose a file" did nothing in
     * the app. An input that asks for capture -- the form's "Take a photo" --
     * goes straight to the camera app; every other input opens the picker.
     *
     * The camera is never offered inside the picker's chooser. That would have
     * the chooser start the camera on our behalf, and the grant to write into
     * our FileProvider does not reliably travel with it, so on some phones the
     * photo would silently never arrive. The web form shows the two as
     * separate buttons anyway.
     *
     * Whatever comes back is a content:// URI the WebView reads itself.
     */
    private inner class PicklChromeClient : WebChromeClient() {
        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<Uri>>?,
            fileChooserParams: WebChromeClient.FileChooserParams?
        ): Boolean {
            if (filePathCallback == null || fileChooserParams == null) return false
            // A chooser still open from before is answered "cancelled" first:
            // a page left waiting on it would never open another.
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = filePathCallback
            pendingCapture = null

            val accept = fileChooserParams.acceptTypes.map { it.trim() }.filter { it.isNotEmpty() }
            val wantsImages = accept.isNotEmpty() && accept.all { it.startsWith("image/") }

            val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (wantsImages) "image/*" else "*/*"
                val mimeTypes = accept.filter { it.contains('/') }.toTypedArray()
                if (!wantsImages && mimeTypes.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
                putExtra(
                    Intent.EXTRA_ALLOW_MULTIPLE,
                    fileChooserParams.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
                )
            }
            val camera = if (wantsImages && fileChooserParams.isCaptureEnabled) cameraIntent() else null
            val intent = camera ?: pick

            return try {
                fileChooser.launch(intent)
                true
            } catch (_: ActivityNotFoundException) {
                pendingFileCallback = null
                pendingCapture = null
                filePathCallback.onReceiveValue(null)
                showSnack(getString(R.string.no_app_to_pick_file))
                true
            }
        }
    }

    /**
     * An intent asking the camera app to save one photo into our cache, or
     * null if the phone has no camera app. Older captures are cleared first:
     * once the page has uploaded a photo it has no further use here.
     */
    private fun cameraIntent(): Intent? {
        val probe = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
        if (probe.resolveActivity(packageManager) == null) return null
        return try {
            val dir = File(cacheDir, "captures").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "$packageName.photos", file)
            pendingCapture = file to uri
            probe.putExtra(MediaStore.EXTRA_OUTPUT, uri)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: Exception) {
            null
        }
    }

    private fun isSameOrigin(url: String): Boolean = try {
        val candidate = Uri.parse(url)
        val base = Uri.parse(origin)
        candidate.scheme?.lowercase() == base.scheme?.lowercase() &&
            candidate.host?.lowercase() == base.host?.lowercase() &&
            candidate.port == base.port
    } catch (_: Exception) {
        false
    }

    private fun openExternally(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: ActivityNotFoundException) {
            showSnack(getString(R.string.no_app_to_open_link))
        }
    }

    private fun configureBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    // Without this, back closes the app from anywhere in the
                    // site -- including a modal or a recipe page.
                    if (binding.webView.canGoBack()) {
                        binding.webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )
    }

    private fun retry() {
        binding.errorPanel.visibility = View.GONE
        binding.swipeRefresh.visibility = View.VISIBLE
        binding.webView.loadUrl(origin)
    }

    private fun showSnack(message: String) {
        com.google.android.material.snackbar.Snackbar
            .make(binding.root, message, com.google.android.material.snackbar.Snackbar.LENGTH_LONG)
            .show()
    }

    private fun confirmChangeServer() {
        AlertDialog.Builder(this)
            .setTitle(R.string.change_server)
            .setMessage(R.string.change_server_message)
            .setPositiveButton(R.string.change_server_confirm) { _, _ ->
                // Drop the session with the old server too -- leaving a live
                // cookie for a host the user is walking away from is careless.
                CookieManager.getInstance().removeAllCookies(null)
                CookieManager.getInstance().flush()
                // And the shopping list the old server's pages kept on this
                // phone for shopping without a signal.
                WebStorage.getInstance().deleteAllData()
                binding.webView.clearHistory()
                ServerStore.clear(this)
                startActivity(
                    Intent(this, ConnectActivity::class.java)
                        .putExtra(ConnectActivity.EXTRA_CHANGE_SERVER, true)
                )
                finish()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        binding.webView.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    companion object {
        /**
         * Still sent by ConnectActivity, but no longer read: see onCreate. Kept
         * so the two activities' contract stays visible in one place.
         */
        const val EXTRA_ORIGIN = "origin"

        /** The first http(s) link in shared text. */
        private val SHARED_LINK = Regex("""https?://[^\s<>"']+""", RegexOption.IGNORE_CASE)
    }
}
