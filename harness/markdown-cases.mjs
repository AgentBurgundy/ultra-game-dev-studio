import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

test('Director renders readable replies, partial code, safe links and aligned tables',()=>{
  const ui=new URL('../ui/',import.meta.url);
  const {buildSync}=createRequire(new URL('package.json',ui))('esbuild');
  const {outputFiles}=buildSync({
    stdin:{contents:[
      "import {renderToStaticMarkup} from 'react-dom/server';",
      "import {Markdown} from './src/markdown.tsx';",
      "import {readFileSync} from 'node:fs';",
      "const messages=JSON.parse(readFileSync(0,'utf8'));",
      "process.stdout.write(JSON.stringify(messages.map(text=>renderToStaticMarkup(<Markdown text={text}/>))));",
    ].join('\n'),resolveDir:fileURLToPath(ui),loader:'tsx'},
    platform:'node',format:'cjs',bundle:true,jsx:'automatic',write:false,packages:'external',loader:{'.css':'empty'},
  });
  const fence='```';
  const [reply,code,partial,table,safe]=JSON.parse(execFileSync(process.execPath,['-e',outputFiles[0].text],{
    cwd:fileURLToPath(ui),windowsHide:true,timeout:10000,input:JSON.stringify([
      '## Repair the scene\n\n3. Check the root\n   - Keep **Assets**\n4. Recheck\n\n---\n> One\n> Two',
      [fence+'cpp','if (frame < limit) {','  run();','}',fence,'**Done**'].join('\r\n'),
      [fence+'lua','print("<script>")'].join('\n'),
      '| Input | Count |\n| :--- | ---: |\n| `A | B` | 2 |\n| A \\| B | 1 |\n\nAfter',
      '<img src=x onerror=alert(1)> [unsafe](javascript:alert) [guide](https://example.com/guide)',
    ]),
  }));
  assert.match(reply,/<h3>Repair the scene<\/h3>/);
  assert.match(reply,/<ol start="3">/);
  assert.match(reply,/<ul><li>Keep <strong>Assets<\/strong><\/li><\/ul>/);
  assert.match(reply,/<hr\/?>/);
  assert.equal(reply.match(/<blockquote/g)?.length,1);
  assert.match(code,/<pre[^>]*class="md-code".*?<code>if \(frame &lt; limit\) \{\n  run\(\);\n\}<\/code>/);
  assert.match(code,/class="copy-text"/);
  assert.match(code,/<strong>Done<\/strong>/);
  assert.match(partial,/<code>print\(&quot;&lt;script&gt;&quot;\)<\/code>/);
  assert.match(table,/<code>A \| B<\/code>/);
  assert.match(table,/>A \| B<\/td>/);
  assert.match(table,/text-align:right/);
  assert.match(table,/<p>After<\/p>/);
  assert.doesNotMatch(safe,/<img|href="javascript:/);
  assert.match(safe,/href="https:\/\/example\.com\/guide"/);
});
