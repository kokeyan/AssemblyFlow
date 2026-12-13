use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use base64::{engine::general_purpose, Engine as _};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProjectConfig {
    #[serde(rename = "projectName")]
    pub project_name: String,
    #[serde(rename = "projectId")]
    pub project_id: String,
    #[serde(rename = "mcVersion")]
    pub mc_version: String,
    #[serde(rename = "modLoader")]
    pub mod_loader: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AppSettings {
    pub theme: String,
    pub language: String,
    #[serde(rename = "recentColors", default)]
    pub recent_colors: Vec<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            language: "ja_jp".into(),
            recent_colors: vec![
                "#ef4444".into(),
                "#f59e0b".into(),
                "#10b981".into(),
                "#3b82f6".into(),
                "#a855f7".into(),
            ],
        }
    }
}

fn sanitize_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("無効なID長です。".into());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("IDに使用できない文字が含まれています。".into());
    }
    Ok(trimmed.to_string())
}

fn get_app_root(_app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = if cfg!(debug_assertions) {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        manifest_dir
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or(manifest_dir)
    } else {
        std::env::current_exe()
            .map_err(|e| e.to_string())?
            .parent()
            .ok_or("Failed to get exe parent dir")?
            .to_path_buf()
    };

    let instances = base.join("instances");
    if !instances.exists() {
        fs::create_dir_all(&instances).map_err(|e| e.to_string())?;
    }
    Ok(base)
}

fn get_project_dir(app: &tauri::AppHandle, project_id: &str) -> Result<PathBuf, String> {
    let safe_id = sanitize_id(project_id)?;
    Ok(get_app_root(app)?.join("instances").join(safe_id))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    if !dst.exists() {
        fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    }
    for entry in fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        let dest_path = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_recursive(&path, &dest_path)?;
        } else {
            fs::copy(&path, &dest_path).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn load_app_settings(app: tauri::AppHandle) -> Result<AppSettings, String> {
    let root = get_app_root(&app)?;
    let path = root.join("settings.json");
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<AppSettings>(&text) {
            return Ok(cfg);
        }
    }
    Ok(AppSettings::default())
}

#[tauri::command]
fn save_app_settings(app: tauri::AppHandle, settings: AppSettings) -> Result<(), String> {
    let root = get_app_root(&app)?;
    let path = root.join("settings.json");
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_projects(app: tauri::AppHandle) -> Result<Vec<ProjectConfig>, String> {
    let root = get_app_root(&app)?;
    let instances_dir = root.join("instances");
    let mut projects = Vec::new();

    if let Ok(entries) = fs::read_dir(instances_dir) {
        for entry in entries.flatten() {
            let config_path = entry.path().join("config.json");
            if config_path.exists() {
                if let Ok(content) = fs::read_to_string(&config_path) {
                    if let Ok(cfg) = serde_json::from_str::<ProjectConfig>(&content) {
                        projects.push(cfg);
                    }
                }
            }
        }
    }
    Ok(projects)
}

#[tauri::command]
fn duplicate_project(
    app: tauri::AppHandle,
    source_id: String,
    new_config: ProjectConfig,
) -> Result<(), String> {
    let src_dir = get_project_dir(&app, &source_id)?;
    let dst_dir = get_project_dir(&app, &new_config.project_id)?;

    if !src_dir.exists() {
        return Err("コピー元のプロジェクトが見つかりません。".into());
    }
    copy_dir_recursive(&src_dir, &dst_dir)?;

    let config_json = serde_json::to_string_pretty(&new_config).map_err(|e| e.to_string())?;
    fs::write(dst_dir.join("config.json"), config_json).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_project(app: tauri::AppHandle, project_id: String) -> Result<(), String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    if proj_dir.exists() {
        fs::remove_dir_all(proj_dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_root_folder(app: tauri::AppHandle) -> Result<(), String> {
    let root = get_app_root(&app)?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(root)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn init_project_dir(app: tauri::AppHandle, config: ProjectConfig) -> Result<(), String> {
    let proj_dir = get_project_dir(&app, &config.project_id)?;
    fs::create_dir_all(proj_dir.join("cache")).map_err(|e| e.to_string())?;
    fs::create_dir_all(proj_dir.join("custom")).map_err(|e| e.to_string())?;
    fs::create_dir_all(proj_dir.join("flows")).map_err(|e| e.to_string())?;

    let config_json = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(proj_dir.join("config.json"), config_json).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn sync_bridge_step(
    app: tauri::AppHandle,
    project_id: String,
    step: String,
) -> Result<String, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let cache_dir = proj_dir.join("cache");
    fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;

    match step.as_str() {
        "status" => {
            let resp = client
                .get("http://127.0.0.1:24810/api/status")
                .send()
                .await
                .map_err(|_| "AssemblyFlow Bridge (127.0.0.1:24810) に接続できません。".to_string())?;
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            if json["ready"].as_bool() != Some(true) {
                return Err("Minecraftは起動していますが、ワールドが読み込まれていません。".into());
            }
            Ok("OK".into())
        }
        "registries" => {
            let text = client
                .get("http://127.0.0.1:24810/api/registries")
                .send()
                .await
                .map_err(|e| e.to_string())?
                .text()
                .await
                .map_err(|e| e.to_string())?;
            fs::write(cache_dir.join("registries.json"), text).map_err(|e| e.to_string())?;
            Ok("OK".into())
        }
        "recipe_types" => {
            let text = client
                .get("http://127.0.0.1:24810/api/recipe-types")
                .send()
                .await
                .map_err(|e| e.to_string())?
                .text()
                .await
                .map_err(|e| e.to_string())?;
            fs::write(cache_dir.join("recipe_types.json"), text).map_err(|e| e.to_string())?;
            Ok("OK".into())
        }
        "recipes" => {
            let text = client
                .get("http://127.0.0.1:24810/api/recipes")
                .send()
                .await
                .map_err(|e| e.to_string())?
                .text()
                .await
                .map_err(|e| e.to_string())?;
            fs::write(cache_dir.join("recipes.json"), text).map_err(|e| e.to_string())?;
            Ok("OK".into())
        }
        _ => Err("Unknown step".into()),
    }
}

#[tauri::command]
fn load_project_cache(app: tauri::AppHandle, project_id: String) -> Result<serde_json::Value, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let cache_dir = proj_dir.join("cache");

    let registries: serde_json::Value = fs::read_to_string(cache_dir.join("registries.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::json!({"items": [], "fluids": [], "gases": [], "tags": []}));

    let recipe_types: serde_json::Value = fs::read_to_string(cache_dir.join("recipe_types.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::json!([]));

    let recipes: serde_json::Value = fs::read_to_string(cache_dir.join("recipes.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::json!([]));

    Ok(serde_json::json!({
        "registries": registries,
        "recipeTypes": recipe_types,
        "recipes": recipes
    }))
}

#[tauri::command]
fn load_custom_elements(app: tauri::AppHandle, project_id: String) -> Result<serde_json::Value, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let custom_file = proj_dir.join("custom").join("elements.json");
    let data: serde_json::Value = fs::read_to_string(custom_file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::json!({
            "items": [],
            "fluids": [],
            "gases": [],
            "tags": [],
            "recipeTypes": [],
            "recentColors": ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#a855f7"]
        }));
    Ok(data)
}

#[tauri::command]
fn save_custom_elements(
    app: tauri::AppHandle,
    project_id: String,
    content: String,
) -> Result<(), String> {
    if content.len() > 25 * 1024 * 1024 {
        return Err("カスタムデータサイズが上限（25MB）を超えています。".into());
    }
    let proj_dir = get_project_dir(&app, &project_id)?;
    let custom_dir = proj_dir.join("custom");
    fs::create_dir_all(&custom_dir).map_err(|e| e.to_string())?;
    fs::write(custom_dir.join("elements.json"), content).map_err(|e| e.to_string())
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FlowSummary {
    pub id: String,
    pub name: String,
}

#[tauri::command]
fn list_flows(app: tauri::AppHandle, project_id: String) -> Result<Vec<FlowSummary>, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let flows_dir = proj_dir.join("flows");
    if !flows_dir.exists() {
        fs::create_dir_all(&flows_dir).map_err(|e| e.to_string())?;
    }

    let mut list = Vec::new();
    if let Ok(entries) = fs::read_dir(flows_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) == Some("json") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    let mut display_name = stem.to_string();
                    if let Ok(text) = fs::read_to_string(&path) {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) {
                            if let Some(n) = val["name"].as_str() {
                                display_name = n.to_string();
                            }
                        }
                    }
                    list.push(FlowSummary {
                        id: stem.to_string(),
                        name: display_name,
                    });
                }
            }
        }
    }
    Ok(list)
}

#[tauri::command]
fn save_flow(
    app: tauri::AppHandle,
    project_id: String,
    flow_id: String,
    content: String,
) -> Result<(), String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let safe_flow_id = sanitize_id(&flow_id)?;
    let flows_dir = proj_dir.join("flows");
    if !flows_dir.exists() {
        fs::create_dir_all(&flows_dir).map_err(|e| e.to_string())?;
    }
    let file_path = flows_dir.join(format!("{}.json", safe_flow_id));
    fs::write(file_path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_flow(
    app: tauri::AppHandle,
    project_id: String,
    flow_id: String,
) -> Result<String, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let safe_flow_id = sanitize_id(&flow_id)?;
    let file_path = proj_dir
        .join("flows")
        .join(format!("{}.json", safe_flow_id));
    fs::read_to_string(file_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_flow(
    app: tauri::AppHandle,
    project_id: String,
    flow_id: String,
) -> Result<(), String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let safe_flow_id = sanitize_id(&flow_id)?;
    let file_path = proj_dir
        .join("flows")
        .join(format!("{}.json", safe_flow_id));
    if file_path.exists() {
        fs::remove_file(file_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn get_icon_path(app: tauri::AppHandle, kind: String, id: String) -> Result<String, String> {
    let root = get_app_root(&app)?;
    let safe_name = id.replace(':', "_").replace('/', "_");
    let folder = match kind.as_str() {
        "fluid" => "fluids",
        "gas" => "gases",
        _ => "items",
    };

    // 1. 共通アイコンキャッシュまたはインスタンス内のキャッシュを探す
    let shared_icon = root.join("icons").join(folder).join(format!("{}.png", safe_name));
    if shared_icon.exists() {
        return Ok(shared_icon.to_string_lossy().to_string());
    }

    if let Ok(entries) = fs::read_dir(root.join("instances")) {
        for entry in entries.flatten() {
            let candidate = entry
                .path()
                .join("cache")
                .join("icons")
                .join(folder)
                .join(format!("{}.png", safe_name));
            if candidate.exists() {
                return Ok(candidate.to_string_lossy().to_string());
            }
        }
    }

    // 2. ローカルに無ければ起動中の AssemblyFlow Bridge から直接Base64/PNG取得してキャッシュ
    let url = format!(
        "http://127.0.0.1:24810/api/icon?kind={}&id={}",
        kind, id
    );
    if let Ok(resp) = reqwest::get(&url).await {
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                if !bytes.is_empty() {
                    let target_dir = root.join("icons").join(folder);
                    let _ = fs::create_dir_all(&target_dir);
                    let target_file = target_dir.join(format!("{}.png", safe_name));
                    let _ = fs::write(&target_file, &bytes);
                    return Ok(target_file.to_string_lossy().to_string());
                }
            }
        }
    }

    Err("Icon not found".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            load_app_settings,
            save_app_settings,
            list_projects,
            duplicate_project,
            delete_project,
            open_root_folder,
            init_project_dir,
            sync_bridge_step,
            load_project_cache,
            load_custom_elements,
            save_custom_elements,
            list_flows,
            save_flow,
            load_flow,
            get_icon_path,
            load_icon_data_url,
            save_exported_png,
            delete_flow
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[tauri::command]
async fn load_icon_data_url(app: tauri::AppHandle, kind: String, id: String) -> Result<String, String> {
    let root = get_app_root(&app)?;
    let safe_name = id.replace(':', "_").replace('/', "_");
    let folder = match kind.as_str() {
        "fluid" => "fluids",
        "gas" => "gases",
        _ => "items",
    };

    // 1. ローカルの icons/ または instances/*/cache/icons/ を探索
    let mut candidates = vec![
        root.join("icons").join(folder).join(format!("{}.png", safe_name)),
    ];
    if let Ok(entries) = fs::read_dir(root.join("instances")) {
        for entry in entries.flatten() {
            candidates.push(
                entry
                    .path()
                    .join("cache")
                    .join("icons")
                    .join(folder)
                    .join(format!("{}.png", safe_name)),
            );
        }
    }

    for path in candidates {
        if let Ok(bytes) = fs::read(&path) {
            if !bytes.is_empty() {
                let b64 = general_purpose::STANDARD.encode(&bytes);
                return Ok(format!("data:image/png;base64,{}", b64));
            }
        }
    }

    // 2. 無ければ起動中の Bridge サーバーから取得してローカルキャッシュ
    let url = format!("http://127.0.0.1:24810/api/icon?kind={}&id={}", kind, id);
    if let Ok(resp) = reqwest::get(&url).await {
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                if !bytes.is_empty() {
                    let target_dir = root.join("icons").join(folder);
                    let _ = fs::create_dir_all(&target_dir);
                    let target_file = target_dir.join(format!("{}.png", safe_name));
                    let _ = fs::write(&target_file, &bytes);
                    let b64 = general_purpose::STANDARD.encode(&bytes);
                    return Ok(format!("data:image/png;base64,{}", b64));
                }
            }
        }
    }

    Err("Icon not found".into())
}

#[tauri::command]
fn save_exported_png(
    app: tauri::AppHandle,
    project_id: String,
    file_name: String,
    base64_data: String,
) -> Result<String, String> {
    let proj_dir = get_project_dir(&app, &project_id)?;
    let export_dir = proj_dir.join("exports");
    fs::create_dir_all(&export_dir).map_err(|e| e.to_string())?;

    let pure_b64 = base64_data
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&base64_data);
    let bytes = general_purpose::STANDARD
        .decode(pure_b64)
        .map_err(|e| e.to_string())?;

    let safe_file = file_name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '_' || c == '-' || c == '.' { c } else { '_' })
        .collect::<String>();
    let out_path = export_dir.join(safe_file);
    fs::write(&out_path, bytes).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("explorer")
            .arg("/select,")
            .arg(&out_path)
            .spawn();
    }

    Ok(out_path.to_string_lossy().to_string())
}