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
                Assert.IsTrue(Application.isBatchMode);
                Assert.AreEqual(UnityEngine.Rendering.GraphicsDeviceType.Null, SystemInfo.graphicsDeviceType);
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

#[cfg(windows)]
#[tokio::test]
#[ignore = "Builds and runs a disposable Unity Windows player in batch mode. Set ULTRA_UNITY_TEST_VERSION."]
async fn disposable_unity_replay() {
    use serde_json::json;
    use std::{process::Stdio, time::Duration};
    let version = env::var("ULTRA_UNITY_TEST_VERSION").expect("Set ULTRA_UNITY_TEST_VERSION");
    let temp = env::temp_dir().canonicalize().unwrap();
    let root = env::temp_dir().join(format!("ultra-replay-{:016x}", getrandom::u64().unwrap()));
    fs::create_dir(&root).unwrap();
    let fixture = Fixture(root.canonicalize().unwrap());
    assert_eq!(fixture.0.parent(), Some(temp.as_path()));
    for dir in ["Assets/UltraStudio", "Packages", "ProjectSettings"] {
        fs::create_dir_all(root.join(dir)).unwrap();
    }
    fs::write(root.join("ProjectSettings/ProjectVersion.txt"), format!("m_EditorVersion: {version}\n")).unwrap();
    fs::write(root.join("Packages/manifest.json"), json!({"dependencies":{
        "com.unity.modules.imageconversion":"1.0.0","com.unity.modules.jsonserialize":"1.0.0","com.unity.modules.physics":"1.0.0"
    }}).to_string()).unwrap();
    fs::write(root.join("Assets/UltraStudio/UltraReplay.cs"), include_str!("UltraReplay.cs")).unwrap();
    let editor = unity(&root).expect("Installed editor required");
    let mut cmd=tokio::process::Command::new(editor);
    crate::spawn::hide_window_async(&mut cmd).current_dir(&root)
        .args(["-batchmode","-nographics","-quit","-projectPath"]).arg(&root)
        .args(["-executeMethod","UltraReplay.Export","-logFile","-"])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    let (ok,reason,_)=super::execute(cmd,42,Duration::from_secs(600),true).await.unwrap();
    assert!(ok,"{reason}");
    let target=crate::play::verified_unity_build(&root,"Unity").unwrap();
    let qa=json!({"target":target.path,"buildId":target.build_id,"backgroundReplay":true});
    let db=Store::open(Path::new(":memory:")).unwrap();
    let id=db.create_project("Unity replay",root.to_str().unwrap()).unwrap().id;
    let state=json!({"links":{"1":20},"player":target});
    let writer=json!({"status":"review","spec":{"engine":"Unity","scope":"Assets/UltraStudio,Builds"}});
    {
        let conn=db.conn.lock().unwrap();
        conn.execute("INSERT INTO build_checkpoints VALUES(3,?1,1,1,0,0,?2)",rusqlite::params![id,state.to_string()]).unwrap();
        conn.execute("INSERT INTO studio_jobs(id,project_id,payload) VALUES(20,?1,?2)",rusqlite::params![id,writer.to_string()]).unwrap();
        conn.execute("INSERT INTO worker_attempts(job_id,project_id,build_id,role,agent,started,status)
            VALUES(20,?1,3,'code','demo',1,'review')",[id]).unwrap();
    }
    let spec=serde_json::from_value(json!({"project_id":id,"role":"review","agent":"codex","effort":"medium",
        "engine":"Unity","goal":"Inspect fixture","scope":"","prompt":"Inspect the test fixture","qa":qa})).unwrap();
    // Create an inert job identity without connecting to a provider.
    let job=crate::jobs::Hub::default().start(&db,spec).unwrap().snapshot();
    let checks=Running::default();
    let result=super::unity_replay::run(&db,&checks,id,3,&qa,&job).await;
    println!("{result:?}");
    assert_eq!(result.status,"Passed");
    assert_eq!(crate::evidence::frames(&root,job.id,job.started).len(),3);
    assert_eq!(crate::play::verified_unity_build(&root,"Unity").unwrap(),target);
    assert!(!checks.busy());
}
