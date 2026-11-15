use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

mod system_font;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                if let Err(error) = window.unminimize().and_then(|_| window.set_focus()) {
                    eprintln!("Cannot focus Time Audit: {error}");
                }
            }
        }))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(
                    "sqlite:time-audit.db",
                    vec![
                        Migration {
                            version: 1,
                            description: "initial_schema",
                            sql: include_str!("../migrations/001_initial.sql"),
                            kind: MigrationKind::Up,
                        },
                        Migration {
                            version: 2,
                            description: "language_preference",
                            sql: include_str!("../migrations/002_language.sql"),
                            kind: MigrationKind::Up,
                        },
                    ],
                )
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let font = system_font::detect(app.handle());
            if let Err(error) = &font {
                eprintln!("System interface font detection failed: {error}");
            }
            app.manage(system_font::SystemFont(font));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![system_font::system_font_family])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
