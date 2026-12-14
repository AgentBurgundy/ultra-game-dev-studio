//! Immutable exports. Only the embedded, reviewed adapters can become executable files.
use crate::sources::regular;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::{collections::{BTreeMap, HashSet},fs,io::Write,path::{Path,PathBuf},time::{SystemTime, UNIX_EPOCH}};

fn valid_id(id: &str) -> bool {
    let lower = id.to_ascii_lowercase();
    !id.is_empty() && id.len() <= 96 && id.as_bytes()[0].is_ascii_alphanumeric()
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        && !matches!(lower.as_str(),"nul"|"con"|"prn"|"aux"|"constructor"|"prototype")
        && !(lower.len()==4 && (lower.starts_with("com")||lower.starts_with("lpt")) && id.as_bytes()[3].is_ascii_digit())
}
fn directory(root:&Path, child:&str)->Result<PathBuf,String>{
    let dir=root.join(child);
    if let Err(e)=fs::create_dir(&dir){
        if e.kind()!=std::io::ErrorKind::AlreadyExists {return Err(e.to_string())}
    }
    let meta=fs::symlink_metadata(&dir).map_err(|e|e.to_string())?;
    if !regular(&meta)||!meta.is_dir(){return Err("World output needs a real project folder".into())}
    Ok(dir)
}
fn write(path:PathBuf, bytes:impl AsRef<[u8]>)->Result<(),String>{
    let mut f=fs::OpenOptions::new().create_new(true).write(true).open(path).map_err(|e|e.to_string())?;
    f.write_all(bytes.as_ref()).map_err(|e|e.to_string())
}
pub(crate) fn check_glb(bytes:&[u8])->Result<Value,String>{
    if bytes.len()<24||bytes.len()>32*1024*1024||&bytes[..8]!=b"glTF\x02\0\0\0"||
       u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize!=bytes.len()||&bytes[16..20]!=b"JSON"{
        return Err("Invalid GLB header".into())
    }
    let n=u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    if n>8*1024*1024||n>bytes.len()-20{return Err("Invalid GLB metadata".into())}
    let model:Value=serde_json::from_slice(&bytes[20..20+n]).map_err(|e|e.to_string())?;
    if model["asset"]["version"]!="2.0"||["buffers","images"].iter().any(|key|model[*key].as_array().is_some_and(|arr|arr.iter().any(|x|x.get("uri").is_some()))){
        return Err("Only self-contained GLBs can be included".into())
    }
    Ok(model)
}
pub fn export(root:&Path,engine:&str,world:String,models:BTreeMap<String,String>)->Result<String,String>{
    if !matches!(engine,"Unity"|"Roblox"|"Unreal"|"three.js")||world.len()>48*1024*1024||models.len()>512||
        models.values().map(String::len).sum::<usize>()>128*1024*1024{
        return Err("Select an engine and a smaller world (48 MB layout, 96 MB models)".into())
    }
    let v:Value=serde_json::from_str(&world).map_err(|e|e.to_string())?;
    let seed=v["settings"]["seed"].as_u64().filter(|&n|n<=u32::MAX as u64).ok_or("Invalid seed")?;
    let items=v["items"].as_array().filter(|a|!a.is_empty()&&a.len()<=10000).ok_or("Invalid layout")?;
    let pieces=v["assets"].as_array().filter(|a|a.len()==models.len()).ok_or("Incomplete asset table")?;
    if v["version"]!=1||v["engine"]!=engine||items.iter().any(|p|p["id"].as_str().is_none_or(|s|!s.is_empty()&&!models.contains_key(s))){
        return Err("Layout is missing a model or has an invalid engine".into())
    }
    let mut ids=HashSet::new();
    for piece in pieces{
        let id=piece["id"].as_str().ok_or("Invalid model")?;
        if !valid_id(id)||!ids.insert(id.to_ascii_lowercase())||!models.contains_key(id){
            return Err("Invalid or duplicate model name".into())
        }
        check_glb(&STANDARD.decode(&models[id]).map_err(|e|e.to_string())?)?;
    }
    let qa=serde_json::to_vec_pretty(&v["report"]).map_err(|e|e.to_string())?;
    drop(v);
    let base=root.canonicalize().map_err(|e|e.to_string())?;
    let parent=if engine=="Unity"{directory(&base,"Assets")?}else{base.clone()};
    let projects=directory(&parent,"UltraWorlds")?;
    let stamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
    let name=format!("W{seed}_{stamp}");
    let tmp=projects.join(format!(".{name}.partial"));
    fs::create_dir(&tmp).map_err(|e|e.to_string())?;
    let save=||->Result<(),String>{
        let folder=directory(&tmp,"Models")?;
        for (id,s) in models{
            write(folder.join(format!("{id}.glb")),STANDARD.decode(s).map_err(|e|e.to_string())?)?;
        }
        write(tmp.join("qa.json"),qa)?;
        write(tmp.join("README.md"),include_str!("README.md").replace("WORLD_ID",&name))?;
        write(tmp.join("LICENSE-ASSETS.txt"),include_str!("LICENSE-ASSETS.txt"))?;
        match engine{
            "Unity"=>{
                let resource=directory(&directory(&tmp,"Resources")?,&name)?;
                write(resource.join("world.json"),world)?;
                write(tmp.join(format!("{name}.cs")),include_str!("UltraWorld.cs").replace("WORLD_ID",&name))?;
            }
            "Unreal"=>{
                write(tmp.join("world.json"),world)?;
                write(tmp.join("import_world.py"),include_str!("import_world.py"))?;
            }
            "Roblox"=>{
                write(tmp.join("world.json"),world)?;
                write(tmp.join("default.project.json"),include_str!("default.project.json"))?;
                write(tmp.join("World.luau"),include_str!("World.luau"))?;
                write(tmp.join("Build.server.luau"),include_str!("Build.server.luau"))?;
                write(tmp.join("Camera.client.luau"),include_str!("Camera.client.luau"))?;
            }
            _=>{
                write(tmp.join("world.json"),world)?;
                write(tmp.join("three.mjs"),include_str!("three.mjs"))?;
                write(tmp.join("load.mjs"),include_str!("load.mjs"))?;
            }
        }
        fs::rename(&tmp,projects.join(&name)).map_err(|e|e.to_string())
    };
    if let Err(e)=save(){
        let _=fs::remove_dir_all(&tmp);
        return Err(e)
    }
    Ok(format!("{}UltraWorlds/{name}",if engine=="Unity"{"Assets/"}else{""}))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn scene(engine:&str,id:&str)->String{
        serde_json::json!({"version":1,"settings":{"seed":37},"engine":engine,"items":[{"id":id}],"assets":[{"id":id}]}).to_string()
    }
    fn model(id:&str)->BTreeMap<String,String>{
        let mut bytes=b"glTF\x02\0\0\0\0\0\0\0\0\0\0\0JSON".to_vec();
        bytes.extend_from_slice(br#"{"asset":{"version":"2.0"}}"#);
        let n=bytes.len() as u32;
        bytes[8..12].copy_from_slice(&n.to_le_bytes());
        bytes[12..16].copy_from_slice(&(n-20).to_le_bytes());
        [(id.to_string(),STANDARD.encode(bytes))].into()
    }
    #[test]
    fn immutable_native_exports(){
        let dir=std::env::temp_dir().join(format!("ultra-world-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir(&dir).unwrap();
        for id in ["../Bad","a/b","NUL","model.cs","a:evil"]{
            assert!(export(&dir,"Unity",scene("Unity",id),model(id)).is_err());
        }
        assert!(export(&dir,"Unity",scene("Unity","x"),BTreeMap::new()).is_err());
        for engine in ["Unity","Roblox","Unreal","three.js"]{
            let make=||dir.join(export(&dir,engine,scene(engine,"tower"),model("tower")).unwrap());
            let a=make();let b=make();
            assert_ne!(a,b);
            assert!(a.join("Models/tower.glb").is_file());
            let name=a.file_name().unwrap().to_str().unwrap();
            assert!(a.join(match engine{"Unity"=>format!("{name}.cs"),"Roblox"=>"default.project.json".into(),"Unreal"=>"import_world.py".into(),_=>"load.mjs".into()}).is_file());
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
