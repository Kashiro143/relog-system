//! Essai court : KOS_ESSAI=N ouvre N fenêtres depuis la page, comme le fera Défense.
use std::{thread, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, Url};

fn count() -> Option<usize> {
    std::env::var("KOS_ESSAI").ok()?.parse().ok()
}

pub fn start_url() -> Option<Url> {
    count().map(|_| format!("{}defense.html?demo=1", crate::urls::SITE).parse().unwrap())
}

pub fn run(app: AppHandle) {
    let Some(n) = count() else { return };
    let hold = std::env::var("KOS_ESSAI_S").ok().and_then(|v| v.parse().ok()).unwrap_or(20);
    let delay = std::env::var("KOS_ESSAI_ATTENTE").ok().and_then(|v| v.parse().ok()).unwrap_or(8);
    let log = move |s: String| {
        use std::io::Write;
        let path = std::env::var("KOS_ESSAI_LOG").unwrap_or("essai.log".into());
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{s}");
        }
    };
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(delay));
        let main = app.get_webview_window("main").unwrap();
        log(format!("avant {}", std::process::id()));
        thread::sleep(Duration::from_secs(4));
        let t = Instant::now();
        let js = format!(
            "document.title = 'TAURI ' + typeof window.__TAURI_INTERNALS__ + ' ' + location.href; for (let i = 0; i < {n}; i++) window.__TAURI_INTERNALS__.invoke('plugin:webview|create_webview_window', {{ options: {{
                label: 'fault-' + i, url: location.origin + '/relog-system/defense.html?demo=1&w=' + i, width: 380, height: 190,
                x: 60 + (i % 4) * 400, y: 100 + Math.floor(i / 4) * 300, decorations: false, alwaysOnTop: true, skipTaskbar: true,
                resizable: false, focus: false, focusable: false, shadow: false }} }}).catch((e) => (document.title = 'ERREUR ' + e));"
        );
        let _ = main.eval(js);
        while app.webview_windows().len() <= n && t.elapsed() < Duration::from_secs(15) {
            thread::sleep(Duration::from_millis(20));
        }
        log(format!("titre {:?}", main.title()));
        log(format!("fenetres {} en {} ms", app.webview_windows().len() - 1, t.elapsed().as_millis()));
        thread::sleep(Duration::from_secs(hold));
        let _ = main.eval("location.href = 'https://kashiro143.github.io/autre/'");
        thread::sleep(Duration::from_secs(2));
        log(format!("garde : {:?}", main.url().map(|u| u.to_string())));
        log("fin".into());
        app.exit(0);
    });
}
