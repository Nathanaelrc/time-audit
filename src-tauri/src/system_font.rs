pub struct SystemFont(pub Result<String, String>);

#[tauri::command]
pub fn system_font_family(font: tauri::State<'_, SystemFont>) -> Result<String, String> {
    font.0.clone()
}

fn validate_family(family: &str) -> Result<String, String> {
    let family = family.trim();
    if family.is_empty() || family.chars().any(char::is_control) {
        return Err("The desktop returned an invalid font family".into());
    }
    Ok(family.to_owned())
}

#[cfg(target_os = "linux")]
fn kde_font(contents: &str) -> Result<Option<String>, String> {
    let mut general = false;
    let mut font = None;
    for line in contents.lines().map(str::trim) {
        if line.starts_with('#') || line.starts_with(';') || line.is_empty() {
            continue;
        }
        if line.starts_with('[') {
            general = line == "[General]" || line == "[General][$i]";
        } else if general {
            if let Some((key, value)) = line.split_once('=') {
                if matches!(key.trim(), "font" | "font[$i]") {
                    font = Some(validate_family(value.split(',').next().unwrap_or(""))?);
                }
            }
        }
    }
    Ok(font)
}

#[cfg(target_os = "linux")]
pub fn detect(app: &tauri::AppHandle) -> Result<String, String> {
    use gtk::prelude::*;
    use std::{env, fs, io::ErrorKind, path::PathBuf};
    use tauri::Manager;

    let desktop = env::var("XDG_CURRENT_DESKTOP")
        .or_else(|_| env::var("XDG_SESSION_DESKTOP"))
        .or_else(|_| env::var("DESKTOP_SESSION"))
        .unwrap_or_default();
    let plasma = desktop.split(':').any(|name| {
        name.eq_ignore_ascii_case("kde") || name.to_ascii_lowercase().starts_with("plasma")
    });
    if plasma {
        let mut directories = vec![app.path().config_dir().map_err(|error| error.to_string())?];
        directories.extend(env::split_paths(
            &env::var_os("XDG_CONFIG_DIRS").unwrap_or_else(|| "/etc/xdg".into()),
        ));
        for directory in directories {
            let path: PathBuf = directory.join("kdeglobals");
            match fs::read_to_string(&path) {
                Ok(contents) => {
                    if let Some(family) = kde_font(&contents)? {
                        return Ok(family);
                    }
                }
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(format!("Cannot read {}: {error}", path.display())),
            }
        }
        eprintln!("KDE has no explicit font setting; using the desktop GTK font");
    }

    let settings = gtk::Settings::default().ok_or("GTK desktop settings are unavailable")?;
    let name = settings
        .gtk_font_name()
        .ok_or("GTK did not provide an interface font")?;
    let description = gtk::pango::FontDescription::from_string(&name);
    let family = description
        .family()
        .ok_or("Cannot parse the GTK interface font")?;
    validate_family(&family)
}

#[cfg(target_os = "windows")]
pub fn detect(_app: &tauri::AppHandle) -> Result<String, String> {
    use std::mem::size_of;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        NONCLIENTMETRICSW, SPI_GETNONCLIENTMETRICS, SystemParametersInfoW,
    };

    // The structure is zero-initialized and cbSize identifies its layout to Windows.
    let mut metrics: NONCLIENTMETRICSW = unsafe { std::mem::zeroed() };
    metrics.cbSize = size_of::<NONCLIENTMETRICSW>() as u32;
    let success = unsafe {
        SystemParametersInfoW(
            SPI_GETNONCLIENTMETRICS,
            metrics.cbSize,
            (&mut metrics as *mut NONCLIENTMETRICSW).cast(),
            0,
        )
    };
    if success == 0 {
        return Err(format!(
            "Cannot read the Windows interface font: {}",
            std::io::Error::last_os_error()
        ));
    }
    let face = &metrics.lfMessageFont.lfFaceName;
    let end = face
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(face.len());
    let family = String::from_utf16(&face[..end]).map_err(|error| error.to_string())?;
    validate_family(&family)
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
pub fn detect(_app: &tauri::AppHandle) -> Result<String, String> {
    Err("Native font detection is implemented for Linux and Windows only".into())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn reads_plasma_interface_font_instead_of_other_font_settings() {
        let config = "[Other]\nfont=Wrong,10\n[General]\nfixed=Monospace,10\nfont=Fira Sans,10.5,-1,5,50,0,0,0,0,0\n";
        assert_eq!(kde_font(config).unwrap().as_deref(), Some("Fira Sans"));
    }

    #[test]
    fn handles_immutable_settings_and_last_override() {
        let config = "[General][$i]\nfont=Old,10\nfont[$i]=Noto Sans,11\n";
        assert_eq!(kde_font(config).unwrap().as_deref(), Some("Noto Sans"));
        assert_eq!(kde_font("[Other]\nfont=Ignored,10").unwrap(), None);
        assert!(kde_font("[General]\nfont=,10").is_err());
    }

    #[test]
    fn gtk_description_preserves_family_without_size_or_style() {
        let description = gtk::pango::FontDescription::from_string("Fira Sans Bold 10.5");
        assert_eq!(description.family().as_deref(), Some("Fira Sans"));
    }
}
