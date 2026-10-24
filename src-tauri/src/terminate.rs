//! macOS : demande de fin de l'application venue d'ailleurs que le menu (« Quitter » du Dock,
//! fermeture de la session, arrêt du Mac). AppKit demande alors à son délégué
//! `applicationShouldTerminate:` ; celui de tao (classe `TaoAppDelegateParent`) ne
//! l'implémente pas, et l'application se termine aussitôt. La méthode lui est ajoutée ici
//! par le runtime Objective-C : quand `handler` prend la main (fenêtre à fermer, avec la
//! confirmation des transactions ouvertes), la fin est annulée ; l'application se terminera
//! d'elle-même une fois la fenêtre fermée.

use std::sync::OnceLock;

use objc2::ffi::class_addMethod;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::sel;

/// Valeurs de `NSApplicationTerminateReply`.
const TERMINATE_CANCEL: usize = 0;
const TERMINATE_NOW: usize = 1;

type Handler = Box<dyn Fn() -> bool + Send + Sync>;

static HANDLER: OnceLock<Handler> = OnceLock::new();

/// `- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender`.
extern "C-unwind" fn should_terminate(
    _this: &AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) -> usize {
    match HANDLER.get() {
        Some(handler) if handler() => TERMINATE_CANCEL,
        _ => TERMINATE_NOW,
    }
}

/// Fait passer les demandes de fin par `handler` : `true` s'il s'en charge (la fin est alors
/// annulée), `false` pour laisser l'application se terminer. Renvoie `false` si la méthode
/// n'a pas pu être ajoutée (délégué introuvable, ou tao l'implémente déjà).
pub fn intercept(handler: impl Fn() -> bool + Send + Sync + 'static) -> bool {
    if HANDLER.set(Box::new(handler)).is_err() {
        return false;
    }
    let Some(class) = AnyClass::get(c"TaoAppDelegateParent") else {
        return false;
    };
    let method: extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize = should_terminate;
    // SAFETY : signature conforme au sélecteur (objet, sélecteur, NSApplication →
    // NSUInteger), décrite par l'encodage « Q@:@ » ; la classe est enregistrée par tao à la
    // création de la boucle d'évènements, avant `setup`.
    unsafe {
        let imp: Imp = std::mem::transmute::<_, Imp>(method);
        class_addMethod(
            class as *const AnyClass as *mut AnyClass,
            sel!(applicationShouldTerminate:),
            imp,
            c"Q@:@".as_ptr(),
        )
        .as_bool()
    }
}
