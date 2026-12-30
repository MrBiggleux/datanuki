# Appelé par le moteur Rust (JNI), par son nom : `src-tauri/src/android.rs`.
-keep class io.github.mrbiggleux.datanuki.Native {
    public static java.lang.String run(android.content.Context, java.lang.String, java.lang.String, java.lang.String);
}
# Lu par la page (`src/lib/androidInsets.ts`).
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
