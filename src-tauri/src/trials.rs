//! A comparison gets two private working directories and one source snapshot.
//! Renderer arguments never supply an output path or an adapter working directory.
use crate::{jobs::Spec, media, sources, store::Store};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, io::{Read, Write}, path::{Path, PathBuf}};

pub(crate) const ENGINE: &str = "Asset trial";
const LIMIT: u64 = 32 * 1024 * 1024;
mod skin;
pub(crate) mod cleanup;

pub(crate) struct Storage(pub PathBuf);
pub(crate) struct Folders {
    data: PathBuf,
    game: PathBuf,
    project: i64,
}

#[derive(Deserialize, Clone, Copy)]
pub(crate) enum Side { A, B }
impl Side {
    fn name(self) -> &'static str { match self { Self::A=>"A", Self::B=>"B" } }
}

#[derive(Deserialize)]
pub(crate) struct Trial {
    id: String,
    side: Side,
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all="lowercase")]
pub(crate) enum Kind { Model, Character, Environment, Rig, Animation, Concept }
impl Kind {
    fn role(self) -> &'static str {
        match self {
            Self::Model=>"model-3d", Self::Character=>"character-3d", Self::Environment=>"environment-3d",
            Self::Rig=>"rigging", Self::Animation=>"animation", Self::Concept=>"concept",
        }
    }
    fn output(self) -> &'static str {
        if self==Self::Concept {"result.png"} else {"result.glb"}
    }
    fn needs_model(self) -> bool { matches!(self,Self::Rig|Self::Animation) }
    fn input(self, name:&str) -> Result<&'static str,String> {
        let ext=name.rsplit_once('.').map(|(_,ext)|ext.to_ascii_lowercase()).unwrap_or_default();
        match (self.needs_model(),ext.as_str()) {
            (true,"glb")=>Ok("source.glb"),
            (true,_)=>Err("Choose a self-contained GLB for this trial.".into()),
            (false,"png")=>Ok("source.png"),
            (false,"jpg"|"jpeg")=>Ok("source.jpg"),
            _=>Err("Use a PNG or JPEG reference image.".into()),
        }
    }
}

#[derive(Serialize,Deserialize)]
struct Manifest {
    kind: Kind,
    source: Option<String>,
    digest: Option<[u8;32]>,
}
#[derive(Serialize)]
pub(crate) struct Prepared {
    #[serde(skip_serializing_if="Option::is_none")]
    source: Option<String>,
    digest: Option<[u8;32]>,
}

fn checked_dir(path:&Path) -> Result<(),String> {
    if !path.symlink_metadata().is_ok_and(|m|m.is_dir()&&sources::regular(&m)) {
        return Err("The trial needs an ordinary directory. Check for missing folders or links.".into());
    }
    Ok(())
}

fn child(parent:&Path, name:&str, create:bool) -> Result<PathBuf,String> {
    let path=parent.join(name);
    if create {
        if let Err(e)=fs::create_dir(&path) {
            if e.kind()!=std::io::ErrorKind::AlreadyExists {return Err(e.to_string())}
        }
    }
    checked_dir(&path)?;
    Ok(path)
}

fn fresh(path:&Path, bytes:&[u8]) -> Result<(),String> {
    let mut file=fs::OpenOptions::new().write(true).create_new(true).open(path).map_err(|e|{
        if e.kind()==std::io::ErrorKind::AlreadyExists {"That trial file already exists. Existing work was preserved.".into()}
        else {e.to_string()}
    })?;
    file.write_all(bytes).map_err(|e|e.to_string())
}

fn bytes(path:&Path, limit:u64) -> Result<Vec<u8>,String> {
    let meta=path.symlink_metadata().map_err(|_|"The trial file is missing.")?;
    if !meta.is_file()||!sources::regular(&meta)||meta.len()==0||meta.len()>limit {
        return Err("Choose a regular, nonempty trial file up to 32 MiB.".into())
    }
    let mut data=Vec::with_capacity(meta.len() as usize);
    fs::File::open(path).and_then(|f|f.take(limit+1).read_to_end(&mut data)).map_err(|e|e.to_string())?;
    if data.len() as u64!=meta.len() {return Err("The trial file changed during the read. Try again.".into())}
    Ok(data)
}

fn validate(name:&str,data:&[u8],kind:Kind) -> Result<(),String> {
    match name {
        "source.glb"|"result.glb"=>{
            let doc=crate::world::check_glb(data)?;
            // Fail before billing two animators for a source with no bound mesh.
            if kind==Kind::Animation && name=="source.glb" {
                skin::validate(&doc,data)?;
            }
            Ok(())
        },
        "source.png"|"result.png" if data.starts_with(b"\x89PNG\r\n\x1a\n")=>Ok(()),
        "source.jpg" if data.starts_with(b"\xff\xd8\xff")=>Ok(()),
        _=>Err("The asset does not match the expected trial format.".into()),
    }
}

fn valid_id(id:&str) -> bool {
    id.len()==36&&id.bytes().enumerate().all(|(i,b)|{
        if matches!(i,8|13|18|23) {b==b'-'} else {b.is_ascii_hexdigit()&&!b.is_ascii_uppercase()}
    })
}

impl Storage {
    pub(crate) fn folders(&self,store:&Store,project:i64)->Result<Folders,String> {
        let game=PathBuf::from(store.project(project)?.path);
        checked_dir(&game)?;
        checked_dir(&self.0)?;
        let resolved=self.0.canonicalize().map_err(|e|e.to_string())?;
        let project_path=game.canonicalize().map_err(|e|e.to_string())?;
        if !self.0.is_absolute()||resolved.starts_with(&project_path)||project_path.starts_with(resolved.join("Trials")) {
            return Err("Choose a game folder separate from Studio’s trial workspaces.".into())
        }
        Ok(Folders{data:self.0.clone(),game,project})
    }
}

impl Manifest {
    // The trial-level copy never becomes an agent's working copy.
    fn reference(&self,dir:&Path)->Result<Option<(&'static str,Vec<u8>)>,String>{
        match (&self.source,&self.digest) {
            (Some(name),Some(hash))=>{
                let file=self.kind.input(name)?;
                let data=bytes(&dir.join(file),LIMIT)?;
                if <[u8;32]>::from(Sha256::digest(&data))!=*hash {
                    return Err("The original trial input has changed. Choose a new reference.".into())
                }
                validate(file,&data,self.kind)?;
                Ok(Some((file,data)))
            },
            (None,None) if !self.kind.needs_model()=>Ok(None),
            _=>Err("The trial input is missing.".into()),
        }
    }
}

impl Folders {
    fn directory(&self,id:&str,create:bool)->Result<PathBuf,String> {
        if !valid_id(id) {return Err("Invalid trial identifier.".into())}
        checked_dir(&self.data)?;
        let root=child(&self.data,"Trials",create)?;
        let project=child(&root,&self.project.to_string(),create)?;
        if create {
            fs::create_dir(project.join(id)).map_err(|e|{
                if e.kind()==std::io::ErrorKind::AlreadyExists {"This comparison already exists. Use a new trial ID for a rematch.".into()}
                else {e.to_string()}
            })?;
        }
        child(&project,id,false)
    }
    fn manifest(&self,id:&str)->Result<(PathBuf,Manifest),String> {
        let dir=self.directory(id,false)?;
        let data=bytes(&dir.join("trial.json"),1024)?;
        let info=serde_json::from_slice(&data).map_err(|_|"The comparison is incomplete.")?;
        Ok((dir,info))
    }
    fn prepare(&self,id:&str,kind:Kind,source:Option<String>,upload:Option<media::Upload>,previous:Option<String>)->Result<Prepared,String> {
        let reference=match (source,upload,previous) {
            (Some(path),None,None)=>{
                let name=kind.input(&path)?;
                let file=sources::resolve(&self.game,&path)?;
                Some((name,bytes(&file,LIMIT)?))
            },
            (None,Some(file),None)=>{
                let name=kind.input(&file.name)?;
                let mut files=media::decode(vec![file])?;
                Some((name,files.remove(0).into_bytes()))
            },
            (None,None,Some(prior))=>{
                let (dir,info)=self.manifest(&prior)?;
                if info.kind!=kind {return Err("A rematch must use the same asset type.".into())}
                info.reference(&dir)?
            },
            (None,None,None) if kind.needs_model()=>return Err("Choose a GLB to rig or animate.".into()),
            (None,None,None)=>None,
            _=>return Err("Choose one reference source for both sides.".into()),
        };
        if let Some((name,data))=&reference {validate(name,data,kind)?}
        // Atomically claim a fresh UUID. A missing manifest prevents use of
        // either side when preparation was interrupted.
        let dir=self.directory(id,true)?;
        let a=child(&dir,"A",true)?;
        let b=child(&dir,"B",true)?;
        let mut info=Manifest{kind,source:None,digest:None};
        if let Some((name,data))=reference {
            for folder in [&dir,&a,&b] {fresh(&folder.join(name),&data)?}
            info.source=Some(name.to_owned());
            info.digest=Some(Sha256::digest(&data).into());
        }
        fresh(&dir.join("trial.json"),&serde_json::to_vec(&info).map_err(|e|e.to_string())?)?;
        Ok(Prepared{source:info.source,digest:info.digest})
    }
    pub(crate) fn side(self,trial:Trial)->Result<Work,String> {
        let (dir,info)=self.manifest(&trial.id)?;
        let folder=child(&dir,trial.side.name(),false)?;
        info.reference(&folder)?;
        let work=Work{folders:self,trial,kind:info.kind};
        work.cwd()?;
        Ok(work)
    }
    fn result(&self,id:&str,side:Side)->Result<(&'static str,Vec<u8>),String>{
        let (dir,info)=self.manifest(id)?;
        let name=info.kind.output();
        let data=bytes(&child(&dir,side.name(),false)?.join(name),LIMIT)?;
        validate(name,&data,info.kind)?;
        Ok((name,data))
    }
    fn import(&self,id:&str,side:Side,expected:[u8;32])->Result<String,String>{
        let (name,data)=self.result(id,side)?;
        if <[u8;32]>::from(Sha256::digest(&data))!=expected {
            return Err("The result changed since it was previewed. Reopen the comparison and review the current file.".into())
        }
        let ext=if name=="result.png" {"png"} else {"glb"};
        let file=format!("{id}-{}.{ext}",side.name());
        checked_dir(&self.game)?;
        let art=child(&self.game,"Art",true)?;
        let trials=child(&art,"Trials",true)?;
        fresh(&trials.join(&file),&data)?;
        Ok(format!("Art/Trials/{file}"))
    }
}

pub(crate) struct Work {
    folders: Folders,
    trial: Trial,
    kind: Kind,
}
impl Work {
    pub(crate) fn usage_label(&self) -> String {
        format!("{}-{}", self.trial.id, self.trial.side.name())
    }
    pub(crate) fn check(&self,spec:&Spec)->Result<(),String> {
        if spec.project_id!=self.folders.project||spec.engine!=ENGINE||spec.role!=self.kind.role()||
            spec.scope!=self.kind.output()||!spec.inputs.is_empty() {
            return Err("Trial jobs require the chosen specialist, fixed output file and no project attachments.".into())
        }
        Ok(())
    }
    pub(crate) fn cwd(&self)->Result<PathBuf,String> {
        let dir=self.folders.directory(&self.trial.id,false)?;
        let side=child(&dir,self.trial.side.name(),false)?;
        if !matches!(side.join(self.kind.output()).symlink_metadata(),Err(e) if e.kind()==std::io::ErrorKind::NotFound) {
            return Err("This side already has an output. Start a rematch instead.".into())
        }
        Ok(side)
    }
}

#[tauri::command]
pub(crate) async fn prepare_trial(storage:tauri::State<'_,Storage>,store:tauri::State<'_,Store>,project_id:i64,
    id:String,kind:Kind,source:Option<String>,upload:Option<media::Upload>,previous:Option<String>)->Result<Prepared,String>{
    let folders=storage.folders(&store,project_id)?;
    tauri::async_runtime::spawn_blocking(move||folders.prepare(&id,kind,source,upload,previous)).await.map_err(|e|e.to_string())?
}
#[tauri::command]
pub(crate) async fn read_trial(storage:tauri::State<'_,Storage>,store:tauri::State<'_,Store>,project_id:i64,id:String,side:Side,source:Option<bool>)->Result<tauri::ipc::Response,String>{
    let folders=storage.folders(&store,project_id)?;
    let (_,data)=tauri::async_runtime::spawn_blocking(move||{
        if source == Some(true) {
            let (dir,info)=folders.manifest(&id)?;
            return info.reference(&dir)?.ok_or_else(||"This trial has no source snapshot.".to_owned())
        }
        folders.result(&id,side)
    }).await.map_err(|e|e.to_string())??;
    Ok(tauri::ipc::Response::new(data))
}
#[tauri::command]
pub(crate) async fn import_trial(storage:tauri::State<'_,Storage>,store:tauri::State<'_,Store>,project_id:i64,id:String,side:Side,expected:[u8;32])->Result<String,String>{
    let folders=storage.folders(&store,project_id)?;
    tauri::async_runtime::spawn_blocking(move||folders.import(&id,side,expected)).await.map_err(|e|e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::Hub;
    use base64::{engine::general_purpose::STANDARD,Engine};

    const ID:&str="01234567-1234-4321-abcd-123456789abc";
    const OTHER:&str="76543210-1234-4321-abcd-123456789abc";
    struct Test {
        root:PathBuf,
        storage:Storage,
        store:Store,
        project:i64,
    }
    impl Test {
        fn new()->Self {
            let root=std::env::temp_dir().join(format!("studio-trials-{:x}",getrandom::u64().unwrap()));
            fs::create_dir(&root).unwrap();
            let store=Store::open(Path::new(":memory:")).unwrap();
            let game=child(&root,"Game",true).unwrap();
            let project=store.create_project("Game",game.to_str().unwrap()).unwrap().id;
            Self{storage:Storage(child(&root,"Studio",true).unwrap()),root,store,project}
        }
        fn folders(&self)->Folders {self.storage.folders(&self.store,self.project).unwrap()}
        fn side(&self,side:Side)->Result<Work,String> {
            self.folders().side(Trial{id:ID.into(),side})
        }
    }
    impl Drop for Test {
        fn drop(&mut self) {let _=fs::remove_dir_all(&self.root);}
    }
    fn glb()->Vec<u8>{
        let mut metadata=br#"{"asset":{"version":"2.0"}}"#.to_vec();
        while metadata.len()%4!=0 {metadata.push(b' ')}
        let len=metadata.len() as u32;
        let mut bytes=b"glTF\x02\0\0\0".to_vec();
        bytes.extend((len+20).to_le_bytes());
        bytes.extend(len.to_le_bytes());
        bytes.extend(b"JSON");
        bytes.extend(metadata);
        bytes
    }
    #[test]
    fn trials_share_one_snapshot_without_touching_the_game_until_import(){
        let test=Test::new();
        let dirs=test.folders();
        let model=glb();
        let src=dirs.game.join("hero.GLB");
        fs::write(&src,&model).unwrap();
        assert!(dirs.prepare(ID,Kind::Animation,Some("hero.GLB".into()),None,None).is_err());
        let prepared=dirs.prepare(ID,Kind::Rig,Some("hero.GLB".into()),None,None).unwrap();
        assert_eq!(prepared.source.as_deref(),Some("source.glb"));
        assert!(dirs.prepare(ID,Kind::Model,None,None,None).is_err());
        let a=test.side(Side::A).unwrap().cwd().unwrap();
        let b=test.side(Side::B).unwrap().cwd().unwrap();
        assert_ne!(a,b);
        assert!(a.starts_with(&dirs.data)&&b.starts_with(&dirs.data));
        fs::write(a.join("source.glb"),b"changed").unwrap();
        fs::remove_file(&src).unwrap();
        assert_eq!(fs::read(b.join("source.glb")).unwrap(),model);
        assert!(test.side(Side::A).is_err());
        dirs.prepare(OTHER,Kind::Rig,None,None,Some(ID.into())).unwrap();
        let again=dirs.directory(OTHER,false).unwrap();
        for side in ["A","B"] {assert_eq!(fs::read(again.join(side).join("source.glb")).unwrap(),model)}
        assert!(dirs.result(ID,Side::B).is_err());
        fs::write(b.join("result.glb"),&model).unwrap();
        assert!(test.side(Side::B).is_err());
        assert_eq!(dirs.result(ID,Side::B).unwrap().1,model);
        assert_eq!(dirs.game.read_dir().unwrap().count(),0);
        assert!(dirs.import(ID,Side::B,[0;32]).is_err());
        assert_eq!(dirs.game.read_dir().unwrap().count(),0);
        let hash=Sha256::digest(&model).into();
        let path=dirs.import(ID,Side::B,hash).unwrap();
        assert_eq!(path,format!("Art/Trials/{ID}-B.glb"));
        assert_eq!(fs::read(dirs.game.join(&path)).unwrap(),model);
        fs::write(dirs.game.join(&path),b"keep me").unwrap();
        assert!(dirs.import(ID,Side::B,hash).is_err());
        assert_eq!(fs::read(dirs.game.join(&path)).unwrap(),b"keep me");
    }

    #[test]
    fn trials_accept_validated_uploads_and_reject_mixed_inputs_and_unsafe_paths(){
        let test=Test::new();
        let dirs=test.folders();
        let upload=||media::Upload{name:"ref.jpeg".into(),data:STANDARD.encode(b"\xff\xd8\xffabc")};
        for id in ["", "../x",r"..\x","00000000-0000-0000-0000-00000000000/"] {
            assert!(dirs.prepare(id,Kind::Concept,None,None,None).is_err());
        }
        assert!(serde_json::from_str::<Side>(r#""../A""#).is_err());
        fs::write(test.root.join("outside.glb"),glb()).unwrap();
        assert!(dirs.prepare(ID,Kind::Rig,Some("../outside.glb".into()),None,None).is_err());
        assert!(dirs.prepare(ID,Kind::Animation,None,None,None).is_err());
        assert!(dirs.prepare(ID,Kind::Rig,None,Some(upload()),None).is_err());
        assert!(dirs.prepare(ID,Kind::Model,Some("ref.jpg".into()),Some(upload()),None).is_err());
        let prepared=dirs.prepare(ID,Kind::Concept,None,Some(upload()),None).unwrap();
        assert_eq!(prepared.source.as_deref(),Some("source.jpg"));
        assert!(dirs.prepare(OTHER,Kind::Model,None,None,Some(ID.into())).is_err());
        let path=test.side(Side::A).unwrap().cwd().unwrap();
        assert_eq!(fs::read(path.join("source.jpg")).unwrap(),b"\xff\xd8\xffabc");
        let output=path.join("result.png");
        fs::write(&output,b"not an image").unwrap();
        assert!(dirs.import(ID,Side::A,[0;32]).is_err());
        fs::File::create(&output).unwrap().set_len(LIMIT+1).unwrap();
        assert!(dirs.result(ID,Side::A).is_err());
        fs::write(&output,b"\x89PNG\r\n\x1a\nimage").unwrap();
        let hash=Sha256::digest(fs::read(&output).unwrap()).into();
        assert_eq!(dirs.import(ID,Side::A,hash).unwrap(),format!("Art/Trials/{ID}-A.png"));
        let other=child(&test.root,"Other",true).unwrap();
        let id=test.store.create_project("Other",other.to_str().unwrap()).unwrap().id;
        assert!(test.storage.folders(&test.store,id).unwrap().result(ID,Side::A).is_err());
    }

    #[test]
    fn trials_reserve_each_side_separately_and_reject_project_handoffs(){
        let test=Test::new();
        let dirs=test.folders();
        dirs.prepare(ID,Kind::Character,None,None,None).unwrap();
        let hub=Hub::default();
        let spec=Spec{qa:None,unreal_batch:None,project_id:test.project,agent:"codex".into(),model:None,effort:"medium".into(),
            role:"character-3d".into(),scope:"result.glb".into(),goal:"Shared test".into(),prompt:"Prompt".into(),
            engine:ENGINE.into(),inputs:vec![]};
        let start=|spec,side|hub.start_with_trial(&test.store,spec,Some(test.side(side).unwrap()));
        assert!(hub.start(&test.store,spec.clone()).is_err());
        let build=crate::jobs::Dispatch{build_id:Some(1),build_slot:Some(2),..Default::default()};
        assert!(hub.start_dispatch(&test.store,spec.clone(),Some(test.side(Side::A).unwrap()),build)
            .err().unwrap().contains("trial or new plan"));
        assert!(start(Spec{scope:"../result.glb".into(),..spec.clone()},Side::A).is_err());
        assert!(start(Spec{engine:"Unreal".into(),..spec.clone()},Side::A).is_err());
        assert!(start(Spec{role:"code".into(),..spec.clone()},Side::A).is_err());
        assert!(start(Spec{inputs:vec!["bad".into()],..spec.clone()},Side::A).is_err());
        let a=start(spec.clone(),Side::A).unwrap();
        assert!(start(spec.clone(),Side::A).is_err());
        let b=start(spec.clone(),Side::B).unwrap();
        assert_ne!(a.snapshot().id,b.snapshot().id);
        let attempts=hub.ledger(&test.store,test.project).unwrap().attempts;
        assert!(attempts.iter().all(|a|a.build_id.is_none() && a.build_slot.is_none()));
        assert_eq!(attempts[0].trial,Some(format!("{ID}-B")));
        assert_eq!(attempts[1].trial,Some(format!("{ID}-A")));
        let game=hub.start(&test.store,Spec{engine:"Unity".into(),scope:String::new(),..spec}).unwrap();
        assert_eq!(hub.list(&test.store,test.project).unwrap().len(),3);
        for job in [a,b,game] {
            let id=job.snapshot().id;
            hub.get(id,test.project).unwrap().stop();
            hub.finish(&test.store,&job).unwrap();
        }
    }
    #[cfg(unix)]
    #[test]
    fn trials_reject_linked_source_result_and_import_directories(){
        use std::os::unix::fs::symlink;
        let test=Test::new();
        let dirs=test.folders();
        let outside=test.root.join("outside.glb");
        fs::write(&outside,glb()).unwrap();
        symlink(&outside,dirs.game.join("bad.glb")).unwrap();
        assert!(dirs.prepare(ID,Kind::Rig,Some("bad.glb".into()),None,None).is_err());
        dirs.prepare(ID,Kind::Model,None,None,None).unwrap();
        let result=test.side(Side::B).unwrap().cwd().unwrap().join("result.glb");
        symlink(&outside,&result).unwrap();
        assert!(dirs.result(ID,Side::B).is_err());
        fs::remove_file(&result).unwrap();
        fs::write(&result,glb()).unwrap();
        symlink(&dirs.data,dirs.game.join("Art")).unwrap();
        assert!(dirs.import(ID,Side::B,[0;32]).is_err());
    }
}
