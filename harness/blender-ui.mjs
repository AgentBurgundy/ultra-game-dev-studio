// Exercise the real setup dialog without a file picker, network, or installer.
// The harness also disables native probes independently of this mock.
export async function blenderUi({click,clickText,evalJs,waitFor,check,pressEscape,popoverBox,shot}){
  const dialog='.blender-detail:modal';
  const button=label=>clickText(dialog+' button',label);
  const shown=label=>waitFor(`document.querySelector("${dialog}")?.innerText.includes(${JSON.stringify(label)})`,{label});
  const onPage=page=>click('[data-page="'+page+'"]');
  await onPage('sprite');
  await waitFor('!document.querySelector(".blender-check")');
  await evalJs(`(()=>{
    const core=window.__TAURI__.core;
    const store={installed:true,version:'5.3.1.0',verified:false,path:null,source:'store',
      probing_disabled:false,custom:false,winget_available:true,detection_failed:false};
    const desktop={...store,source:'system',version:'5.3.2',verified:true,path:'D:/Blender/blender.exe'};
    const t=window.__blenderTest={core,changes:[],info:store,scans:0};
    t.invoke=async (cmd,args,options)=>{
      if(cmd==='blender_status'){t.scans++;return t.info}
      if(cmd==='choose_blender')return t.info=args.remove?store:{...desktop,source:'selected',custom:true};
      if(cmd==='blender_setup'){
        if(args.action==='check'&&!args.confirmed)
          return {state:'available',version:'5.3.2.0',message:'Blender 5.3.2.0 is available.'};
        t.changes.push(args);
        if(args.action==='upgrade')t.info={...store,version:'5.3.2.0'};
        if(args.action==='install_desktop'||args.action==='install')t.info=desktop;
        return {state:'finished',version:null,message:'Installer finished.'};
      }
      if(cmd==='engine_guide')throw Error('Unexpected external link');
      return core.invoke(cmd,args,options);
    };
    window.__TAURI__.core={...core,invoke:t.invoke};
  })()`);
  try{
    if(!await evalJs('window.__TAURI__.core.invoke===window.__blenderTest.invoke'))throw Error('Blender fixture is unavailable');
    await onPage('3d');
    await waitFor('document.querySelector(".blender-check>button")?.textContent.includes("Store")',{label:'Store detection'});
    await click('.blender-check>button');
    await shown('Microsoft Store');
    const box=await popoverBox(dialog);
    check('Store install is visible and distinguished from a usable executable',box?.inside&&box.onTop&&
      await evalJs('!!document.querySelector(".blender-check[data-found=false]")&&document.querySelector(".blender-detail").innerText.includes("command line")'));
    await shot('07-blender-setup');
    await button('Choose executable');
    await shown('D:/Blender/blender.exe');
    check('choosing a verified copy enables background tasks',await evalJs('!!document.querySelector(".blender-check[data-found=true]")'));
    await button('Use automatic detection');
    await shown('Check for updates');
    await button('Check for updates');
    await shown('Update Blender');
    await button('Update Blender');
    await shown('Confirm update');
    await button('Cancel');
    check('cancelling the update leaves Blender untouched',await evalJs('!window.__blenderTest.changes.length'));
    await button('Update Blender');
    await button('Confirm update');
    await shown('Installer finished.');
    check('confirmed update targets the checked Store version and rechecks availability',await evalJs(`(()=>{
      const t=window.__blenderTest,c=t.changes[0];
      return c?.action==='upgrade'&&c.confirmed&&c.source==='store'&&c.version==='5.3.2.0'&&t.scans>=2
        &&document.querySelector('.blender-detail strong').textContent.includes('5.3.2.0');
    })()`));
    await button('Install desktop copy');
    await shown('Install a second copy');
    await button('Confirm install');
    await shown('D:/Blender/blender.exe');
    check('desktop copy needs separate confirmation and verification',await evalJs(`(()=>{
      const t=window.__blenderTest,c=t.changes[1];
      return t.changes.length===2&&c?.action==='install_desktop'&&c.confirmed&&t.scans>=3
        &&!!document.querySelector('.blender-check[data-found=true]');
    })()`));
    await evalJs('window.__blenderTest.info={...window.__blenderTest.info,installed:false,path:null,source:null,version:null,verified:false,winget_available:false}');
    await button('Recheck');
    await shown('WinGet is unavailable');
    check('manual download is available without WinGet',await evalJs(`(()=>{
      const text=document.querySelector('.blender-detail').innerText;
      return text.includes('Blender downloads')&&!text.includes('Install Blender');
    })()`));
    await evalJs('window.__blenderTest.info.winget_available=true');
    await button('Recheck');
    await shown('Install Blender');
    await button('Install Blender');
    await shown('Confirm install');
    await button('Confirm install');
    await shown('D:/Blender/blender.exe');
    check('missing Blender gets a confirmed fresh install',await evalJs(`(()=>{
      const t=window.__blenderTest,c=t.changes[2];
      return t.changes.length===3&&c?.action==='install'&&c.confirmed&&t.scans>=6;
    })()`));
    await pressEscape();
    await waitFor('!document.querySelector(".blender-detail:modal")');
  }finally{
    await evalJs('window.__TAURI__.core=window.__blenderTest.core;delete window.__blenderTest');
  }
  // Unmount the fixture before the isolated Rig preview runs its own check.
  await onPage('sprite');
  await waitFor('!document.querySelector(".blender-check")');
}
