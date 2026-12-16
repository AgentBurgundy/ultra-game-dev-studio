//! Optional local Sculta modeler for Night Relay. Only the same five values
//! as autopilot/game/prop.mjs cross the boundary. No scripts, paths or flags.
use serde::Deserialize;
use std::{env, fs, io::Read, path::{Path, PathBuf}, process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, sync::Semaphore, time::timeout};

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Style { Spire, Crown, Orb }

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Color { Cyan, Mint, Coral, Violet, Gold }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Mesh {
    style: Style,
    color: Color,
    height: f64,
    segments: u8,
    rings: u8,
}

impl Mesh {
    fn pipe(&self) -> Result<String, String> {
        let n = self.segments;
        if !(2.5..=3.5).contains(&self.height) || !(4..=8).contains(&n) || self.rings > 3 {
            return Err("Invalid prop dimensions.".into());
        }
        // Sculta models along Z and converts to Three.js Y-up on export.
        // Build each ridge and brace as a named solid for downstream edits.
        let scale = self.height / 3.0;
        let angle = -90.0 - 180.0 / f64::from(n);
        let half_sector = std::f64::consts::PI / f64::from(n);
        let face = half_sector.cos();
        let steel = "mat(\"steel\",color=(0.33,0.4,0.59),metallic=0.32)";
        let navy = "mat(\"navy\",color=(0.125,0.14,0.286),metallic=0.32)";
        let silver = "mat(\"silver\",color=(0.643,0.745,0.875),metallic=0.32)";
        // Pass the same sRGB palette as the preview. Sculta converts both
        // base colors and emissive colors to linear RGB during GLB export.
        let cyan = 0x35efff;
        let coral = 0xff4670;
        let rgb = match self.color {
            Color::Cyan => cyan,
            Color::Mint => 0x49ffae,
            Color::Coral => coral,
            Color::Violet => 0xac78ff,
            Color::Gold => 0xffbd38,
        };
        let accent = if matches!(self.color, Color::Coral) { cyan } else { coral };
        let srgb = |hex: u32| {
            let channel = |shift: u32| f64::from((hex >> shift) & 255) / 255.0;
            format!("({:.6},{:.6},{:.6})", channel(16), channel(8), channel(0))
        };
        let pulse = &format!("mat(\"pulse\",color={},emissive={})", srgb(0x223444), srgb(rgb));
        let signal = &format!("mat(\"signal\",color={},emissive={})", srgb(0x241523), srgb(accent));
        let mut script = String::new();
        let mut lathe = |name: &str, profile: &str, finish: &str| {
            script.push_str(&format!(
                "{name} = revolve([{profile}],segs={n}) | rot(0,0,{angle:.6}) | scale(1,1,{scale:.6}) | {finish}\n"
            ));
        };
        lathe("base", "(0,0),(0.72,0),(0.72,0.09),(0.64,0.15),(0,0.15)", steel);
        lathe("trim", "(0,0.15),(0.64,0.15),(0.64,0.19),(0,0.19)", pulse);
        lathe("foot", "(0,0.19),(0.64,0.19),(0.64,0.23),(0.45,0.39),(0,0.39)", steel);
        lathe("collar", "(0,0.39),(0.36,0.39),(0.36,0.51),(0,0.51)", signal);
        lathe("shaft", "(0,0.51),(0.36,0.51),(0.31,0.56),(0.24,1.64),(0,1.64)", navy);
        lathe("socket", "(0,1.64),(0.24,1.64),(0.34,1.72),(0,1.72)", steel);
        lathe("band", "(0,1.72),(0.34,1.72),(0.34,1.78),(0,1.78)", pulse);
        lathe("shoulder", "(0,1.78),(0.34,1.78),(0.44,1.82),(0.44,1.93),(0.33,1.99),(0,1.99)", steel);
        for i in 0..self.rings {
            let z = 1.13 + (f64::from(i) - (f64::from(self.rings) - 1.0) / 2.0) * 0.26;
            let top = z + 0.045;
            let r = 0.68 - f64::from(i) * 0.07;
            let inner = r - 0.08;
            // Repeat the first point so the ring stays hollow.
            lathe(&format!("ring{i}"), &format!(
                "({inner:.3},{z:.3}),({r:.3},{z:.3}),({r:.3},{top:.3}),({inner:.3},{top:.3}),({inner:.3},{z:.3})"
            ), pulse);
        }
        match self.style {
            Style::Spire => {
                lathe("crystal", "(0,1.97),(0.28,1.97),(0.30,2.27),(0.16,2.67),(0.12,2.71),(0,2.71)", pulse);
                lathe("tip", "(0,2.71),(0.12,2.71),(0,3)", signal);
            }
            Style::Crown => {
                lathe("crystal", "(0,2.07),(0.34,2.50),(0.34,2.56),(0,3)", pulse);
            }
            Style::Orb => {
                lathe("orb", "(0,2.04),(0.28,2.12),(0.45,2.33),(0.48,2.50),(0.45,2.71),(0.28,2.92),(0,3)", pulse);
                lathe("halo", "(0.59,2.46),(0.82,2.46),(0.82,2.52),(0.72,2.56),(0.59,2.56),(0.59,2.46)", signal);
            }
        }
        let mut braces = |name: &str, w: f64, d: f64, from, to, finish: &str| {
            let section = |(r, z): (f64, f64)| {
                let (a, b) = (r - d / 2.0, r + d / 2.0);
                // Taper each end to stay inside its own sector. Adjacent
                // prongs would otherwise intersect on seven/eight-sided props.
                let t = (w / 2.0).min(a * half_sector.tan() * 0.99);
                format!("({z},[({a:.6},-{t:.6}),({b:.6},-{t:.6}),({b:.6},{t:.6}),({a:.6},{t:.6})])")
            };
            let (low, high) = (section(from), section(to));
            script.push_str(&format!(
                "{name} = loft([{low},{high}]) | radial({n},r=0,union=false) | rot(0,0,-90) | scale(1,1,{scale:.6}) | {finish}\n"
            ));
        };
        braces("feet", 0.24, 0.19, (0.60,0.10), (0.31,0.68), steel);
        braces("stripes", 0.065, 0.03, (0.63,0.26), (0.47,0.58), pulse);
        braces("rails", 0.135, 0.055, (0.31*face,0.56), (0.24*face,1.64), silver);
        braces("beams", 0.076, 0.025, (0.31*face+0.03,0.56), (0.24*face+0.03,1.64), pulse);
        match self.style {
            Style::Spire => {
                braces("arms", 0.15, 0.12, (0.31,1.90), (0.46,2.22), steel);
                braces("fins", 0.15, 0.12, (0.46,2.22), (0.18,2.74), silver);
                braces("tips", 0.064, 0.025, (0.51,2.24), (0.28,2.67), pulse);
            }
            Style::Crown => {
                braces("arms", 0.20, 0.155, (0.28,1.88), (0.66,2.58), steel);
                braces("strips", 0.09, 0.04, (0.44,2.02), (0.73,2.56), pulse);
                braces("fins", 0.20, 0.155, (0.66,2.58), (0.68,2.75), silver);
                braces("tips", 0.18, 0.131, (0.68,2.75), (0.69,2.83), signal);
            }
            Style::Orb => {}
        }
        Ok(script)
    }
}

// Only the per-user Windows CLI installed by scripts/install-sculta.ps1. Never resolve an
// executable from a game directory or a path supplied by the worker.
fn executable() -> Option<PathBuf> {
    if !cfg!(windows) || crate::probing_disabled() {
        return None;
    }
    let path = PathBuf::from(env::var_os("LOCALAPPDATA")?).join("sculta/bin/sculta.exe");
    if !path.is_absolute() {
        return None;
    }
    let meta = path.symlink_metadata().ok()?;
    (meta.is_file() && crate::sources::regular(&meta)).then_some(path)
}

#[tauri::command]
pub(crate) fn sculta_available() -> bool {
    executable().is_some()
}

const FAILED: &str = "Sculta could not export this prop. Try Save GLB instead.";
const MAX_GLB: u64 = 512 * 1024;
static EXPORT: Semaphore = Semaphore::const_new(1);

async fn export(exe: &Path, dir: &Path, script: &str) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new(exe);
    let mut child = crate::spawn::hide_window_async(&mut cmd)
        .current_dir(dir)
        .env_clear()
        .args(["eval", "--strict", "--scene", "--out", "relay.glb", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "Could not start Sculta.")?;
    let run = async {
        let mut input = child.stdin.take().ok_or(FAILED)?;
        input.write_all(script.as_bytes()).await.map_err(|_| FAILED)?;
        drop(input);
        child.wait().await.map_err(|_| FAILED)
    };
    match timeout(Duration::from_secs(8), run).await {
        Ok(Ok(status)) if status.success() => {}
        Ok(Ok(_)) => return Err(FAILED.into()),
        result => {
            let _ = child.kill().await;
            return Err(if result.is_err() { "Sculta timed out." } else { FAILED }.into());
        }
    }
    let file = dir.join("relay.glb");
    let meta = file.symlink_metadata().map_err(|_| FAILED)?;
    if !meta.is_file() || !crate::sources::regular(&meta) || meta.len() > MAX_GLB {
        return Err(FAILED.into());
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .map_err(|_| FAILED)?
        .take(MAX_GLB + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| FAILED)?;
    if bytes.len() > MAX_GLB as usize {
        return Err(FAILED.into());
    }
    crate::world::check_glb(&bytes)?;
    Ok(bytes)
}

#[tauri::command]
pub(crate) async fn sculta_export(mesh: Mesh) -> Result<tauri::ipc::Response, String> {
    let script = mesh.pipe()?;
    let _permit = EXPORT.try_acquire().map_err(|_| "A Sculta export is already in progress.")?;
    let exe = executable().ok_or("Sculta is unavailable. Try Save GLB instead.")?;
    let id = getrandom::u64().map_err(|_| FAILED)?;
    let dir = env::temp_dir().join(format!("ugds-sculta-{id:x}"));
    fs::create_dir(&dir).map_err(|_| FAILED)?;
    let result = export(&exe, &dir, &script).await;
    let _ = fs::remove_file(dir.join("relay.glb"));
    let _ = fs::remove_dir(&dir);
    result.map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reject_untrusted_or_out_of_range_mesh_parameters() {
        let base = json!({"style":"orb","color":"mint","height":3,"segments":6,"rings":0});
        for (key, value) in [
            ("style", json!("load('file')")), ("color", json!("other")),
            ("path", json!("prop.glb")), ("height",json!(2.499)), ("height",json!(3.501)),
            ("segments",json!(4.5)), ("segments",json!(3)), ("segments",json!(9)),
            ("rings",json!(-1)), ("rings",json!(4)),
        ] {
            let mut bad = base.clone();
            bad[key] = value;
            assert!(serde_json::from_value::<Mesh>(bad).ok().and_then(|m| m.pipe().ok()).is_none());
        }
    }

    #[test]
    fn generates_bounded_scripts_for_all_prop_styles() {
        for style in ["spire", "orb", "crown"] {
            for (segments, rings, height) in [(4, 0, 2.5), (8, 3, 3.5)] {
                let mesh: Mesh = serde_json::from_value(json!({
                    "style":style,"color":"gold","segments":segments,"rings":rings,"height":height
                })).unwrap();
                let script = mesh.pipe().unwrap();
                assert_eq!(script.lines().filter(|l| l.starts_with("ring")).count(), rings);
                assert!(script.contains(&format!("segs={segments}")));
                assert!(script.len() < 8192 && !script.contains("load("));
            }
        }
    }

    #[cfg(windows)]
    #[tokio::test]
    #[ignore = "requires scripts/install-sculta.ps1 and live tools enabled"]
    async fn installed_sculta_exports_every_relay_shape() {
        for style in ["spire", "orb", "crown"] {
            for segments in 4..=8 {
                for rings in 0..=3 {
                    let mesh: Mesh = serde_json::from_value(json!({
                        "style": style, "color": "mint", "height": 3,
                        "segments": segments, "rings": rings
                    })).unwrap();
                    sculta_export(mesh).await.unwrap();
                }
            }
        }
    }
}
