// Run the packaged application with a disposable database. The webview signals
// readiness only after React renders the Director and successfully calls Rust.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'studio-smoke-'));
try {
  const result=spawnSync(process.argv[2],['--studio-smoke-test'],{
    cwd:dir,encoding:'utf8',timeout:60000,killSignal:'SIGKILL',
    env:{...process.env,UGDS_DISABLE_PROBE:'1',UGDS_DATA_DIR:dir,
      XDG_DATA_HOME:dir,XDG_CONFIG_HOME:dir,XDG_CACHE_HOME:dir,LIBGL_ALWAYS_SOFTWARE:'1'}
  });
  process.stdout.write(result.stdout??'');
  process.stderr.write(result.stderr??'');
  if(result.error)throw result.error;
  if(result.status!==0||!result.stdout.includes('Studio Director and IPC ready')){
    throw Error('The packaged Director did not start successfully.');
  }
} finally {
  rmSync(dir,{recursive:true,force:true});
}
