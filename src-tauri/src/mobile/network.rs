//! Enumerate the local adapter addresses without contacting another host.
use std::net::Ipv4Addr;

#[cfg(windows)]
fn adapters()->Vec<(Ipv4Addr,bool)>{
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetAdaptersInfo,IP_ADAPTER_INFO};
    let mut size=0;
    let mut out=Vec::new();
    let parse=|bytes:&[i8;16]|->Option<Ipv4Addr>{
        bytes.iter().take_while(|&&b|b!=0).map(|&b|b as u8 as char).collect::<String>().parse().ok()
    };
    // The API fills a linked list inside our aligned, owned buffer. Do not
    // retain any of its pointers after the buffer goes out of scope.
    unsafe{
        GetAdaptersInfo(std::ptr::null_mut(),&mut size);
        if size==0||size>4_194_304{return out}
        let mut buf=vec![IP_ADAPTER_INFO::default();(size as usize).div_ceil(std::mem::size_of::<IP_ADAPTER_INFO>())];
        let mut ptr=buf.as_mut_ptr();
        if GetAdaptersInfo(ptr,&mut size)!=0{return out}
        while let Some(row)=ptr.as_ref(){
            let gateway=parse(&row.GatewayList.IpAddress.String).is_some_and(|ip|!ip.is_unspecified());
            if matches!(row.Type,6|71){
                let mut item=Some(&row.IpAddressList);
                while let Some(address)=item{
                    if let Some(ip)=parse(&address.IpAddress.String){out.push((ip,gateway))}
                    item=address.Next.as_ref();
                }
            }
            ptr=row.Next;
        }
    }
    out
}

#[cfg(unix)]
fn adapters()->Vec<(Ipv4Addr,bool)>{
    let mut out=Vec::new();
    // getifaddrs owns the list until freeifaddrs. Only cast IPv4 entries.
    unsafe{
        let mut head=std::ptr::null_mut();
        if libc::getifaddrs(&mut head)!=0{return out}
        let mut ptr=head;
        while let Some(row)=ptr.as_ref(){
            let flags=row.ifa_flags as i32;
            if flags&libc::IFF_UP!=0 && flags&(libc::IFF_LOOPBACK|libc::IFF_POINTOPOINT)==0
                && row.ifa_addr.as_ref().is_some_and(|a|a.sa_family as i32==libc::AF_INET){
                let ip=(*(row.ifa_addr as *const libc::sockaddr_in)).sin_addr.s_addr;
                let name=std::ffi::CStr::from_ptr(row.ifa_name).to_bytes();
                out.push((Ipv4Addr::from(ip.to_ne_bytes()),name.starts_with(b"en")||name.starts_with(b"wl")||name.starts_with(b"eth")));
            }
            ptr=row.ifa_next;
        }
        libc::freeifaddrs(head);
    }
    out
}
pub(super) fn addresses()->Vec<Ipv4Addr>{
    let mut entries=adapters();
    entries.retain(|(ip,_)|ip.is_private());
    entries.sort_by_key(|(_,primary)|!*primary);
    let mut ips=Vec::new();
    for (ip,_) in entries{if !ips.contains(&ip){ips.push(ip)}}
    ips
}
pub(super) fn address(value:Option<&str>,available:&[Ipv4Addr])->Result<Ipv4Addr,String>{
    let ip=match value{
        Some(s)=>s.parse().ok(),
        None=>available.first().copied()
    };
    ip.filter(|ip|ip.is_private()&&available.contains(ip))
        .ok_or_else(||"Select a private Wi-Fi or Ethernet address on this computer. You can also choose Anywhere.".into())
}
