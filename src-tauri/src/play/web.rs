//! Spot development entry points. This is a bounded read of the page itself.
//! Never start a dev server, fetch imports or evaluate project code.
use std::{fs,io::Read,path::Path};

fn development_path(value:&str)->bool{
    let path=value.trim().split(['?','#']).next().unwrap_or_default();
    !path.contains(':')&&!path.starts_with("//")&&(
        matches!(path,"/@vite/client"|"/@react-refresh")||
        path.rsplit_once('.').is_some_and(|(_,ext)|matches!(ext,"ts"|"tsx"|"jsx"|"mts"|"cts"|"vue"|"svelte"))
    )
}

fn value(input:&str)->(&str,&str){
    if let Some(q @ ('\''|'"'))=input.chars().next(){
        input[1..].split_once(q).unwrap_or((&input[1..],""))
    }else{
        input.split_once(char::is_whitespace).unwrap_or((input,""))
    }
}

fn source_attribute(mut attrs:&str)->bool{
    loop {
        attrs=attrs.trim_start();
        if attrs.is_empty(){return false}
        let name=attrs.split([' ','\t','\r','\n','\x0c','=']).next().unwrap_or_default();
        attrs=attrs[name.len()..].trim_start();
        let Some(rest)=attrs.strip_prefix('=') else{continue};
        let (src,tail)=value(rest.trim_start());
        if name=="src"{return development_path(src)}
        attrs=tail;
    }
}

fn inline_module(code:&str)->bool{
    // Match quoted specifiers after import, import(...) and ... from.
    // Ignore ordinary strings, filenames in prose and commented imports.
    let mut rest=code;
    let mut specifier=false;
    while !rest.is_empty(){
        rest=rest.trim_start();
        if let Some(tail)=rest.strip_prefix("//"){
            rest=tail.split_once('\n').map_or("",|(_,s)|s);
        }else if let Some(tail)=rest.strip_prefix("/*"){
            rest=tail.split_once("*/").map_or("",|(_,s)|s);
        }else if rest.starts_with(['\'','"']){
            let (src,tail)=value(rest);
            if specifier&&development_path(src){return true}
            rest=tail;
            specifier=false;
        }else if let Some(c)=rest.chars().next(){
            let token=rest.split(|c:char|!(c.is_alphanumeric()||matches!(c,'_'|'$'))).next().unwrap_or_default();
            specifier=matches!(token,"import"|"from")||specifier&&c=='(';
            rest=&rest[token.len().max(c.len_utf8())..];
        }
    }
    false
}

fn development_page(mut html:&str)->bool{
    while let Some((_,tag))=html.split_once('<'){
        if let Some(comment)=tag.strip_prefix("!--"){
            html=comment.split_once("-->").map_or("",|(_,tail)|tail);
            continue;
        }
        html=tag;
        let Some(script)=tag.strip_prefix("script") else{continue};
        if !script.starts_with(char::is_whitespace)&&!script.starts_with('>'){continue}
        let Some((attrs,body))=script.split_once('>') else{break};
        if source_attribute(attrs){return true}
        let (inline,tail)=body.split_once("</script").unwrap_or((body,""));
        if inline_module(inline){return true}
        html=tail;
    }
    false
}

pub(super) fn needs_bundle(path:&Path)->Result<bool,String>{
    let mut bytes=Vec::new();
    fs::File::open(path).and_then(|file|file.take(256*1024).read_to_end(&mut bytes))
        .map_err(|_|"Cannot read the game page. Check file permissions and retry.")?;
    bytes.make_ascii_lowercase();
    Ok(development_page(&String::from_utf8_lossy(&bytes)))
}

#[cfg(test)]
mod tests{
    use super::*;

    #[test]
    fn detects_local_script_and_module_entries(){
        for html in [
            r#"<script type="module" src = "/src/main.tsx?q=1"></script>"#,
            "<script defer src=/app.jsx></script>",
            "<script type='module'>import './demo.ts';</script>",
            "<script type='module'>import game from './game.mts';</script>",
            "<script>import('../app.vue')</script>",
            "<script src='/@vite/client'></script>",
        ]{assert!(development_page(html),"{html}")}
        for html in [
            "<p>main.tsx</p><!-- <script src='/src/main.tsx'> -->",
            "<script data-src='a.ts' src='./main.js'></script>",
            "<script src='https://example.org/main.ts'></script>",
            "<script>// import './game.ts'\nconst name='main.ts';</script>",
            "<script type='module'>import {game} from './game.js';</script>",
        ]{assert!(!development_page(html),"{html}")}
    }
}
