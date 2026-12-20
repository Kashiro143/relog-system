#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! K-OS Défense : une petite fenêtre qui affiche defense.html. La page ouvre
//! elle-même une fenêtre par panne ; ici, seulement les fenêtres et les adresses.

mod urls;

use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent},
    AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

fn start_url() -> Url {
    // En développement : KOS_URL=http://localhost:5173/defense.html?demo=1
    #[cfg(debug_assertions)]
    if let Some(url) = std::env::var("KOS_URL").ok().and_then(|u| u.parse().ok()) {
        return url;
    }
    let base = if cfg!(debug_assertions) {
        urls::DEV
    } else {
        urls::SITE
    };
    format!("{base}defense.html").parse().unwrap()
}

fn open_main(app: &AppHandle) -> tauri::Result<()> {
    static SIGN_IN: AtomicUsize = AtomicUsize::new(0);
    let handle = app.clone();
    let main = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(start_url()))
        .title("K-OS Défense")
        .inner_size(420.0, 260.0)
        .min_inner_size(340.0, 200.0)
        // Rechargement, déconnexion : les fenêtres de la page d'avant n'ont plus personne pour les gérer.
        .on_page_load(|w, p| {
            if p.event() == PageLoadEvent::Started {
                for (label, fault) in w.app_handle().webview_windows() {
                    if label.starts_with("fault-") {
                        let _ = fault.destroy();
                    }
                }
            }
        })
        .on_new_window(move |url, features| {
            if !urls::is_sign_in(&url) {
                return NewWindowResponse::Deny;
            }
            let label = format!("signin-{}", SIGN_IN.fetch_add(1, Ordering::Relaxed));
            match WebviewWindowBuilder::new(
                &handle,
                label,
                WebviewUrl::External("about:blank".parse().unwrap()),
            )
            .window_features(features)
            .title("Connexion au K-OS")
            // L'adresse dans le titre : on voit que c'est bien Google.
            .on_page_load(|w, p| {
                let _ = w.set_title(p.url().host_str().unwrap_or("Connexion au K-OS"));
            })
            .build()
            {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            }
        })
        .build()?;
    let app = app.clone();
    main.on_window_event(move |e| {
        if matches!(e, WindowEvent::Destroyed) {
            app.exit(0);
        }
    });
    Ok(())
}

fn main() {
    // Toutes les fenêtres, y compris celles que la page ouvre : seules les
    // fenêtres de connexion, sans aucun droit, sortent du site K-OS.
    let guard = tauri::plugin::Builder::<tauri::Wry>::new("garde")
        .on_navigation(|w, url| w.label().starts_with("signin-") || urls::is_kos(url))
        .build();
    tauri::Builder::default()
        .plugin(guard)
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .setup(|app| {
            #[cfg(debug_assertions)]
            app.add_capability(include_str!("../dev-capability.json"))?;
            open_main(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("K-OS Défense n'a pas pu démarrer");
}
