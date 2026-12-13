import {test} from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

test('render Studio and run the Director through existing-game and Unity QA scenarios',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const {outputFiles}=buildSync({
    entryPoints:[fileURLToPath(new URL('studio-smoke.jsx',import.meta.url))],
    nodePaths:[fileURLToPath(new URL('node_modules/',ui))],
    platform:'node',format:'cjs',bundle:true,jsx:'automatic',write:false,
    loader:{'.css':'empty','.svg':'dataurl','.png':'dataurl'},
  });
  // Isolate the stub window, storage, and React state from the unit suite.
  execFileSync(process.execPath,['-'],{input:outputFiles[0].contents,windowsHide:true});
});
