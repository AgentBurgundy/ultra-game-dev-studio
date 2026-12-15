import {test} from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

test('Unity project preparation, blocked Gameplay recovery and cancellation',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const {outputFiles}=buildSync({
    entryPoints:[fileURLToPath(new URL('unity-recovery.jsx',import.meta.url))],
    nodePaths:[fileURLToPath(new URL('node_modules/',ui))],
    platform:'node',format:'cjs',bundle:true,jsx:'automatic',write:false,
    loader:{'.css':'empty','.svg':'dataurl','.png':'dataurl'},
  });
  // Keep React, storage and the simulated Tauri host out of the rest of the suite.
  execFileSync(process.execPath,['-'],{input:outputFiles[0].contents,windowsHide:true,timeout:10000});
});
