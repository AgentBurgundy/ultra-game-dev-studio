pub mod acp;
pub mod detect;

use acp::AcpManager;

#[tauri::command]
async fn detect_agents() -> Result<Vec<detect::AgentStatus>, String> {
    Ok(detect::detect_all())
}

#[tauri::command]
async fn probe_agent(id: String) -> Result<detect::ProbeResult, String> {
    detect::probe(&id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn acp_connect(
    app: tauri::AppHandle,
    manager: tauri::State<'_, AcpManager>,
    agent_id: String,
    cwd: String,
) -> Result<acp::ConnectInfo, String> {
    manager.connect(app, &agent_id, &cwd).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn acp_prompt(
    manager: tauri::State<'_, AcpManager>,
    text: String,
) -> Result<serde_json::Value, String> {
    manager.prompt(&text).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn acp_disconnect(manager: tauri::State<'_, AcpManager>) -> Result<(), String> {
    manager.disconnect().await.map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .manage(AcpManager::default())
        .invoke_handler(tauri::generate_handler![
            detect_agents,
            probe_agent,
            acp_connect,
            acp_prompt,
            acp_disconnect
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
