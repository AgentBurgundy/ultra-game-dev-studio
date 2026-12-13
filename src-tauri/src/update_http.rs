//! Synchronous GET for the public GitHub release endpoint. Invoked only on
//! a blocking worker. WinHTTP uses the Windows trust store and TLS defaults.
use std::{ffi::c_void,ptr::{null,null_mut},time::Instant};
use windows_sys::Win32::Networking::WinHttp::*;

struct Handle(*mut c_void);
impl Handle {
    fn new(value:*mut c_void)->Result<Self,String>{
        if value.is_null(){Err(network_error())}else{Ok(Self(value))}
    }
}
impl Drop for Handle{
    fn drop(&mut self){unsafe{WinHttpCloseHandle(self.0);}}
}
fn network_error()->String{
    format!("Could not reach GitHub. Check your connection and retry. ({})",std::io::Error::last_os_error().raw_os_error().unwrap_or(0))
}
fn ok(result:i32)->Result<(),String>{if result==0{Err(network_error())}else{Ok(())}}
fn wide(text:&str)->Vec<u16>{text.encode_utf16().chain([0]).collect()}

pub(super) fn get(host:&str,path:&str,limit:usize)->Result<Option<Vec<u8>>,String>{
    let started=Instant::now();
    // All pointers refer to local buffers for the duration of each blocking
    // call. The three handles are dropped in reverse order, including on error.
    unsafe{
        let session=Handle::new(WinHttpOpen(wide(concat!("UltraGameDevStudio/",env!("CARGO_PKG_VERSION"))).as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,null(),null(),0))?;
        ok(WinHttpSetTimeouts(session.0,6000,8000,10000,20000))?;
        let connection=Handle::new(WinHttpConnect(session.0,wide(host).as_ptr(),443,0))?;
        let request=Handle::new(WinHttpOpenRequest(connection.0,wide("GET").as_ptr(),wide(path).as_ptr(),
            null(),null(),null(),WINHTTP_FLAG_SECURE|WINHTTP_FLAG_ESCAPE_DISABLE_QUERY))?;
        let disabled=WINHTTP_DISABLE_COOKIES|WINHTTP_DISABLE_AUTHENTICATION|WINHTTP_DISABLE_REDIRECTS;
        ok(WinHttpSetOption(request.0,WINHTTP_OPTION_DISABLE_FEATURE,(&disabled as *const u32).cast(),4))?;
        let headers=wide("Cache-Control: no-cache\r\n");
        ok(WinHttpSendRequest(request.0,headers.as_ptr(),(headers.len()-1) as u32,null(),0,0,0))?;
        ok(WinHttpReceiveResponse(request.0,null_mut()))?;
        let mut status=0u32;
        let mut len=4u32;
        ok(WinHttpQueryHeaders(request.0,WINHTTP_QUERY_STATUS_CODE|WINHTTP_QUERY_FLAG_NUMBER,null(),
            (&mut status as *mut u32).cast(),&mut len,null_mut()))?;
        match status{
            200=>{},
            404 if host=="api.github.com"=>return Ok(None),
            302|303|307 if host=="github.com"=>{
                let mut url=vec![0u16;8192];
                len=(url.len()*2) as u32;
                ok(WinHttpQueryHeaders(request.0,WINHTTP_QUERY_LOCATION,null(),url.as_mut_ptr().cast(),&mut len,null_mut()))?;
                let location=String::from_utf16_lossy(&url[..len as usize/2]);
                let target=super::asset_redirect(&location)?;
                return get("release-assets.githubusercontent.com",target,limit);
            }
            403|429=>return Err("GitHub limited update requests. Try again later.".into()),
            _=>return Err(format!("GitHub returned HTTP {status}. Try again later.")),
        }
        let mut out=Vec::new();
        let mut buf=vec![0u8;64*1024];
        loop{
            if started.elapsed().as_secs()>180{return Err("Update request timed out.".into())}
            let mut count=0;
            ok(WinHttpReadData(request.0,buf.as_mut_ptr().cast(),buf.len() as u32,&mut count))?;
            if count==0{break}
            if out.len()+count as usize>limit{return Err("GitHub response exceeded the expected size.".into())}
            out.extend_from_slice(&buf[..count as usize]);
        }
        Ok(Some(out))
    }
}
