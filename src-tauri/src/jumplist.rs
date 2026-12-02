//! Windows : Jump List de la barre des tâches (clic droit sur l'icône de Datanuki, ou sur
//! son raccourci du menu Démarrer). Chaque entrée est un lien vers l'exécutable avec
//! l'argument de son action (`launcher.rs`) ; la liste est réécrite en entier à chaque
//! changement (`ICustomDestinationList`, sur un fil COM à part).
//!
//! L'identifiant d'application (AppUserModelID) n'est pas fixé : ni tao ni l'installateur
//! n'en posent, la liste suit donc celui que Windows déduit de l'exécutable, le même pour la
//! fenêtre, l'épingle de la barre des tâches et le raccourci du menu Démarrer.

use std::path::Path;

use windows::core::{Interface, Result, HSTRING, PWSTR};
use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemAlloc, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::Variant::VT_LPWSTR;
use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{
    DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, ShellLink,
};

use crate::launcher::{LaunchItem, Launcher};

/// Réécrit la Jump List. Fil à part : COM y est initialisé en appartement unique, comme le
/// demande l'interpréteur de commandes, sans toucher aux fils de Tauri.
pub fn apply(launcher: &Launcher) -> std::result::Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let launcher = launcher.clone();
    std::thread::spawn(move || {
        // SAFETY : COM initialisé puis libéré sur ce fil, objets COM relâchés avant.
        unsafe {
            let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let result = write(&exe, &launcher).map_err(|e| e.to_string());
            if init.is_ok() {
                CoUninitialize();
            }
            result
        }
    })
    .join()
    .map_err(|_| "jump list".to_owned())?
}

/// Texte en PROPVARIANT `VT_LPWSTR`, alloué par COM (libéré par `PropVariantClear`).
unsafe fn text_variant(text: &str) -> PROPVARIANT {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let mut value = PROPVARIANT::default();
    let buffer = CoTaskMemAlloc(wide.len() * 2) as *mut u16;
    if buffer.is_null() {
        return value;
    }
    std::ptr::copy_nonoverlapping(wide.as_ptr(), buffer, wide.len());
    let inner = &mut value.Anonymous.Anonymous;
    inner.vt = VT_LPWSTR;
    inner.Anonymous.pwszVal = PWSTR(buffer);
    value
}

/// Lien d'une entrée : exécutable, argument, icône de l'application, titre, info-bulle.
unsafe fn link(exe: &Path, argument: &str, item: &LaunchItem) -> Result<IShellLinkW> {
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
    let exe = HSTRING::from(exe.as_os_str());
    link.SetPath(&exe)?;
    link.SetArguments(&HSTRING::from(argument))?;
    link.SetIconLocation(&exe, 0)?;
    if let Some(hint) = &item.hint {
        link.SetDescription(&HSTRING::from(hint.as_str()))?;
    }
    let store: IPropertyStore = link.cast()?;
    let mut title = text_variant(&item.title);
    let set = store.SetValue(&PKEY_Title, &title);
    let _ = PropVariantClear(&mut title);
    set?;
    store.Commit()?;
    Ok(link)
}

/// Arguments des entrées que l'utilisateur a retirées de la liste : Windows refuse qu'on
/// les remette (toute la catégorie échouerait), elles sont donc laissées de côté.
unsafe fn removed_arguments(removed: &IObjectArray) -> Vec<String> {
    let count = removed.GetCount().unwrap_or(0);
    (0..count)
        .filter_map(|i| {
            let link: IShellLinkW = removed.GetAt(i).ok()?;
            let mut buffer = [0u16; 1024];
            link.GetArguments(&mut buffer).ok()?;
            let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
            Some(String::from_utf16_lossy(&buffer[..end]))
        })
        .collect()
}

/// Collection de liens pour une section ; `None` si aucune entrée ne reste.
unsafe fn collection(
    exe: &Path,
    items: &[LaunchItem],
    removed: &[String],
) -> Result<Option<IObjectArray>> {
    let collection: IObjectCollection =
        CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
    let mut any = false;
    for item in items {
        let Some(argument) = item.action.argument() else {
            continue;
        };
        if removed.contains(&argument) {
            continue;
        }
        collection.AddObject(&link(exe, &argument, item)?)?;
        any = true;
    }
    any.then(|| collection.cast()).transpose()
}

unsafe fn write(exe: &Path, launcher: &Launcher) -> Result<()> {
    let list: ICustomDestinationList =
        CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
    let mut slots = 0u32;
    let removed: IObjectArray = list.BeginList(&mut slots)?;
    let removed = removed_arguments(&removed);
    for group in &launcher.groups {
        if let Some(items) = collection(exe, &group.items, &removed)? {
            // Catégories refusées quand Windows masque les éléments récents (paramètres de
            // personnalisation) : les tâches restent.
            if let Err(error) = list.AppendCategory(&HSTRING::from(group.title.as_str()), &items) {
                log::warn!("Jump List : catégorie refusée ({error})");
            }
        }
    }
    if let Some(tasks) = collection(exe, &launcher.tasks, &[])? {
        list.AddUserTasks(&tasks)?;
    }
    list.CommitList()
}
