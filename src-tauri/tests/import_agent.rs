//! Run this executable twice. The child is a standalone stdio ACP adapter.
//! Register and reopen a project, then launch the real scheduler, with no account.
#[cfg(windows)]
fn fake_adapter(){
    use serde_json::{json, Value};
    use std::io::{self,BufRead};
    let mut cwd=Value::Null;
    for line in io::stdin().lock().lines(){
        let request:Value=serde_json::from_str(&line.unwrap()).unwrap();
        if request.get("id").is_none(){continue}
        let result=match request["method"].as_str().unwrap(){
            "initialize"=>json!({"protocolVersion":1,"agentInfo":{"name":"local-test","version":"1"}}),
            "session/new"=>{
                cwd=request["params"]["cwd"].clone();
                json!({"sessionId":"test","models":{"currentModelId":"test-model","availableModels":[{"modelId":"test-model","name":"Test"}]}})
            }
            "session/prompt"=>{
                println!("{}",json!({"jsonrpc":"2.0","method":"session/update","params":{
                    "sessionId":"test","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":cwd}}
                }}));
                json!({"stopReason":"end_turn"})
            }
            _=>json!({})
        };
        println!("{}",json!({"jsonrpc":"2.0","id":request["id"],"result":result}));
    }
}

#[cfg(windows)]
#[tokio::main(flavor="current_thread")]
async fn main(){
    use ugds_lib::{workspace,store::Store,jobs::{Hub,Spec},pricing::Pricing};
    use std::{time::Duration,fs};
    if std::env::args().nth(1).as_deref()==Some("acp"){return fake_adapter()}
    let root=std::env::temp_dir().join(format!("UGDS local game {}",std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let db=root.join("project.db");
    let store=Store::open(&db).unwrap();
    let location=root.display().to_string();
    let id=store.create_project("Demo",&location).unwrap().id;
    let exe=std::env::current_exe().unwrap().display().to_string();
    workspace::register(&store,id,Some(exe),true).unwrap();
    drop(store);
    let reopened=Store::open(&db).unwrap();
    let pricing=Pricing::from_json(include_str!("../pricing.json")).unwrap();
    let hub=Hub::default();
    let spec=Spec{project_id:id,role:"import".into(),agent:"imported".into(),model:None,effort:"medium".into(),
        goal:"Inspect".into(),prompt:"Map the game".into(),scope:String::new(),engine:"Auto".into()};
    let job=hub.start(&reopened,spec.clone()).unwrap();
    tokio::time::timeout(Duration::from_secs(12),job.execute(&reopened,&pricing)).await.unwrap();
    let j=job.snapshot();
    assert_eq!(j.status,"review","{}",j.activity);
    assert_eq!(j.reply,location);
    assert_eq!(j.models,["test-model"]);
    hub.finish(&reopened,&job).unwrap();
    workspace::register(&reopened,id,None,false).unwrap();
    assert!(hub.start(&reopened,spec).is_err());
    println!("Imported ACP agent ran with the saved project path and reported its model.");
}

#[cfg(not(windows))]
fn main(){}
