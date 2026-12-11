use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn dispatch_deep_link(app: &tauri::AppHandle, url: &str) {
    if !url.starts_with("plinglist://") {
        return;
    }
    show_main_window(app);
    if let Some(window) = app.get_webview_window("main") {
        let escaped = serde_json::to_string(url).unwrap_or_else(|_| "\"\"".to_string());
        let js = format!(
            "window.__PLINGLIST_LAUNCH_URL__ = {0}; window.dispatchEvent(new CustomEvent('plinglist:deep-link', {{ detail: {{ url: {0} }} }}));",
            escaped
        );
        let _ = window.eval(&js);
    }
}

fn is_german_locale() -> bool {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(val) = std::env::var(key) {
            if val.to_lowercase().starts_with("de") {
                return true;
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(output) = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "[System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName",
            ])
            .creation_flags(0x08000000)
            .output()
        {
            if String::from_utf8_lossy(&output.stdout)
                .trim()
                .eq_ignore_ascii_case("de")
            {
                return true;
            }
        }
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main_window(app);
            for arg in argv {
                if arg.starts_with("plinglist://") {
                    dispatch_deep_link(app, &arg);
                }
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            let de = is_german_locale();
            let open_label = if de { "Plinglist öffnen" } else { "Open Plinglist" };
            let new_label = if de { "Neue Aufgabe" } else { "New Task" };
            let quit_label = if de { "Beenden" } else { "Quit" };
            let open_item = MenuItem::with_id(app, "open", open_label, true, None::<&str>)?;
            let new_item = MenuItem::with_id(app, "new_task", new_label, true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &new_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "new_task" => dispatch_deep_link(app, "plinglist://new"),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    dispatch_deep_link(&handle, url.as_str());
                }
            });

            if let Some(cold_url) = std::env::args().skip(1).find(|a| a.starts_with("plinglist://")) {
                dispatch_deep_link(app.handle(), &cold_url);
                let retry_handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(900));
                    dispatch_deep_link(&retry_handle, &cold_url);
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Plinglist desktop application");
}
