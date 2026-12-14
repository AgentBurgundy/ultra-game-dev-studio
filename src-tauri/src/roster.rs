//! The roles a project can staff, and the brief each one works to.
//!
//! A role is not a separate program. The supported CLIs are all coding
//! agents, so a role is a brief plus a default agent. Asset roles must report
//! missing tools or deliverables explicitly.

use crate::store::RoleOverride;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize, Clone, Debug)]
pub struct Role {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub brief: String,
    /// Agents to try, in order, when a project has no override.
    pub default_agents: Vec<String>,
    pub effort: String,
    pub orchestrator: bool,
}

fn role(
    id: &str,
    name: &str,
    summary: &str,
    brief: &str,
    agents: &[&str],
    effort: &str,
    orchestrator: bool,
) -> Role {
    Role {
        id: id.to_string(),
        name: name.to_string(),
        summary: summary.to_string(),
        brief: brief.to_string(),
        default_agents: agents.iter().copied().chain(crate::detect::BUILTINS.into_iter()
            .filter(|id|!agents.contains(id))).map(String::from).collect(),
        effort: effort.to_string(),
        orchestrator,
    }
}

pub fn roles() -> Vec<Role> {
    vec![
        role(
            "orchestrator",
            "Orchestrator",
            "Splits a goal into tasks, hands each to a role, and summarises what came back.",
            "You are the orchestrator for one game project. You do not do the work yourself. You split the user's goal into tasks, name the role that should do each one, and later summarise what came back. When the host asks for a plan, answer with the JSON it asks for and nothing else.",
            &["mcode", "claude", "codex"],
            "high",
            true,
        ),
        role(
            "model-3d",
            "3D models",
            "Game-ready meshes, props and characters.",
            "Use the approved references and the available local modeling tools to deliver a self-contained GLB. Verify scale, materials, and mesh data. Report missing output as blocked.",
            &["claude", "mcode", "codex"],
            "medium",
            false,
        ),
        role(
            "rigging",
            "Rigger",
            "Skeleton, skin weights and movement constraints.",
            "Rig real meshes, preserve the originals and deliver skinned GLBs. Check joint positions, weights, bind pose and extreme poses. Send the bone map to the animator.",
            &["codex", "mcode", "claude"],
            "high",
            false,
        ),
        role("narrative","Narrative designer","Story beats and dialogue.",
            "Read the existing lore. Script a concise player-facing beat, dialogue with stable IDs, subtitle timing, triggers and playable consequences.",
            &["claude","codex","mcode"],"high",false),
        role("cinematic-director","Cinematic director","Shot lists, pacing and continuity.",
            "Turn a scene script into a timed shot list with clear blocking, motivated cuts, screen direction, audio cues and a clean return to play.",
            &["claude","codex","mcode"],"high",false),
        role("storyboard","Storyboard artist","Reference panels and timed previews.",
            "Use authorized image generation with approved references. Deliver one consistent PNG panel per shot and review continuity in sequence.",
            &["codex","claude","mcode"],"high",false),
        role("cinematography","Cinematographer","Camera movement and lighting.",
            "Stage camera and lighting tracks from the board in the actual level. Verify framing, collision, reduced motion and gameplay handoff.",
            &["codex","claude","mcode"],"high",false),
        role("cinematic-animation","Cinematic animator","Character performances.",
            "Animate acting, contacts, expressions and motion using the actual rig or sprites. Verify cue timing and both gameplay transitions.",
            &["codex","claude","mcode"],"high",false),
        role("cinematic-engineering","Cinematic engineer","In-engine sequences and skipping.",
            "Implement engine-native triggers, timing, captions, audio, skip and interruption recovery. Restore controls and progress exactly once.",
            &["codex","claude","mcode"],"high",false),
        role("character-3d","3D character artist","Playable hero and character models.",
            "Use the approved reference sheet and existing geometry. Deliver a named, neutral-pose player GLB with clean deformation topology and material slots.",
            &["codex","claude","mcode"],"medium",false),
        role("environment-3d","3D environment artist","Modular scenery at game scale.",
            "Model game-ready scenery matching traversal dimensions. Deliver self-contained modular GLBs with clean pivots and placement notes.",
            &["codex","claude","mcode"],"medium",false),
        role("materials","Material artist","Reusable surfaces for models.",
            "Deliver reusable engine materials with a tested binding map and surface details for the approved reference palette.",
            &["codex","claude","mcode"],"medium",false),
        role("animation","Animator","Skeletal motion clips.",
            "Animate the supplied rig, verify foot contacts and transitions, and deliver animated GLBs with named clips and a timing guide.",
            &["codex","claude","mcode"],"medium",false),
        role("technical-art","Technical artist","Animation playback and engine compatibility.",
            "Verify the animated exports in engine. Provide a working loader, material bindings and a tested state-driven blending controller.",
            &["codex","claude","mcode"],"high",false),
        role("audio","Sound designer","Gameplay sound cues and ambience.",
            "Deliver original playable sounds and an event-driven sound module with user controls, voice limits and resource cleanup.",
            &["codex","claude","mcode"],"medium",false),
        role(
            "textures",
            "Textures and 2D art",
            "Sprite sheets, tiles, UI icons and retextures: the image prompt and the slicing or import script.",
            "You are the 2D artist for a game project. You cannot paint an image yourself. Write the image prompt with its size, palette and background rule, name the model it is for, and write the script that slices or imports the result. Say so when a tool is missing.",
            &["claude", "codex", "mcode"],
            "medium",
            false,
        ),
        role(
            "post-process",
            "Post-processing",
            "Tunes the final frame for color, clarity and performance.",
            "Implement the final color grade, tone mapping and subtle bloom in the existing renderer. Keep gameplay and UI legible. Verify resizing, compare frames, and offer a low-cost fallback.",
            &["codex", "claude", "mcode"],
            "medium",
            false,
        ),
        role(
            "shaders",
            "Shaders and materials",
            "GLSL for three.js, HLSL for Unity URP, and Roblox materials.",
            "You are the shader artist for a game project. Write shaders and materials for the project's engine: GLSL for three.js, HLSL for Unity URP, or Roblox materials. Stay inside the engine's limits and say which engine each file targets.",
            &["mcode", "claude", "codex"],
            "medium",
            false,
        ),
        role(
            "code",
            "Game code",
            "Luau, C# or three.js code, in small steps the project can check.",
            "You are the programmer for a game project. Write the game code in the project's language and engine: Luau, C#, or three.js. Keep each change small, run the project's own checks, and report exactly what you changed and what you did not.",
            &["codex", "mcode", "claude"],
            "medium",
            false,
        ),
        role(
            "review",
            "Review and QA",
            "Reads what the others changed, runs the checks, and reports concrete defects.",
            "You are the reviewer for a game project. Read the files the other roles changed, run the project's checks, and report concrete defects with a file and a line. Do not rewrite their work unless the task asks for it.",
            &["mcode", "claude", "codex"],
            "high",
            false,
        ),
    ]
}

pub fn role_by_id(id: &str) -> Option<Role> {
    roles().into_iter().find(|r| r.id == id)
}

/// One role as this project staffs it: the defaults, plus whatever the
/// project overrode, plus whether the chosen agent is actually connected.
#[derive(Serialize, Clone, Debug)]
pub struct RosterEntry {
    pub role: Role,
    pub agent: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub enabled: bool,
    pub connected: bool,
    pub models: Vec<String>,
    pub overridden: bool,
}

/// Resolves every role against the connected agents and the project's
/// overrides. An override always wins, even when its agent is not connected:
/// silently swapping in a different agent would be worse than a clear error.
pub fn resolve(
    overrides: &[RoleOverride],
    connected: &[String],
    models: &HashMap<String, Vec<String>>,
) -> Vec<RosterEntry> {
    roles()
        .into_iter()
        .map(|r| {
            let ov = overrides.iter().find(|o| o.role == r.id);
            let agent = match ov.and_then(|o| o.agent.clone()) {
                Some(a) => Some(a),
                None => r
                    .default_agents
                    .iter()
                    .find(|a| connected.contains(a))
                    .cloned()
                    .or_else(|| connected.first().cloned()),
            };
            let connected_now = agent.as_ref().map(|a| connected.contains(a)).unwrap_or(false);
            let available = agent
                .as_ref()
                .and_then(|a| models.get(a))
                .cloned()
                .unwrap_or_default();
            RosterEntry {
                agent,
                model: ov.and_then(|o| o.model.clone()),
                effort: ov.and_then(|o| o.effort.clone()).or_else(|| Some(r.effort.clone())),
                enabled: ov.map(|o| o.enabled).unwrap_or(true),
                connected: connected_now,
                models: available,
                overridden: ov.is_some(),
                role: r,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_role_has_a_brief_and_a_unique_id() {
        let all = roles();
        assert!(all.len() >= 6, "the roster is thinner than the work needs");
        let mut ids: Vec<&str> = all.iter().map(|r| r.id.as_str()).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), all.len(), "two roles share an id");
        for r in &all {
            assert!(r.brief.len() > 80, "{} has no real brief", r.id);
            assert!(!r.default_agents.is_empty(), "{} has no default agent", r.id);
        }
        assert_eq!(all.iter().filter(|r| r.orchestrator).count(), 1);
    }

    #[test]
    fn a_project_without_overrides_gets_the_recommended_agents() {
        let connected = vec!["mcode".to_string(), "claude".to_string(), "codex".to_string()];
        let entries = resolve(&[], &connected, &HashMap::new());
        let by = |id: &str| entries.iter().find(|e| e.role.id == id).unwrap().agent.clone();
        assert_eq!(by("orchestrator").as_deref(), Some("mcode"));
        assert_eq!(by("model-3d").as_deref(), Some("claude"));
        assert_eq!(by("rigging").as_deref(), Some("codex"));
        assert!(entries.iter().all(|e| e.enabled && e.connected && !e.overridden));
    }

    #[test]
    fn a_missing_agent_falls_back_to_one_that_is_connected() {
        let connected = vec!["codex".to_string()];
        let entries = resolve(&[], &connected, &HashMap::new());
        for e in &entries {
            assert_eq!(e.agent.as_deref(), Some("codex"), "{}", e.role.id);
            assert!(e.connected);
        }
    }

    #[test]
    fn an_override_wins_even_when_its_agent_is_not_connected() {
        let connected = vec!["mcode".to_string()];
        let overrides = vec![RoleOverride {
            project_id: 1,
            role: "shaders".into(),
            agent: Some("claude".into()),
            model: Some("claude-opus-5-5".into()),
            effort: Some("max".into()),
            enabled: false,
        }];
        let entries = resolve(&overrides, &connected, &HashMap::new());
        let e = entries.iter().find(|e| e.role.id == "shaders").unwrap();
        assert_eq!(e.agent.as_deref(), Some("claude"));
        assert!(!e.connected, "the UI has to be able to warn about this");
        assert_eq!(e.model.as_deref(), Some("claude-opus-5-5"));
        assert_eq!(e.effort.as_deref(), Some("max"));
        assert!(!e.enabled);
        assert!(e.overridden);
    }
}
