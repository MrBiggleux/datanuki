//! macOS : menu du Dock (clic droit, ou clic maintenu, sur l'icône de Datanuki), équivalent
//! de la Jump List de Windows. AppKit le demande au délégué de l'application
//! (`applicationDockMenu:`) ; celui de tao (`TaoAppDelegateParent`) ne l'implémente pas : la
//! méthode lui est ajoutée par le runtime Objective-C, comme `applicationShouldTerminate:`
//! (`terminate.rs`), avec l'action des entrées (`datanukiDockItem:`). Le menu est reconstruit
//! à chaque ouverture à partir des entrées gardées ici ; le clic passe l'action à `handler`.

use std::sync::{Mutex, OnceLock};

use objc2::ffi::class_addMethod;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{sel, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSMenu, NSMenuItem};
use objc2_foundation::NSString;

use crate::launcher::{LaunchAction, Launcher};

type Handler = Box<dyn Fn(LaunchAction) + Send + Sync>;
type MenuMethod = extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> *mut NSMenu;
type ItemMethod = extern "C-unwind" fn(&AnyObject, Sel, *mut NSMenuItem);

static HANDLER: OnceLock<Handler> = OnceLock::new();
/// Entrées du menu, remplacées par `set_launcher`.
static LAUNCHER: Mutex<Option<Launcher>> = Mutex::new(None);
/// Actions des entrées du dernier menu construit, dans l'ordre de leur `tag`.
static ACTIONS: Mutex<Vec<LaunchAction>> = Mutex::new(Vec::new());

/// Remplace les entrées du menu (lu à la prochaine ouverture).
pub fn set(launcher: &Launcher) {
    if let Ok(mut current) = LAUNCHER.lock() {
        *current = Some(launcher.clone());
    }
}

/// Entrée cliquable : action `datanukiDockItem:` sur le délégué, numéro dans `tag`.
fn entry(
    mtm: MainThreadMarker,
    title: &str,
    tag: isize,
    target: &AnyObject,
) -> Retained<NSMenuItem> {
    // SAFETY : sélecteur ajouté au délégué par `install` ; la cible est le délégué lui-même,
    // vivant tant que l'application tourne.
    unsafe {
        let item = NSMenuItem::initWithTitle_action_keyEquivalent(
            NSMenuItem::alloc(mtm),
            &NSString::from_str(title),
            Some(sel!(datanukiDockItem:)),
            &NSString::from_str(""),
        );
        item.setTag(tag);
        item.setTarget(Some(target));
        item
    }
}

/// Titre de section : entrée sans action (grisée par AppKit).
fn header(mtm: MainThreadMarker, title: &str) -> Retained<NSMenuItem> {
    // SAFETY : entrée sans action ni cible.
    unsafe {
        NSMenuItem::initWithTitle_action_keyEquivalent(
            NSMenuItem::alloc(mtm),
            &NSString::from_str(title),
            None,
            &NSString::from_str(""),
        )
    }
}

/// `- (NSMenu *)applicationDockMenu:(NSApplication *)sender` : groupes (titre puis
/// connexions), puis les tâches ; AppKit ajoute ses propres entrées en dessous.
extern "C-unwind" fn dock_menu(
    this: &AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) -> *mut NSMenu {
    let Some(mtm) = MainThreadMarker::new() else {
        return std::ptr::null_mut();
    };
    let launcher = LAUNCHER
        .lock()
        .ok()
        .and_then(|l| l.clone())
        .unwrap_or_default();
    let menu = NSMenu::new(mtm);
    let mut actions = Vec::new();
    let mut push = |menu: &NSMenu, title: &str, action: &LaunchAction| {
        menu.addItem(&entry(mtm, title, actions.len() as isize, this));
        actions.push(action.clone());
    };
    for group in &launcher.groups {
        if menu.numberOfItems() > 0 {
            menu.addItem(&NSMenuItem::separatorItem(mtm));
        }
        menu.addItem(&header(mtm, &group.title));
        for item in &group.items {
            push(&menu, &item.title, &item.action);
        }
    }
    if !launcher.tasks.is_empty() && menu.numberOfItems() > 0 {
        menu.addItem(&NSMenuItem::separatorItem(mtm));
    }
    for item in &launcher.tasks {
        push(&menu, &item.title, &item.action);
    }
    if let Ok(mut current) = ACTIONS.lock() {
        *current = actions;
    }
    // Rendu « autoreleased » : AppKit garde le menu le temps de l'afficher.
    Retained::autorelease_return(menu)
}

/// `- (void)datanukiDockItem:(NSMenuItem *)sender` : action de l'entrée cliquée.
extern "C-unwind" fn dock_item(_this: &AnyObject, _cmd: Sel, sender: *mut NSMenuItem) {
    // SAFETY : AppKit passe l'entrée cliquée, vivante pendant l'appel.
    let Some(item) = (unsafe { sender.as_ref() }) else {
        return;
    };
    let tag = item.tag();
    let action = ACTIONS
        .lock()
        .ok()
        .and_then(|a| usize::try_from(tag).ok().and_then(|i| a.get(i).cloned()));
    if let (Some(action), Some(handler)) = (action, HANDLER.get()) {
        handler(action);
    }
}

/// Ajoute le menu du Dock au délégué de tao ; `handler` reçoit les actions des clics.
/// Renvoie `false` si le délégué est introuvable ou implémente déjà la méthode.
pub fn install(handler: impl Fn(LaunchAction) + Send + Sync + 'static) -> bool {
    if HANDLER.set(Box::new(handler)).is_err() {
        return false;
    }
    let Some(class) = AnyClass::get(c"TaoAppDelegateParent") else {
        return false;
    };
    let class = class as *const AnyClass as *mut AnyClass;
    let menu: MenuMethod = dock_menu;
    let item: ItemMethod = dock_item;
    // SAFETY : signatures conformes aux sélecteurs, décrites par leurs encodages (« @@:@ » :
    // objet rendu ; « v@:@ » : rien) ; la classe est enregistrée par tao avant `setup`.
    unsafe {
        let added_item = class_addMethod(
            class,
            sel!(datanukiDockItem:),
            std::mem::transmute::<ItemMethod, Imp>(item),
            c"v@:@".as_ptr(),
        )
        .as_bool();
        let added_menu = class_addMethod(
            class,
            sel!(applicationDockMenu:),
            std::mem::transmute::<MenuMethod, Imp>(menu),
            c"@@:@".as_ptr(),
        )
        .as_bool();
        added_item && added_menu
    }
}
