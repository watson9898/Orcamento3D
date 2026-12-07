package br.com.orca3d

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import androidx.core.content.FileProvider
import java.io.File
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingBackupJson: String? = null
    private var pendingBackupName: String = "Orcamento3D_backup.json"
    private val backupExecutor = Executors.newSingleThreadExecutor()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0D1012"))
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true          // localStorage = ajustes e historico
            allowFileAccess = false
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
        }
        web.addJavascriptInterface(Bridge(), "Android")
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                val types = params.acceptTypes ?: emptyArray()
                val isDriveImage = types.any { it.contains("image/drive") }
                val isImage = types.any { it.contains("image") }
                val isJson = types.any { it.contains("json") }
                return try {
                    if (isDriveImage) {
                        // ACTION_OPEN_DOCUMENT abre o seletor nativo com acesso direto ao Google Drive, Fotos e Arquivos
                        val doc = Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("image/*")
                        startActivityForResult(doc, REQ_FILE)
                    } else if (isImage) {
                        val pick = Intent(Intent.ACTION_GET_CONTENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("image/*")
                        startActivityForResult(Intent.createChooser(pick, "Escolher foto (Galeria ou Drive)"), REQ_FILE)
                    } else if (isJson) {
                        val docJson = Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("*/*")
                        startActivityForResult(Intent.createChooser(docJson, "Escolher backup (.json)"), REQ_FILE)
                    } else {
                        val doc3d = Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("*/*")
                        startActivityForResult(Intent.createChooser(doc3d, "Arquivo 3D (.stl, .3mf, .gcode)"), REQ_FILE)
                    }
                    true
                } catch (e: ActivityNotFoundException) {
                    fileCallback = null; false
                }
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (url.startsWith("file:///android_asset/")) return false
                openExternal(url); return true
            }
        }
        if (Build.VERSION.SDK_INT >= 30) {
            web.setOnApplyWindowInsetsListener { v, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val ime = insets.getInsets(WindowInsets.Type.ime())
                v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
                WindowInsets.CONSUMED
            }
        }
        setContentView(web)
        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl("file:///android_asset/index.html")

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { handleBack() }
        }
    }

    private fun openExternal(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "Nenhum app para abrir este link", Toast.LENGTH_SHORT).show()
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun openUrl(url: String) {
            if (url.startsWith("https://")) runOnUiThread { openExternal(url) }
        }

        @JavascriptInterface
        fun shareImage(base64Png: String, text: String) {
            shareFile(base64Png, "orcamento.png", "image/png", text)
        }

        @JavascriptInterface
        fun sharePdf(base64Pdf: String, fileName: String, text: String) {
            val safe = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "orcamento.pdf" }
            shareFile(base64Pdf, safe, "application/pdf", text)
        }

        @JavascriptInterface
        fun saveBackup(jsonText: String, fileName: String) {
            val safe = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "Orcamento3D_backup.json" }
            pendingBackupJson = jsonText
            pendingBackupName = safe
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, safe)
                        .addFlags(
                            Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        )
                    startActivityForResult(intent, REQ_BACKUP_SAVE)
                } catch (e: ActivityNotFoundException) {
                    val b64 = Base64.encodeToString(jsonText.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                    shareFile(b64, safe, "application/json", "Backup do histórico — Orçamento 3D")
                    web.evaluateJavascript("window.onBackupSaved && window.onBackupSaved(true)", null)
                }
            }
        }

        @JavascriptInterface
        fun autoSaveBackup(jsonText: String) {
            backupExecutor.execute {
                val ok = writeAutoBackupAll(jsonText)
                if (ok) {
                    runOnUiThread {
                        web.evaluateJavascript("window.onAutoBackupDone && window.onAutoBackupDone(true)", null)
                    }
                }
            }
        }

        @JavascriptInterface
        fun readAutoBackup(): String {
            return try {
                // 1) Copia privada (sobrevive a limpeza de cache do WebView e vai no backup Google do Android)
                val priv = File(filesDir, AUTO_BACKUP_FILE)
                if (priv.exists() && priv.length() > 2) {
                    return priv.readText(Charsets.UTF_8)
                }
                val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                // 2) Arquivo escolhido pelo usuario (ex.: Google Drive) se ainda acessivel
                val userUri = prefs.getString(KEY_USER_URI, null)
                if (!userUri.isNullOrBlank()) {
                    val txt = readUriText(Uri.parse(userUri))
                    if (!txt.isNullOrBlank()) return txt
                }
                // 3) Copia automatica em Downloads/Orcamento3D
                val mediaUri = prefs.getString(KEY_MEDIA_URI, null)
                if (!mediaUri.isNullOrBlank()) {
                    val txt = readUriText(Uri.parse(mediaUri))
                    if (!txt.isNullOrBlank()) return txt
                }
                ""
            } catch (e: Exception) {
                ""
            }
        }

        private fun shareFile(base64Data: String, fileName: String, mime: String, text: String) {
            val dir = File(cacheDir, "share").apply { mkdirs() }
            val f = File(dir, fileName)
            f.writeBytes(Base64.decode(base64Data, Base64.DEFAULT))
            val uri = FileProvider.getUriForFile(this@MainActivity, "br.com.orca3d.files", f)
            val send = Intent(Intent.ACTION_SEND)
                .setType(mime)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .putExtra(Intent.EXTRA_TEXT, text)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = ClipData.newRawUri("orcamento", uri)
            val chooser = Intent.createChooser(send, "Enviar orçamento").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            runOnUiThread { startActivity(chooser) }
        }
    }

    @Deprecated("API antiga, suficiente aqui")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FILE) {
            val uri = if (resultCode == RESULT_OK) data?.data else null
            fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
            fileCallback = null
        } else if (requestCode == REQ_BACKUP_SAVE) {
            val uri = if (resultCode == RESULT_OK) data?.data else null
            val content = pendingBackupJson
            pendingBackupJson = null
            if (uri != null && content != null) {
                try {
                    contentResolver.openOutputStream(uri, "wt")?.use { out ->
                        out.write(content.toByteArray(Charsets.UTF_8))
                    }
                    // Tenta manter permissao persistente para atualizar automaticamente esse arquivo tambem (ex.: Drive)
                    try {
                        contentResolver.takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        )
                        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                            .edit()
                            .putString(KEY_USER_URI, uri.toString())
                            .apply()
                    } catch (_: Exception) { /* provedor sem permissao persistente */ }
                    web.evaluateJavascript("window.onBackupSaved && window.onBackupSaved(true)", null)
                } catch (e: Exception) {
                    Toast.makeText(this, "Erro ao salvar backup: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        } else super.onActivityResult(requestCode, resultCode, data)
    }

    private fun readUriText(uri: Uri): String? {
        return try {
            contentResolver.openInputStream(uri)?.use { it.bufferedReader(Charsets.UTF_8).readText() }
        } catch (_: Exception) {
            null
        }
    }

    private fun writeUriBytes(uri: Uri, bytes: ByteArray): Boolean {
        return try {
            contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) } != null
        } catch (_: Exception) {
            false
        }
    }

    private fun writeAutoBackupAll(jsonText: String): Boolean {
        val bytes = jsonText.toByteArray(Charsets.UTF_8)
        var anyOk = false

        // 1) Copia privada interna (sobrevive a cache limpo + Android Auto Backup na nuvem Google)
        try {
            val tmp = File(filesDir, "$AUTO_BACKUP_FILE.tmp")
            val dst = File(filesDir, AUTO_BACKUP_FILE)
            tmp.writeBytes(bytes)
            if (!tmp.renameTo(dst)) dst.writeBytes(bytes)
            anyOk = true
        } catch (_: Exception) {}

        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

        // 2) Copia silenciosa em Downloads/Orcamento3D/Orcamento3D_backup_auto.json (sobrevive a desinstalacao, sem permissoes no Android 10+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            var wroteMedia = false
            val savedMediaUri = prefs.getString(KEY_MEDIA_URI, null)
            if (!savedMediaUri.isNullOrBlank()) {
                wroteMedia = writeUriBytes(Uri.parse(savedMediaUri), bytes)
            }
            if (!wroteMedia) {
                try {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, AUTO_BACKUP_FILE)
                        put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Orcamento3D")
                    }
                    val newUri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (newUri != null && writeUriBytes(newUri, bytes)) {
                        prefs.edit().putString(KEY_MEDIA_URI, newUri.toString()).apply()
                        wroteMedia = true
                    }
                } catch (_: Exception) {}
            }
            if (wroteMedia) anyOk = true
        } else {
            try {
                val extDir = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS)
                if (extDir != null) {
                    File(extDir, AUTO_BACKUP_FILE).writeBytes(bytes)
                    anyOk = true
                }
            } catch (_: Exception) {}
        }

        // 3) Se o usuario ja vinculou um arquivo proprio (ex.: Google Drive), mantem atualizado tambem
        val userUri = prefs.getString(KEY_USER_URI, null)
        if (!userUri.isNullOrBlank()) {
            if (writeUriBytes(Uri.parse(userUri), bytes)) anyOk = true
        }

        return anyOk
    }

    private fun handleBack() {
        web.evaluateJavascript("window.appBack ? window.appBack() : false") { r ->
            if (r != "true") finish()
        }
    }

    @Deprecated("Android < 13")
    override fun onBackPressed() { handleBack() }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    companion object {
        private const val REQ_FILE = 7
        private const val REQ_BACKUP_SAVE = 8
        private const val PREFS_NAME = "orca3d_backup_prefs"
        private const val KEY_MEDIA_URI = "media_backup_uri"
        private const val KEY_USER_URI = "user_backup_uri"
        private const val AUTO_BACKUP_FILE = "Orcamento3D_backup_auto.json"
    }
}
