//! Icône de la fenêtre dessinée par l'interface (bonnet de saison, `lib/seasonIcon.ts`).
//!
//! Windows : `WM_SETICON` pose la grande icône (barre des tâches, Alt+Tab) et la petite (barre
//! de titre) ; `Window::set_icon` de Tauri ne change que la petite, invisible dans la barre des
//! tâches. Ailleurs : l'icône de Tauri (Linux sous X11 ; sans effet sur le Dock de macOS).

/// Côté le plus grand accepté (px) : l'interface envoie 64 × 64.
const MAX_SIDE: u32 = 256;

/// Image RGBA acceptable : côtés non nuls et bornés, 4 octets par pixel.
fn valid(rgba: &[u8], width: u32, height: u32) -> bool {
    (1..=MAX_SIDE).contains(&width)
        && (1..=MAX_SIDE).contains(&height)
        && rgba.len() == (width * height * 4) as usize
}

/// Pixels RVBA → BVRA attendus par `CreateIcon`, et le masque d'une icône (un octet par pixel,
/// alpha inversé, comme tao ; l'alpha des pixels décide du dessin).
#[cfg_attr(not(windows), allow(dead_code))]
fn bgra_and_mask(mut rgba: Vec<u8>) -> (Vec<u8>, Vec<u8>) {
    let mut mask = Vec::with_capacity(rgba.len() / 4);
    for pixel in rgba.as_chunks_mut::<4>().0 {
        mask.push(pixel[3].wrapping_sub(u8::MAX));
        pixel.swap(0, 2);
    }
    (rgba, mask)
}

/// Pose l'icône de la fenêtre ; faux si l'image est refusée ou que le système n'en veut pas.
#[tauri::command]
pub fn set_app_icon(window: tauri::WebviewWindow, rgba: Vec<u8>, width: u32, height: u32) -> bool {
    valid(&rgba, width, height) && apply(&window, rgba, width, height)
}

#[cfg(windows)]
fn apply(window: &tauri::WebviewWindow, rgba: Vec<u8>, width: u32, height: u32) -> bool {
    match window.hwnd() {
        Ok(hwnd) => win32::set(hwnd.0 as isize, rgba, width, height),
        Err(_) => false,
    }
}

#[cfg(all(desktop, not(windows)))]
fn apply(window: &tauri::WebviewWindow, rgba: Vec<u8>, width: u32, height: u32) -> bool {
    window
        .set_icon(tauri::image::Image::new_owned(rgba, width, height))
        .is_ok()
}

/// iPad : pas d'icône de fenêtre.
#[cfg(mobile)]
fn apply(_window: &tauri::WebviewWindow, _rgba: Vec<u8>, _width: u32, _height: u32) -> bool {
    false
}

#[cfg(windows)]
mod win32 {
    use std::sync::Mutex;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateIcon, DestroyIcon, SendMessageW, HICON, ICON_BIG, ICON_SMALL, WM_SETICON,
    };

    /// Icône posée : Windows ne la copie pas, elle vit jusqu'à être remplacée.
    static CURRENT: Mutex<Option<isize>> = Mutex::new(None);

    pub fn set(hwnd: isize, rgba: Vec<u8>, width: u32, height: u32) -> bool {
        let (bgra, mask) = super::bgra_and_mask(rgba);
        // SAFETY : tampons de `width × height` pixels (32 bits, masque d'un octet par pixel,
        // plus grand que le masque monochrome attendu), vérifiés par `valid`.
        let icon: HICON = unsafe {
            CreateIcon(
                std::ptr::null_mut(),
                width as i32,
                height as i32,
                1,
                32,
                mask.as_ptr(),
                bgra.as_ptr(),
            )
        };
        if icon.is_null() {
            return false;
        }
        let hwnd = hwnd as *mut core::ffi::c_void;
        // SAFETY : fenêtre de l'application, icône valide ; WM_SETICON ne prend pas possession.
        unsafe {
            SendMessageW(hwnd, WM_SETICON, ICON_BIG as usize, icon as isize);
            SendMessageW(hwnd, WM_SETICON, ICON_SMALL as usize, icon as isize);
        }
        let previous = CURRENT
            .lock()
            .map(|mut current| current.replace(icon as isize))
            .unwrap_or(None);
        if let Some(old) = previous {
            // SAFETY : icône créée ici, remplacée à l'instant sur la fenêtre.
            unsafe { DestroyIcon(old as HICON) };
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuse_une_image_mal_formee() {
        assert!(valid(&[0; 64 * 64 * 4], 64, 64));
        assert!(!valid(&[0; 64 * 64 * 4], 64, 32));
        assert!(!valid(&[], 0, 0));
        assert!(!valid(&vec![0; 512 * 512 * 4], 512, 512));
    }

    #[test]
    fn convertit_en_bvra_avec_le_masque() {
        let (bgra, mask) = bgra_and_mask(vec![1, 2, 3, 255, 10, 20, 30, 0]);
        assert_eq!(bgra, vec![3, 2, 1, 255, 30, 20, 10, 0]);
        assert_eq!(mask, vec![0, 1]);
    }
}
