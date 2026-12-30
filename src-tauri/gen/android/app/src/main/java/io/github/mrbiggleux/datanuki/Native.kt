package io.github.mrbiggleux.datanuki

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileNotFoundException
import java.lang.ref.WeakReference
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.concurrent.LinkedBlockingQueue
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Ce qu'Android n'offre qu'en Java : coffre du système, documents choisis (`content://`), ouverture
 * d'un fichier par une autre application. Appelé par le moteur (`src-tauri/src/android.rs`), jamais
 * par la page. Une seule entrée, [run] ; une exception devient l'erreur rendue au moteur.
 */
object Native {
  private var activity = WeakReference<MainActivity>(null)

  /** Réponses du sélecteur ouvert ; vidée avant chaque ouverture. */
  private val picked = LinkedBlockingQueue<List<String>>()

  fun attach(main: MainActivity) {
    activity = WeakReference(main)
  }

  /** Activité détruite pendant un choix : le moteur, qui attend, reçoit une annulation. */
  fun detach(main: MainActivity) {
    if (activity.get() === main) activity.clear()
    picked.offer(emptyList())
  }

  @JvmStatic
  fun run(context: Context, action: String, first: String, second: String): String? =
    when (action) {
      "secret-get" -> Secrets.get(context, first)
      "secret-set" -> done { Secrets.set(context, first, second) }
      "secret-delete" -> done { Secrets.delete(context, first) }
      "pick" -> pick(multiple = first == "multiple")
      "create" -> create(first)
      "name" -> query(context, first, OpenableColumns.DISPLAY_NAME)
      "modified" -> query(context, first, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
      "copy-in" -> done { copyIn(context, Uri.parse(first), File(second)) }
      "copy-out" -> done { copyOut(context, File(first), Uri.parse(second)) }
      "open" -> done { open(context, File(first), second) }
      "installer" -> installer(context)
      "leave" -> done { activity.get()?.let { it.runOnUiThread { it.moveTaskToBack(true) } } }
      else -> throw IllegalArgumentException(action)
    }

  /** Application qui a installé celle-ci : le Play Store, un navigateur… ; `null` : `adb`. */
  private fun installer(context: Context): String? {
    val packages = context.packageManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
      return packages.getInstallSourceInfo(context.packageName).installingPackageName
    @Suppress("DEPRECATION") return packages.getInstallerPackageName(context.packageName)
  }

  private inline fun done(block: () -> Unit): String? {
    block()
    return null
  }

  /* ── Documents ─────────────────────────────────────────────────────────── */

  private const val LASTING =
    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

  /** Adresses choisies, une par ligne ; `null` si l'utilisateur annule. */
  private fun pick(multiple: Boolean): String? =
    // Tous les types : Android ne connaît ni `.sql` ni `.duckdb`.
    ask(
      Intent(Intent.ACTION_OPEN_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*")
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
    )

  private fun create(name: String): String? =
    // Type neutre : un type précis ferait ajouter une extension au nom (« ventes.csv.txt »).
    ask(
      Intent(Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(Intent.CATEGORY_OPENABLE)
        .setType("application/octet-stream")
        .putExtra(Intent.EXTRA_TITLE, name)
    )

  /** Ouvre un sélecteur du système et attend le choix (jamais sur le fil de l'interface). */
  private fun ask(intent: Intent): String? {
    val main = activity.get() ?: throw IllegalStateException("no activity")
    picked.clear()
    main.runOnUiThread {
      try {
        main.launchActivityForResult(intent.addFlags(LASTING)) { result ->
          val data = result?.data
          val several = data?.clipData
          val uris =
            if (several != null) (0 until several.itemCount).map { several.getItemAt(it).uri }
            else listOfNotNull(data?.data)
          uris.forEach { keep(main, it) }
          picked.offer(uris.map(Uri::toString))
        }
      } catch (e: ActivityNotFoundException) {
        picked.offer(emptyList())
      }
    }
    return picked.take().joinToString("\n").ifEmpty { null }
  }

  /** Accès gardé après un redémarrage (feuille liée au fichier) ; en lecture seule au besoin. */
  private fun keep(context: Context, uri: Uri) {
    for (flags in listOf(LASTING, Intent.FLAG_GRANT_READ_URI_PERMISSION)) {
      try {
        context.contentResolver.takePersistableUriPermission(uri, flags)
        return
      } catch (_: SecurityException) {}
    }
  }

  private fun query(context: Context, uri: String, column: String): String? =
    context.contentResolver.query(Uri.parse(uri), arrayOf(column), null, null, null)?.use {
      if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null
    }

  private fun copyIn(context: Context, uri: Uri, file: File) {
    val input = context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException("$uri")
    input.use { from -> file.outputStream().use { from.copyTo(it) } }
  }

  private fun copyOut(context: Context, file: File, uri: Uri) {
    // `wt` : remplace le contenu ; sans troncature, la fin d'un ancien texte plus long resterait.
    val output =
      context.contentResolver.openOutputStream(uri, "wt") ?: throw FileNotFoundException("$uri")
    output.use { to -> file.inputStream().use { it.copyTo(to) } }
  }

  private fun open(context: Context, file: File, type: String) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    context.startActivity(
      Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, type)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    )
  }
}

/**
 * Secrets chiffrés (AES-256-GCM) par une clé du Keystore, qui ne sort jamais du système (matériel
 * dédié quand l'appareil en a un). Le nom du secret est authentifié avec lui : une valeur déplacée
 * sous un autre nom ne se déchiffre pas. Le fichier ne part ni en sauvegarde ni vers un autre
 * appareil (AndroidManifest.xml) : la clé n'y serait pas.
 */
private object Secrets {
  private const val STORE = "AndroidKeyStore"
  private const val ALIAS = "datanuki"
  private const val CIPHER = "AES/GCM/NoPadding"
  private const val IV_SIZE = 12

  private fun file(context: Context) = context.getSharedPreferences("secrets", Context.MODE_PRIVATE)

  @Synchronized
  private fun key(): SecretKey {
    val store = KeyStore.getInstance(STORE).apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let {
      return it
    }
    val spec =
      KeyGenParameterSpec.Builder(
          ALIAS,
          KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
      .apply { init(spec) }
      .generateKey()
  }

  fun get(context: Context, name: String): String? {
    val stored = file(context).getString(name, null) ?: return null
    val bytes = Base64.decode(stored, Base64.NO_WRAP)
    return try {
      val cipher = Cipher.getInstance(CIPHER)
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, IV_SIZE))
      cipher.updateAAD(name.toByteArray())
      String(cipher.doFinal(bytes, IV_SIZE, bytes.size - IV_SIZE), Charsets.UTF_8)
    } catch (e: javax.crypto.AEADBadTagException) {
      // Clé refaite par le système : le secret est perdu, il sera redemandé.
      null
    }
  }

  fun set(context: Context, name: String, value: String) {
    val cipher = Cipher.getInstance(CIPHER)
    // Vecteur tiré par le Keystore, à chaque écriture.
    cipher.init(Cipher.ENCRYPT_MODE, key())
    cipher.updateAAD(name.toByteArray())
    val bytes = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    val written =
      file(context).edit().putString(name, Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()
    if (!written) throw GeneralSecurityException("secret not written")
  }

  fun delete(context: Context, name: String) {
    if (!file(context).edit().remove(name).commit())
      throw GeneralSecurityException("secret not deleted")
  }
}
