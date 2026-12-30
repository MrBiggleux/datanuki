package io.github.mrbiggleux.datanuki

import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Activité unique de Datanuki. La page occupe tout l'écran ; l'activité lui dit ce qui le recouvre
 * (barres du système, encoche, clavier), car les WebView ne le font pas toutes de la même façon :
 * `src/lib/androidInsets.ts` en fait les variables `--safe-*` et la hauteur du clavier.
 */
class MainActivity : TauriActivity() {
  /** Dernières marges, en px CSS : « haut,droite,bas,gauche,clavier ». */
  @Volatile private var insets = "0,0,0,0,0"

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    Native.attach(this)
  }

  override fun onDestroy() {
    Native.detach(this)
    super.onDestroy()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(
      object {
        @JavascriptInterface fun insets(): String = insets
      },
      "DatanukiAndroid",
    )
    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, all ->
      val bars =
        all.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
      val keyboard = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val density = view.resources.displayMetrics.density
      val css = { px: Int -> Math.round(px / density) }
      insets =
        listOf(bars.top, bars.right, bars.bottom, bars.left, keyboard).joinToString(",") {
          css(it).toString()
        }
      (view as WebView).evaluateJavascript(
        "window.dispatchEvent(new Event('datanuki:insets'))",
        null,
      )
      // La page s'en charge : la WebView ne doit ni les ajouter ni réduire la zone visible.
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(webView)
  }
}
