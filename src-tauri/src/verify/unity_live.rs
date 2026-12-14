//! Opt in with ULTRA_UNITY_TEST_VERSION set to an installed Hub editor version.
//! Only the new temporary fixture is opened, never an existing Unity project.
use super::{automatic, history, unity, Mode, Running, Store};
use std::{env, fs, path::{Path, PathBuf}};

struct Fixture(PathBuf);

impl Drop for Fixture {
    fn drop(&mut self) {
        // Never delete an active project or follow a redirected temp folder.
        let path = &self.0;
        if path.join("Temp/UnityLockfile").try_exists().is_ok_and(|exists| !exists)
            && path.canonicalize().ok().as_ref() == Some(path)
            && path.parent() == env::temp_dir().canonicalize().ok().as_deref()
            && fs::remove_dir_all(path).is_ok()
        {
            return;
        }
        eprintln!("Retained Unity test fixture at {}", path.display());
    }
}

#[tokio::test]
#[ignore = "Launches Unity EditMode and PlayMode in a disposable project. Set ULTRA_UNITY_TEST_VERSION."]
async fn disposable_unity_batch() {
    let version = env::var("ULTRA_UNITY_TEST_VERSION")
        .expect("Set ULTRA_UNITY_TEST_VERSION to a Unity Hub editor version with bundled Test Framework");
    let temp = env::temp_dir().canonicalize().unwrap();
    let path = temp.join(format!("ultra-unity-{:016x}", getrandom::u64().unwrap()));
    fs::create_dir(&path).unwrap();
    let fixture = Fixture(path);
    let root = &fixture.0;
    for dir in ["Assets/EditMode", "Assets/PlayMode", "Packages", "ProjectSettings"] {
        fs::create_dir_all(root.join(dir)).unwrap();
    }
    fs::write(root.join("ProjectSettings/ProjectVersion.txt"), format!("m_EditorVersion: {version}\n")).unwrap();
    let editor = unity(root).expect("The specified Unity editor is unavailable");
    let data = if cfg!(target_os = "macos") {
        editor.parent().unwrap().parent().unwrap().to_owned()
    } else {
        editor.parent().unwrap().join("Data")
    };
    let package = data.join("Resources/PackageManager/BuiltInPackages/com.unity.test-framework/package.json");
    let info: serde_json::Value = serde_json::from_slice(
        &fs::read(package).expect("Unity does not bundle com.unity.test-framework")
    ).unwrap();
    let framework = info["version"].as_str().expect("Missing bundled Test Framework version");
    let manifest = serde_json::json!({"dependencies":{"com.unity.test-framework":framework}});
    fs::write(root.join("Packages/manifest.json"), manifest.to_string()).unwrap();
    fs::write(root.join("Assets/EditMode/UltraEdit.asmdef"),
        r#"{"name":"UltraEdit","optionalUnityReferences":["TestAssemblies"],"includePlatforms":["Editor"]}"#).unwrap();
    fs::write(root.join("Assets/PlayMode/UltraPlay.asmdef"),
        r#"{"name":"UltraPlay","optionalUnityReferences":["TestAssemblies"]}"#).unwrap();
    fs::write(root.join("Assets/EditMode/UltraEdit.cs"), r#"
        using NUnit.Framework;
        using UnityEngine;
        public class UltraEdit {
            [Test] public void InEditor() { Assert.IsFalse(Application.isPlaying); }
        }
    "#).unwrap();
    fs::write(root.join("Assets/PlayMode/UltraPlay.cs"), r#"
        using NUnit.Framework;
        using UnityEngine;
        using UnityEngine.TestTools;
        using System.Collections;
        public class UltraPlay {
            [UnityTest] public IEnumerator StepFrame() {
                Assert.IsTrue(Application.isPlaying);
                var start = Time.frameCount;
                yield return null;
                Assert.Greater(Time.frameCount, start);
            }
        }
    "#).unwrap();
    let db = Store::open(Path::new(":memory:")).unwrap();
    // Pass the ordinary temp path to the editor. Canonical Windows verbatim
    // paths are reserved for our checks on the cleanup target.
    let project = env::temp_dir().join(root.file_name().unwrap());
    assert_eq!(&project.canonicalize().unwrap(), root);
    let id = db.create_project("Unity fixture", project.to_str().unwrap()).unwrap().id;
    let running = Running::default();
    let report = automatic(&db, &running, id, "Unity", Mode::Auto, false, |s| println!("{s}")).await;
    let runs = history(&db, id).unwrap();
    let observed: Vec<_> = runs.iter().rev().map(|r| (r.check.as_str(), r.status.as_str())).collect();
    assert_eq!(observed, [("Unity EditMode", "Passed"), ("Unity PlayMode", "Passed")], "{report:?}");
    assert_eq!(report.len(),2);
    assert!(report.iter().all(|r|r.status=="Passed"));
    assert!(!running.busy());
    assert!(!root.join("Temp/UnityLockfile").exists());
}
