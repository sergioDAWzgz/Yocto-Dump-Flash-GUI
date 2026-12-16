//! Operating-system locale detection for automatic UI translation.

/// Return the user's default locale name, e.g. `es-ES` or `en-US`.
pub fn system_locale() -> String {
    #[cfg(windows)]
    {
        let mut buf = [0u16; 85];
        let n = unsafe {
            windows_sys::Win32::Globalization::GetUserDefaultLocaleName(
                buf.as_mut_ptr(),
                buf.len() as i32,
            )
        };
        if n > 0 {
            let len = (n - 1).max(0) as usize;
            let name = String::from_utf16_lossy(&buf[..len]);
            if !name.is_empty() {
                return name;
            }
        }
    }
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(v) = std::env::var(key) {
            let v = v.trim();
            if !v.is_empty() && v != "C" && v != "C.UTF-8" {
                let base = v.split('.').next().unwrap_or(v);
                return base.replace('_', "-");
            }
        }
    }
    "en-US".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_a_plausible_locale_name() {
        let locale = system_locale();
        assert!(!locale.is_empty());
        assert!(
            locale.len() >= 2
                && locale.chars().next().unwrap().is_ascii_alphabetic()
                && !locale.contains(char::is_whitespace),
            "unexpected locale: {locale}"
        );
    }
}
