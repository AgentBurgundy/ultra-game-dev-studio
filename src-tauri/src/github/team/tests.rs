use super::*;
struct Tmp(PathBuf);
impl Tmp{
    fn new()->Self{
        let path=std::env::temp_dir().join(format!("studio-handoff-{}",getrandom::u64().unwrap()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}
impl Drop for Tmp{fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
const EXAMPLE:&str=r#"{"version":1,"id":"aaaaaaaa-0000-0000-0000-000000000000"}"#;
#[test]
fn scans_nested_games_and_finds_pointers_without_modifying_files(){
    let tmp=Tmp::new();
    let root=&tmp.0;
    for folder in ["games/A","games/B/ProjectSettings","node_modules/ignored"]{
        fs::create_dir_all(root.join(folder)).unwrap();
    }
    for name in ["games/A/Sky.uproject","games/B/ProjectSettings/ProjectVersion.txt","node_modules/ignored/Hidden.uproject"]{
        fs::write(root.join(name),b"demo").unwrap();
    }
    let pointer=format!("version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize 100\n","a".repeat(64));
    fs::write(root.join("games/A/Rig.glb"),&pointer).unwrap();
    let result=scan(root).unwrap();
    assert_eq!(result.roots.iter().map(|c|(&*c.folder,c.engine)).collect::<Vec<_>>(),[("games/A","Unreal"),("games/B","Unity")]);
    assert_eq!(result.pointers,["games/A/Rig.glb"]);
    assert_eq!(fs::read_to_string(root.join("games/A/Rig.glb")).unwrap(),pointer);
    assert!(!root.join(BRIEF).exists());
}
#[test]
fn moves_require_identity_and_keep_the_local_record(){
    let tmp=Tmp::new();
    let original=tmp.0.join("Old");
    let root=tmp.0.join("New");
    fs::create_dir(&root).unwrap();
    let db=Store::open(&tmp.0.join("test.db")).unwrap();
    let p=db.create_project("Sample",original.to_str().unwrap()).unwrap();
    save_manifest(&root,None,EXAMPLE.into()).unwrap();
    assert!(save_manifest(&root,None,EXAMPLE.into()).is_err());
    let new=root.to_str().unwrap().to_string();
    fs::write(root.join("Test.uproject"),"{}").unwrap();
    assert!(relocate(&db,p.clone(),new.clone(),Some("different".into()),"Unreal".into()).is_err());
    assert!(relocate(&db,p.clone(),new.clone(),manifest_id(EXAMPLE),"Unity".into()).is_err());
    let moved=relocate(&db,p.clone(),new.clone(),manifest_id(EXAMPLE),"Unreal".into()).unwrap();
    assert_eq!(p.id,moved.id);
    assert_eq!(db.project(p.id).unwrap().path,new);
}
#[test]
fn excludes_arbitrary_files_and_private_uploads(){
    for name in ["../folder/main.ts","secret.env","StudioInputs/bird.glb","c:/file.png","/abs.png",".git/a.glb","Art/../Inputs/a.glb"]{
        assert!(!binary(name));
    }
    assert!(binary("Assets/Hero.glb"));
}
#[tokio::test]
async fn git_links_are_inspected_offline(){
    if super::super::available("git").is_none(){return}
    let tmp=Tmp::new();
    let root=&tmp.0;
    super::super::git(root,&["init","-q"]).await.unwrap();
    super::super::git(root,&["update-index","--add","--cacheinfo","160000,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,Models"]).await.unwrap();
    let state=team_checkout(root.to_string_lossy().into_owned()).await.unwrap();
    assert!(state.issues.is_empty(),"{:?}",state.issues);
    assert_eq!(state.missing,["Models"]);
    let pointer=format!("version https://git-lfs.github.com/spec/v1\noid sha256:{}\nsize 100\n","a".repeat(64));
    fs::write(root.join("Hero.glb"),pointer).unwrap();
    let (pointers,missing)=preflight::checked(root,&["Hero.glb","Models/Hero.fbx"],&["Hero.glb"]).await;
    assert_eq!(pointers,["Hero.glb"]);
    assert_eq!(missing,["Models"]);
    let other=preflight::checked(root,&["ModelsOther/Hero.fbx"],&["UI/HUD.cs"]).await;
    assert!(other.0.is_empty()&&other.1.is_empty());
    fs::create_dir_all(root.join("Models/.git")).unwrap();
    fs::write(root.join("Hero.glb"),b"asset bytes").unwrap();
    let ready=preflight::checked(root,&["Hero.glb","Models/Hero.fbx"],&[]).await;
    assert!(ready.0.is_empty()&&ready.1.is_empty());
    let state=team_checkout(root.to_string_lossy().into_owned()).await.unwrap();
    assert!(state.missing.is_empty());
}
