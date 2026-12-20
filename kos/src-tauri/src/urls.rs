//! Adresses permises. Tout le reste est refusé.
use tauri::Url;

pub const SITE: &str = "https://kashiro143.github.io/relog-system/";
pub const DEV: &str = "http://localhost:5173/";

/// Page du K-OS : la seule chose que la fenêtre principale affiche.
pub fn is_kos(url: &Url) -> bool {
    url.as_str().starts_with(SITE) || (cfg!(debug_assertions) && url.as_str().starts_with(DEV))
}

/// Fenêtre de connexion Google ouverte par Firebase.
pub fn is_sign_in(url: &Url) -> bool {
    url.scheme() == "https"
        && matches!(
            url.host_str(),
            Some("relog-system.firebaseapp.com" | "accounts.google.com")
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn u(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn pages_du_kos() {
        assert!(is_kos(&u(
            "https://kashiro143.github.io/relog-system/defense.html"
        )));
        assert!(is_kos(&u("http://localhost:5173/defense.html")));
        for bad in [
            "https://kashiro143.github.io/autre/",
            "https://kashiro143.github.io.evil.com/relog-system/",
            "http://kashiro143.github.io/relog-system/",
            "https://kashiro143.github.io/relog-system/../autre/",
            "https://kashiro143.github.io@evil.com/relog-system/",
            "http://localhost:51730/",
        ] {
            assert!(!is_kos(&u(bad)), "{bad}");
        }
    }

    #[test]
    fn connexion_google() {
        assert!(is_sign_in(&u(
            "https://relog-system.firebaseapp.com/__/auth/handler?x=1"
        )));
        assert!(is_sign_in(&u("https://accounts.google.com/o/oauth2/auth")));
        for bad in [
            "https://accounts.google.com.evil.com/",
            "http://accounts.google.com/",
            "https://evil.com/?accounts.google.com",
        ] {
            assert!(!is_sign_in(&u(bad)), "{bad}");
        }
    }
}
