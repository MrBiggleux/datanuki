//! Appels d'Android en Java (`Native.kt`) : coffre du système, documents choisis, ouverture d'un
//! fichier par une autre application. Une seule méthode, appelée par JNI depuis n'importe quel fil
//! (sauf celui de l'interface pour les sélecteurs, qui attendent le choix de l'utilisateur).

use jni::objects::{JClass, JObject, JString, JThrowable, JValue};
use jni::{JNIEnv, JavaVM};

/// Classe du projet Gradle (`src-tauri/gen/android`), gardée par `proguard-rules.pro`.
const CLASS: &str = "io.github.mrbiggleux.datanuki.Native";

/// Exécute une action de `Native.kt` ; `None` : rien à rendre (secret absent, choix annulé).
/// Erreur : texte de l'exception Java, pour le détail technique d'une erreur codée.
pub fn call(action: &str, first: &str, second: &str) -> Result<Option<String>, String> {
    let android = ndk_context::android_context();
    // SAFETY: machine virtuelle et contexte de l'application posés par tao au démarrage de
    // l'activité, valables jusqu'à la fin du processus.
    let vm = unsafe { JavaVM::from_raw(android.vm().cast()) }.map_err(|e| e.to_string())?;
    let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
    // Références locales rendues à la sortie : un fil déjà attaché ne les libérerait jamais.
    let result = env.with_local_frame(16, |env| {
        // SAFETY: référence globale détenue par tao ; `JObject` ne la libère pas.
        let context = unsafe { JObject::from_raw(android.context().cast()) };
        run(env, &context, [action, first, second])
    });
    match result {
        Ok(value) => Ok(value),
        Err(e) => Err(exception(&mut env).unwrap_or_else(|| e.to_string())),
    }
}

fn run(
    env: &mut JNIEnv,
    context: &JObject,
    args: [&str; 3],
) -> Result<Option<String>, jni::errors::Error> {
    // Un fil créé par Rust ne voit que les classes du système : celle de l'application se cherche
    // par le chargeur de son contexte.
    let loader = env
        .call_method(context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
        .l()?;
    let name = env.new_string(CLASS)?;
    let class = env
        .call_method(
            &loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::from(&name)],
        )?
        .l()?;
    let [action, first, second] = [
        env.new_string(args[0])?,
        env.new_string(args[1])?,
        env.new_string(args[2])?,
    ];
    let value = env
        .call_static_method(
            JClass::from(class),
            "run",
            "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
            &[
                JValue::from(context),
                JValue::from(&action),
                JValue::from(&first),
                JValue::from(&second),
            ],
        )?
        .l()?;
    if value.is_null() {
        return Ok(None);
    }
    Ok(Some(env.get_string(&JString::from(value))?.into()))
}

/// Texte de l'exception en attente, effacée (sinon tout appel suivant échouerait).
fn exception(env: &mut JNIEnv) -> Option<String> {
    if !env.exception_check().ok()? {
        return None;
    }
    let thrown: JThrowable = env.exception_occurred().ok()?;
    env.exception_clear().ok()?;
    let text = env
        .call_method(&thrown, "toString", "()Ljava/lang/String;", &[])
        .and_then(|v| v.l())
        .ok()?;
    let text = env.get_string(&JString::from(text)).ok()?.into();
    Some(text)
}
